'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const Db = require('../core/db');
const Env = require('../core/env');
const Logger = require('../core/logger');
const Settings = require('./settings');
const Cloud = require('./cloud');

const VIDEO = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska' };
const DOC = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain', vtt: 'text/vtt', srt: 'application/x-subrip' };
const IMAGE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const VIDEO_MIMES = VIDEO; const DOC_MIMES = DOC; const IMAGE_MIMES = IMAGE; // allow-lists: extension -> stored MIME

const root = () => path.resolve(Env.get('STORAGE_DIR', path.join(Env.ROOT, 'storage')), 'private');

/** Magic-number check: the real content must match the extension (the PHP version used finfo). */
function sniff(ext, head) {
  const s = head.toString('latin1');
  switch (ext) {
    case 'mp4': case 'mov': return s.slice(4, 8) === 'ftyp';
    case 'webm': case 'mkv': return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    case 'pdf': return s.startsWith('%PDF');
    case 'docx': case 'pptx': case 'xlsx': return s.startsWith('PK\x03\x04');
    case 'jpg': case 'jpeg': return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'png': return s.startsWith('\x89PNG');
    case 'webp': return s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP';
    case 'txt': case 'vtt': case 'srt': return !head.includes(0); // text only: no NUL bytes
    default: return false;
  }
}

/** @param file multer file {originalname, path, size}; @param allowed {ext: mime} */
function validate(file, allowed, maxBytes) {
  const bad = (m) => ({ ok: false, error: m, ext: null, mime: null });
  if (!file || !file.path) return bad('No file was uploaded.');
  if (file.size > maxBytes) return bad(`File is larger than the allowed ${Math.round(maxBytes / 1048576)} MB.`);
  const ext = path.extname(String(file.originalname)).slice(1).toLowerCase();
  if (!allowed[ext]) return bad(`File type ".${ext}" is not allowed. Allowed: ${Object.keys(allowed).join(', ')}`);
  let head = Buffer.alloc(0);
  try { const fd = fs.openSync(file.path, 'r'); head = Buffer.alloc(4096); const n = fs.readSync(fd, head, 0, 4096, 0); head = head.subarray(0, n); fs.closeSync(fd); } catch (_) { return bad('Invalid upload.'); }
  if (!sniff(ext, head)) return bad('File content does not match its extension.');
  return { ok: true, error: null, ext, mime: allowed[ext] };
}

function move(tmp, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o750 });
  try { fs.renameSync(tmp, dest); } catch (_) { fs.copyFileSync(tmp, dest); fs.unlinkSync(tmp); } // cross-device
  try { fs.chmodSync(dest, 0o640); } catch (_) { /* windows */ }
}
const sha256File = (p) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });

/** Length of an MP4/MOV in seconds, read from its moov/mvhd box, so no FFmpeg is needed. 0 = unknown (WebM, MKV, damaged). */
function mp4Duration(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(16);
    let pos = 0; let end = fs.fstatSync(fd).size;
    while (pos + 8 <= end) {
      fs.readSync(fd, head, 0, 16, pos);
      let size = head.readUInt32BE(0); let header = 8;
      const type = head.toString('latin1', 4, 8);
      if (size === 1) { size = Number(head.readBigUInt64BE(8)); header = 16; } else if (size === 0) size = end - pos;
      if (size < header) return 0;
      if (type === 'moov') { end = pos + size; pos += header; continue; } // look inside
      if (type === 'mvhd') {
        const b = Buffer.alloc(32);
        fs.readSync(fd, b, 0, 32, pos + header);
        const v1 = b[0] === 1;
        const scale = b.readUInt32BE(v1 ? 20 : 12);
        const length = v1 ? Number(b.readBigUInt64BE(24)) : b.readUInt32BE(16);
        return scale ? Math.round(length / scale) : 0;
      }
      pos += size;
    }
    return 0;
  } catch (_) { return 0; } finally { fs.closeSync(fd); }
}

async function storeVideo(file, orgId, userId) {
  const v = validate(file, VIDEO, (await Settings.int('upload.max_video_mb', 500)) * 1048576);
  if (!v.ok) { cleanup(file); return { ok: false, error: v.error }; }
  const rel = 'videos/' + crypto.randomBytes(16).toString('hex') + '.' + v.ext;
  move(file.path, path.join(root(), rel));
  const duration = mp4Duration(path.join(root(), rel));
  if (Cloud.enabled()) {
    // refuse rather than accept a video that the next publish would delete
    try { await Cloud.put(rel, path.join(root(), rel), v.mime); }
    catch (e) { Logger.error('cloud_upload_failed', { err: e.message }); fs.rmSync(path.join(root(), rel), { force: true }); return { ok: false, error: 'The video could not be saved to cloud storage. ' + e.message }; }
  }
  const id = await Db.insert('media_assets', {
    organization_id: orgId, original_name: path.basename(String(file.originalname)).slice(0, 255), storage_path: rel, mime_type: v.mime,
    size_bytes: file.size, sha256: await sha256File(path.join(root(), rel)), status: 'queued', created_by: userId, duration_seconds: duration,
  });
  await Db.insert('media_processing_jobs', { media_asset_id: id });
  return { ok: true, id, duration };
}

/** Resource / caption / thumbnail. @returns {ok, error?, path?, mime?, size?} */
async function storeFile(file, allowed, dir, maxMb) {
  const v = validate(file, allowed, maxMb * 1048576);
  if (!v.ok) { cleanup(file); return { ok: false, error: v.error }; }
  const rel = dir + '/' + crypto.randomBytes(16).toString('hex') + '.' + v.ext;
  move(file.path, path.join(root(), rel));
  await keep(rel);
  return { ok: true, path: rel, mime: v.mime, size: file.size };
}

const CHUNK = 1048576; // one row per MB stays well under max_allowed_packet
/** Copy a stored file into the database: hosts that replace the disk on publish would otherwise lose it. */
async function keep(rel) {
  const data = fs.readFileSync(path.join(root(), rel));
  await Db.transaction(async () => {
    await Db.insert('stored_files', { path: rel, size_bytes: data.length });
    for (let i = 0; i * CHUNK < data.length; i++) await Db.insert('stored_file_chunks', { path: rel, seq: i, data: data.subarray(i * CHUNK, (i + 1) * CHUNK) });
  });
}
/** Like resolve(), but first puts the file back on disk from its database copy when it is missing. */
async function fetchFile(rel) {
  const here = resolve(rel);
  if (here || !rel) return here;
  const parts = await Db.all('SELECT data FROM stored_file_chunks WHERE path = ? ORDER BY seq', [String(rel)]);
  if (!parts.length) return null;
  const full = path.join(root(), String(rel));
  if (!path.resolve(full).startsWith(root() + path.sep)) return null;
  fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o750 });
  fs.writeFileSync(full + '.part', Buffer.concat(parts.map((p) => p.data)));
  fs.renameSync(full + '.part', full);
  return resolve(rel);
}
function cleanup(file) { try { if (file && file.path) fs.unlinkSync(file.path); } catch (_) { /* already gone */ } }

/** Safe resolve of a relative storage path (blocks traversal). Returns absolute path or null. */
function resolve(rel) {
  try {
    const full = fs.realpathSync(path.join(root(), String(rel)));
    const r = fs.realpathSync(root());
    return full.startsWith(r + path.sep) && fs.statSync(full).isFile() ? full : null;
  } catch (_) { return null; }
}

// ---- HLS key handling (AES-256-CBC wrap with a key derived from APP_KEY) ----
function appKey() {
  const k = Env.get('APP_KEY', '');
  if (k.length < 32) throw new Error('APP_KEY must be set (>= 32 chars).');
  return crypto.createHash('sha256').update(k).digest();
}
function encryptKey(raw) {
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', appKey(), iv);
  return Buffer.concat([iv, c.update(raw), c.final()]).toString('base64');
}
function decryptKey(enc) {
  const b = Buffer.from(String(enc), 'base64');
  const d = crypto.createDecipheriv('aes-256-cbc', appKey(), b.subarray(0, 16));
  return Buffer.concat([d.update(b.subarray(16)), d.final()]);
}

function ffmpegAvailable() {
  const r = spawnSync(Env.get('FFMPEG_BIN', 'ffmpeg'), ['-version'], { stdio: 'ignore' });
  return !r.error && r.status === 0;
}

function runFfmpeg(args) {
  return new Promise((resolveP, reject) => {
    const p = spawn(args[0], args.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const add = (d) => { log = (log + d.toString()).slice(-4000); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('error', reject);
    p.on('close', (code) => resolveP({ code, log: log.split('\n').slice(-20).join('\n') }));
  });
}

/** Worker: transcode one queued asset to AES-128 HLS (or fall back to the protected file stream without FFmpeg). */
async function processNext() {
  // Preview and published copies share one database but not their files: leave a job to the copy that has the file.
  // a restart in the middle of a conversion must not leave the video "processing" for ever
  await Db.exec("UPDATE media_processing_jobs SET status = 'queued' WHERE status = 'running' AND started_at < (UTC_TIMESTAMP() - INTERVAL 6 HOUR)");
  const queued = await Db.all("SELECT j.id, j.media_asset_id, m.storage_path, j.created_at < (UTC_TIMESTAMP() - INTERVAL 1 HOUR) AS stale FROM media_processing_jobs j JOIN media_assets m ON m.id = j.media_asset_id WHERE j.status = 'queued' ORDER BY j.id LIMIT 50");
  const job = queued.find((q) => resolve(q.storage_path) || Number(q.stale));
  if (!job) return null;
  await Db.exec("UPDATE media_processing_jobs SET status='running', attempts = attempts + 1, started_at = UTC_TIMESTAMP() WHERE id = ?", [job.id]);
  await Db.exec("UPDATE media_assets SET status='processing' WHERE id = ?", [job.media_asset_id]);
  const { nowStr } = require('../core/util');
  // published again before this job ran: the original is only in cloud storage now, and is played from there
  const inCloud = !resolve(job.storage_path) && Cloud.enabled() && await Cloud.has(job.storage_path).catch(() => false);
  if (inCloud || !ffmpegAvailable()) {
    // No FFmpeg on this host (typical for shared hosting): keep the video playable through the token-authorised
    // range stream instead of failing it. It is NOT HLS-encrypted in this mode.
    await Db.update('media_assets', { status: 'ready', hls_path: null, hls_key_enc: null, error_message: null }, 'id = ?', [job.media_asset_id]);
    await Db.update('media_processing_jobs', { status: 'done', finished_at: nowStr(), log: 'Served via protected file stream (no HLS encryption).' }, 'id = ?', [job.id]);
    return { id: job.media_asset_id, status: 'ready' };
  }
  let log = '';
  try {
    const ffmpeg = Env.get('FFMPEG_BIN', 'ffmpeg'); const ffprobe = Env.get('FFPROBE_BIN', 'ffprobe');
    const src = resolve(job.storage_path); if (!src) throw new Error('Source file missing.');
    const outRel = 'hls/' + job.media_asset_id; const outDir = path.join(root(), outRel);
    fs.mkdirSync(outDir, { recursive: true, mode: 0o750 });
    const key = crypto.randomBytes(16); const keyFile = path.join(outDir, 'enc.key'); const infoFile = path.join(outDir, 'enc.keyinfo');
    fs.writeFileSync(keyFile, key); fs.writeFileSync(infoFile, `KEY_URI\n${keyFile}\n`);
    const args = [ffmpeg, '-y', '-i', src, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-vf', "scale=-2:'min(720,ih)'", '-c:a', 'aac', '-b:a', '128k',
      '-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_key_info_file', infoFile, '-hls_segment_filename', path.join(outDir, 'seg_%04d.ts'), path.join(outDir, 'index.m3u8')];
    const r = await runFfmpeg(args); log = r.log;
    if (r.code !== 0 || !fs.existsSync(path.join(outDir, 'index.m3u8'))) throw new Error('ffmpeg failed (exit ' + r.code + ')');
    const pr = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], { encoding: 'utf8' });
    const dur = Math.round(parseFloat((pr.stdout || '0').trim()) || 0);
    try { fs.unlinkSync(keyFile); fs.unlinkSync(infoFile); } catch (_) { /* ignore */ }
    await Db.update('media_assets', { status: 'ready', hls_path: outRel, hls_key_enc: encryptKey(key), duration_seconds: dur, error_message: null }, 'id = ?', [job.media_asset_id]);
    await Db.exec('UPDATE lessons SET duration_seconds = ? WHERE media_asset_id = ? AND duration_seconds = 0', [dur, job.media_asset_id]);
    await Db.update('media_processing_jobs', { status: 'done', finished_at: nowStr(), log }, 'id = ?', [job.id]);
    return { id: job.media_asset_id, status: 'ready' };
  } catch (e) {
    // Conversion failed (some hosts ship a limited FFmpeg). A browser-playable original is still served through the protected stream.
    if (resolve(job.storage_path) && /\.(mp4|webm)$/i.test(job.storage_path)) {
      Logger.error('video_conversion_failed', { media: job.media_asset_id, err: e.message });
      fs.rmSync(path.join(root(), 'hls/' + job.media_asset_id), { recursive: true, force: true });
      await Db.update('media_assets', { status: 'ready', hls_path: null, hls_key_enc: null, error_message: null }, 'id = ?', [job.media_asset_id]);
      await Db.update('media_processing_jobs', { status: 'done', finished_at: nowStr(), log: (log + '\n' + e.message + '\nServed via protected file stream (no HLS encryption).').slice(-60000) }, 'id = ?', [job.id]);
      return { id: job.media_asset_id, status: 'ready' };
    }
    await Db.update('media_assets', { status: 'failed', error_message: String(e.message).slice(0, 500) }, 'id = ?', [job.media_asset_id]);
    await Db.update('media_processing_jobs', { status: 'failed', finished_at: nowStr(), log: log + '\n' + e.message }, 'id = ?', [job.id]);
    return { id: job.media_asset_id, status: 'failed', error: e.message };
  }
}

module.exports = { mp4Duration, VIDEO_MIMES, DOC_MIMES, IMAGE_MIMES, root, validate, storeVideo, storeFile, keep, fetchFile, cleanup, resolve, encryptKey, decryptKey, ffmpegAvailable, processNext };

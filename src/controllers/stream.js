'use strict';
const Db = require('../core/db');
const Env = require('../core/env');
const Media = require('../services/media');
const Playback = require('../services/playback');
const Cloud = require('../services/cloud');
const Logger = require('../core/logger');
const { pipeline } = require('stream');
const url = (p = '') => Env.basePath() + '/' + String(p).replace(/^\/+/, '');

/**
 * Protected delivery. No login cookie is required for these URLs (video players fetch them without credentials in some
 * browsers), so authorization is the signed token + live video session + per-request access re-check (Playback.verifyStream).
 */

// Fixed-window in-memory limiter (PHP used a file-based one): 1500 requests / 60 s per IP.
const hits = new Map();
function rateOk(key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  let d = hits.get(key);
  if (!d || d.reset <= now) { d = { count: 0, reset: now + windowSec }; hits.set(key, d); }
  d.count++;
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  return d.count <= max;
}

/** @returns claims, or null after having sent the error response. */
async function claims(req, res, kind) {
  if (!rateOk('stream:' + req.ip, 1500, 60)) { res.fail('rate_limited', 'Too many requests.', 429); return null; }
  const c = await Playback.verifyStream(req.params.token, req.ip);
  if (!c || (c.k || '') !== kind) {
    res.set('Cache-Control', 'no-store');
    res.fail('forbidden', 'Playback is not authorised or has expired.', 403);
    return null;
  }
  return c;
}

const SEG = /^seg_\d{4}\.ts$/;

module.exports = {
  playlist: async (req, res) => {
    const c = await claims(req, res, 'hls');
    if (!c) return;
    const m = await Db.one("SELECT hls_path FROM media_assets WHERE id = ? AND status = 'ready'", [c.m]);
    const file = m ? Media.resolve(m.hls_path + '/index.m3u8') : null;
    if (!file) return res.fail('not_found', 'Stream not available.', 404);
    const { exp, vs_id, ...rest } = c;
    const long = await Playback.longToken(rest);
    const base = url('/stream/' + long);
    const out = require('fs').readFileSync(file, 'utf8').split(/\r?\n/).map((line) => {
      if (line.includes('KEY_URI')) return line.split('KEY_URI').join(base + '/key');
      if (SEG.test(line)) return base + '/seg/' + line;
      return line;
    });
    return res.status(200).set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(Buffer.from(out.join('\n'), 'utf8'));
  },

  key: async (req, res) => {
    const c = await claims(req, res, 'hls');
    if (!c) return;
    const enc = await Db.val('SELECT hls_key_enc FROM media_assets WHERE id = ?', [c.m]);
    if (!enc) return res.fail('not_found', 'Key unavailable.', 404);
    return res.status(200).set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).send(Media.decryptKey(String(enc)));
  },

  segment: async (req, res) => {
    const c = await claims(req, res, 'hls');
    if (!c) return;
    const name = req.params.file;
    if (!SEG.test(name)) return res.fail('not_found', 'Not found.', 404);
    const m = await Db.one("SELECT hls_path FROM media_assets WHERE id = ? AND status = 'ready'", [c.m]);
    const file = m ? Media.resolve(m.hls_path + '/' + name) : null;
    return file ? res.sendRange(file, 'video/mp2t', { 'Cache-Control': 'private, no-store' }) : res.fail('not_found', 'Not found.', 404);
  },

  file: async (req, res) => {
    const c = await claims(req, res, 'file');
    if (!c) return;
    const m = await Db.one('SELECT storage_path, mime_type FROM media_assets WHERE id = ?', [c.m]);
    const file = m ? Media.resolve(m.storage_path) : null;
    const headers = { 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' };
    if (file) return res.sendRange(file, m.mime_type, headers);
    if (!m || !Cloud.enabled()) return res.fail('not_found', 'Not found.', 404);
    let from;
    try { from = await Cloud.get(m.storage_path, req.headers.range); }
    catch (e) { Logger.error('cloud_unavailable', { err: e.message }); return res.fail('unavailable', 'Video storage is not reachable.', 503); }
    if (![200, 206].includes(from.statusCode)) { from.resume(); return res.fail('not_found', 'Not found.', from.statusCode === 416 ? 416 : 404); }
    const pass = {};
    for (const h of ['content-length', 'content-range']) if (from.headers[h]) pass[h] = from.headers[h];
    res.writeHead(from.statusCode, { ...pass, ...headers, 'Content-Type': m.mime_type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' });
    pipeline(from, res, () => {}); // stops the download when the viewer leaves
  },
};

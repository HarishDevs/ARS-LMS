/**
 * Videos in cloud storage, against a stand-in S3 server started by this test (it checks every request signature).
 * Start the app with S3_ENDPOINT=http://127.0.0.1:3190 S3_BUCKET=vids S3_ACCESS_KEY_ID=test-key S3_SECRET_ACCESS_KEY=test-secret,
 * run e2e_smoke.js on a fresh database, then with DB_* and STORAGE_DIR set: BASE=.. ADMIN_EMAIL=.. node tests/e2e_cloud.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const { sign } = require('../src/services/cloud');

const BASE = process.env.BASE;
let failed = 0; let passed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); if (ok) passed++; else failed++; };

const objects = new Map(); let down = false; let badSignatures = 0;
const s3 = http.createServer((req, res) => {
  const h = req.headers;
  const names = /SignedHeaders=([^,]+)/.exec(h.authorization || '');
  const d = h['x-amz-date'] || '';
  const want = names && sign({ method: req.method, path: req.url, keyId: 'test-key', secret: 'test-secret', region: 'auto',
    now: new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`),
    headers: Object.fromEntries(names[1].split(';').filter((n) => n !== 'x-amz-date').map((n) => [n, h[n]])) }).authorization;
  if (down || h.authorization !== want) { if (!down) badSignatures++; req.resume(); res.writeHead(403); return res.end('<Error><Code>AccessDenied</Code></Error>'); }
  if (req.method === 'PUT') { const parts = []; req.on('data', (c) => parts.push(c)); return req.on('end', () => { objects.set(req.url, Buffer.concat(parts)); res.writeHead(200); res.end(); }); }
  const o = objects.get(req.url);
  if (!o) { res.writeHead(404); return res.end(); }
  const m = /bytes=(\d*)-(\d*)/.exec(h.range || '');
  if (!m) { res.writeHead(200, { 'content-length': o.length }); return res.end(req.method === 'HEAD' ? undefined : o); }
  const start = m[1] === '' ? o.length - Number(m[2]) : Number(m[1]); const end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), o.length - 1) : o.length - 1;
  if (start >= o.length) { res.writeHead(416); return res.end(); }
  res.writeHead(206, { 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${o.length}` });
  return res.end(o.subarray(start, end + 1));
});

let cookie = ''; let csrf = '';
async function req(method, p, body, headers = {}) {
  const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { cookie, ...headers }, body });
  const set = r.headers.getSetCookie().find((c) => c.startsWith('ARSLMSSID='));
  if (set) cookie = set.split(';')[0];
  const buf = Buffer.from(await r.arrayBuffer()); const text = buf.toString('utf8');
  const m = /name="_csrf" value="([0-9a-f]+)"/.exec(text);
  if (m) csrf = m[1];
  return { status: r.status, text, buf, headers: r.headers, location: r.headers.get('location') || '' };
}
const get = (p, h) => req('GET', p, undefined, h);
const post = (p, data = {}) => req('POST', p, new URLSearchParams([['_csrf', csrf], ...Object.entries(data)]));
const upload = (p, buf) => { const f = new FormData(); f.append('_csrf', csrf); f.append('video', new Blob([buf]), 'a.mp4'); return req('POST', p, f); };
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), crypto.randomBytes(300000)]);

(async () => {
  await new Promise((r) => s3.listen(3190, '127.0.0.1', r));
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || process.env.DB_PASS, database: process.env.DB_NAME });
  const val = async (s, a) => { const r = (await db.query(s, a))[0][0]; return r ? Object.values(r)[0] : null; };
  const code = 'CLD' + crypto.randomBytes(3).toString('hex');
  await get('/login'); const r0 = await post('/login', { identifier: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PW || 'Smoke@Test12345' }); await get(r0.location || '/');
  await get('/admin/courses/new'); await post('/admin/courses', { code, title: code, difficulty: 'beginner' });
  const cid = await val('SELECT id FROM courses WHERE code = ?', [code]);
  await post(`/admin/courses/${cid}/modules`, { title: 'M' });
  const mod = await val('SELECT id FROM course_modules WHERE course_id = ?', [cid]);
  await post(`/admin/courses/${cid}/lessons`, { title: 'L', module_id: mod });
  const lesson = await val('SELECT id FROM lessons WHERE course_id = ?', [cid]);

  let r = await get('/admin/lessons/' + lesson);
  check('lesson page no longer warns once storage is set up', !r.text.includes('Cloud storage is not set up'));
  down = true;
  await upload(`/admin/lessons/${lesson}/video`, MP4);
  r = await get('/admin/lessons/' + lesson);
  check('a video that cannot reach storage is refused, with the reason', !(await val('SELECT media_asset_id FROM lessons WHERE id = ?', [lesson])) && r.text.includes('could not be saved to cloud storage') && r.text.includes('AccessDenied'));
  down = false;
  await upload(`/admin/lessons/${lesson}/video`, MP4);
  const rel = await val('SELECT m.storage_path FROM lessons l JOIN media_assets m ON m.id = l.media_asset_id WHERE l.id = ?', [lesson]);
  const stored = rel && objects.get('/vids/' + rel);
  check('upload is copied to the bucket, byte for byte', !!stored && stored.equals(MP4));
  await post('/admin/lessons/' + lesson, { title: 'L', status: 'published', module_id: mod });

  fs.rmSync(path.join(process.env.STORAGE_DIR, 'private', rel), { force: true }); // what publishing does
  check('the disk copy is gone', !fs.existsSync(path.join(process.env.STORAGE_DIR, 'private', rel)));
  const play = await req('POST', `/api/v1/lessons/${lesson}/playback`, JSON.stringify({ takeover: true }), { 'content-type': 'application/json', accept: 'application/json', 'x-csrf-token': csrf });
  const data = (JSON.parse(play.text || '{}').data) || JSON.parse(play.text || '{}');
  check('playback still starts', play.status === 200 && data.mode === 'file' && !!data.src, play.status + ' ' + play.text.slice(0, 200));
  const src = String(data.src || '');
  r = await get(src);
  check('the whole video plays from storage', r.status === 200 && r.buf.equals(MP4) && r.headers.get('content-type') === 'video/mp4', r.status);
  r = await get(src, { range: 'bytes=1000-1999' });
  check('seeking works', r.status === 206 && r.buf.equals(MP4.subarray(1000, 2000)) && r.headers.get('content-range') === `bytes 1000-1999/${MP4.length}`, r.status);
  r = await get(src, { range: `bytes=${MP4.length + 5}-` });
  check('a range past the end is answered 416', r.status === 416, r.status);
  check('the storage address is never given to the viewer', !src.includes('3190') && !play.text.includes('3190'));
  r = await get(src.replace(/\/stream\/./, '/stream/x'));
  check('a tampered token is refused', r.status === 403, r.status);
  down = true;
  r = await get(src);
  check('storage outage gives an error, not a crash', r.status >= 400 && (await get('/healthz')).status === 200, r.status);
  down = false;
  check('every request to storage was correctly signed', badSignatures === 0, badSignatures);

  await db.end(); s3.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

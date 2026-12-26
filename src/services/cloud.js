'use strict';
/**
 * Video storage in any S3-compatible bucket (Cloudflare R2, AWS S3, ...). No SDK: the three calls used here are signed with node:crypto.
 * The bucket stays private. Viewers never get its address: the app fetches the bytes and passes them on through the protected stream.
 */
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const Env = require('../core/env');

const NAMES = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
const enabled = () => NAMES.every((n) => Env.get(n, ''));

const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** AWS Signature Version 4. headers: lower-case names, must include host and x-amz-content-sha256. Returns them with x-amz-date and authorization. */
function sign({ method, path, headers, keyId, secret, region, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const all = { ...headers, 'x-amz-date': amzDate };
  const names = Object.keys(all).sort();
  const canonical = [method, path, '', ...names.map((n) => `${n}:${String(all[n]).trim()}`), '', names.join(';'), all['x-amz-content-sha256']].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const key = ['aws4_request'].reduce((k, s) => hmac(k, s), hmac(hmac(hmac('AWS4' + secret, day), region), 's3'));
  const signature = crypto.createHmac('sha256', key).update(['AWS4-HMAC-SHA256', amzDate, scope, sha(canonical)].join('\n')).digest('hex');
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}` };
}

/** One request; resolves with the response (body not yet read). */
function call(method, key, { headers = {}, body = null } = {}) {
  const base = new URL(Env.get('S3_ENDPOINT'));
  const path = base.pathname.replace(/\/+$/, '') + '/' + [Env.get('S3_BUCKET'), ...String(key).split('/')].map(enc).join('/');
  const signed = sign({ method, path, keyId: Env.get('S3_ACCESS_KEY_ID'), secret: Env.get('S3_SECRET_ACCESS_KEY'), region: Env.get('S3_REGION', 'auto'),
    headers: { ...headers, host: base.host, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' } });
  return new Promise((resolve, reject) => {
    const req = (base.protocol === 'http:' ? http : https).request({ method, hostname: base.hostname, port: base.port || undefined, path, headers: signed }, resolve);
    req.setTimeout(120000, () => req.destroy(new Error('Cloud storage timed out.')));
    req.on('error', reject);
    if (body) body.on('error', (e) => req.destroy(e)).pipe(req); else req.end();
  });
}
const drain = (res) => new Promise((done) => { let text = ''; res.on('data', (d) => { text = (text + d).slice(0, 2000); }); res.on('end', () => done(text)); res.on('error', () => done(text)); });
const failure = (status, text) => new Error(`Cloud storage answered ${status}${/<Code>([^<]+)</.test(text) ? ' (' + /<Code>([^<]+)</.exec(text)[1] + ')' : ''}.`);

async function put(key, file, mime) {
  const res = await call('PUT', key, { headers: { 'content-length': String(fs.statSync(file).size), 'content-type': mime }, body: fs.createReadStream(file) });
  const text = await drain(res);
  if (res.statusCode !== 200) throw failure(res.statusCode, text);
}
/** true/false for "is it there"; throws when the storage cannot be asked (wrong keys, outage). */
async function has(key) {
  const res = await call('HEAD', key);
  res.resume();
  if (res.statusCode === 200) return true;
  if (res.statusCode === 404) return false;
  throw failure(res.statusCode, '');
}
/** The object, or a single byte range of it. */
const get = (key, range) => call('GET', key, { headers: range && /^bytes=(\d+-\d*|-\d+)$/.test(range) ? { range } : {} });

module.exports = { enabled, sign, put, has, get, NAMES };

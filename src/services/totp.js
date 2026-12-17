'use strict';
const crypto = require('crypto');
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0');
  let out = ''; for (let i = 0; i < bits.length; i += 5) out += ALPHA[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}
function base32Decode(s) {
  let bits = ''; for (const c of String(s).replace(/=+$/, '').toUpperCase()) { const p = ALPHA.indexOf(c); if (p >= 0) bits += p.toString(2).padStart(5, '0'); }
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
const generateSecret = (bytes = 20) => base32Encode(crypto.randomBytes(bytes));

function code(secret, time = null, step = 30, digits = 6) {
  const counter = Math.floor((time ?? Math.floor(Date.now() / 1000)) / step);
  const bin = Buffer.alloc(8); bin.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(bin).digest();
  const off = h[19] & 0x0f;
  const num = ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff);
  return String(num % 10 ** digits).padStart(digits, '0');
}
function verify(secret, given, time = null, window = 1) {
  const c = String(given).replace(/\s+/g, '');
  const t = time ?? Math.floor(Date.now() / 1000);
  for (let i = -window; i <= window; i++) {
    const exp = code(secret, t + i * 30);
    if (exp.length === c.length && crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(c))) return true;
  }
  return false;
}
const uri = (secret, account, issuer) => `otpauth://totp/${encodeURIComponent(issuer + ':' + account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

module.exports = { generateSecret, code, verify, uri, base32Encode, base32Decode };

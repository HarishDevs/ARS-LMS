'use strict';
const crypto = require('crypto');
const Env = require('./env');

const pad = (n) => String(n).padStart(2, '0');

/** UTC "YYYY-MM-DD HH:MM:SS" (like gmdate('Y-m-d H:i:s')). offsetSec shifts from now. */
function nowStr(offsetSec = 0) {
  const d = new Date(Date.now() + offsetSec * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
/** Calendar date "YYYY-MM-DD" where the business is (APP_TIMEZONE): due and expiry dates are local days. */
const todayStr = (offsetSec = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: Env.get('APP_TIMEZONE', 'Asia/Kolkata'), year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(Date.now() + offsetSec * 1000));
/** Unix seconds of a stored UTC datetime/date string (like strtotime("$x UTC")). NaN-safe -> 0. */
function utcSec(s) {
  if (!s) return 0;
  const t = Date.parse(String(s).replace(' ', 'T') + (String(s).length <= 10 ? 'T00:00:00Z' : 'Z'));
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}
const nowSec = () => Math.floor(Date.now() / 1000);

const randomHex = (bytes) => crypto.randomBytes(bytes).toString('hex');
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
function timingSafeEq(a, b) {
  const A = Buffer.from(String(a)); const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Fisher-Yates shuffle (in place). */
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const intval = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

module.exports = { nowStr, todayStr, utcSec, nowSec, randomHex, sha256hex, timingSafeEq, b64url, unb64url, shuffle, intval };

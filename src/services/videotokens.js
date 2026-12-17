'use strict';
const crypto = require('crypto');
const { b64url, unb64url, nowSec } = require('../core/util');

/** Short-lived HMAC tokens: base64url(payload-json) . base64url(hmac). No DB lookup needed to verify. */
function issue(claims, secret, ttl, now = null) {
  const c = { ...claims, exp: (now ?? nowSec()) + ttl };
  const p = b64url(JSON.stringify(c));
  return p + '.' + b64url(crypto.createHmac('sha256', secret).update(p).digest());
}
function verify(token, secret, now = null) {
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const expected = b64url(crypto.createHmac('sha256', secret).update(parts[0]).digest());
  const a = Buffer.from(expected); const b = Buffer.from(parts[1]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let c; try { c = JSON.parse(unb64url(parts[0]).toString('utf8')); } catch (_) { return null; }
  if (!c || typeof c !== 'object' || (c.exp ?? 0) < (now ?? nowSec())) return null;
  return c;
}
module.exports = { issue, verify };

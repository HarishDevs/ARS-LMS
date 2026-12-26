'use strict';
const crypto = require('crypto');
const Env = require('./env');
const { b64url, unb64url } = require('./util');

/**
 * Stateless signed-cookie session (HMAC-SHA256 with APP_KEY). The cookie holds only {sid, uid, csrf, flash, 2fa state}.
 * Authority lives in the DB: a session is valid only while a matching, un-revoked user_sessions row exists,
 * so logout / "revoke session" / idle timeout work exactly like the PHP version.
 */
const COOKIE = 'ARSLMSSID';

function key() {
  const k = Env.get('APP_KEY', '');
  if (!k || k.length < 32) throw new Error('APP_KEY must be set (>= 32 chars). Generate one: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  return crypto.createHash('sha256').update('session|' + k).digest();
}
const sig = (p) => b64url(crypto.createHmac('sha256', key()).update(p).digest());

function encode(obj) {
  const p = b64url(JSON.stringify(obj));
  return p + '.' + sig(p);
}
function decode(raw) {
  if (!raw) return null;
  const i = raw.lastIndexOf('.');
  if (i < 1) return null;
  const p = raw.slice(0, i); const s = raw.slice(i + 1);
  const a = Buffer.from(sig(p)); const b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const o = JSON.parse(unb64url(p).toString('utf8')); return o && typeof o === 'object' ? o : null; } catch (_) { return null; }
}
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { /* a damaged cookie is no cookie */ }
  }
  return out;
}

/** Express middleware: populates req.session and writes the cookie when it changed. */
function middleware(req, res, next) {
  req.session = decode(parseCookies(req.headers.cookie)[COOKIE]) || {};
  const before = JSON.stringify(req.session);
  const origWriteHead = res.writeHead;
  res.writeHead = function (...args) {
    if (!res.headersSent) {
      const after = JSON.stringify(req.session);
      if (after !== before || req._sessionDestroyed) {
        const secure = req.isHttps ? '; Secure' : '';
        const base = Env.basePath() || '/';
        if (req._sessionDestroyed && after === '{}') {
          res.append('Set-Cookie', `${COOKIE}=; Path=${base}; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
        } else {
          res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(encode(req.session))}; Path=${base}; HttpOnly; SameSite=Lax${secure}`);
        }
      }
    }
    return origWriteHead.apply(this, args);
  };
  next();
}

module.exports = { COOKIE, middleware, encode, decode };

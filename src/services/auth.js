'use strict';
const bcrypt = require('bcryptjs');
const Db = require('../core/db');
const Validator = require('../core/validator');
const Settings = require('./settings');
const Audit = require('./audit');
const Totp = require('./totp');
const { randomHex, sha256hex, nowStr, utcSec, nowSec } = require('../core/util');

const hashPassword = (plain) => bcrypt.hashSync(plain, 10);
const DUMMY = '$2a$10$7EqJtq98hPqEX7fNZaFWoOa5hW1TYfxk5tI5kO3r0w3B9XhQ4nKe2'; // constant-ish time for unknown users

/** Resolve req.user from the signed session + user_sessions row (idle timeout, revocation, account status). */
async function loadUser(req) {
  const s = req.session || {};
  if (!s.uid || !s.sid) return null;
  const hash = sha256hex(s.sid);
  const row = await Db.one(
    `SELECT s.id AS sid, s.last_seen_at, s.revoked_at, u.* FROM user_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.session_hash = ? AND s.user_id = ?`, [hash, s.uid]);
  const timeout = (await Settings.int('security.session_timeout_min', 30)) * 60;
  const idle = row ? nowSec() - utcSec(row.last_seen_at) : Infinity;
  if (!row || row.revoked_at !== null || row.status !== 'active' || idle > timeout) {
    await destroy(req, hash);
    return null;
  }
  if (idle > 60 && !(req.method === 'GET' && req.path === '/api/v1/notifications')) await Db.exec('UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?', [row.sid]);
  const { password_hash, two_factor_secret, sid, revoked_at, last_seen_at, ...user } = row;
  return user;
}

async function destroy(req, hash) {
  if (hash) await Db.exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE session_hash = ? AND revoked_at IS NULL', [hash]);
  const flash = req.session && req.session.flash;
  req.session = {};
  if (flash) req.session.flash = flash;
  req._sessionDestroyed = true;
  req.user = null;
}

async function record(uid, ident, ip, ua, ok, reason) {
  await Db.insert('login_history', { user_id: uid ?? null, identifier: String(ident).slice(0, 190), ip_address: ip, user_agent: ua, success: ok ? 1 : 0, reason });
}

async function isLocked(identifier, ip) {
  const max = await Settings.int('security.login_max_fails', 5);
  const win = await Settings.int('security.login_lock_min', 15);
  const byId = Number(await Db.val(`SELECT COUNT(*) FROM login_history WHERE identifier = ? AND success = 0 AND reason <> 'throttled' AND created_at > (UTC_TIMESTAMP() - INTERVAL ? MINUTE)`, [identifier, win]));
  const byIp = Number(await Db.val(`SELECT COUNT(*) FROM login_history WHERE ip_address = ? AND success = 0 AND reason <> 'throttled' AND created_at > (UTC_TIMESTAMP() - INTERVAL ? MINUTE)`, [ip, win]));
  return byId >= max || byIp >= max * 4;
}

/** @returns {{ok:boolean,error:?string,user:?object,needs_2fa:boolean,locked?:boolean}} */
async function attempt(identifier, password, req) {
  identifier = String(identifier || '').trim();
  const ip = req.ip; const ua = req.ua;
  const fail = async (reason, uid = null, msg = 'Invalid credentials.') => {
    await record(uid, identifier, ip, ua, false, reason);
    return { ok: false, error: msg, user: null, needs_2fa: false };
  };
  if (await isLocked(identifier, ip)) {
    await record(null, identifier, ip, ua, false, 'throttled');
    return { ok: false, error: 'Too many failed attempts. Try again later.', user: null, needs_2fa: false, locked: true };
  }
  const u = await Db.one('SELECT * FROM users WHERE email = ? OR employee_id = ? LIMIT 1', [identifier, identifier]);
  let okPw = false;
  try { okPw = bcrypt.compareSync(String(password || ''), u ? u.password_hash : DUMMY); } catch (_) { okPw = false; }
  if (!u || !okPw) return fail('bad_credentials', u ? Number(u.id) : null);
  if (u.status !== 'active') return fail('account_' + u.status, Number(u.id), 'This account is not active. Contact your administrator.');
  return { ok: true, error: null, user: u, needs_2fa: !!u.two_factor_enabled };
}

async function verifyTwoFactor(user, code, req) {
  const ok = Totp.verify(String(user.two_factor_secret), String(code));
  if (!ok) await record(Number(user.id), user.email, req.ip, req.ua, false, 'bad_2fa');
  return ok;
}

/** Establish a fresh authenticated session (new sid + csrf token: prevents fixation). */
async function login(user, req) {
  const sid = randomHex(32);
  const flash = req.session && req.session.flash;
  req.session = { sid, uid: Number(user.id), csrf: randomHex(32) };
  if (flash) req.session.flash = flash;
  const max = Math.max(1, await Settings.int('security.max_sessions', 3));
  const active = await Db.all('SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at ASC', [user.id]);
  const excess = active.length - (max - 1);
  for (let i = 0; i < excess; i++) await Db.exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [active[i].id]);
  await Db.insert('user_sessions', { user_id: user.id, session_hash: sha256hex(sid), ip_address: req.ip, user_agent: req.ua, last_seen_at: nowStr() });
  await Db.exec('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [user.id]);
  await record(Number(user.id), user.email, req.ip, req.ua, true, 'ok');
  await Audit.log(Number(user.id), 'auth.login', 'user', user.id, '', req.ip);
  req.user = null;
}

async function logout(req) {
  if (req.user) await Audit.log(Number(req.user.id), 'auth.logout', 'user', req.user.id, '', req.ip);
  await destroy(req, req.session && req.session.sid ? sha256hex(req.session.sid) : null);
}

/** Reset links must not outlive the password they were meant to replace. */
const expireResets = (userId) => Db.exec('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL', [userId]);
const revokeAllSessions = (userId) => Db.exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [userId]);

/** @returns {string[]} policy errors (empty = ok and stored). */
async function setPassword(userId, plain, mustChange = false) {
  const errs = Validator.passwordErrors(plain, await Settings.int('security.password_min_len', 10));
  if (errs.length) return errs;
  await Db.update('users', { password_hash: hashPassword(plain), must_change_password: mustChange ? 1 : 0 }, 'id = ?', [userId]);
  await expireResets(userId);
  return [];
}

async function createResetToken(userId) {
  const token = randomHex(32);
  await Db.insert('password_resets', { user_id: userId, token_hash: sha256hex(token), expires_at: nowStr(3600) });
  return token;
}
async function consumeResetToken(token) {
  const r = await Db.one('SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()', [sha256hex(String(token))]);
  if (!r) return null;
  await Db.exec('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?', [r.id]);
  return Number(r.user_id);
}
const verifyPassword = (plain, hash) => { try { return bcrypt.compareSync(String(plain), String(hash)); } catch (_) { return false; } };

module.exports = { expireResets, hashPassword, verifyPassword, loadUser, attempt, verifyTwoFactor, login, logout, revokeAllSessions, isLocked, setPassword, createResetToken, consumeResetToken };

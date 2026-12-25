'use strict';
const Db = require('../core/db');
const Env = require('../core/env');
const Validator = require('../core/validator');
const { randomHex, sha256hex, nowSec } = require('../core/util');
const Auth = require('../services/auth');
const Audit = require('../services/audit');
const Notifier = require('../services/notifier');
const Settings = require('../services/settings');
const Totp = require('../services/totp');
const url = (p = '') => Env.basePath() + '/' + String(p).replace(/^\/+/, '');

/** Guests need a CSRF token in their signed-cookie session too (PHP created it at session start). */
function ensureCsrf(req) { if (!req.session.csrf) req.session.csrf = randomHex(32); }
const AUTH = 'layouts/auth';
const currentHash = (req) => sha256hex(String(req.session.sid || ''));
const uid = (req) => Number(req.user.id);

module.exports = {
  loginForm: async (req, res) => {
    ensureCsrf(req);
    return res.view('auth/login', { error: null, identifier: '' }, AUTH);
  },

  login: async (req, res) => {
    ensureCsrf(req);
    const ident = req.str('identifier');
    const r = await Auth.attempt(ident, String((req.body && req.body.password) || ''), req);
    if (!r.ok) return res.view('auth/login', { error: r.error, identifier: ident }, AUTH, 401);
    if (r.needs_2fa) {
      req.session.pending_2fa = Number(r.user.id);
      req.session.pending_2fa_at = nowSec();
      return res.go('/login/2fa');
    }
    await Auth.login(r.user, req);
    return res.go(Number(r.user.must_change_password) ? '/account/password' : '/');
  },

  twoFactorForm: async (req, res) => {
    if (!req.session.pending_2fa) return res.go('/login');
    ensureCsrf(req);
    return res.view('auth/two_factor', { error: null }, AUTH);
  },

  twoFactor: async (req, res) => {
    const id = req.session.pending_2fa || null;
    if (!id || nowSec() - (req.session.pending_2fa_at || 0) > 300) {
      delete req.session.pending_2fa; delete req.session.pending_2fa_at;
      return res.go('/login');
    }
    const user = await Db.one('SELECT * FROM users WHERE id = ? AND status = ?', [id, 'active']);
    if (user && await Auth.isLocked(user.email, req.ip)) {
      return res.view('auth/two_factor', { error: 'Too many failed attempts. Try again later.' }, AUTH, 429);
    }
    if (!user || !(await Auth.verifyTwoFactor(user, req.str('code'), req))) {
      return res.view('auth/two_factor', { error: 'Invalid code.' }, AUTH, 401);
    }
    await Auth.login(user, req);
    return res.go(Number(user.must_change_password) ? '/account/password' : '/');
  },

  logout: async (req, res) => {
    await Auth.logout(req);
    return res.go('/login');
  },

  forgotForm: async (req, res) => {
    ensureCsrf(req);
    return res.view('auth/forgot', { sent: false }, AUTH);
  },

  forgot: async (req, res) => {
    ensureCsrf(req);
    const u = await Db.one("SELECT id, email, name FROM users WHERE email = ? AND status = 'active'", [req.str('email')]);
    const recent = u ? Number(await Db.val('SELECT COUNT(*) FROM password_resets WHERE user_id = ? AND expires_at > (UTC_TIMESTAMP() + INTERVAL 45 MINUTE)', [u.id])) : 0;
    if (u && recent < 3) { // at most 3 mails per account in 15 minutes
      const token = await Auth.createResetToken(Number(u.id));
      const link = String(Env.get('APP_URL', '')).replace(/\/+$/, '') + url('/reset/' + token);
      await Notifier.mail(u.email, (await Settings.appName()) + ' password reset', `Hello ${u.name},\n\nUse this link within 1 hour to reset your password:\n${link}\n\nIf you did not ask for this, ignore this email.`);
      await Audit.log(Number(u.id), 'auth.reset_requested', 'user', u.id);
    }
    // Same response whether or not the account exists (no user enumeration).
    return res.view('auth/forgot', { sent: true }, AUTH);
  },

  resetForm: async (req, res) => {
    ensureCsrf(req);
    return res.view('auth/reset', { errors: [], token: req.params.token }, AUTH);
  },

  reset: async (req, res) => {
    ensureCsrf(req);
    const token = req.params.token;
    const pw = String((req.body && req.body.password) || '');
    if (pw !== String((req.body && req.body.confirm) || '')) {
      return res.view('auth/reset', { errors: ['Passwords do not match.'], token }, AUTH, 422);
    }
    const errs = Validator.passwordErrors(pw, await Settings.int('security.password_min_len', 10));
    if (errs.length) return res.view('auth/reset', { errors: errs, token }, AUTH, 422);
    const id = await Auth.consumeResetToken(token);
    if (!id) return res.view('auth/reset', { errors: ['This reset link is invalid or has expired.'], token }, AUTH, 400);
    await Auth.setPassword(id, pw);
    await Auth.revokeAllSessions(id);
    await Audit.log(id, 'auth.password_reset', 'user', id);
    res.flash('success', 'Password updated. Please sign in.');
    return res.go('/login');
  },

  // ---- account (own profile) ----
  account: async (req, res) => {
    const u = await Db.one('SELECT * FROM users WHERE id = ?', [uid(req)]);
    const sessions = await Db.all(`SELECT id, ip_address, user_agent, created_at, last_seen_at, session_hash FROM user_sessions
                                   WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC`, [u.id]);
    const history = await Db.all('SELECT ip_address, user_agent, success, reason, created_at FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 10', [u.id]);
    let setup = null;
    if (!Number(u.two_factor_enabled) && req.session.totp_setup) {
      setup = { secret: req.session.totp_setup, uri: Totp.uri(req.session.totp_setup, u.email, await Settings.appName()) };
    }
    return res.view('learner/account', { u, sessions, history, current: currentHash(req), setup });
  },

  passwordForm: async (req, res) => res.view('learner/password', { errors: [], forced: !!Number(req.user.must_change_password) }),

  password: async (req, res) => {
    const u = await Db.one('SELECT * FROM users WHERE id = ?', [uid(req)]);
    let errs = [];
    const cur = String((req.body && req.body.current) || '');
    if (!Auth.verifyPassword(cur, u.password_hash)) errs.push('Current password is incorrect.');
    const next = String((req.body && req.body.password) || '');
    if (next !== String((req.body && req.body.confirm) || '')) errs.push('New password and confirmation do not match.');
    if (next === cur) errs.push('New password must differ from the current one.');
    if (!errs.length) errs = Validator.passwordErrors(next, await Settings.int('security.password_min_len', 10));
    if (errs.length) return res.view('learner/password', { errors: errs, forced: !!Number(u.must_change_password) }, 'layouts/learner', 422);
    await Auth.setPassword(Number(u.id), next);
    // Keep this session, drop all others.
    await Db.exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND session_hash <> ? AND revoked_at IS NULL', [u.id, currentHash(req)]);
    await Audit.log(uid(req), 'auth.password_change', 'user', u.id);
    res.flash('success', 'Password changed.');
    return res.go('/account');
  },

  revokeSession: async (req, res) => {
    await Db.exec('UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ? AND session_hash <> ?', [req.int('id') || parseInt(req.params.id, 10) || 0, uid(req), currentHash(req)]);
    res.flash('success', 'Session signed out.');
    return res.go('/account');
  },

  twoFactorSetup: async (req, res) => {
    req.session.totp_setup = Totp.generateSecret();
    return res.go('/account#2fa');
  },

  twoFactorEnable: async (req, res) => {
    const secret = req.session.totp_setup || '';
    if (secret && Totp.verify(secret, req.str('code'))) {
      await Db.update('users', { two_factor_secret: secret, two_factor_enabled: 1 }, 'id = ?', [uid(req)]);
      delete req.session.totp_setup;
      await Audit.log(uid(req), 'auth.2fa_enabled', 'user', uid(req));
      res.flash('success', 'Two-factor authentication enabled.');
    } else {
      res.flash('error', 'That code was not valid. Try again.');
    }
    return res.go('/account#2fa');
  },

  twoFactorDisable: async (req, res) => {
    const u = await Db.one('SELECT password_hash FROM users WHERE id = ?', [uid(req)]);
    if (Auth.verifyPassword(String((req.body && req.body.password) || ''), u.password_hash)) {
      await Db.update('users', { two_factor_secret: null, two_factor_enabled: 0 }, 'id = ?', [uid(req)]);
      await Audit.log(uid(req), 'auth.2fa_disabled', 'user', uid(req));
      res.flash('success', 'Two-factor authentication disabled.');
    } else {
      res.flash('error', 'Password incorrect.');
    }
    return res.go('/account#2fa');
  },
};

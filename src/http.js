'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream');
const ejs = require('ejs');
const multer = require('multer');
const Env = require('./core/env');
const Db = require('./core/db');
const Logger = require('./core/logger');
const Settings = require('./services/settings');
const Auth = require('./services/auth');
const Permissions = require('./services/permissions');
const Notifier = require('./services/notifier');
const Audit = require('./services/audit');
const helpers = require('./helpers');

const VIEWS = path.join(Env.ROOT, 'views');

/** Request decoration: ip / ua / isHttps / isJson / str() / int() / input(). */
function decorate(req, res, next) {
  const trust = Env.bool('TRUST_PROXY');
  let ip = req.socket.remoteAddress || '0.0.0.0';
  if (trust && req.headers['cf-connecting-ip']) ip = String(req.headers['cf-connecting-ip']).trim();
  else if (trust && req.headers['x-forwarded-for']) ip = String(req.headers['x-forwarded-for']).split(',')[0].trim();
  Object.defineProperty(req, 'ip', { value: ip.replace(/^::ffff:/, ''), writable: true, configurable: true, enumerable: true }); // Express 4 defines ip as a getter
  req.ua = String(req.headers['user-agent'] || '').slice(0, 250);
  req.isHttps = !!req.socket.encrypted || (trust && req.headers['x-forwarded-proto'] === 'https');
  req.isJson = req.path.startsWith('/api/') || String(req.headers.accept || '').includes('application/json');
  req.input = (k, d = null) => (req.body && req.body[k] !== undefined ? req.body[k] : req.query[k] !== undefined ? req.query[k] : d);
  req.str = (k, d = '') => { const v = req.input(k, d); return typeof v === 'string' ? v.trim() : d; };
  req.int = (k, d = 0) => { const v = req.input(k); return v !== null && v !== '' && !Number.isNaN(Number(v)) ? Math.trunc(Number(v)) : d; };
  Audit.ctx.ip = req.ip;
  next();
}

/** Security headers (identical policy to the PHP app; no inline scripts, no external origins). */
function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'self' blob:; manifest-src 'self'",
  });
  if (req.isHttps) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/** Loads req.user, req.perms and app name (async, once per request). */
async function context(req, res, next) {
  try {
    req.user = await Auth.loadUser(req);
    req.perms = req.user ? await Permissions.forUser(Number(req.user.id)) : null;
    req.appName = await Settings.appName();
    // heads of department (and line managers) get the "My team" link
    req.leads = !!req.user && !!(await Db.val('SELECT 1 FROM departments WHERE head_user_id = ? UNION SELECT 1 FROM users WHERE manager_id = ? LIMIT 1', [req.user.id, req.user.id]));
    next();
  } catch (e) { next(e); }
}

function goto(res, p) { return res.redirect(/^https?:/.test(p) ? p : Env.basePath() + '/' + String(p).replace(/^\/+/, '')); }

/** Response helpers used by controllers. */
function responders(req, res, next) {
  // The upload progress script (X-Upload) needs the target as data, so the flash message survives until it navigates there.
  res.go = (p) => (req.headers['x-upload'] ? res.json({ redirect: /^https?:/.test(p) ? p : Env.basePath() + '/' + String(p).replace(/^\/+/, '') }) : goto(res, p));
  res.flash = (type, msg) => { (req.session.flash ||= []).push({ type, msg }); };
  res.ok = (data = null, meta = null) => { res.set('Cache-Control', 'no-store'); res.json(meta ? { ok: true, data, meta } : { ok: true, data }); };
  res.fail = (code, message, status = 400, details = null) => {
    if (req.isJson) {
      res.set('Cache-Control', 'no-store');
      return res.status(status).json({ ok: false, error: { code, message, ...(details ? { details } : {}) } });
    }
    return errorPage(req, res, status, message);
  };
  res.forbidden = (msg = 'You do not have access to this page.') => res.fail('forbidden', msg, 403);
  res.notFound = () => res.fail('not_found', 'Not found.', 404);

  /** Render view inside a layout. Views fill the layout through the `page` object (page.title, page.scripts, page.desc). */
  res.view = async (view, data = {}, layout = 'layouts/learner', status = 200) => {
    const flash = req.session.flash || []; delete req.session.flash;
    const head = {};
    const locals = {
      ...helpers.forRequest(req), me: req.user, leads: req.leads, query: req.query || {}, flash, unread: req.user ? await Notifier.unreadCount(Number(req.user.id)) : 0, head, ...data,
    };
    const body = await renderFile(view, locals);
    const html = layout ? await renderFile(layout, { ...locals, content: body }) : body;
    res.set('Cache-Control', 'no-store').status(status).type('html').send(html);
  };
  res.admin = (view, data = {}, status = 200) => res.view(view, data, 'layouts/admin', status);

  /** Stream a private file with Range support. */
  res.sendRange = (file, mime, extra = {}) => {
    const size = fs.statSync(file).size;
    let start = 0; let end = size - 1; let status = 200;
    const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', ...extra };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      if (m[1] === '' && m[2] !== '') start = Math.max(0, size - parseInt(m[2], 10));
      else { start = parseInt(m[1] || '0', 10); if (m[2] !== '') end = Math.min(parseInt(m[2], 10), size - 1); }
      if (start > end || start >= size) { res.set('Content-Range', `bytes */${size}`); return res.status(416).end(); }
      status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = String(end - start + 1);
    res.writeHead(status, headers);
    pipeline(fs.createReadStream(file, { start, end }), res, () => {}); // closes the file if the viewer leaves
  };
  next();
}

function renderFile(view, data) {
  if (!/^[a-z0-9_/-]+$/i.test(view)) throw new Error('Bad view name: ' + view);
  return ejs.renderFile(path.join(VIEWS, view + '.ejs'), data, { root: VIEWS, views: [VIEWS], cache: Env.get('APP_ENV') === 'production' });
}

async function errorPage(req, res, status, message) {
  const known = [403, 404, 419, 429, 503];
  const view = known.includes(status) ? `errors/${status}` : 'errors/500';
  try { await res.view(view, { message, debug: null }, 'layouts/auth', status); }
  catch (e) { Logger.error('error_page_failed', { err: e.message }); res.status(status).type('text').send(message || 'Error'); }
}

/** Route middleware by name: auth, guest, csrf, perm:x, anyperm:a,b, upload:field */
const UPLOAD_DIR = path.join(os.tmpdir(), 'ars-lms-uploads');
let _upload = null;
function uploader() {
  if (!_upload) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    _upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: Env.int('UPLOAD_MAX_MB', 600) * 1048576, files: 2 } });
  }
  return _upload;
}

function middleware(name) {
  const [n, arg] = [name.split(':')[0], name.split(':').slice(1).join(':')];
  switch (n) {
    case 'csrf': return (req, res, next) => {
      let given = (req.body && req.body._csrf) || req.headers['x-csrf-token'];
      if (!given && req.path.startsWith('/api/v1/playback/')) given = req.query._csrf; // sendBeacon cannot set headers
      const expected = req.session && req.session.csrf;
      const ok = typeof given === 'string' && expected && given.length === expected.length && require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(expected));
      return ok ? next() : res.fail('csrf', 'Your session expired or the request was not verified. Reload the page and try again.', 419);
    };
    case 'guest': return (req, res, next) => (req.user ? res.go('/') : next());
    case 'auth': return (req, res, next) => {
      if (!req.user) return req.isJson ? res.fail('unauthenticated', 'Please sign in.', 401) : res.go('/login');
      if (req.user.must_change_password && !['/account/password', '/logout'].includes(req.path)) {
        return req.isJson ? res.fail('password_change_required', 'Change your password first.', 403) : res.go('/account/password');
      }
      return next();
    };
    case 'perm': return (req, res, next) => (req.user && Permissions.has(req.perms, arg) ? next() : res.forbidden('You do not have permission to do this.'));
    case 'anyperm': return (req, res, next) => (req.user && arg.split(',').some((p) => Permissions.has(req.perms, p)) ? next() : res.forbidden('You do not have permission to do this.'));
    case 'upload': return (req, res, next) => uploader().single(arg)(req, res, (err) => {
      if (req.file) res.on('close', () => fs.unlink(req.file.path, () => {})); // stored files have already been moved
      if (!err) return next();
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than the server upload limit.' : 'Upload failed: ' + err.message;
      return res.fail('upload', msg, 413);
    });
    default: throw new Error('Unknown middleware ' + name);
  }
}

async function maintenance(req, res, next) {
  try {
    if (!(await Settings.bool('maintenance.enabled')) || ['/login', '/logout', '/manifest.webmanifest', '/offline'].includes(req.path)) return next();
    if (req.user && Permissions.has(req.perms, 'settings.manage')) return next();
    res.set('Retry-After', '600');
    return await res.view('errors/503', { message: await Settings.get('maintenance.message') }, 'layouts/auth', 503);
  } catch (e) { return next(e); }
}

module.exports = { decorate, securityHeaders, context, responders, maintenance, middleware, errorPage, renderFile, VIEWS };

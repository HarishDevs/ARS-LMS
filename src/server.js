'use strict';
const path = require('path');
const express = require('express');
const Env = require('./core/env');
Env.load();
const Logger = require('./core/logger');
const Session = require('./core/session');
const Http = require('./http');

const VERSION = require('../package.json').version;

/** Database setup progress. The server listens at once: a failed setup is reported, never a process exit. */
const db = { ready: true, error: null };

async function setupDatabase() {
  try {
    await require('./setup').run();
    db.ready = true; db.error = null;
  } catch (e) {
    db.error = (e && e.code) || 'SETUP_ERROR';
    Logger.error('database_setup_failed', { code: e && e.code, err: e && e.message, retry_in_seconds: 30 });
    setTimeout(setupDatabase, 30000).unref();
  }
}

/** Say in the log whether video storage is connected, so a wrong key shows up at once and not at the first upload. */
function checkCloud() {
  const Cloud = require('./services/cloud');
  const missing = Cloud.NAMES.filter((n) => !Env.get(n, ''));
  if (missing.length === Cloud.NAMES.length) return;
  if (missing.length) { Logger.error('cloud_storage_incomplete: add these secrets too', { missing }); return; }
  Cloud.has('connection-check').then(() => Logger.info('cloud_storage_ready'), (e) => Logger.error('cloud_storage_unreachable', { err: e.message }));
}

/** Build the Express app (exported for tests; start() listens). */
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (Env.bool('TRUST_PROXY')) app.set('trust proxy', true);

  const main = express.Router();
  // static assets first: no session / DB work for CSS, JS, images, the service worker
  const pub = path.join(Env.ROOT, 'public');
  main.use('/assets', express.static(path.join(pub, 'assets'), { dotfiles: 'ignore', index: false, maxAge: '7d' }));
  main.get('/sw.js', (req, res) => { res.set('Service-Worker-Allowed', Env.basePath() + '/' || '/'); res.set('Cache-Control', 'no-cache'); res.type('js').sendFile(path.join(pub, 'sw.js')); });

  main.use(Http.decorate);
  main.use(Http.securityHeaders);
  // Missing secrets: answer 503 with a plain page instead of crashing on the first request. Names go to the log only.
  const missing = require('./core/config').problems();
  if (missing.length) {
    Logger.error('setup_incomplete: add these settings (GoDaddy: Settings > Secrets), then publish again', { missing });
    main.use((req, res) => res.status(503).type('text').send('Setup incomplete. See the runtime logs.'));
  }
  // health + cron hooks (no session, no DB-heavy work). /internal/cron lets cPanel cron (curl) run background jobs
  // on hosts that put idle Node apps to sleep. Requires CRON_KEY; compared in constant time.
  main.get('/healthz', async (req, res) => {
    if (!db.ready) return res.status(503).type('text').send(`database not ready (${db.error || 'starting'}) v${VERSION}`);
    try { await require('./core/db').val('SELECT 1'); res.type('text').send(`ok v${VERSION}`); } catch (e) { Logger.error('db_unavailable', { code: e && e.code, err: e && e.message }); res.status(503).type('text').send(`db unavailable (${(e && e.code) || 'ERROR'}) v${VERSION}`); }
  });
  main.get('/internal/cron', async (req, res) => {
    const key = Env.get('CRON_KEY', '');
    const given = String(req.query.key || '');
    const ok = key.length >= 16 && given.length === key.length && require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(key));
    if (!ok) return res.status(404).type('text').send('Not found');
    const lines = await require('./worker').tick();
    return res.type('text').send(lines.join('\n') || 'ok');
  });

  // until the tables exist, answer 503 instead of erroring on the first query
  main.use((req, res, next) => (db.ready ? next() : res.status(503).set('Retry-After', '15').type('text').send('Starting up. Please try again in a moment.')));

  // rawBody: qs turns `q[5][]=x` into a compacted array (id lost) for small numeric keys; controllers needing id-keyed maps re-parse it.
  main.use(express.urlencoded({ extended: true, limit: '2mb', verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); } }));
  main.use(express.json({ limit: '1mb' }));
  main.use(Session.middleware);
  main.use(Http.responders);
  main.use(Http.context);
  main.use(Http.maintenance);
  main.use(require('./routes').build());

  // 404 / 500
  main.use((req, res) => res.fail('not_found', 'Not found', 404));
  // eslint-disable-next-line no-unused-vars
  main.use((err, req, res, next) => {
    const status = Number(err && (err.status || err.statusCode));
    if (status >= 400 && status < 500 && !res.headersSent) return res.status(status).type('text').send('Bad request'); // the caller's mistake, not ours
    // two people (or two clicks) saved the same unique thing at the same moment: the first one won
    if (err && err.code === 'ER_DUP_ENTRY' && !res.headersSent) return res.status(409).type('text').send('Already saved by another request. Go back and refresh the page.');
    Logger.error('unhandled', { path: req.path, err: err && err.message, stack: err && err.stack && err.stack.split('\n')[1] });
    if (res.headersSent) return res.end();
    if (!res.fail) return res.status(500).type('text').send('Server error');
    return res.fail('server_error', 'Something went wrong.', 500);
  });

  app.use(Env.basePath() || '/', main);
  return app;
}

function start() {
  const configured = !require('./core/config').problems().length;
  db.ready = !configured; // unconfigured apps are answered by the "Setup incomplete" page instead
  const app = createApp();
  const port = Env.int('PORT', 3000);
  const server = app.listen(port, Env.get('HOST', '0.0.0.0'), () => Logger.info('listening', { port, version: VERSION }));
  server.requestTimeout = 60 * 60 * 1000; // Node's 5-minute default cuts off large video uploads on slow connections
  if (configured) setupDatabase(); // creates/updates tables; requests get 503 until it succeeds
  checkCloud();
  if (Env.bool('INLINE_WORKER') && configured) require('./worker').startLoop(); // background tasks inside the web process (no cron needed)
  return server;
}

module.exports = { createApp, start };

'use strict';
const path = require('path');
const express = require('express');
const Env = require('./core/env');
Env.load();
const Logger = require('./core/logger');
const Session = require('./core/session');
const Http = require('./http');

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
    try { await require('./core/db').val('SELECT 1'); res.type('text').send('ok'); } catch (e) { Logger.error('db_unavailable', { code: e && e.code, err: e && e.message }); res.status(503).type('text').send('db unavailable'); }
  });
  main.get('/internal/cron', async (req, res) => {
    const key = Env.get('CRON_KEY', '');
    const given = String(req.query.key || '');
    const ok = key.length >= 16 && given.length === key.length && require('crypto').timingSafeEqual(Buffer.from(given), Buffer.from(key));
    if (!ok) return res.status(404).type('text').send('Not found');
    const lines = await require('./worker').tick();
    return res.type('text').send(lines.join('\n') || 'ok');
  });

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
    Logger.error('unhandled', { path: req.path, err: err && err.message, stack: err && err.stack && err.stack.split('\n')[1] });
    if (res.headersSent) return res.end();
    if (!res.fail) return res.status(500).type('text').send('Server error');
    return res.fail('server_error', 'Something went wrong.', 500);
  });

  app.use(Env.basePath() || '/', main);
  return app;
}

async function start() {
  const configured = !require('./core/config').problems().length;
  // Create/update the tables before serving. A failed setup stops the start, so a half-applied schema is never served.
  if (configured) {
    try { await require('./setup').run(); }
    catch (e) { Logger.error('database_setup_failed', { code: e && e.code, err: e && e.message }); process.exit(1); }
  }
  const app = createApp();
  const port = Env.int('PORT', 3000);
  const server = app.listen(port, Env.get('HOST', '0.0.0.0'), () => Logger.info('listening', { port }));
  if (Env.bool('INLINE_WORKER') && configured) require('./worker').startLoop(); // background tasks inside the web process (no cron needed)
  return server;
}

module.exports = { createApp, start };

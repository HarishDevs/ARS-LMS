'use strict';
const Db = require('../core/db');
const Env = require('../core/env');
const Logger = require('../core/logger');
const Settings = require('./settings');

/** GoDaddy Node.js Hosting blocks outbound SMTP; its containers expose this loopback-only email gateway instead. */
const GATEWAY = 'http://127.0.0.1:2525/api/email/send';

/** `from` is left out on purpose: the gateway picks the app's verified sender and rejects any other. */
async function sendViaGateway({ to, subject, text, replyTo }) {
  const res = await fetch(GATEWAY, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: [to], subject, text, ...(replyTo ? { replyTo } : {}) }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.success) throw new Error('email gateway: ' + (body.error || 'HTTP ' + res.status));
}

let transport = null;
function getTransport() {
  if (transport) return transport;
  const nodemailer = require('nodemailer');
  transport = nodemailer.createTransport({
    host: Env.get('SMTP_HOST'),
    port: Env.int('SMTP_PORT', 587),
    secure: Env.bool('SMTP_SECURE', false), // true for port 465
    auth: Env.get('SMTP_USER') ? { user: Env.get('SMTP_USER'), pass: Env.get('SMTP_PASS', '') } : undefined,
  });
  return transport;
}

/** In-app notification (de-duplicated by dedupe_key). Email goes out later via the worker. */
async function send(userId, type, title, body = '', url = null, dedupeKey = null) {
  try {
    await Db.q('INSERT IGNORE INTO notifications (user_id, type, title, body, url, dedupe_key) VALUES (?,?,?,?,?,?)',
      [userId, type, String(title).slice(0, 255), String(body).slice(0, 1000), url, dedupeKey]);
  } catch (e) { Logger.error('notify_failed', { err: e.message }); }
}
async function unreadCount(userId) { return Number(await Db.val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId])) || 0; }
const recent = (userId, limit = 20) => Db.all(
  'SELECT id, type, title, body, url, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ' + (parseInt(limit, 10) || 20), [userId]);
async function markRead(userId, id = null) {
  if (id) await Db.exec('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ?', [id, userId]);
  else await Db.exec('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL', [userId]);
}

/** Plain-text mail. Returns true when sent (or intentionally skipped by MAIL_DISABLED). */
async function mail(to, subject, text) {
  const clean = (s) => String(s).replace(/[\r\n]+/g, ' ').trim(); // header-injection guard
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(to))) return false;
  if (Env.bool('MAIL_DISABLED', true)) { Logger.info('mail_skipped', { to, subject }); return true; }
  const fromEmail = clean(await Settings.get('mail.from_email', 'no-reply@example.com'));
  const fromName = clean(await Settings.get('mail.from_name', await Settings.appName()));
  try {
    // SMTP_HOST set = your own mail server (cPanel, VPS, local). Not set = GoDaddy's gateway.
    if (Env.get('SMTP_HOST')) await getTransport().sendMail({ from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`, to, subject: clean(subject), text });
    else await sendViaGateway({ to, subject: clean(subject), text, replyTo: /@example\.com$/i.test(fromEmail) ? '' : fromEmail });
    return true;
  } catch (e) { Logger.error('mail_failed', { to, err: e.message }); return false; }
}

async function flushEmails(limit = 50) {
  const rows = await Db.all(
    `SELECT n.id, n.title, n.body, n.url, u.email, u.name, n.created_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY) AS stale FROM notifications n JOIN users u ON u.id = n.user_id
     WHERE n.emailed_at IS NULL AND u.status = ? ORDER BY n.id ASC LIMIT ${parseInt(limit, 10) || 50}`, ['active']);
  let sent = 0;
  const appName = await Settings.appName();
  for (const r of rows) {
    const link = r.url ? String(Env.get('APP_URL', '')).replace(/\/+$/, '') + Env.basePath() + r.url : '';
    const text = `Hello ${r.name},\n\n${r.body}\n${link ? `\nOpen: ${link}\n` : ''}\n— ${appName}`;
    const ok = await mail(r.email, r.title, text);
    if (ok) sent++;
    else if (!Number(r.stale)) continue; // try again on a later pass, for up to a day
    await Db.exec('UPDATE notifications SET emailed_at = UTC_TIMESTAMP() WHERE id = ?', [r.id]);
  }
  return sent;
}

module.exports = { send, unreadCount, recent, markRead, mail, flushEmails };

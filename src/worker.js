'use strict';
const Db = require('./core/db');
const Logger = require('./core/logger');
const Media = require('./services/media');
const Notifier = require('./services/notifier');
const Settings = require('./services/settings');
const Assignments = require('./services/assignments');
const AccessPolicy = require('./services/accesspolicy');
const Audit = require('./services/audit');
const { todayStr } = require('./core/util');

let running = false;

/** One worker pass: video processing, email queue, deadline reminders, housekeeping. Returns log lines. */
async function tick() {
  if (running) return ['worker busy'];
  running = true;
  const log = [];
  try {
    for (let i = 0; i < 3; i++) { const r = await Media.processNext(); if (!r) break; log.push(`media ${r.id}: ${r.status}`); }
    const sent = await Notifier.flushEmails(50);
    if (sent) log.push(`emails sent: ${sent}`);
    const days = await Settings.int('notify.due_soon_days', 3);
    const rows = await Db.all(
      `SELECT a.course_id, a.due_at, c.title, a.target_type, a.target_id FROM course_assignments a JOIN courses c ON c.id = a.course_id
       WHERE a.effect = 'allow' AND a.revoked_at IS NULL AND a.due_at IS NOT NULL AND c.status = 'published' AND a.due_at <= DATE_ADD(UTC_DATE(), INTERVAL ? DAY)`, [days]);
    for (const a of rows) {
      for (const uid of await Assignments.targetUserIds(a.target_type, a.target_id ? Number(a.target_id) : null)) {
        if (await Db.val("SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'completed'", [uid, a.course_id])) continue;
        const over = a.due_at < todayStr();
        const key = `${over ? 'ov:' : 'ds:'}${a.course_id}:${uid}:${a.due_at}`;
        if (await Db.val('SELECT id FROM notifications WHERE user_id = ? AND dedupe_key = ?', [uid, key])) continue;
        // never chase people who are blocked, not yet started or no longer assigned
        const user = await Db.one("SELECT * FROM users WHERE id = ? AND status = 'active'", [uid]);
        if (!user || !(await AccessPolicy.checkCourse(user, Number(a.course_id), null, null, false)).entitled) continue;
        await Notifier.send(uid, over ? 'overdue' : 'due_soon', (over ? 'Overdue: ' : 'Due soon: ') + a.title, 'Due ' + a.due_at, '/course/' + a.course_id, key);
      }
    }
    // the day before (and on the day of) each training session
    const soon = await Db.all(`SELECT s.id, s.session_date, s.start_time, t.id AS tid, t.title, COALESCE(s.venue, t.venue) AS venue, p.user_id
      FROM training_sessions s JOIN trainings t ON t.id = s.training_id AND t.cancelled_at IS NULL JOIN training_participants p ON p.training_id = t.id
      WHERE s.session_date BETWEEN ? AND ? LIMIT 5000`, [todayStr(), todayStr(86400)]);
    for (const s of soon) {
      await Notifier.send(Number(s.user_id), 'training', 'Training reminder: ' + s.title, `${s.session_date} at ${String(s.start_time).slice(0, 5)} ${s.venue || ''}`.trim(), '/training/' + s.tid, `trr:${s.id}:${s.user_id}`);
    }
    await Db.exec('DELETE FROM video_sessions WHERE last_heartbeat_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    await Db.exec('DELETE FROM password_resets WHERE expires_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    if (Math.floor(Math.random() * 60) === 0) await Audit.purge(await Settings.int('audit.retention_days', 365));
  } catch (e) { Logger.error('worker_failed', { err: e.message }); log.push('worker error: ' + e.message); }
  finally { running = false; }
  return log;
}

function startLoop(everyMs = 30000) {
  const t = setInterval(() => tick().catch(() => {}), everyMs);
  t.unref();
  return t;
}

module.exports = { tick, startLoop };

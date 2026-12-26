'use strict';
const fs = require('fs');
const Db = require('../core/db');
const { sha256hex } = require('../core/util');
const AccessPolicy = require('../services/accesspolicy');
const Media = require('../services/media');
const Notifier = require('../services/notifier');
const Playback = require('../services/playback');
const Progress = require('../services/progress');

const uid = (req) => Number(req.user.id);
const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

// Fixed-window in-memory limiter (PHP used a file-based one): 300 requests / 60 s per user.
const hits = new Map();
function limited(req, res) {
  const now = Math.floor(Date.now() / 1000);
  const key = 'api:' + uid(req);
  let d = hits.get(key);
  if (!d || d.reset <= now) { d = { count: 0, reset: now + 60 }; hits.set(key, d); }
  d.count++;
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  if (d.count <= 300) return false;
  res.set('Retry-After', '60');
  res.fail('rate_limited', 'Too many requests. Slow down.', 429);
  return true;
}
const toInt = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };

module.exports = {
  me: async (req, res) => {
    const u = req.user;
    return res.ok({
      id: Number(u.id), name: u.name, email: u.email, employee_id: u.employee_id,
      unread_notifications: await Notifier.unreadCount(Number(u.id)), csrf: req.session.csrf || null,
    });
  },

  courses: async (req, res) => {
    if (limited(req, res)) return;
    const ent = await AccessPolicy.entitledCourses(req.user);
    const ids = Object.keys(ent).map(Number);
    if (!ids.length) return res.ok([], { page: 1, per_page: 20, total: 0 });
    const q = '%' + req.str('q').replace(/[%_]/g, (m) => '\\' + m) + '%';
    const per = Math.max(1, Math.min(50, req.int('per_page', 20)));
    const page = Math.max(1, req.int('page', 1));
    const where = `c.id IN (${Db.in(ids)}) AND (c.title LIKE ? OR c.code LIKE ?)`;
    const params = [...ids, q, q];
    const total = Number(await Db.val(`SELECT COUNT(*) FROM courses c WHERE ${where}`, params));
    const rows = await Db.all(`SELECT c.id, c.code, c.title, c.difficulty, c.duration_minutes, COALESCE(e.progress_pct,0) AS progress_pct, COALESCE(e.status,'not_started') AS status
                               FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
                               WHERE ${where} ORDER BY c.title LIMIT ${per} OFFSET ${(page - 1) * per}`, [uid(req), ...params]);
    for (const r of rows) {
      const a = ent[Number(r.id)];
      r.mandatory = a.mandatory; r.due_at = a.due_at; r.locked = !a.allowed;
    }
    return res.ok(rows, { page, per_page: per, total });
  },

  playback: async (req, res) => {
    if (limited(req, res)) return;
    const r = await Playback.authorize(req.user, toInt(req.params.id), req, !!body(req).takeover);
    if (!r.ok) return res.fail(r.code, r.message, r.status);
    delete r.data._long_token;
    return res.ok(r.data);
  },

  heartbeat: async (req, res) => {
    if (limited(req, res)) return;
    const b = body(req);
    const sid = String(req.params.sid);
    const event = ['heartbeat', 'play', 'pause', 'seek', 'ended', 'rate'].includes(b.event === undefined ? 'heartbeat' : b.event) ? (b.event === undefined ? 'heartbeat' : b.event) : 'heartbeat';
    const pos = Math.max(0, toInt(b.position));
    // access can be removed while a video is open: stop counting as soon as it is
    const watching = await Db.one('SELECT l.course_id, l.id FROM video_sessions vs JOIN lessons l ON l.id = vs.lesson_id WHERE vs.session_uid = ? AND vs.user_id = ?', [sid, uid(req)]);
    if (watching && !(await AccessPolicy.checkCourse(req.user, Number(watching.course_id), req.ip, Number(watching.id), false)).allowed) {
      await Playback.end(sid, uid(req));
      return res.fail('forbidden', 'You no longer have access to this lesson.', 403);
    }
    const alive = await Playback.beat(sid, uid(req), event, pos);
    if (!alive) return res.fail('session_ended', 'Playback session has ended.', 409);
    const lesson = await Db.one('SELECT l.* FROM video_sessions vs JOIN lessons l ON l.id = vs.lesson_id WHERE vs.session_uid = ? AND vs.user_id = ?', [sid, uid(req)]);
    const out = { alive: true };
    if (lesson) {
      // Count watch time only while actually playing (client sends delta); server caps it.
      Object.assign(out, await Progress.heartbeat(uid(req), lesson, pos, Math.min(toInt(b.delta), alive.maxDelta), event === 'ended'));
    }
    return res.ok(out);
  },

  endPlayback: async (req, res) => {
    await Playback.end(String(req.params.sid), uid(req));
    return res.ok({ ended: true });
  },

  caption: async (req, res) => {
    const r = await Db.one("SELECT r.*, l.course_id, l.status AS lesson_status FROM lesson_resources r JOIN lessons l ON l.id = r.lesson_id WHERE r.id = ? AND r.lesson_id = ? AND r.kind = 'caption'",
      [toInt(req.params.rid), toInt(req.params.id)]);
    const acc = r ? await AccessPolicy.checkCourse(req.user, Number(r.course_id), req.ip, null, false) : null;
    if (!r || !acc.allowed || (r.lesson_status !== 'published' && acc.reason !== 'staff_preview')) return res.fail('forbidden', 'Not available.', 403);
    const file = await Media.fetchFile(r.storage_path);
    if (!file) return res.fail('not_found', 'Not found.', 404);
    let text = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.srt')) text = 'WEBVTT\n\n' + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'); // browsers need WebVTT
    return res.status(200).set({ 'Content-Type': 'text/vtt; charset=utf-8', 'Cache-Control': 'private, no-store' }).send(text);
  },

  notifications: async (req, res) => res.ok({ unread: await Notifier.unreadCount(uid(req)), items: await Notifier.recent(uid(req), 15) }),

  notificationsRead: async (req, res) => {
    await Notifier.markRead(uid(req), toInt(body(req).id) || null);
    return res.ok({ unread: await Notifier.unreadCount(uid(req)) });
  },

  pushSubscribe: async (req, res) => {
    const b = body(req);
    const ep = String(b.endpoint || '');
    if (!ep.startsWith('https://')) return res.fail('validation', 'Invalid subscription.', 422);
    const keys = b.keys && typeof b.keys === 'object' ? b.keys : {};
    await Db.q(`INSERT INTO push_subscriptions (user_id, endpoint_hash, endpoint, p256dh, auth_key) VALUES (?,?,?,?,?)
                ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`, [uid(req), sha256hex(ep), ep, keys.p256dh ?? null, keys.auth ?? null]);
    return res.ok({ subscribed: true });
  },
};

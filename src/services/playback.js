'use strict';
const crypto = require('crypto');
const Db = require('../core/db');
const Env = require('../core/env');
const Settings = require('./settings');
const AccessPolicy = require('./accesspolicy');
const Media = require('./media');
const Cloud = require('./cloud');
const Logger = require('../core/logger');
const VideoTokens = require('./videotokens');
const { nowStr, nowSec, utcSec, randomHex } = require('../core/util');

/**
 * Playback authorization and protected delivery (DECISIONS D-10).
 * authorize(): AccessPolicy + lesson/media state + concurrency -> video_session + signed token.
 * Every playlist / key / segment / file request re-verifies the token AND that the video session is alive
 * (heartbeat < 90 s): a leaked URL dies shortly after playback stops.
 */
const LIVE_SECONDS = 90;

function secret() {
  const k = Env.get('APP_KEY', '');
  if (k.length < 32) throw new Error('APP_KEY must be set (>= 32 chars).');
  return crypto.createHash('sha256').update('playback|' + k).digest('hex');
}
const fail = (status, code, message) => ({ ok: false, status, code, message });

async function authorize(user, lessonId, req, takeover = false) {
  const lesson = await Db.one(
    `SELECT l.*, m.status AS media_status, m.hls_path, m.storage_path, m.duration_seconds AS media_duration
     FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.id = ?`, [lessonId]);
  if (!lesson) return fail(404, 'not_found', 'Lesson not found.');
  const access = await AccessPolicy.checkCourse(user, Number(lesson.course_id), req.ip, lessonId);
  if (!access.allowed) return fail(403, access.reason, 'You do not have access to this lesson.');
  const staff = access.reason === 'staff_preview';
  if (lesson.status !== 'published' && !staff) return fail(403, 'lesson_unavailable', 'This lesson is not published.');
  if (!lesson.media_asset_id) return fail(404, 'no_video', 'This lesson has no video yet.');
  // A converted copy (HLS) needs no original; everything else is played from the uploaded file.
  // conversion output lives only on this server's disk: without it, play the original
  if (lesson.hls_path && !Media.resolve(lesson.hls_path + '/index.m3u8')) lesson.hls_path = null;
  const hasOriginal = !!Media.resolve(lesson.storage_path) || (Cloud.enabled() && await Cloud.has(lesson.storage_path).catch((e) => { Logger.error('cloud_unavailable', { err: e.message }); return false; }));
  if (!(lesson.media_status === 'ready' && lesson.hls_path) && !hasOriginal) {
    return fail(409, 'media_missing', 'The video file is no longer on the server. Ask your administrator to upload it again.');
  }
  // A failed conversion still leaves an MP4/WebM original that browsers can play.
  const playable = ['ready', 'uploaded', 'queued', 'processing'].includes(lesson.media_status) || /\.(mp4|webm)$/i.test(lesson.storage_path);
  if (!playable) return fail(409, 'media_failed', 'Video processing failed. Upload the video as MP4.');

  const max = Math.max(1, await Settings.int('video.max_concurrent', 1));
  const uid = randomHex(16);
  // lock the person so simultaneous requests cannot all pass the limit
  const refused = await Db.transaction(async () => {
    await Db.one('SELECT id FROM users WHERE id = ? FOR UPDATE', [user.id]);
  const active = await Db.all('SELECT id FROM video_sessions WHERE user_id = ? AND ended_at IS NULL AND last_heartbeat_at > (UTC_TIMESTAMP() - INTERVAL ? SECOND)', [user.id, LIVE_SECONDS]);
  if (active.length >= max) {
    if (!takeover) return fail(409, 'playing_elsewhere', 'This account is already playing a video on another device or tab.');
    await Db.exec('UPDATE video_sessions SET ended_at = UTC_TIMESTAMP() WHERE user_id = ? AND ended_at IS NULL', [user.id]);
  }
  await Db.insert('video_sessions', { session_uid: uid, user_id: user.id, lesson_id: lessonId, ip_address: req.ip, user_agent: req.ua, last_heartbeat_at: nowStr() });
    return null;
  });
  if (refused) return refused;
  const hls = lesson.media_status === 'ready' && !!lesson.hls_path;
  const ttl = Math.max(60, await Settings.int('video.token_ttl_sec', 300));
  const dur = Math.max(Number(lesson.duration_seconds) || 0, Number(lesson.media_duration) || 0);
  const claims = { u: Number(user.id), l: lessonId, s: uid, m: Number(lesson.media_asset_id), k: hls ? 'hls' : 'file' };
  // First hop uses the short TTL; segments/key/file use a session-bound token valid for the video length.
  const entry = VideoTokens.issue(claims, secret(), ttl);
  const long = VideoTokens.issue(claims, secret(), Math.max(ttl, dur + 900));
  const progress = await Db.one('SELECT position_seconds, completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [user.id, lessonId]);
  const captions = await Db.all("SELECT id, language, title FROM lesson_resources WHERE lesson_id = ? AND kind = 'caption'", [lessonId]);
  const base = Env.basePath();
  return {
    ok: true, status: 200,
    data: {
      session_id: uid, mode: hls ? 'hls' : 'file',
      src: base + '/stream/' + (hls ? entry + '/index.m3u8' : long + '/file'),
      expires_in: ttl, heartbeat_every: 15,
      resume_at: progress && !Number(progress.completed) ? Number(progress.position_seconds) : 0,
      duration: dur,
      watermark: (await Settings.bool('video.watermark')) ? `${user.name} · ${user.employee_id} · ${user.email}` : null,
      captions: captions.map((c) => ({ label: c.title, lang: c.language || 'en', src: `${base}/api/v1/lessons/${lessonId}/captions/${c.id}` })),
      _long_token: long,
    },
  };
}

/** Verify stream token + live video session + current access. Returns claims (+ vs_id) or null. */
async function verifyStream(token, ip = null) {
  const c = VideoTokens.verify(token, secret());
  if (!c) return null;
  const row = await Db.one(
    `SELECT vs.id, vs.last_heartbeat_at, vs.ended_at, u.status FROM video_sessions vs JOIN users u ON u.id = vs.user_id
     WHERE vs.session_uid = ? AND vs.user_id = ? AND vs.lesson_id = ?`, [c.s || '', c.u || 0, c.l || 0]);
  if (!row || row.ended_at !== null || row.status !== 'active') return null;
  if (nowSec() - utcSec(row.last_heartbeat_at) > LIVE_SECONDS) return null;
  const user = await Db.one('SELECT * FROM users WHERE id = ?', [c.u]);
  const lesson = await Db.one('SELECT course_id FROM lessons WHERE id = ?', [c.l]);
  if (!user || !lesson || !(await AccessPolicy.checkCourse(user, Number(lesson.course_id), ip, Number(c.l), false)).allowed) return null;
  return { ...c, vs_id: Number(row.id) };
}

async function longToken(claims) {
  const dur = Number(await Db.val('SELECT GREATEST(duration_seconds, 0) FROM lessons WHERE id = ?', [claims.l])) || 0;
  const { exp, ...rest } = claims;
  return VideoTokens.issue(rest, secret(), Math.max(300, dur + 900));
}

async function beat(sessionUid, userId, event, position) {
  const vs = await Db.one('SELECT id, lesson_id, ended_at, last_heartbeat_at FROM video_sessions WHERE session_uid = ? AND user_id = ?', [sessionUid, userId]);
  if (!vs || vs.ended_at !== null) return false;
  const maxDelta = Math.max(0, nowSec() - utcSec(vs.last_heartbeat_at)) * 2 + 2;
  await Db.exec('UPDATE video_sessions SET last_heartbeat_at = UTC_TIMESTAMP()' + (event === 'ended' ? ', ended_at = UTC_TIMESTAMP()' : '') + ' WHERE id = ?', [vs.id]);
  if (['play', 'pause', 'seek', 'ended', 'rate'].includes(event)) {
    await Db.insert('video_view_events', { video_session_id: vs.id, user_id: userId, lesson_id: vs.lesson_id, event, position_seconds: Math.max(0, position) });
  }
  return { maxDelta };
}
const end = (sessionUid, userId) => Db.exec('UPDATE video_sessions SET ended_at = UTC_TIMESTAMP() WHERE session_uid = ? AND user_id = ? AND ended_at IS NULL', [sessionUid, userId]);

module.exports = { LIVE_SECONDS, authorize, verifyStream, longToken, beat, end };

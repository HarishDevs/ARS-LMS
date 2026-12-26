'use strict';
const Db = require('../core/db');
const Scoring = require('./scoring');
const Notifier = require('./notifier');
const Certificates = require('./certificates');

async function heartbeat(userId, lesson, position, watchedDelta, ended) {
  watchedDelta = Math.max(0, Math.min(60, watchedDelta)); // cap per beat: blocks inflated watch time
  const dur = Number(lesson.duration_seconds) || 0;
  position = Math.max(0, dur ? Math.min(position, dur) : position);
  await Db.q(`INSERT INTO lesson_progress (user_id, lesson_id, course_id, position_seconds, watched_seconds) VALUES (?,?,?,?,?)
              ON DUPLICATE KEY UPDATE position_seconds = VALUES(position_seconds), watched_seconds = watched_seconds + VALUES(watched_seconds)`,
  [userId, lesson.id, lesson.course_id, position, watchedDelta]);
  const p = await Db.one('SELECT watched_seconds, completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [userId, lesson.id]);
  let justCompleted = false;
  if (!Number(p.completed) && Scoring.lessonComplete(Number(p.watched_seconds), dur, ended)) {
    await Db.exec('UPDATE lesson_progress SET completed = 1, completed_at = UTC_TIMESTAMP() WHERE user_id = ? AND lesson_id = ?', [userId, lesson.id]);
    justCompleted = true;
  }
  const course = await recalc(userId, Number(lesson.course_id));
  return { lesson_completed: justCompleted || !!Number(p.completed), course };
}

/** Recompute enrollment; complete + issue certificate when criteria are met. */
async function recalc(userId, courseId) {
  const total = Number(await Db.val("SELECT COUNT(*) FROM lessons WHERE course_id = ? AND status = 'published'", [courseId]));
  const done = Number(await Db.val("SELECT COUNT(*) FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id WHERE lp.user_id = ? AND lp.course_id = ? AND lp.completed = 1 AND l.status = 'published'", [userId, courseId]));
  const pct = Scoring.courseProgress(total, done);
  const pending = Number(await Db.val(`SELECT COUNT(*) FROM assessments a WHERE a.course_id = ? AND a.status = 'published' AND a.required_for_completion = 1
    AND NOT EXISTS (SELECT 1 FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ? AND t.passed = 1)`, [courseId, userId]));
  const complete = total > 0 && done >= total && pending === 0;
  const course = await Db.one('SELECT id, title, current_version FROM courses WHERE id = ?', [courseId]);
  const existing = await Db.one('SELECT status FROM enrollments WHERE user_id = ? AND course_id = ?', [userId, courseId]);
  await Db.q(`INSERT INTO enrollments (user_id, course_id, status, progress_pct, first_accessed_at, last_accessed_at) VALUES (?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())
              ON DUPLICATE KEY UPDATE progress_pct = VALUES(progress_pct), last_accessed_at = UTC_TIMESTAMP()`, [userId, courseId, 'in_progress', pct]);
  if (complete && ((existing && existing.status) || '') !== 'completed') {
    // status and certificate change together: a failure leaves the course to be completed again
    await Db.transaction(async () => {
    const first = await Db.exec("UPDATE enrollments SET status = 'completed', completed_at = UTC_TIMESTAMP(), completed_version = ? WHERE user_id = ? AND course_id = ? AND status <> 'completed'", [course.current_version, userId, courseId]);
    if (!first) return;
    await Notifier.send(userId, 'course_completed', 'Course completed', `You completed "${course.title}".`, '/certificates', `done:${courseId}`);
    await Certificates.issue(userId, courseId);
    });
  }
  return { progress_pct: pct, completed: complete, status: complete ? 'completed' : 'in_progress' };
}

/** Seconds a lesson without an uploaded video must have been open before "Mark as completed" counts. */
function minimumOpen(lesson) {
  const dur = Number(lesson.duration_seconds) || 0;
  if (dur) return Math.ceil(dur * 0.9);
  return lesson.video_url ? 30 : 10;
}
/** This is time on the page, not watched video: a linked or text lesson cannot be measured any better. */
async function opened(userId, lesson) {
  await Db.q(`INSERT INTO lesson_progress (user_id, lesson_id, course_id, position_seconds, watched_seconds, opened_at) VALUES (?,?,?,0,0,UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE opened_at = COALESCE(opened_at, UTC_TIMESTAMP())`, [userId, lesson.id, lesson.course_id]);
}
async function markComplete(userId, lesson) {
  const p = await Db.one('SELECT completed, TIMESTAMPDIFF(SECOND, opened_at, UTC_TIMESTAMP()) AS open_for FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [userId, lesson.id]);
  if (!p || p.open_for === null) return { ok: false, wait: minimumOpen(lesson) };
  if (!Number(p.completed)) {
    const wait = minimumOpen(lesson) - Number(p.open_for);
    if (wait > 0) return { ok: false, wait };
    await Db.exec('UPDATE lesson_progress SET completed = 1, completed_at = UTC_TIMESTAMP() WHERE user_id = ? AND lesson_id = ?', [userId, lesson.id]);
  }
  await recalc(userId, Number(lesson.course_id));
  return { ok: true };
}

const continueWatching = (userId, limit = 4) => Db.all(
  `SELECT l.id AS lesson_id, l.title AS lesson_title, c.id AS course_id, c.title AS course_title, lp.position_seconds, l.duration_seconds, lp.updated_at
   FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN courses c ON c.id = l.course_id
   WHERE lp.user_id = ? AND lp.completed = 0 AND lp.position_seconds > 0 AND c.status = 'published'
   ORDER BY lp.updated_at DESC LIMIT ${parseInt(limit, 10) || 4}`, [userId]);

module.exports = { heartbeat, recalc, continueWatching, opened, markComplete, minimumOpen };

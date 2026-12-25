'use strict';
const Db = require('../core/db');
const Permissions = require('./permissions');
const { todayStr } = require('../core/util');

/**
 * Course access policy engine (DECISIONS D-07). Precedence:
 * account inactive -> deny; manage_all staff -> allow (preview); course unpublished/expired -> deny;
 * inactive assignments ignored; explicit user deny -> deny; user allow -> allow; org deny -> deny; org allow -> allow;
 * default deny; entitled but prerequisites incomplete -> not allowed (entitled=true so the course page shows "locked").
 */
function targets(a, user) {
  const id = parseInt(a.target_id || 0, 10);
  switch (a.target_type) {
    case 'user': return id === Number(user.id);
    case 'department': return id !== 0 && id === Number(user.department_id || 0);
    case 'designation': return id !== 0 && id === Number(user.designation_id || 0);
    case 'role': return (user.role_ids || []).map(Number).includes(id);
    case 'group': return (user.group_ids || []).map(Number).includes(id);
    case 'all': return true;
    default: return false;
  }
}

/** Pure function (no I/O). `now` is a "YYYY-MM-DD" string (UTC today). */
function evaluate(user, course, assignments, prerequisiteIds, completedCourseIds, today = todayStr()) {
  const deny = (reason, entitled = false) => ({ allowed: false, entitled, reason, mandatory: false, due_at: null, missing_prerequisites: [] });
  if ((user.status || '') !== 'active') return deny('account_inactive');
  if (user.manage_all) return { allowed: true, entitled: true, reason: 'staff_preview', mandatory: false, due_at: null, missing_prerequisites: [] };
  if ((course.status || '') !== 'published') return deny('course_unavailable');
  if (course.expires_at && course.expires_at < today) return deny('course_expired');

  const active = [];
  let inactiveReason = null;
  for (const a of assignments) {
    if (!targets(a, user)) continue;
    if (a.revoked_at) { inactiveReason = inactiveReason || 'assignment_revoked'; continue; }
    if (a.starts_at && a.starts_at > today) { inactiveReason = inactiveReason || 'assignment_not_started'; continue; }
    if (a.expires_at && a.expires_at < today) { inactiveReason = 'assignment_expired'; continue; }
    active.push(a);
  }
  const userDeny = []; const userAllow = []; const orgDeny = []; const orgAllow = [];
  for (const a of active) {
    const isUser = a.target_type === 'user';
    if (a.effect === 'deny') (isUser ? userDeny : orgDeny).push(a); else (isUser ? userAllow : orgAllow).push(a);
  }
  if (userDeny.length) return deny('explicit_user_deny');
  let winners = userAllow; let reason = 'explicit_user_allow';
  if (!winners.length) {
    if (orgDeny.length) return deny('organizational_deny');
    winners = orgAllow; reason = 'organizational_allow';
  }
  if (!winners.length) return deny(inactiveReason || 'not_assigned');

  let mandatory = false; let due = null;
  for (const w of winners) {
    mandatory = mandatory || !!w.is_mandatory;
    if (w.due_at && (due === null || w.due_at < due)) due = w.due_at;
  }
  const missing = prerequisiteIds.filter((x) => !completedCourseIds.includes(x));
  if (missing.length) return { allowed: false, entitled: true, reason: 'prerequisite_unmet', mandatory, due_at: due, missing_prerequisites: missing };
  return { allowed: true, entitled: true, reason, mandatory, due_at: due, missing_prerequisites: [] };
}

async function userContext(u) {
  const roles = (await Db.all('SELECT role_id FROM user_roles WHERE user_id = ?', [u.id])).map((r) => Number(r.role_id));
  const groups = (await Db.all('SELECT group_id FROM user_group_members WHERE user_id = ?', [u.id])).map((r) => Number(r.group_id));
  return {
    id: Number(u.id), status: u.status, department_id: u.department_id, designation_id: u.designation_id,
    role_ids: roles, group_ids: groups, manage_all: await Permissions.can(Number(u.id), 'courses.manage_all'),
  };
}

async function log(userId, courseId, lessonId, allowed, reason, ip) {
  await Db.insert('course_access_logs', { user_id: userId, course_id: courseId, lesson_id: lessonId, allowed: allowed ? 1 : 0, reason, ip_address: ip });
}

/** Server-side authorization for one course for one user. Logs denials. */
async function checkCourse(user, courseId, ip = null, lessonId = null, doLog = true) {
  const course = await Db.one('SELECT id, status, expires_at, owner_id, trainer_id FROM courses WHERE id = ?', [courseId]);
  if (!course) return { allowed: false, entitled: false, reason: 'not_found', mandatory: false, due_at: null, missing_prerequisites: [] };
  const assignments = await Db.all('SELECT target_type, target_id, effect, is_mandatory, starts_at, due_at, expires_at, revoked_at FROM course_assignments WHERE course_id = ?', [courseId]);
  const pre = (await Db.all('SELECT prerequisite_course_id AS id FROM course_prerequisites WHERE course_id = ?', [courseId])).map((r) => Number(r.id));
  const done = pre.length ? (await Db.all(
    `SELECT course_id AS id FROM enrollments WHERE user_id = ? AND status = ? AND course_id IN (${Db.in(pre)})`, [user.id, 'completed', ...pre])).map((r) => Number(r.id)) : [];
  const ctx = await userContext(user);
  // whoever owns or teaches the course may preview it, including before it is published
  if ([course.owner_id, course.trainer_id].map(Number).includes(Number(user.id)) && await Permissions.can(Number(user.id), 'courses.edit')) ctx.manage_all = true;
  const res = evaluate(ctx, course, assignments, pre, done);
  if (doLog && !res.allowed) await log(Number(user.id), courseId, lessonId, false, res.reason, ip);
  return res;
}

/** Map courseId -> evaluation for every published course the user is entitled to. */
async function entitledCourses(user) {
  const ctx = await userContext(user);
  const courses = await Db.all("SELECT id, status, expires_at FROM courses WHERE status = 'published'");
  const byCourse = {};
  for (const a of await Db.all('SELECT course_id, target_type, target_id, effect, is_mandatory, starts_at, due_at, expires_at, revoked_at FROM course_assignments')) (byCourse[a.course_id] ||= []).push(a);
  const preBy = {};
  for (const p of await Db.all('SELECT course_id, prerequisite_course_id FROM course_prerequisites')) (preBy[p.course_id] ||= []).push(Number(p.prerequisite_course_id));
  const done = (await Db.all("SELECT course_id FROM enrollments WHERE user_id = ? AND status = 'completed'", [user.id])).map((r) => Number(r.course_id));
  const out = {};
  for (const c of courses) {
    const r = evaluate(ctx, c, byCourse[c.id] || [], preBy[c.id] || [], done);
    if (r.entitled) out[Number(c.id)] = r;
  }
  return out;
}

module.exports = { evaluate, userContext, checkCourse, log, entitledCourses };

'use strict';
const Db = require('../core/db');
const Audit = require('./audit');
const Notifier = require('./notifier');
const { todayStr } = require('../core/util');

const TYPES = ['user', 'department', 'designation', 'role', 'group', 'all'];

async function targetUserIds(type, targetId) {
  const sql = {
    user: 'SELECT id FROM users WHERE id = ?',
    department: 'SELECT id FROM users WHERE department_id = ?',
    designation: 'SELECT id FROM users WHERE designation_id = ?',
    role: 'SELECT user_id AS id FROM user_roles WHERE role_id = ?',
    group: 'SELECT user_id AS id FROM user_group_members WHERE group_id = ?',
  }[type];
  const rows = type === 'all' ? await Db.all("SELECT id FROM users WHERE status = 'active'") : sql ? await Db.all(sql, [targetId]) : [];
  return rows.map((r) => Number(r.id));
}

async function notifyTargets(courseId, type, targetId, due) {
  const c = await Db.one('SELECT title, status FROM courses WHERE id = ?', [courseId]);
  if (!c || c.status !== 'published') return;
  for (const uid of await targetUserIds(type, targetId)) {
    await Notifier.send(uid, 'course_assigned', 'New course assigned', `"${c.title}" was assigned to you${due ? ` (due ${due}).` : '.'}`, `/course/${courseId}`, `assign:${courseId}`);
  }
}

async function create(orgId, courseId, type, targetId, effect, mandatory, starts, due, expires, by, note = '') {
  if (!TYPES.includes(type) || !['allow', 'deny'].includes(effect)) throw new Error('bad assignment');
  const target = type === 'all' ? null : targetId;
  const { id, existed } = await Db.transaction(async () => {
    await Db.one('SELECT id FROM courses WHERE id = ? FOR UPDATE', [courseId]);
    // an identical live assignment is not stored twice: revoking one copy would leave the access in place
    const same = await Db.val(`SELECT id FROM course_assignments WHERE course_id = ? AND target_type = ? AND target_id <=> ? AND effect = ? AND revoked_at IS NULL
      AND is_mandatory = ? AND starts_at <=> ? AND due_at <=> ? AND expires_at <=> ?`, [courseId, type, target, effect, mandatory ? 1 : 0, starts || null, due || null, expires || null]);
    if (same) return { id: Number(same), existed: true };
    return { id: await Db.insert('course_assignments', {
      organization_id: orgId, course_id: courseId, target_type: type, target_id: target, effect,
      is_mandatory: mandatory ? 1 : 0, starts_at: starts || null, due_at: due || null, expires_at: expires || null, assigned_by: by, note: note || null,
    }), existed: false };
  });
  if (existed) return id;
  await Audit.log(by, 'assignment.create', 'course', courseId, { type, targetId, effect, mandatory });
  if (effect === 'allow') await notifyTargets(courseId, type, targetId, due);
  return id;
}

async function revoke(id, by) {
  await Db.exec('UPDATE course_assignments SET revoked_at = UTC_TIMESTAMP(), revoked_by = ? WHERE id = ? AND revoked_at IS NULL', [by, id]);
  await Audit.log(by, 'assignment.revoke', 'assignment', id);
}

/** Automatic assignment rules materialise as per-user allow assignments for new / changed users. */
async function applyRulesToUser(userId) {
  const u = await Db.one('SELECT id, organization_id, department_id, designation_id FROM users WHERE id = ?', [userId]);
  if (!u) return 0;
  const roleIds = (await Db.all('SELECT role_id FROM user_roles WHERE user_id = ?', [userId])).map((r) => Number(r.role_id));
  let n = 0;
  for (const r of await Db.all('SELECT * FROM assignment_rules WHERE organization_id = ? AND is_active = 1', [u.organization_id])) {
    if ((r.department_id && Number(r.department_id) !== Number(u.department_id))
      || (r.designation_id && Number(r.designation_id) !== Number(u.designation_id))
      || (r.role_id && !roleIds.includes(Number(r.role_id)))) continue;
    const exists = await Db.val("SELECT id FROM course_assignments WHERE course_id = ? AND target_type = 'user' AND target_id = ? AND effect = 'allow' AND note = 'auto-rule'", [r.course_id, userId]);
    if (exists) continue;
    const due = r.due_days ? todayStr(86400 * Number(r.due_days)) : null;
    await Db.insert('course_assignments', {
      organization_id: u.organization_id, course_id: r.course_id, target_type: 'user', target_id: userId, effect: 'allow',
      is_mandatory: Number(r.is_mandatory) ? 1 : 0, due_at: due, note: 'auto-rule',
    });
    n++;
  }
  return n;
}

module.exports = { notifyTargets, TYPES, create, revoke, targetUserIds, applyRulesToUser };

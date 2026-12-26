'use strict';
/** People, organisation, roles, categories, settings, audit, announcements, reports, media. (Port of Admin/AdminController.php) */
const fs = require('fs');
const crypto = require('crypto');
const Db = require('../../core/db');
const Validator = require('../../core/validator');
const Assignments = require('../../services/assignments');
const Audit = require('../../services/audit');
const Auth = require('../../services/auth');
const CsvImport = require('../../services/csvimport');
const Notifier = require('../../services/notifier');
const Permissions = require('../../services/permissions');
const Reports = require('../../services/reports');
const Metrics = require('../../services/metrics');
const Settings = require('../../services/settings');

const uid = (req) => Number(req.user.id);
const orgId = (req) => Number(req.user.organization_id || 1);
const can = (req, p) => Permissions.has(req.perms, p);
const audit = (req, action, type, id, details) => Audit.log(uid(req), action, type, id, details);
const substr = (s, n) => [...String(s)].slice(0, n).join('');
const likeEsc = (s) => '%' + String(s).replace(/[%_]/g, (c) => '\\' + c) + '%';
const toArr = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : typeof v === 'object' ? Object.values(v) : [v]);
const toInts = (v) => toArr(v).map((x) => parseInt(x, 10) || 0);
const isDbError = (e) => e && typeof e.code === 'string' && e.code.startsWith('ER_');

async function paginate(req, countSql, sql, params, per = 20) {
  const total = Number(await Db.val(countSql, params)) || 0;
  const pages = Math.max(1, Math.ceil(total / per));
  const page = Math.max(1, Math.min(pages, req.int('page', 1)));
  const rows = await Db.all(sql + ' LIMIT ' + per + ' OFFSET ' + ((page - 1) * per), params);
  return { rows, page, pages, total };
}

/** Department Administrators (no users.manage_all) are confined to their own department. */
function scopeSql(req, alias = 'u') {
  if (can(req, 'users.manage_all')) return ['', []];
  const dept = Number(req.user.department_id || 0);
  return [` AND ${alias}.department_id = ?`, [dept || -1]];
}
async function userInScope(req, id) {
  const [sc, sp] = scopeSql(req);
  return Db.one(`SELECT u.* FROM users u WHERE u.id = ?${sc}`, [id, ...sp]);
}

const PROTECTED = 'You cannot change an account that has more access than yours.';

async function userFormData(u) {
  return {
    depts: await Db.all('SELECT id, name FROM departments ORDER BY name'),
    desigs: await Db.all('SELECT id, name FROM designations ORDER BY name'),
    roles: await Db.all('SELECT id, name, is_super FROM roles ORDER BY name'),
    managers: await Db.all("SELECT id, name, employee_id FROM users WHERE status = 'active' ORDER BY name"),
    userRoles: u ? (await Db.all('SELECT role_id FROM user_roles WHERE user_id = ?', [u.id])).map((r) => Number(r.role_id)) : [],
  };
}

/** May the acting user grant this role? Blocks privilege escalation. */
async function canGrantRole(req, roleId) {
  const r = await Db.one('SELECT is_super FROM roles WHERE id = ?', [roleId]);
  if (!r) return false;
  const mine = await Permissions.forUser(uid(req));
  if (mine.super) return true;
  if (r.is_super) return false;
  const keys = (await Db.all('SELECT p.perm_key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [roleId])).map((x) => x.perm_key);
  return keys.every((k) => mine.keys[k]);
}

const SETTING_GROUPS = {
  Branding: { 'app.name': 'Application name', 'app.tagline': 'Tagline', 'app.support_email': 'Support email' },
  Security: { 'security.session_timeout_min': 'Idle session timeout (minutes)', 'security.max_sessions': 'Max concurrent logins per user', 'security.password_min_len': 'Minimum password length', 'security.login_max_fails': 'Failed logins before lock', 'security.login_lock_min': 'Lock window (minutes)' },
  'Video & uploads': { 'video.max_concurrent': 'Max concurrent playbacks per user', 'video.token_ttl_sec': 'Playback token lifetime (seconds)', 'video.watermark': 'Dynamic watermark (1 = on)', 'video.provider': 'Streaming provider (local)', 'upload.max_video_mb': 'Max video size (MB)', 'upload.max_resource_mb': 'Max document size (MB)' },
  'Email & reminders': { 'mail.from_email': 'From email', 'mail.from_name': 'From name', 'notify.due_soon_days': 'Due-soon reminder (days before)' },
  Operations: { 'audit.retention_days': 'Audit retention (days)', 'backup.enabled': 'Backups enabled (1 = on)', 'maintenance.enabled': 'Maintenance mode (1 = on)', 'maintenance.message': 'Maintenance message' },
};

const REPORTS = { employees: 'Employee progress', departments: 'Department completion', courses: 'Course enrollment', lessons: 'Lesson watch time', pending: 'Mandatory pending / overdue', assessments: 'Assessment scores', trainers: 'Trainer performance', learning: 'All learning by employee', requests: 'Course requests', training: 'HR training', attendance: 'Attendance' };
async function reportRows(name, dept = null) {
  switch (name) {
    case 'employees': return Reports.employeeProgress(dept);
    case 'departments': return Reports.departmentCompletion(dept);
    case 'courses': return Reports.courseEnrollment();
    case 'lessons': return Reports.lessonWatch();
    case 'pending': return Reports.pendingMandatory(dept);
    case 'assessments': return Reports.assessmentScores();
    case 'trainers': return Reports.trainerPerformance();
    case 'learning': case 'requests': case 'training': case 'attendance': return Metrics.report(name, dept);
    default: return null;
  }
}

const A = {};

// ------------------------------------------------------------------ dashboard
A.dashboard = async (req, res) => {
  const own = Permissions.scopedDept(req.perms, req.user);
  const s = await Reports.summary(own);
  const top = await Db.all(`SELECT c.title, COUNT(e.id) AS enrolled, SUM(e.status='completed') AS done FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id
                        WHERE c.status = 'published' GROUP BY c.id ORDER BY enrolled DESC LIMIT 6`);
  const dept = await Reports.departmentCompletion(own);
  const recent = !can(req, 'audit.view') ? [] : await Db.all('SELECT a.action, a.entity_type, a.entity_id, a.created_at, u.name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 8');
  const pending = (await Reports.pendingMandatory(own)).filter((r) => r.status === 'overdue').slice(0, 6);
  const media = await Db.all('SELECT status, COUNT(*) c FROM media_assets GROUP BY status');
  return res.admin('admin/dashboard', { title: 'Dashboard', s, top, dept, recent, pending, media });
};

// ------------------------------------------------------------------ users
A.users = async (req, res) => {
  const [sc, sp] = scopeSql(req);
  const q = likeEsc(req.str('q'));
  let where = `WHERE (u.name LIKE ? OR u.email LIKE ? OR u.employee_id LIKE ?)${sc}`;
  const params = [q, q, q, ...sp];
  const d = req.int('department');
  if (d) { where += ' AND u.department_id = ?'; params.push(d); }
  if (['active', 'inactive', 'locked'].includes(req.str('status'))) { where += ' AND u.status = ?'; params.push(req.str('status')); }
  const p = await paginate(req, `SELECT COUNT(*) FROM users u ${where}`,
    `SELECT u.id, u.employee_id, u.name, u.email, u.status, u.last_login_at, d.name AS department, g.name AS designation,
            (SELECT GROUP_CONCAT(r.name SEPARATOR ', ') FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
     FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id ${where} ORDER BY u.name`, params);
  const depts = await Db.all('SELECT id, name FROM departments ORDER BY name');
  return res.admin('admin/users', { title: 'Users', ...p, depts, q: req.str('q'), dept: d, status: req.str('status') });
};

A.userForm = async (req, res) => {
  const id = parseInt(req.params.id || 0, 10) || 0;
  const u = id ? await userInScope(req, id) : null;
  if (id && !u) return res.notFound();
  return res.admin('admin/user_form', { title: u ? 'Edit user' : 'New user', u: u || {}, errors: {}, ...(await userFormData(u)) });
};

A.userSave = async (req, res) => {
  const id = parseInt(req.params.id || 0, 10) || 0;
  const existing = id ? await userInScope(req, id) : null;
  if (id && !existing) return res.notFound();
  if (id && await Permissions.outranks(uid(req), id)) return res.forbidden(PROTECTED);
  const body = req.body || {};
  const [c, err] = Validator.check(body, {
    employee_id: 'required|max:50', name: 'required|max:150', email: 'required|email|max:190', mobile: 'max:30',
    department_id: 'int', designation_id: 'int', manager_id: 'int',
  });
  let pw = typeof body.password === 'string' ? body.password : '';
  let generated;
  if (!id && pw === '') { pw = CsvImport.randomPassword(); generated = pw; }
  if (pw !== '') {
    const pe = Validator.passwordErrors(pw, await Settings.int('security.password_min_len', 10));
    if (pe.length) err.password = pe.join(' ');
  }
  if (!can(req, 'users.manage_all')) c.department_id = req.user.department_id; // dept admins cannot move users out of scope
  if (!Object.keys(err).length && await Db.val('SELECT id FROM users WHERE email = ? AND id <> ?', [c.email, id])) err.email = 'Email already in use.';
  if (!Object.keys(err).length && await Db.val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ? AND id <> ?', [orgId(req), c.employee_id, id])) err.employee_id = 'Employee ID already in use.';
  for (const [field, table] of [['department_id', 'departments'], ['designation_id', 'designations'], ['manager_id', 'users']]) {
    if (c[field] && !(await Db.val(`SELECT id FROM ${table} WHERE id = ? AND organization_id = ?`, [c[field], orgId(req)]))) err[field] = 'That choice no longer exists.';
  }
  const roleIds = toInts(body.roles);
  for (const rid of roleIds) { if (!(await canGrantRole(req, rid))) err.roles = 'You cannot grant a role with more privileges than your own.'; }
  const boss = Number(await Db.val("SELECT id FROM roles WHERE slug = 'super_admin'"));
  if (id && !roleIds.includes(boss) && await Db.val('SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ?', [id, boss]) && await canGrantRole(req, boss)
    && !(await Db.val("SELECT 1 FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE ur.role_id = ? AND u.status = 'active' AND u.id <> ? LIMIT 1", [boss, id]))) {
    err.roles = 'This is the only Super Admin: give the role to someone else first.';
  }
  if (Object.keys(err).length) {
    return res.admin('admin/user_form', { title: id ? 'Edit user' : 'New user', u: { ...(existing || {}), ...body }, errors: err, ...(await userFormData(existing)) }, 422);
  }
  const data = {
    employee_id: c.employee_id, name: c.name, email: c.email, mobile: c.mobile || null,
    department_id: c.department_id || null, designation_id: c.designation_id || null,
    manager_id: (c.manager_id && c.manager_id !== id) ? c.manager_id : null,
  };
  let userId;
  await Db.transaction(async () => {
    if (id) {
      await Db.update('users', data, 'id = ?', [id]);
      if (pw !== '') await Db.update('users', { password_hash: Auth.hashPassword(pw), must_change_password: 1 }, 'id = ?', [id]);
      if (pw !== '') await Auth.expireResets(id);
      userId = id;
    } else {
      userId = await Db.insert('users', { ...data, organization_id: orgId(req), password_hash: Auth.hashPassword(pw), must_change_password: 1 });
    }
    // Only touch roles the actor is allowed to grant; keep any others as they were.
    const keep = [];
    if (existing) {
      for (const r of await Db.all('SELECT role_id FROM user_roles WHERE user_id = ?', [userId])) {
        if (!(await canGrantRole(req, Number(r.role_id)))) keep.push(Number(r.role_id));
      }
    }
    await Db.exec('DELETE FROM user_roles WHERE user_id = ?', [userId]);
    const base = roleIds.length ? roleIds : [Number(await Db.val("SELECT id FROM roles WHERE slug = 'learner'"))];
    const final = [...new Set([...base, ...keep])];
    for (const rid of final) await Db.insert('user_roles', { user_id: userId, role_id: rid });
  });
  Permissions.flush();
  await Assignments.applyRulesToUser(Number(userId));
  await audit(req, id ? 'user.update' : 'user.create', 'user', userId, { email: data.email });
  if (generated !== undefined) res.flash('success', `User created. One-time temporary password: ${generated} (they must change it at first sign-in).`);
  else res.flash('success', 'User saved.');
  return res.go('/admin/users');
};

A.userStatus = async (req, res) => {
  const u = await userInScope(req, parseInt(req.params.id, 10) || 0);
  const to = req.str('status');
  if (!u || !['active', 'inactive', 'locked'].includes(to) || Number(u.id) === uid(req)) {
    res.flash('error', 'Cannot change that account.');
    return res.go('/admin/users');
  }
  if (await Permissions.outranks(uid(req), u.id)) return res.forbidden(PROTECTED);
  await Db.update('users', { status: to }, 'id = ?', [u.id]);
  if (to !== 'active') await Auth.revokeAllSessions(Number(u.id));
  await audit(req, 'user.status', 'user', u.id, { to });
  res.flash('success', `Account set to ${to}.`);
  return res.go('/admin/users');
};

A.userResetPassword = async (req, res) => {
  const u = await userInScope(req, parseInt(req.params.id, 10) || 0);
  if (!u) return res.notFound();
  if (await Permissions.outranks(uid(req), u.id)) return res.forbidden(PROTECTED);
  const pw = CsvImport.randomPassword();
  await Db.update('users', { password_hash: Auth.hashPassword(pw), must_change_password: 1 }, 'id = ?', [u.id]);
  await Auth.revokeAllSessions(Number(u.id));
  await Auth.expireResets(Number(u.id));
  await audit(req, 'user.password_reset', 'user', u.id);
  res.flash('success', `Temporary password for ${u.name}: ${pw} (shown once; they must change it at next sign-in).`);
  return res.go('/admin/users');
};

A.userActivity = async (req, res) => {
  const u = await userInScope(req, parseInt(req.params.id, 10) || 0);
  if (!u) return res.notFound();
  return res.admin('admin/user_activity', {
    title: 'Activity · ' + u.name, u,
    logins: await Db.all('SELECT * FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 30', [u.id]),
    sessions: await Db.all('SELECT * FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC', [u.id]),
    actions: await Db.all('SELECT * FROM audit_logs WHERE user_id = ? OR (entity_type = ? AND entity_id = ?) ORDER BY id DESC LIMIT 30', [u.id, 'user', String(u.id)]),
    courses: await Db.all('SELECT c.title, e.status, e.progress_pct, e.completed_at FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = ? ORDER BY e.last_accessed_at DESC', [u.id]),
  });
};

A.userRevokeSessions = async (req, res) => {
  const u = await userInScope(req, parseInt(req.params.id, 10) || 0);
  if (u && await Permissions.outranks(uid(req), u.id)) return res.forbidden(PROTECTED);
  if (u) { await Auth.revokeAllSessions(Number(u.id)); await audit(req, 'user.sessions_revoked', 'user', u.id); res.flash('success', 'All sessions signed out.'); }
  return res.go('/admin/users');
};

const importPage = (res, result, errors, status = 200) => res.admin('admin/import', { title: 'Import users', result, errors }, status);

A.importForm = async (req, res) => importPage(res, null, []);

A.import = async (req, res) => {
  const f = req.file;
  const cleanup = () => { if (f && f.path) fs.unlink(f.path, () => {}); };
  if (!f || f.size > 2 * 1048576 || !/\.csv$/i.test(f.originalname || '')) {
    cleanup();
    return importPage(res, null, ['Upload a .csv file up to 2 MB.'], 422);
  }
  let text;
  try { text = fs.readFileSync(f.path, 'utf8'); } finally { cleanup(); }
  const parsed = CsvImport.parse(text);
  if (parsed.errors.length) return importPage(res, null, parsed.errors, 422);
  if (!can(req, 'users.manage_all')) {
    const dn = await Db.val('SELECT name FROM departments WHERE id = ?', [req.user.department_id]);
    for (const r of parsed.rows) {
      if ((r.department || '') !== dn) return importPage(res, null, [`Rows must belong to your department (${dn}).`], 422);
    }
  }
  const ownDept = Permissions.scopedDept(req.perms, req.user);
  for (const r of parsed.rows) {
    const clash = await Db.one('SELECT employee_id FROM users WHERE email = ? AND employee_id <> ?', [r.email, r.employee_id]);
    if (clash) return importPage(res, null, [`${r.employee_id}: email already belongs to ${clash.employee_id}.`], 422);
  }
  for (const r of parsed.rows) { // an import updates existing accounts: same protection as editing them one by one
    const old = await Db.one('SELECT id, department_id FROM users WHERE organization_id = ? AND employee_id = ?', [orgId(req), r.employee_id]);
    if (!old) continue;
    if (await Permissions.outranks(uid(req), old.id)) return importPage(res, null, [`${r.employee_id}: ${PROTECTED}`], 422);
    if (ownDept && Number(old.department_id) !== ownDept) return importPage(res, null, [`${r.employee_id} belongs to another department.`], 422);
  }
  for (const r of parsed.rows) { // refuse to grant roles the actor may not grant
    if (r.role) {
      const rid = Number(await Db.val('SELECT id FROM roles WHERE slug = ?', [r.role])) || 0;
      if (rid && !(await canGrantRole(req, rid))) return importPage(res, null, [`Role '${r.role}' cannot be granted by you.`], 422);
    }
  }
  const result = await CsvImport.commit(parsed.rows, orgId(req), uid(req));
  return importPage(res, result, []);
};

A.importTemplate = async (req, res) => res.status(200)
  .set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ars-lms-user-import-template.csv"' })
  .send('employee_id,name,email,mobile,department,designation,manager_employee_id,role,password\nE1001,Asha Verma,asha@example.com,9999999999,Operations,Engineer,,learner,\n');

// ------------------------------------------------------------------ organisation
A.org = async (req, res) => {
  const tab = ['departments', 'designations', 'groups'].includes(req.str('tab')) ? req.str('tab') : 'departments';
  let rows;
  if (tab === 'departments') rows = await Db.all('SELECT d.id, d.name, d.code, d.head_user_id, p.name AS parent, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id) AS members FROM departments d LEFT JOIN departments p ON p.id = d.parent_id ORDER BY d.name');
  else if (tab === 'designations') rows = await Db.all('SELECT g.id, g.name, g.level_no, (SELECT COUNT(*) FROM users u WHERE u.designation_id = g.id) AS members FROM designations g ORDER BY g.level_no, g.name');
  else rows = await Db.all('SELECT g.id, g.name, g.description, (SELECT COUNT(*) FROM user_group_members m WHERE m.group_id = g.id) AS members FROM user_groups g ORDER BY g.name');
  return res.admin('admin/org', { title: 'Departments & Groups', tab, rows, people: tab === 'departments' ? await Db.all("SELECT id, name, employee_id FROM users WHERE status = 'active' AND organization_id = ? ORDER BY name", [orgId(req)]) : [], depts: await Db.all('SELECT id, name FROM departments ORDER BY name') });
};

A.orgSave = async (req, res) => {
  const tab = req.params.type;
  const name = substr(req.str('name'), 150);
  if (name === '' || !['departments', 'designations', 'groups'].includes(tab)) { res.flash('error', 'Name is required.'); return res.go('/admin/org'); }
  const org = orgId(req);
  try {
    let id;
    if (tab === 'departments') id = await Db.insert('departments', { organization_id: org, name, code: substr(req.str('code'), 30) || null, parent_id: req.int('parent_id') || null });
    else if (tab === 'designations') id = await Db.insert('designations', { organization_id: org, name, level_no: req.int('level_no') });
    else id = await Db.insert('user_groups', { organization_id: org, name, description: substr(req.str('description'), 255) || null });
    await audit(req, `org.${tab}.create`, tab, id, name);
    res.flash('success', 'Saved.');
  } catch (e) {
    if (!isDbError(e)) throw e;
    res.flash('error', 'That name already exists.');
  }
  return res.go(`/admin/org?tab=${tab}`);
};

A.orgDelete = async (req, res) => {
  const tab = req.params.type;
  const table = { departments: 'departments', designations: 'designations', groups: 'user_groups' }[tab];
  const id = parseInt(req.params.id, 10) || 0;
  const target = { departments: 'department', designations: 'designation', groups: 'group' }[tab];
  // removing a target would silently lift blocks and orphan rules
  if (table && (await Db.val('SELECT id FROM course_assignments WHERE target_type = ? AND target_id = ? AND revoked_at IS NULL LIMIT 1', [target, id])
    || (tab !== 'groups' && await Db.val(`SELECT id FROM assignment_rules WHERE ${target}_id = ? LIMIT 1`, [id])))) {
    res.flash('error', 'Courses are still assigned or blocked through this. Revoke those first.');
    return res.go(`/admin/org?tab=${tab}`);
  }
  if (table) {
    await Db.exec(`DELETE FROM ${table} WHERE id = ?`, [id]);
    await audit(req, `org.${tab}.delete`, tab, id);
    res.flash('success', 'Deleted.');
  }
  return res.go(`/admin/org?tab=${tab}`);
};

A.departmentHead = async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const head = req.int('head_user_id') || null;
  if (head && !(await Db.val("SELECT id FROM users WHERE id = ? AND organization_id = ? AND status = 'active'", [head, orgId(req)]))) {
    res.flash('error', 'That person is not an active employee.');
  } else if (await Db.exec('UPDATE departments SET head_user_id = ? WHERE id = ? AND organization_id = ?', [head, id, orgId(req)])) {
    await audit(req, 'org.department_head', 'departments', id, { head });
    res.flash('success', head ? 'HOD saved. Pending course requests now go to them.' : 'HOD removed.');
  }
  return res.go('/admin/org?tab=departments');
};

A.group = async (req, res) => {
  const g = await Db.one('SELECT * FROM user_groups WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  if (!g) return res.notFound();
  const members = await Db.all('SELECT u.id, u.name, u.employee_id FROM user_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.name', [g.id]);
  return res.admin('admin/group', { title: 'Group · ' + g.name, g, members });
};

A.groupMembers = async (req, res) => {
  const gid = parseInt(req.params.id, 10) || 0;
  if (req.str('remove')) await Db.exec('DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?', [gid, req.int('remove')]);
  let added = 0;
  for (const emp of req.str('employee_ids').split(/[\s,;]+/).filter(Boolean)) {
    const u = await Db.val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [orgId(req), emp]);
    if (u) added += await Db.exec('INSERT IGNORE INTO user_group_members (group_id, user_id) VALUES (?,?)', [gid, u]);
  }
  await audit(req, 'group.members', 'group', gid, { added });
  res.flash('success', added ? `${added} member(s) added.` : 'Updated.');
  return res.go(`/admin/groups/${gid}`);
};

// ------------------------------------------------------------------ roles & permissions
A.roles = async (req, res) => res.admin('admin/roles', {
  title: 'Roles & Permissions',
  roles: await Db.all('SELECT r.*, (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id = r.id) AS members, (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_id = r.id) AS perms FROM roles r ORDER BY r.is_super DESC, r.name'),
});

A.roleForm = async (req, res) => {
  const id = parseInt(req.params.id || 0, 10) || 0;
  const r = id ? await Db.one('SELECT * FROM roles WHERE id = ?', [id]) : {};
  if (id && !r) return res.notFound();
  const perms = await Db.all('SELECT * FROM permissions ORDER BY module, perm_key');
  const has = id ? (await Db.all('SELECT permission_id FROM role_permissions WHERE role_id = ?', [id])).map((x) => Number(x.permission_id)) : [];
  return res.admin('admin/role_form', { title: id ? 'Edit role' : 'New role', r, perms, has, mine: await Permissions.forUser(uid(req)) });
};

A.roleSave = async (req, res) => {
  let id = parseInt(req.params.id || 0, 10) || 0;
  const r = id ? await Db.one('SELECT * FROM roles WHERE id = ?', [id]) : null;
  if (id && !r) return res.notFound();
  const mine = await Permissions.forUser(uid(req));
  if (r && r.is_super) { res.flash('error', 'The Super Admin role is fixed and cannot be edited.'); return res.go('/admin/roles'); }
  const name = substr(req.str('name'), 100);
  if (name === '') { res.flash('error', 'Role name is required.'); return res.go(id ? `/admin/roles/${id}` : '/admin/roles/new'); }
  const ids = toInts((req.body || {}).perms);
  const allowed = [];
  for (const p of await Db.all('SELECT id, perm_key FROM permissions')) {
    if (ids.includes(Number(p.id)) && (mine.super || mine.keys[p.perm_key])) allowed.push(Number(p.id)); // cannot grant what you do not hold
  }
  const description = substr(req.str('description'), 255) || null;
  await Db.transaction(async () => {
    if (id) await Db.update('roles', { name, description }, 'id = ?', [id]);
    else id = await Db.insert('roles', { slug: 'custom_' + crypto.randomBytes(4).toString('hex'), name, description });
    await Db.exec('DELETE FROM role_permissions WHERE role_id = ?', [id]);
    for (const pid of allowed) await Db.insert('role_permissions', { role_id: id, permission_id: pid });
  });
  Permissions.flush();
  await audit(req, 'role.save', 'role', id, { perms: allowed.length });
  res.flash('success', 'Role saved.');
  return res.go('/admin/roles');
};

A.roleDelete = async (req, res) => {
  const r = await Db.one('SELECT * FROM roles WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  if (!r || r.is_system || r.is_super || Number(await Db.val('SELECT COUNT(*) FROM user_roles WHERE role_id = ?', [r.id]))) res.flash('error', 'Only unused custom roles can be deleted.');
  else {
    await Db.exec('DELETE FROM roles WHERE id = ?', [r.id]);
    Permissions.flush();
    await audit(req, 'role.delete', 'role', r.id);
    res.flash('success', 'Role deleted.');
  }
  return res.go('/admin/roles');
};

// ------------------------------------------------------------------ categories
A.categories = async (req, res) => res.admin('admin/categories', {
  title: 'Categories',
  cats: await Db.all('SELECT c.*, p.name AS parent, (SELECT COUNT(*) FROM courses x WHERE x.category_id = c.id) AS courses FROM course_categories c LEFT JOIN course_categories p ON p.id = c.parent_id ORDER BY COALESCE(p.name, c.name), c.parent_id IS NOT NULL, c.name'),
  tops: await Db.all('SELECT id, name FROM course_categories WHERE parent_id IS NULL ORDER BY name'),
});

A.categorySave = async (req, res) => {
  const name = substr(req.str('name'), 150);
  let id = parseInt(req.params.id || 0, 10) || 0;
  const parent = req.int('parent_id') || null;
  if (name === '' || (id && parent === id)) { res.flash('error', 'Enter a valid name.'); return res.go('/admin/categories'); }
  if (id) await Db.update('course_categories', { name, parent_id: parent }, 'id = ?', [id]);
  else id = await Db.insert('course_categories', { organization_id: orgId(req), name, parent_id: parent });
  await audit(req, 'category.save', 'category', id, name);
  res.flash('success', 'Category saved.');
  return res.go('/admin/categories');
};

A.categoryDelete = async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  await Db.exec('DELETE FROM course_categories WHERE id = ?', [id]);
  await audit(req, 'category.delete', 'category', id);
  res.flash('success', 'Category deleted (its courses are kept, uncategorised).');
  return res.go('/admin/categories');
};

// ------------------------------------------------------------------ settings
A.settings = async (req, res) => res.admin('admin/settings', { title: 'Settings', groups: SETTING_GROUPS, values: await Settings.all() });

A.settingsSave = async (req, res) => {
  const numeric = {
    'security.session_timeout_min': [5, 1440], 'security.max_sessions': [1, 20], 'security.password_min_len': [8, 64], 'security.login_max_fails': [3, 20], 'security.login_lock_min': [1, 1440],
    'video.max_concurrent': [1, 10], 'video.token_ttl_sec': [60, 3600], 'upload.max_video_mb': [1, 10240], 'upload.max_resource_mb': [1, 500], 'notify.due_soon_days': [1, 60], 'audit.retention_days': [30, 3650],
  };
  const bools = ['video.watermark', 'backup.enabled', 'maintenance.enabled'];
  const errs = [];
  const changed = {};
  const body = req.body || {};
  for (const keys of Object.values(SETTING_GROUPS)) {
    for (const k of Object.keys(keys)) {
      const raw = body[k.replace(/\./g, '_')];
      let v = (typeof raw === 'string' ? raw : '').trim();
      if (numeric[k] && (!/^\d+$/.test(v) || parseInt(v, 10) < numeric[k][0] || parseInt(v, 10) > numeric[k][1])) { errs.push(`${k} must be between ${numeric[k][0]} and ${numeric[k][1]}.`); continue; }
      if (bools.includes(k)) v = v === '1' ? '1' : '0';
      if (k === 'video.provider' && v !== 'local') { errs.push('Only the built-in "local" provider is available in this release.'); continue; }
      if (k === 'mail.from_email' && v !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { errs.push('From email is invalid.'); continue; }
      if (k === 'app.name' && v === '') { errs.push('Application name is required.'); continue; }
      if (String(await Settings.get(k)) !== v) changed[k] = v;
    }
  }
  if (errs.length) { errs.forEach((m) => res.flash('error', m)); return res.go('/admin/settings'); }
  for (const [k, v] of Object.entries(changed)) await Settings.set(k, v);
  await audit(req, 'settings.update', 'settings', null, Object.keys(changed));
  res.flash('success', Object.keys(changed).length ? 'Settings saved.' : 'No changes.');
  return res.go('/admin/settings');
};

// ------------------------------------------------------------------ audit
A.auditLog = async (req, res) => {
  const tab = req.str('tab') === 'logins' ? 'logins' : 'audit';
  const q = likeEsc(req.str('q'));
  let p;
  if (tab === 'logins') p = await paginate(req, 'SELECT COUNT(*) FROM login_history WHERE identifier LIKE ? OR ip_address LIKE ?', 'SELECT * FROM login_history WHERE identifier LIKE ? OR ip_address LIKE ? ORDER BY id DESC', [q, q], 30);
  else p = await paginate(req, 'SELECT COUNT(*) FROM audit_logs a WHERE a.action LIKE ? OR a.details LIKE ?', 'SELECT a.*, u.name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE a.action LIKE ? OR a.details LIKE ? ORDER BY a.id DESC', [q, q], 30);
  return res.admin('admin/audit', { title: 'Audit & Logins', tab, q: req.str('q'), ...p });
};

// ------------------------------------------------------------------ announcements
A.announceForm = async (req, res) => res.admin('admin/announce', {
  title: 'Announcements', depts: await Db.all('SELECT id, name FROM departments ORDER BY name'), roles: await Db.all('SELECT id, name FROM roles ORDER BY name'),
});

A.announce = async (req, res) => {
  const title = substr(req.str('title'), 255);
  const body = substr(req.str('body'), 1000);
  if (title === '') { res.flash('error', 'Title is required.'); return res.go('/admin/announce'); }
  const type = req.str('target');
  const ids = ['department', 'role', 'all'].includes(type) ? await Assignments.targetUserIds(type, req.int('target_id') || null) : [];
  const key = 'ann:' + crypto.randomBytes(6).toString('hex');
  for (const u of ids) await Notifier.send(u, 'announcement', title, body, '/notifications', key);
  await audit(req, 'announce', 'notification', null, { recipients: ids.length, title });
  res.flash('success', `Announcement sent to ${ids.length} user(s).`);
  return res.go('/admin/announce');
};

// ------------------------------------------------------------------ reports
A.reports = async (req, res) => {
  const name = req.params.name || 'employees';
  const own = Permissions.scopedDept(req.perms, req.user);
  const rows = await reportRows(name, own);
  if (rows === null) return res.notFound();
  return res.admin('admin/reports', { title: 'Analytics & Reports', reports: REPORTS, name, rows, summary: await Reports.summary(own), canExport: can(req, 'reports.export'), cell: Reports.cell });
};

A.reportExport = async (req, res) => {
  const name = req.params.name;
  const rows = await reportRows(name, Permissions.scopedDept(req.perms, req.user));
  if (rows === null) return res.notFound();
  const format = req.params.format;
  await audit(req, 'report.export', 'report', name, format);
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const file = `ars-lms-${name}-${d}`;
  if (format === 'pdf') {
    return res.status(200).set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}.pdf"`, 'Cache-Control': 'private, no-store' })
      .send(Reports.pdf(REPORTS[name], rows, req.user.name));
  }
  return res.status(200).set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}.csv"`, 'Cache-Control': 'private, no-store' }).send(Reports.csv(rows));
};

// ------------------------------------------------------------------ media
A.media = async (req, res) => {
  const p = await paginate(req, 'SELECT COUNT(*) FROM media_assets', `SELECT m.id, m.original_name, m.size_bytes, m.status, m.duration_seconds, m.error_message, m.created_at,
    (SELECT GROUP_CONCAT(l.title SEPARATOR ', ') FROM lessons l WHERE l.media_asset_id = m.id) AS lessons FROM media_assets m ORDER BY m.id DESC`, [], 25);
  return res.admin('admin/media', { title: 'Video Processing', ...p });
};

A.mediaRetry = async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  if (await Db.val("SELECT id FROM media_assets WHERE id = ? AND status = 'failed'", [id])) {
    await Db.exec("UPDATE media_assets SET status = 'queued', error_message = NULL WHERE id = ?", [id]);
    await Db.insert('media_processing_jobs', { media_asset_id: id });
    res.flash('success', 'Re-queued for processing.');
  }
  return res.go('/admin/media');
};

module.exports = A;

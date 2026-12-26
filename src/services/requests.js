'use strict';
/**
 * Employee course requests: draft -> HOD -> HR -> attend -> certificate -> HR verification.
 * Every move goes through act(): it checks who may do it, moves the status only if nobody else moved it first,
 * and appends to course_request_events, which is never updated.
 */
const Db = require('../core/db');
const Notifier = require('./notifier');
const Permissions = require('./permissions');
const Audit = require('./audit');
const { nowStr, todayStr } = require('../core/util');

const STATUS = {
  draft: 'Draft', hod_pending: 'Pending HOD approval', hod_returned: 'Returned by HOD', hod_rejected: 'Rejected by HOD',
  hr_pending: 'Pending HR approval', hr_returned: 'Returned by HR', hr_rejected: 'Rejected by HR', approved: 'Approved',
  in_progress: 'In progress', verify_pending: 'Certificate awaiting verification', verify_rejected: 'Certificate rejected',
  completed: 'Completed', cancelled: 'Cancelled',
};
const TYPES = { online_certification: 'Online certification', classroom: 'External classroom training', workshop: 'Workshop', professional: 'Professional certification', technical: 'Technical training', seminar: 'Industry seminar', other: 'Other' };
const MODES = { online: 'Online', classroom: 'Classroom', hybrid: 'Hybrid' };
const EDITABLE = ['draft', 'hod_returned', 'hr_returned'];
const AWAITING_PROOF = ['approved', 'in_progress', 'verify_rejected'];

/** action -> [who, from statuses, to status, remarks required] */
const MOVES = {
  submit: ['owner', EDITABLE, 'hod_pending', false],
  hod_approve: ['hod', ['hod_pending'], 'hr_pending', false],
  hod_return: ['hod', ['hod_pending'], 'hod_returned', true],
  hod_reject: ['hod', ['hod_pending'], 'hod_rejected', true],
  hr_approve: ['hr', ['hr_pending'], 'approved', false],
  hr_return: ['hr', ['hr_pending'], 'hr_returned', true],
  hr_reject: ['hr', ['hr_pending'], 'hr_rejected', true],
  start: ['owner', ['approved'], 'in_progress', false],
  proof: ['owner', AWAITING_PROOF, 'verify_pending', false],
  verify: ['hr', ['verify_pending'], 'completed', false],
  verify_reject: ['hr', ['verify_pending'], 'verify_rejected', true],
  cancel: ['owner', [...EDITABLE, 'hod_pending', 'hr_pending', 'approved', 'in_progress', 'verify_rejected'], 'cancelled', false],
};

/** Who approves as HOD: the department's head, else the parent department's, else the line manager. Never the requester. */
async function approverFor(userId) {
  const u = await Db.one('SELECT department_id, manager_id FROM users WHERE id = ?', [userId]);
  if (!u) return null;
  const active = async (id) => !!id && Number(id) !== Number(userId) && !!(await Db.val("SELECT id FROM users WHERE id = ? AND status = 'active'", [id]));
  let dept = u.department_id;
  for (let i = 0; dept && i < 10; i++) {
    const d = await Db.one('SELECT head_user_id, parent_id FROM departments WHERE id = ?', [dept]);
    if (!d) break;
    if (await active(d.head_user_id)) return Number(d.head_user_id);
    dept = d.parent_id;
  }
  return (await active(u.manager_id)) ? Number(u.manager_id) : null;
}

/** Everyone holding a permission (Super Admins only when nobody else does). */
async function holders(perm) {
  const find = async (where, args) => (await Db.all(`SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id WHERE u.status = 'active' AND ${where}`, args)).map((x) => Number(x.id));
  const ids = await find('p.perm_key = ?', [perm]);
  return ids.length ? ids : find('r.is_super = 1', []);
}

const get = (id) => Db.one(`SELECT q.*, u.name AS employee, u.employee_id AS emp_no, d.name AS department, g.name AS designation, c.name AS category
  FROM course_requests q JOIN users u ON u.id = q.user_id LEFT JOIN departments d ON d.id = q.department_id
  LEFT JOIN designations g ON g.id = u.designation_id LEFT JOIN course_categories c ON c.id = q.category_id WHERE q.id = ?`, [id]);

/** What this person is to this request. */
async function relation(r, user, perms) {
  const me = Number(user.id);
  const owner = Number(r.user_id) === me;
  const hod = !owner && (await approverFor(r.user_id)) === me;
  const hr = !owner && Permissions.has(perms, 'requests.review_hr');
  const view = owner || hod || hr || Permissions.has(perms, 'learning.view_all')
    || !!(await Db.val('SELECT id FROM course_request_events WHERE request_id = ? AND actor_id = ? LIMIT 1', [r.id, me]));
  return { owner, hod, hr, view };
}

const allowed = (r, rel) => Object.keys(MOVES).filter((a) => rel[MOVES[a][0]] && MOVES[a][1].includes(r.status));

async function event(requestId, user, action, from, to, remarks) {
  await Db.insert('course_request_events', { request_id: requestId, actor_id: user.id, actor_name: user.name, action, from_status: from, to_status: to, remarks: remarks || null });
}

/** @returns {ok, error?, status?} */
async function act(id, action, user, perms, remarks = '', extra = {}) {
  const move = MOVES[action];
  const r = move && await get(id);
  if (!r) return { ok: false, error: 'Request not found.' };
  const rel = await relation(r, user, perms);
  if (!rel[move[0]]) return { ok: false, forbidden: true, error: 'You cannot do this on this request.' };
  if (!move[1].includes(r.status)) return { ok: false, error: `This request is "${STATUS[r.status]}" now. Refresh the page.` };
  remarks = [...String(remarks || '').trim()].slice(0, 1000).join('');
  if (move[3] && !remarks) return { ok: false, error: 'Remarks are required when returning or rejecting.' };
  if (action === 'submit' && !(await approverFor(r.user_id))) return { ok: false, error: 'Your department has no HOD set. Ask HR to set one before you submit.' };
  if (action === 'submit' && r.start_date < todayStr() && r.status === 'draft') return { ok: false, error: 'The proposed start date has passed. Edit the request first.' };

  const set = { ...extra, status: move[2], updated_by: user.id };
  if (action === 'submit') set.submitted_at = nowStr();
  if (action === 'verify') set.completed_at = nowStr();
  const moved = await Db.transaction(async () => {
    if (!(await Db.update('course_requests', set, 'id = ? AND status = ?', [id, r.status]))) return false;
    await event(id, user, action, r.status, move[2], remarks);
    return true;
  });
  if (!moved) return { ok: false, error: 'Someone else updated this request first. Refresh the page.' };
  await Audit.log(user.id, 'request.' + action, 'course_request', id, { to: move[2] });
  await announce(r, action, move[2]);
  return { ok: true, status: move[2] };
}

async function announce(r, action, to) {
  const link = '/requests/' + r.id;
  const key = (uid) => `req:${r.id}:${action}:${Date.now()}:${uid}`;
  const tell = async (ids, title, body) => { for (const uid of ids) await Notifier.send(uid, 'course_request', title, body, link, key(uid)); };
  if (action === 'submit') await tell([await approverFor(r.user_id)].filter(Boolean), 'Course request to review', `${r.employee} requests "${r.title}".`);
  if (action === 'hod_approve') await tell(await holders('requests.review_hr'), 'Course request awaiting HR', `${r.employee}: "${r.title}" was approved by the HOD.`);
  if (action === 'proof') await tell(await holders('requests.review_hr'), 'Certificate to verify', `${r.employee} submitted proof for "${r.title}".`);
  if (!['submit', 'start', 'proof', 'cancel'].includes(action)) await tell([Number(r.user_id)], 'Course request: ' + STATUS[to], `"${r.title}" is now: ${STATUS[to]}.`);
}

module.exports = { STATUS, TYPES, MODES, EDITABLE, AWAITING_PROOF, MOVES, approverFor, holders, get, relation, allowed, act, event };

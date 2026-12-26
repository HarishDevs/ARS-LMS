'use strict';
/** HR training programmes (admin) and each employee's own schedule, attendance and feedback. */
const Db = require('../core/db');
const Env = require('../core/env');
const Validator = require('../core/validator');
const Training = require('../services/training');
const Media = require('../services/media');
const Csv = require('../services/csv');
const Reports = require('../services/reports');
const Permissions = require('../services/permissions');
const Audit = require('../services/audit');
const Settings = require('../services/settings');
const Certificates = require('../services/certificates');
const { todayStr } = require('../core/util');

const uid = (req) => Number(req.user.id);
const orgId = (req) => Number(req.user.organization_id || 1);
const num = (v) => parseInt(v, 10) || 0;
const list = (v) => (v === undefined || v === '' ? [] : [].concat(typeof v === 'object' && !Array.isArray(v) ? Object.values(v) : v));
const manages = (req) => Permissions.has(req.perms, 'training.manage');

const RULES = {
  code: 'required|max:40|regex:^[A-Za-z0-9._-]+$', title: 'required|max:255', category_id: 'int', description: 'max:5000', objectives: 'max:5000', instructions: 'max:5000',
  trainer_name: 'required|max:255', trainer_org: 'max:190', training_type: 'required|in:internal,external', mode: `required|in:${Object.keys(Training.MODES).join(',')}`,
  venue: 'max:190', capacity: 'int|min:1|max:100000', min_attendance_pct: 'required|int|min:0|max:100', cost: 'num|min:0|max:100000000',
};
const TIME = 'required|regex:^[0-2]\\d:[0-5]\\d$'; // no "|" here: it separates validator rules

async function find(req, res) {
  const t = await Training.get(num(req.params.id));
  if (!t) res.notFound();
  return t;
}
const back = (res, id, ok, message, tail = '') => { res.flash(ok ? 'success' : 'error', message); return res.go(`/admin/training/${id}${tail}`); };

async function formPage(res, req, t, errors = {}, status = 200) {
  return res.admin('training/form', { title: t.id ? 'Edit training' : 'New training', t, errors, MODES: Training.MODES,
    cats: await Db.all('SELECT id, name FROM course_categories WHERE organization_id = ? ORDER BY name', [orgId(req)]) }, status);
}

/** Choose people by employee ID, department, designation or everyone. */
async function pick(req) {
  const by = req.str('by');
  if (by === 'department') return Db.all("SELECT id FROM users WHERE status = 'active' AND department_id = ?", [num(req.str('department_id'))]);
  if (by === 'designation') return Db.all("SELECT id FROM users WHERE status = 'active' AND designation_id = ?", [num(req.str('designation_id'))]);
  if (by === 'all') return Db.all("SELECT id FROM users WHERE status = 'active' AND organization_id = ?", [orgId(req)]);
  const keys = req.str('employee_ids').split(/[\s,;]+/).filter(Boolean).slice(0, 2000);
  if (!keys.length) return [];
  return Db.all(`SELECT id FROM users WHERE status = 'active' AND organization_id = ? AND (employee_id IN (${Db.in(keys)}) OR email IN (${Db.in(keys)}))`, [orgId(req), ...keys, ...keys]);
}

async function detail(t) {
  const sess = await Training.sessions(t.id);
  const people = await Training.participants(t.id, sess);
  return { sess, people, state: Training.state(t, sess, people) };
}

module.exports = {
  // ------------------------------------------------------------------ HR
  index: async (req, res) => {
    const rows = await Db.all(`SELECT t.*, (SELECT MIN(session_date) FROM training_sessions s WHERE s.training_id = t.id) AS first_date,
      (SELECT MAX(session_date) FROM training_sessions s WHERE s.training_id = t.id) AS last_date,
      (SELECT COUNT(*) FROM training_participants p WHERE p.training_id = t.id) AS people FROM trainings t WHERE t.organization_id = ? ORDER BY t.id DESC LIMIT 300`, [orgId(req)]);
    for (const t of rows) { const d = await detail(t); t.state = d.state; }
    return res.admin('training/index', { title: 'HR training', rows, STATE: Training.STATE, MODES: Training.MODES });
  },

  form: async (req, res) => {
    if (!req.params.id) return formPage(res, req, { min_attendance_pct: 75, issue_certificate: 1, mode: 'classroom', training_type: 'internal', code: 'TRN-' + todayStr().slice(0, 4) + '-' + String(1 + Number(await Db.val('SELECT COUNT(*) FROM trainings'))).padStart(3, '0') });
    const t = await find(req, res);
    return t ? formPage(res, req, t) : null;
  },

  save: async (req, res) => {
    const id = num(req.params.id);
    const existing = id ? await Training.get(id) : null;
    if (id && !existing) return res.notFound();
    const body = req.body || {};
    const [d, err] = Validator.check(body, RULES);
    if (d.code && await Db.val('SELECT id FROM trainings WHERE organization_id = ? AND code = ? AND id <> ?', [orgId(req), d.code, id])) err.code = 'Training ID already exists.';
    if (d.category_id && !(await Db.val('SELECT id FROM course_categories WHERE id = ? AND organization_id = ?', [d.category_id, orgId(req)]))) err.category_id = 'Category does not exist.';
    if (d.capacity && id && d.capacity < Number(await Db.val('SELECT COUNT(*) FROM training_participants WHERE training_id = ?', [id]))) err.capacity = 'Capacity is below the number already nominated.';
    if (Object.keys(err).length) return formPage(res, req, { ...(existing || {}), ...body, id: id || undefined }, err, 422);
    const data = { ...d, category_id: d.category_id || null, capacity: d.capacity || null, cost: d.cost || null,
      require_assessment: body.require_assessment ? 1 : 0, is_mandatory: body.is_mandatory ? 1 : 0, issue_certificate: body.issue_certificate ? 1 : 0, updated_by: uid(req) };
    let tid = id;
    if (id) await Db.update('trainings', data, 'id = ?', [id]);
    else tid = await Db.insert('trainings', { ...data, organization_id: orgId(req), created_by: uid(req) });
    await Audit.log(uid(req), id ? 'training.update' : 'training.create', 'training', tid, data.title);
    return back(res, tid, true, id ? 'Training saved.' : 'Training created. Add its sessions next.');
  },

  manage: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const d = await detail(t);
    for (const p of d.people) p.blockers = Training.blockers(t, d.sess, p);
    return res.admin('training/manage', {
      title: t.title, t, ...d, STATE: Training.STATE, MODES: Training.MODES, hm: Training.hm, today: todayStr(),
      files: await Db.all('SELECT * FROM training_files WHERE training_id = ? ORDER BY id', [t.id]),
      depts: await Db.all('SELECT id, name FROM departments ORDER BY name'), desigs: await Db.all('SELECT id, name FROM designations ORDER BY name'),
    });
  },

  sessionAdd: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    if (t.cancelled_at) return back(res, t.id, false, 'This training is cancelled.');
    const [d, err] = Validator.check(req.body || {}, { session_date: 'required|date', start_time: TIME, end_time: TIME, venue: 'max:190', trainer_name: 'max:255', weeks: 'int|min:1|max:26' });
    if ([d.start_time, d.end_time].some((t) => t && t > '23:59')) err.start_time = 'Enter a time between 00:00 and 23:59.';
    if (d.start_time && d.end_time && d.end_time <= d.start_time) err.end_time = 'End time must be after the start time.';
    if (Object.keys(err).length) return back(res, t.id, false, Object.values(err).join(' '));
    const r = await Training.addSessions(t, { session_date: d.session_date, start_time: d.start_time, end_time: d.end_time, venue: d.venue, trainer_name: d.trainer_name }, d.weeks || 1);
    if (!r.ok) return back(res, t.id, false, r.error);
    await Audit.log(uid(req), 'training.schedule', 'training', t.id, { added: r.added, from: d.session_date });
    await Training.notifyAll(t, 'Schedule updated: ' + t.title, await Training.scheduleText(t), 'sched:' + Date.now());
    return back(res, t.id, true, r.added + ' session(s) added.');
  },

  sessionDelete: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const s = await Db.one('SELECT * FROM training_sessions WHERE id = ? AND training_id = ?', [num(req.params.sid), t.id]);
    if (!s) return res.notFound();
    if (await Db.val('SELECT 1 FROM training_attendance WHERE session_id = ? LIMIT 1', [s.id])) return back(res, t.id, false, 'Attendance is recorded for this session, so it is kept.');
    await Db.exec('DELETE FROM training_sessions WHERE id = ?', [s.id]);
    await Audit.log(uid(req), 'training.session_removed', 'training', t.id, s);
    await Training.notifyAll(t, 'Schedule updated: ' + t.title, await Training.scheduleText(t), 'sched:' + Date.now());
    return back(res, t.id, true, 'Session removed.');
  },

  /** Preview first: HR sees who will be nominated before anything is saved. */
  preview: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const ids = (await pick(req)).map((r) => Number(r.id));
    if (!ids.length) return back(res, t.id, false, 'No active employee matches that choice.');
    const people = await Db.all(`SELECT u.id, u.name, u.employee_id, d.name AS department, g.name AS designation,
      (SELECT COUNT(*) FROM training_participants p WHERE p.training_id = ? AND p.user_id = u.id) AS already FROM users u
      LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id WHERE u.id IN (${Db.in(ids)}) ORDER BY u.name`, [t.id, ...ids]);
    const busy = new Map((await Training.clashes(t.id, ids)).map((c) => [Number(c.user_id), c.title]));
    return res.admin('training/nominate', { title: 'Confirm nominations', t, people, busy, schedule: await Training.scheduleText(t) });
  },

  nominate: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    if (t.cancelled_at) return back(res, t.id, false, 'This training is cancelled.');
    const wanted = [...new Set(list(req.body.users).map(num).filter(Boolean))];
    const ids = wanted.length ? (await Db.all(`SELECT id FROM users WHERE status = 'active' AND organization_id = ? AND id IN (${Db.in(wanted)})`, [orgId(req), ...wanted])).map((r) => Number(r.id)) : [];
    if (!ids.length) return back(res, t.id, false, 'Nobody was selected.');
    const r = await Training.nominate(t, ids, uid(req));
    if (!r.ok) return back(res, t.id, false, r.error);
    return back(res, t.id, true, `${r.added} nominated.` + (r.skippedDuplicate ? ` ${r.skippedDuplicate} already listed.` : '') + (r.skippedBusy ? ` ${r.skippedBusy} skipped: another training at the same time.` : ''), '#participants');
  },

  removeParticipant: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const p = await Db.one('SELECT * FROM training_participants WHERE id = ? AND training_id = ?', [num(req.params.pid), t.id]);
    if (!p) return res.notFound();
    const marked = await Db.val('SELECT 1 FROM training_attendance a JOIN training_sessions s ON s.id = a.session_id WHERE s.training_id = ? AND a.user_id = ? LIMIT 1', [t.id, p.user_id]);
    if (marked || p.completion_status !== 'pending') return back(res, t.id, false, 'This person has attendance or a completion on record, which is kept.', '#participants');
    await Db.exec('DELETE FROM training_participants WHERE id = ?', [p.id]);
    await Audit.log(uid(req), 'training.nomination_removed', 'training', t.id, { user: p.user_id });
    return back(res, t.id, true, 'Removed from this training.', '#participants');
  },

  attendanceForm: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const s = await Db.one('SELECT * FROM training_sessions WHERE id = ? AND training_id = ?', [num(req.params.sid), t.id]);
    if (!s) return res.notFound();
    const people = await Training.participants(t.id, [s]);
    const history = await Db.all(`SELECT l.*, u.name, b.name AS by_name FROM training_attendance_log l JOIN users u ON u.id = l.user_id LEFT JOIN users b ON b.id = l.changed_by
      WHERE l.session_id = ? ORDER BY l.id DESC LIMIT 100`, [s.id]);
    return res.admin('training/attendance', { title: 'Attendance · ' + t.title, t, s, people, history, MARKS: Training.MARKS, hm: Training.hm, open: s.session_date <= todayStr() && !t.cancelled_at, me_id: uid(req) });
  },

  attendanceSave: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const s = await Db.one('SELECT * FROM training_sessions WHERE id = ? AND training_id = ?', [num(req.params.sid), t.id]);
    if (!s) return res.notFound();
    const body = req.body || {};
    const marks = {};
    for (const p of await Db.all('SELECT user_id FROM training_participants WHERE training_id = ?', [t.id])) {
      const status = req.str('bulk') === 'present' && !body['s' + p.user_id] ? 'present' : String(body['s' + p.user_id] || '');
      if (status) marks[p.user_id] = { status, remarks: String(body['r' + p.user_id] || '') };
    }
    const r = await Training.mark(t, s, marks, uid(req));
    if (!r.ok) return back(res, t.id, false, r.error);
    res.flash(r.skipped.length ? 'info' : 'success', `${r.changed} record(s) saved.` + (r.skipped.length ? ` Not changed (your own, or completion already confirmed): ${r.skipped.join(', ')}.` : ''));
    return res.go(`/admin/training/${t.id}/attendance/${s.id}`);
  },

  complete: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const sess = await Training.sessions(t.id);
    const p = (await Training.participants(t.id, sess)).find((x) => Number(x.id) === num(req.params.pid));
    if (!p) return res.notFound();
    const status = req.str('status');
    if (!['pending', 'completed', 'incomplete'].includes(status)) return res.forbidden();
    const [d, err] = Validator.check(req.body || {}, { assessment_score: 'num|min:0|max:100', outcome: 'max:500', trainer_feedback: 'max:1000' });
    if (Object.keys(err).length) return back(res, t.id, false, Object.values(err).join(' '), '#participants');
    if (req.body.outcome !== undefined && p.completion_status !== 'completed') {
      const notes = { outcome: d.outcome, trainer_feedback: d.trainer_feedback, assessment_score: d.assessment_score, assessment_passed: req.str('assessment_passed') === '' ? null : num(req.str('assessment_passed')) };
      await Db.update('training_participants', notes, 'id = ?', [p.id]);
      Object.assign(p, notes);
    }
    const r = await Training.decide(t, p, sess, status, uid(req));
    return back(res, t.id, r.ok, r.ok ? (status === 'pending' ? 'Reopened.' : `${p.name}: ${status}.`) : r.error, '#participants');
  },

  completeAll: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const sess = await Training.sessions(t.id);
    let done = 0; let held = 0;
    for (const p of (await Training.participants(t.id, sess)).filter((x) => x.completion_status === 'pending')) {
      if ((await Training.decide(t, p, sess, 'completed', uid(req))).ok) done++; else held++;
    }
    return back(res, t.id, done > 0, `${done} confirmed complete.` + (held ? ` ${held} do not meet the rules yet.` : ''), '#participants');
  },

  certificateUpload: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const p = await Db.one('SELECT * FROM training_participants WHERE id = ? AND training_id = ?', [num(req.params.pid), t.id]);
    if (!p) return res.notFound();
    if (p.completion_status !== 'completed') return back(res, t.id, false, 'Certificates are only for people who completed the training.', '#participants');
    if (!req.file) return back(res, t.id, false, 'Choose the certificate file.', '#participants');
    const f = await Media.storeFile(req.file, { pdf: 'application/pdf', ...Media.IMAGE_MIMES }, 'training', await Settings.int('upload.max_resource_mb', 25));
    if (!f.ok) return back(res, t.id, false, f.error, '#participants');
    await Db.update('training_participants', { certificate_path: f.path, certificate_issued_on: todayStr() }, 'id = ?', [p.id]);
    await Audit.log(uid(req), 'training.certificate_uploaded', 'training_participant', p.id);
    return back(res, t.id, true, 'Certificate attached.', '#participants');
  },

  fileAdd: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    if (!req.file) return back(res, t.id, false, 'Choose a file.');
    const f = await Media.storeFile(req.file, { ...Media.DOC_MIMES, ...Media.IMAGE_MIMES }, 'training', await Settings.int('upload.max_resource_mb', 25));
    if (!f.ok) return back(res, t.id, false, f.error);
    await Db.insert('training_files', { training_id: t.id, kind: f.mime.startsWith('image/') ? 'photo' : 'material', name: [...String(req.file.originalname)].slice(0, 255).join(''), path: f.path, mime_type: f.mime, size_bytes: f.size });
    return back(res, t.id, true, 'File added.');
  },

  cancel: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const reason = [...req.str('reason')].slice(0, 500).join('');
    if (!reason) return back(res, t.id, false, 'Give a reason for cancelling.');
    if (await Db.val("SELECT 1 FROM training_participants WHERE training_id = ? AND completion_status = 'completed' LIMIT 1", [t.id])) return back(res, t.id, false, 'People have already completed this training.');
    await Db.exec('UPDATE trainings SET cancelled_at = UTC_TIMESTAMP(), cancel_reason = ?, updated_by = ? WHERE id = ? AND cancelled_at IS NULL', [reason, uid(req), t.id]);
    await Audit.log(uid(req), 'training.cancel', 'training', t.id, reason);
    await Training.notifyAll(t, 'Training cancelled: ' + t.title, reason, 'cancel');
    return back(res, t.id, true, 'Training cancelled and participants told.');
  },

  exportCsv: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const { sess, people } = await detail(t);
    const rows = [['Employee ID', 'Name', 'Department', ...sess.map((s) => `${s.session_date} ${Training.hm(s.start_time)}`), 'Attendance %', 'Completion'],
      ...people.map((p) => [p.emp_no, p.name, p.department || '', ...sess.map((s) => p.marks[s.id] || 'not marked'), p.att.pct, p.completion_status])];
    await Audit.log(uid(req), 'report.export', 'training', t.id, 'attendance');
    return res.status(200).set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="attendance-${t.code}.csv"`, 'Cache-Control': 'private, no-store' })
      .send('﻿' + Csv.stringify(rows.map((r) => r.map(Reports.cell))));
  },

  // ------------------------------------------------------------------ employees
  mine: async (req, res) => {
    const rows = await Db.all('SELECT t.*, p.completion_status, p.id AS pid FROM training_participants p JOIN trainings t ON t.id = p.training_id WHERE p.user_id = ? ORDER BY t.id DESC', [uid(req)]);
    for (const t of rows) {
      const sess = await Training.sessions(t.id);
      const me = (await Training.participants(t.id, sess)).find((p) => Number(p.user_id) === uid(req));
      Object.assign(t, { sess, att: me.att, next: sess.find((s) => s.session_date >= todayStr()) || null, first: sess[0] || null });
    }
    return res.view('training/mine', { rows, hm: Training.hm, MODES: Training.MODES });
  },

  calendar: async (req, res) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.str('month')) ? req.str('month') : todayStr().slice(0, 7);
    const all = manages(req);
    const rows = await Db.all(`SELECT s.*, t.title, t.id AS tid, t.mode, COALESCE(s.venue, t.venue) AS place, t.cancelled_at FROM training_sessions s JOIN trainings t ON t.id = s.training_id
      WHERE s.session_date >= ? AND s.session_date < ? AND t.organization_id = ? ${all ? '' : 'AND EXISTS (SELECT 1 FROM training_participants p WHERE p.training_id = t.id AND p.user_id = ?)'}
      ORDER BY s.session_date, s.start_time`, [month + '-01', new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 10), orgId(req), ...(all ? [] : [uid(req)])]);
    const [y, m] = month.split('-').map(Number);
    const shift = (n) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    return res.view('training/calendar', { month, rows, all, prev: shift(-1), next: shift(1), first: new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), days: new Date(Date.UTC(y, m, 0)).getUTCDate(), today: todayStr(), hm: Training.hm },
      all ? 'layouts/admin' : 'layouts/learner');
  },

  show: async (req, res) => {
    const t = await find(req, res);
    if (!t) return null;
    const sess = await Training.sessions(t.id);
    const me = (await Training.participants(t.id, sess)).find((p) => Number(p.user_id) === uid(req));
    if (!me) return manages(req) ? res.go('/admin/training/' + t.id) : res.notFound();
    return res.view('training/show', { t, sess, me, MODES: Training.MODES, hm: Training.hm, today: todayStr(), files: await Db.all('SELECT * FROM training_files WHERE training_id = ? ORDER BY id', [t.id]) });
  },

  feedback: async (req, res) => {
    const p = await Db.one('SELECT * FROM training_participants WHERE training_id = ? AND user_id = ?', [num(req.params.id), uid(req)]);
    if (!p) return res.forbidden();
    const attended = await Db.val("SELECT 1 FROM training_attendance a JOIN training_sessions s ON s.id = a.session_id WHERE s.training_id = ? AND a.user_id = ? AND a.status IN ('present','late') LIMIT 1", [p.training_id, uid(req)]);
    if (!attended) res.flash('error', 'Feedback opens once your attendance is recorded.');
    else {
      await Db.update('training_participants', { employee_rating: Math.max(1, Math.min(5, num(req.str('rating')) || 5)), employee_feedback: [...req.str('comment')].slice(0, 1000).join('') || null }, 'id = ?', [p.id]);
      res.flash('success', 'Thanks for your feedback.');
    }
    return res.go('/training/' + p.training_id);
  },

  file: async (req, res) => {
    const f = await Db.one('SELECT * FROM training_files WHERE id = ? AND training_id = ?', [num(req.params.fid), num(req.params.id)]);
    const may = f && (manages(req) || await Db.val('SELECT 1 FROM training_participants WHERE training_id = ? AND user_id = ?', [f.training_id, uid(req)]));
    const full = may && await Media.fetchFile(f.path);
    if (!full) return res.notFound();
    return res.sendRange(full, f.mime_type, { 'Content-Disposition': `attachment; filename="${String(f.name).replace(/[^A-Za-z0-9._ -]/g, '_')}"` });
  },

  certificate: async (req, res) => {
    const p = await Db.one(`SELECT p.*, t.title, t.code, u.name, u.employee_id AS emp_no, d.name AS department FROM training_participants p JOIN trainings t ON t.id = p.training_id
      JOIN users u ON u.id = p.user_id LEFT JOIN departments d ON d.id = u.department_id WHERE p.id = ? AND p.training_id = ?`, [num(req.params.pid), num(req.params.id)]);
    if (!p || (Number(p.user_id) !== uid(req) && !manages(req) && !Permissions.has(req.perms, 'learning.view_all')) || p.completion_status !== 'completed') return res.notFound();
    if (p.certificate_path) {
      const full = await Media.fetchFile(p.certificate_path);
      if (!full) return res.notFound();
      const ext = p.certificate_path.split('.').pop();
      return res.sendRange(full, ext === 'pdf' ? 'application/pdf' : 'image/' + ext, { 'Content-Disposition': `attachment; filename="certificate-${p.code}.${ext}"` });
    }
    if (!p.certificate_no) return res.notFound();
    const origin = String(Env.get('APP_URL', '')).replace(/\/+$/, '') || (req.isHttps ? 'https://' : 'http://') + (req.headers.host || '');
    const buf = Certificates.pdf({ certificate_uid: p.certificate_no, issued_at: p.completed_at, expires_at: null, score_pct: p.assessment_score,
      snapshot: { learner: p.name, employee_id: p.emp_no, department: p.department, course: p.title, course_code: p.code } }, origin + Env.basePath() + '/verify/' + p.certificate_no);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="certificate-${p.certificate_no}.pdf"`, 'Cache-Control': 'private, no-store' });
    return res.status(200).send(buf);
  },
};

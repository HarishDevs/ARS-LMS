'use strict';
/** Employee course requests, the HOD's team page and HR's queue. */
const Db = require('../core/db');
const Validator = require('../core/validator');
const Requests = require('../services/requests');
const Learning = require('../services/learning');
const Media = require('../services/media');
const Permissions = require('../services/permissions');
const Audit = require('../services/audit');
const Settings = require('../services/settings');
const { todayStr } = require('../core/util');

const uid = (req) => Number(req.user.id);
const orgId = (req) => Number(req.user.organization_id || 1);
const num = (v) => parseInt(v, 10) || 0;
const PROOF = { pdf: 'application/pdf', ...Media.IMAGE_MIMES };
const ATTACH = { ...Media.DOC_MIMES, ...Media.IMAGE_MIMES };

const RULES = {
  title: 'required|max:255', provider: 'required|max:190', description: 'max:5000', objectives: 'max:5000', reason: 'required|max:5000', benefit: 'max:5000',
  training_type: `required|in:${Object.keys(Requests.TYPES).join(',')}`, mode: `required|in:${Object.keys(Requests.MODES).join(',')}`, category_id: 'int',
  start_date: 'required|date', end_date: 'required|date', duration_hours: 'required|num|min:1|max:5000', fee: 'num|min:0|max:100000000', currency: 'required|regex:^[A-Z]{3}$', website: 'max:500',
};

async function store(req, allowed) {
  if (!req.file) return null;
  const r = await Media.storeFile(req.file, allowed, 'requests', await Settings.int('upload.max_resource_mb', 25));
  if (!r.ok) return r;
  return { ok: true, name: [...String(req.file.originalname)].slice(0, 255).join(''), path: r.path, mime_type: r.mime, size_bytes: r.size };
}
const addFile = (requestId, kind, f, by, no = 0) => Db.insert('course_request_files', { request_id: requestId, kind, submission_no: no, name: f.name, path: f.path, mime_type: f.mime_type, size_bytes: f.size_bytes, uploaded_by: by });

async function form(req, res, r, errors = {}, status = 200) {
  return res.view('requests/form', { r, errors, types: Requests.TYPES, modes: Requests.MODES, cats: await Db.all('SELECT id, name FROM course_categories WHERE organization_id = ? ORDER BY name', [orgId(req)]) }, 'layouts/learner', status);
}
async function load(req, res) {
  const r = await Requests.get(num(req.params.id));
  const rel = r && await Requests.relation(r, req.user, req.perms);
  if (!r || !rel.view) { res.notFound(); return null; }
  return { r, rel };
}
const back = (res, id, result, message) => {
  res.flash(result.ok ? 'success' : 'error', result.ok ? message : result.error);
  return res.go('/requests/' + id);
};

module.exports = {
  list: async (req, res) => res.view('requests/list', {
    rows: await Db.all('SELECT * FROM course_requests WHERE user_id = ? ORDER BY id DESC', [uid(req)]), STATUS: Requests.STATUS, approver: await Requests.approverFor(uid(req)),
  }),

  form: async (req, res) => {
    if (!req.params.id) return form(req, res, { currency: 'INR', mode: 'online' });
    const l = await load(req, res);
    if (!l) return null;
    if (!l.rel.owner || !Requests.EDITABLE.includes(l.r.status)) return res.forbidden('This request can no longer be edited.');
    return form(req, res, l.r);
  },

  save: async (req, res) => {
    const id = num(req.params.id);
    const existing = id ? await Requests.get(id) : null;
    if (id && (!existing || Number(existing.user_id) !== uid(req) || !Requests.EDITABLE.includes(existing.status))) return res.forbidden('This request can no longer be edited.');
    const body = req.body || {};
    const [d, err] = Validator.check(body, RULES);
    if (d.start_date && d.end_date && d.end_date < d.start_date) err.end_date = 'End date is before the start date.';
    if (d.website && !/^https?:\/\/[^\s]+$/i.test(d.website)) err.website = 'Website must start with http:// or https://.';
    if (d.category_id && !(await Db.val('SELECT id FROM course_categories WHERE id = ? AND organization_id = ?', [d.category_id, orgId(req)]))) err.category_id = 'Category does not exist.';
    let file = null;
    if (!Object.keys(err).length) { file = await store(req, ATTACH); if (file && !file.ok) err.file = file.error; }
    if (Object.keys(err).length) return form(req, res, { ...(existing || {}), ...body, id: id || undefined }, err, 422);

    const data = { ...d, category_id: d.category_id || null, fee: d.fee || 0, updated_by: uid(req) };
    const rid = await Db.transaction(async () => {
      await Db.one('SELECT id FROM users WHERE id = ? FOR UPDATE', [uid(req)]); // one copy however often Save is pressed
      const twin = await Db.val(`SELECT id FROM course_requests WHERE user_id = ? AND id <> ? AND LOWER(title) = LOWER(?) AND LOWER(provider) = LOWER(?)
        AND status NOT IN ('hod_rejected','hr_rejected','cancelled')`, [uid(req), id, data.title, data.provider]);
      if (twin) return { twin: Number(twin) };
      let newId = id;
      if (id) await Db.update('course_requests', data, 'id = ?', [id]);
      else {
        newId = await Db.insert('course_requests', { ...data, organization_id: orgId(req), user_id: uid(req), department_id: req.user.department_id || null, created_by: uid(req) });
        await Requests.event(newId, req.user, 'created', null, 'draft', null);
      }
      return { id: newId };
    });
    if (rid.twin) { res.flash('error', 'You already have a request for this course from this provider.'); return res.go('/requests/' + rid.twin); }
    if (file) await addFile(rid.id, 'supporting', file, uid(req));
    await Audit.log(uid(req), id ? 'request.update' : 'request.create', 'course_request', rid.id, data.title);
    if (req.str('then') === 'submit') return back(res, rid.id, await Requests.act(rid.id, 'submit', req.user, req.perms), 'Sent to your HOD for approval.');
    res.flash('success', 'Draft saved.');
    return res.go('/requests/' + rid.id);
  },

  show: async (req, res) => {
    const l = await load(req, res);
    if (!l) return null;
    const approverId = await Requests.approverFor(l.r.user_id);
    const view = l.rel.hr || Permissions.has(req.perms, 'learning.view_all') ? 'layouts/admin' : 'layouts/learner';
    return res.view('requests/show', {
      title: 'Course request #' + l.r.id, r: l.r, rel: l.rel, can_do: Requests.allowed(l.r, l.rel), STATUS: Requests.STATUS, TYPES: Requests.TYPES, MODES: Requests.MODES,
      approver: approverId ? await Db.val('SELECT name FROM users WHERE id = ?', [approverId]) : null, today: todayStr(),
      events: await Db.all('SELECT * FROM course_request_events WHERE request_id = ? ORDER BY id', [l.r.id]),
      files: await Db.all('SELECT * FROM course_request_files WHERE request_id = ? ORDER BY id', [l.r.id]),
    }, view);
  },

  action: async (req, res) => {
    const action = req.str('action');
    if (action === 'proof') return res.forbidden(); // proof needs its file: see below
    const extra = {};
    if (action === 'hr_approve' && req.str('approved_budget') !== '') {
      const [d, err] = Validator.check(req.body, { approved_budget: 'num|min:0|max:100000000' });
      if (err.approved_budget) return back(res, num(req.params.id), { ok: false, error: err.approved_budget });
      extra.approved_budget = d.approved_budget;
    }
    const r = await Requests.act(num(req.params.id), action, req.user, req.perms, req.str('remarks'), extra);
    if (r.forbidden) return res.forbidden(r.error);
    return back(res, num(req.params.id), r, r.ok ? 'Done: ' + Requests.STATUS[r.status] : '');
  },

  /** Employee submits the certificate. Earlier submissions stay on the record. */
  proof: async (req, res) => {
    const id = num(req.params.id);
    const r = await Requests.get(id);
    if (!r || Number(r.user_id) !== uid(req)) return res.forbidden();
    const [d, err] = Validator.check(req.body || {}, { completion_date: 'required|date', actual_hours: 'required|num|min:1|max:5000', remarks: 'max:1000' });
    if (d.completion_date && d.completion_date > todayStr()) err.completion_date = 'Completion date cannot be in the future.';
    if (!Requests.AWAITING_PROOF.includes(r.status)) err.status = 'This request is not waiting for a certificate.';
    if (!req.file) err.file = 'Attach the certificate (PDF or image).';
    if (Object.keys(err).length) return back(res, id, { ok: false, error: Object.values(err).join(' ') });
    const file = await store(req, PROOF);
    if (!file.ok) return back(res, id, file);
    const no = 1 + Number(await Db.val('SELECT COALESCE(MAX(submission_no),0) FROM course_request_files WHERE request_id = ?', [id]));
    await addFile(id, 'certificate', file, uid(req), no);
    return back(res, id, await Requests.act(id, 'proof', req.user, req.perms, d.remarks || '', { completion_date: d.completion_date, actual_hours: d.actual_hours }), 'Sent to HR for verification.');
  },

  document: async (req, res) => {
    const id = num(req.params.id);
    const r = await Requests.get(id);
    if (!r || Number(r.user_id) !== uid(req)) return res.forbidden();
    const kind = Requests.EDITABLE.includes(r.status) ? 'supporting' : [...Requests.AWAITING_PROOF, 'verify_pending'].includes(r.status) ? 'completion' : null;
    if (!kind) return res.forbidden('Documents cannot be added at this stage.');
    const file = await store(req, ATTACH);
    if (!file || !file.ok) return back(res, id, file || { ok: false, error: 'Choose a file.' });
    await addFile(id, kind, file, uid(req));
    return back(res, id, { ok: true }, 'Document added.');
  },

  download: async (req, res) => {
    const l = await load(req, res);
    if (!l) return null;
    const f = await Db.one('SELECT * FROM course_request_files WHERE id = ? AND request_id = ?', [num(req.params.fid), l.r.id]);
    const full = f && await Media.fetchFile(f.path);
    if (!full) return res.notFound();
    return res.sendRange(full, f.mime_type, { 'Content-Disposition': `attachment; filename="${String(f.name).replace(/[^A-Za-z0-9._ -]/g, '_')}"` });
  },

  /** HOD: the requests waiting for me and how my people are doing. */
  team: async (req, res) => {
    const me = uid(req);
    const headed = await Db.all('SELECT id, name FROM departments WHERE head_user_id = ?', [me]);
    const candidates = await Db.all(`SELECT q.*, u.name AS employee, d.name AS department FROM course_requests q JOIN users u ON u.id = q.user_id
      LEFT JOIN departments d ON d.id = q.department_id WHERE q.status = 'hod_pending' AND q.user_id <> ? ORDER BY q.submitted_at`, [me]);
    const pending = [];
    for (const q of candidates) if ((await Requests.approverFor(q.user_id)) === me) pending.push(q);
    const reports = await Db.val('SELECT COUNT(*) FROM users WHERE manager_id = ?', [me]);
    if (!headed.length && !pending.length && !Number(reports)) return res.forbidden('This page is for heads of department.');
    const ids = headed.map((d) => Number(d.id));
    const people = ids.length ? await Db.all(`SELECT * FROM users WHERE status = 'active' AND department_id IN (${Db.in(ids)}) AND id <> ? ORDER BY name LIMIT 300`, [...ids, me]) : [];
    const team = [];
    let approved = 0;
    for (const p of people) {
      const items = await Learning.history(p);
      const s = Learning.summary(items);
      approved += s.requests_approved;
      team.push({ id: p.id, name: p.name, emp: p.employee_id, ...s, mandatory_open: items.filter((i) => i.mandatory && i.state !== 'completed' && i.state !== 'closed').length });
    }
    const upcoming = ids.length ? await Db.all(`SELECT t.title, t.id, MIN(s.session_date) AS next_date, COUNT(DISTINCT p.user_id) AS people FROM trainings t
      JOIN training_sessions s ON s.training_id = t.id AND s.session_date >= ? JOIN training_participants p ON p.training_id = t.id JOIN users u ON u.id = p.user_id
      WHERE t.cancelled_at IS NULL AND u.department_id IN (${Db.in(ids)}) GROUP BY t.id ORDER BY next_date LIMIT 20`, [todayStr(), ...ids]) : [];
    return res.view('requests/team', { headed, pending, team, upcoming, approved, STATUS: Requests.STATUS });
  },

  queue: async (req, res) => {
    const tab = ['hr_pending', 'verify_pending', 'hod_pending', 'approved', 'completed', 'all'].includes(req.str('status')) ? req.str('status') : 'hr_pending';
    const where = tab === 'all' ? "q.status <> 'draft'" : tab === 'approved' ? "q.status IN ('approved','in_progress')" : 'q.status = ?';
    const rows = await Db.all(`SELECT q.*, u.name AS employee, d.name AS department FROM course_requests q JOIN users u ON u.id = q.user_id
      LEFT JOIN departments d ON d.id = q.department_id WHERE ${where} ORDER BY q.updated_at DESC LIMIT 500`, ['all', 'approved'].includes(tab) ? [] : [tab]);
    const counts = Object.fromEntries((await Db.all('SELECT status, COUNT(*) AS n FROM course_requests GROUP BY status')).map((r) => [r.status, Number(r.n)]));
    return res.admin('requests/queue', { title: 'Course requests', rows, tab, counts, STATUS: Requests.STATUS });
  },
};

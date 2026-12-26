/**
 * The three learning channels end to end, with separate accounts. TEST database only: it writes to it directly.
 * Start the app, run e2e_smoke.js on a fresh database, then with the app's DB_* variables set:
 *   BASE=http://127.0.0.1:3100 ADMIN_EMAIL=.. node tests/e2e_learning.js
 */
'use strict';
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const BASE = process.env.BASE;
const ADMIN = process.env.ADMIN_EMAIL;
const ADMIN_PW = process.env.ADMIN_PW || 'Smoke@Test12345';
const TEMP = 'Temp-Passw0rd1!';
const PW = 'Real-Passw0rd2!';
const run = crypto.randomBytes(3).toString('hex');
let failed = 0; let passed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); if (ok) passed++; else failed++; };

function client() {
  let cookie = ''; let csrf = '';
  async function req(method, path, body) {
    const r = await fetch(BASE + path, { method, redirect: 'manual', headers: { cookie }, body });
    const set = r.headers.getSetCookie().find((c) => c.startsWith('ARSLMSSID='));
    if (set) cookie = set.split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer()); const text = buf.toString('utf8');
    const m = /name="_csrf" value="([0-9a-f]+)"/.exec(text);
    if (m) csrf = m[1];
    return { status: r.status, text, buf, location: r.headers.get('location') || '' };
  }
  const get = (p) => req('GET', p);
  const post = async (p, data = {}) => req('POST', p, new URLSearchParams([['_csrf', csrf], ...Object.entries(data).flatMap(([k, v]) => [].concat(v).map((x) => [k, x]))]));
  const upload = (p, buf, name, data = {}) => {
    const f = new FormData(); f.append('_csrf', csrf);
    for (const [k, v] of Object.entries(data)) f.append(k, v);
    if (buf) f.append('file', new Blob([buf]), name);
    return req('POST', p, f);
  };
  const login = async (id, pw) => { await get('/login'); const r = await post('/login', { identifier: id, password: pw }); await get(r.location || '/'); return r; };
  return { get, post, upload, login };
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || process.env.DB_PASS, database: process.env.DB_NAME });
  const val = async (s, a) => { const r = (await db.query(s, a))[0][0]; return r ? Object.values(r)[0] : null; };
  const admin = client();
  await admin.login(ADMIN, ADMIN_PW);
  const roleId = (slug) => val('SELECT id FROM roles WHERE slug = ?', [slug]);

  async function department(key) {
    await admin.get('/admin/org?tab=departments');
    await admin.post('/admin/org/departments', { name: key + run, code: key + run });
    return val('SELECT id FROM departments WHERE name = ?', [key + run]);
  }
  async function person(key, extra = {}, role = 'learner') {
    const emp = key + run; const email = `${key}-${run}@example.com`;
    await admin.get('/admin/users/new');
    await admin.post('/admin/users', { employee_id: emp, name: `${key} ${run}`, email, password: TEMP, 'roles[]': await roleId(role), ...extra });
    const id = await val('SELECT id FROM users WHERE employee_id = ?', [emp]);
    const c = client();
    await c.login(email, TEMP);
    if ((await c.get('/')).status !== 200) await c.post('/account/password', { current: TEMP, password: PW, confirm: PW });
    return { ...c, id, emp, email, name: `${key} ${run}` };
  }

  check('HR role and the suggested categories are set up', !!(await roleId('hr')) && Number(await val("SELECT COUNT(*) FROM course_categories WHERE name IN ('Safety Training','Compliance Training','IT Training')")) === 3);
  const dept = await department('Ops');
  const hr = await person('hr', {}, 'hr');
  const hod = await person('hod', { department_id: dept });
  const emp = await person('emp', { department_id: dept });
  const other = await person('other');
  await admin.get('/admin/org?tab=departments');
  await admin.post(`/admin/org/departments/${dept}/head`, { head_user_id: hod.id });
  check('HOD is saved on the department', Number(await val('SELECT head_user_id FROM departments WHERE id = ?', [dept])) === Number(hod.id));

  // ================================================================ B. course request
  const fields = { title: 'PMP ' + run, provider: 'PMI', training_type: 'professional', mode: 'online', start_date: day(1), end_date: day(20), duration_hours: '35', fee: '40000', currency: 'INR', reason: 'Needed for plant projects' };
  await emp.get('/requests/new');
  let r = await emp.upload('/requests', null, null, { ...fields, end_date: day(-2), then: 'submit' });
  check('request: end before start is refused and the form keeps the values', r.status === 422 && r.text.includes('PMP ' + run));
  r = await emp.upload('/requests', PDF, 'brochure.pdf', { ...fields, then: 'submit' });
  const rid = await val('SELECT id FROM course_requests WHERE user_id = ?', [emp.id]);
  const status = () => val('SELECT status FROM course_requests WHERE id = ?', [rid]);
  check('request: submitted to the HOD', await status() === 'hod_pending', await status());
  await emp.upload('/requests', null, null, { ...fields, then: 'submit' });
  check('request: the same course cannot be requested twice', Number(await val('SELECT COUNT(*) FROM course_requests WHERE user_id = ?', [emp.id])) === 1);
  check('request: the HOD is notified', Number(await val("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND url = ?", [hod.id, '/requests/' + rid])) === 1);
  await emp.get('/requests/' + rid);
  r = await emp.post(`/requests/${rid}/action`, { action: 'hod_approve' });
  check('request: no self-approval', r.status === 403 && await status() === 'hod_pending');
  await other.get('/');
  r = await other.get('/requests/' + rid);
  check('request: a stranger cannot open it', r.status === 404);
  r = await other.post(`/requests/${rid}/action`, { action: 'hod_approve' });
  check('request: a stranger cannot approve it', r.status === 403);
  await hr.get('/requests/' + rid);
  await hr.post(`/requests/${rid}/action`, { action: 'hr_approve' });
  check('request: HR cannot act before the HOD', await status() === 'hod_pending');
  r = await hod.get('/team');
  check('HOD: team page lists the pending request and only own people', r.status === 200 && r.text.includes('PMP ' + run) && r.text.includes(emp.name) && !r.text.includes(other.name));
  await hod.get('/requests/' + rid);
  await hod.post(`/requests/${rid}/action`, { action: 'hod_return', remarks: '' });
  check('request: returning needs remarks', await status() === 'hod_pending');
  await hod.post(`/requests/${rid}/action`, { action: 'hod_return', remarks: 'Which project?' });
  check('request: HOD returns for clarification', await status() === 'hod_returned');
  await emp.get(`/requests/${rid}/edit`);
  await emp.upload('/requests/' + rid, null, null, { ...fields, reason: 'Rolling mill upgrade', then: 'submit' });
  check('request: employee resubmits', await status() === 'hod_pending');
  await hod.get('/requests/' + rid);
  await hod.post(`/requests/${rid}/action`, { action: 'hod_approve', remarks: 'Agreed' });
  check('request: HOD approval moves it to HR', await status() === 'hr_pending');
  await hod.post(`/requests/${rid}/action`, { action: 'hr_approve' });
  check('request: HOD cannot give the HR approval', await status() === 'hr_pending');
  await hr.get('/requests/' + rid);
  await hr.post(`/requests/${rid}/action`, { action: 'hr_approve', approved_budget: '35000' });
  check('request: HR approves with a budget', await status() === 'approved' && Number(await val('SELECT approved_budget FROM course_requests WHERE id = ?', [rid])) === 35000);
  await emp.get('/requests/' + rid);
  await emp.post(`/requests/${rid}/action`, { action: 'verify' });
  check('request: employee cannot verify', await status() === 'approved');
  await emp.post(`/requests/${rid}/action`, { action: 'start' });
  r = await emp.upload(`/requests/${rid}/proof`, Buffer.from('MZ not a certificate'), 'virus.pdf', { completion_date: day(0), actual_hours: '30' });
  check('certificate: a wrong file type is refused', await status() === 'in_progress');
  await emp.upload(`/requests/${rid}/proof`, PDF, 'cert.pdf', { completion_date: day(5), actual_hours: '30' });
  check('certificate: a future completion date is refused', await status() === 'in_progress');
  await emp.upload(`/requests/${rid}/proof`, PDF, 'cert.pdf', { completion_date: day(0), actual_hours: '30' });
  check('certificate: submitted for verification', await status() === 'verify_pending');
  r = await emp.get('/learning');
  check('certificate: unverified does not count as completed', Number(await val('SELECT COUNT(*) FROM course_requests WHERE id = ? AND completed_at IS NULL', [rid])) === 1 && r.text.includes('Certificate awaiting verification'));
  await hr.get('/requests/' + rid);
  await hr.post(`/requests/${rid}/action`, { action: 'verify_reject' });
  check('certificate: rejection needs a reason', await status() === 'verify_pending');
  await hr.post(`/requests/${rid}/action`, { action: 'verify_reject', remarks: 'Name is missing' });
  await emp.get('/requests/' + rid);
  await emp.upload(`/requests/${rid}/proof`, PDF, 'cert2.pdf', { completion_date: day(0), actual_hours: '32' });
  check('certificate: resubmission keeps the first one', await status() === 'verify_pending' && Number(await val("SELECT COUNT(*) FROM course_request_files WHERE request_id = ? AND kind = 'certificate'", [rid])) === 2);
  await hr.get('/requests/' + rid);
  await hr.post(`/requests/${rid}/action`, { action: 'verify' });
  check('certificate: HR verifies and the request completes', await status() === 'completed');
  const fid = await val("SELECT MAX(id) FROM course_request_files WHERE request_id = ?", [rid]);
  const stored = await val('SELECT path FROM course_request_files WHERE id = ?', [fid]);
  check('certificate: the file is also kept in the database', Number(await val('SELECT COUNT(*) FROM stored_file_chunks WHERE path = ?', [stored])) >= 1);
  if (process.env.STORAGE_DIR) require('fs').rmSync(require('path').join(process.env.STORAGE_DIR, stored), { force: true }); // what publishing does
  r = await emp.get(`/requests/${rid}/files/${fid}`);
  check('certificate: still downloads after the disk copy is gone', r.status === 200 && r.buf.equals(PDF), r.status);
  r = await other.get(`/requests/${rid}/files/${fid}`);
  check('certificate: a stranger cannot download it', r.status === 404);
  check('request: every step is on the history', Number(await val('SELECT COUNT(*) FROM course_request_events WHERE request_id = ?', [rid])) === 11, await val('SELECT GROUP_CONCAT(action) FROM course_request_events WHERE request_id = ?', [rid]));
  check('request: no library course was created from it', Number(await val('SELECT COUNT(*) FROM courses WHERE title = ?', ['PMP ' + run])) === 0);

  // ================================================================ C. HR scheduled training
  r = await emp.get('/admin/training');
  check('training: employees cannot open HR screens', r.status === 403);
  await emp.post('/admin/training', { code: 'X' + run, title: 'x' });
  check('training: employees cannot create training', !(await val('SELECT id FROM trainings WHERE code = ?', ['X' + run])));
  await hr.get('/admin/training/new');
  await hr.post('/admin/training', { code: 'FIRE-' + run, title: 'Fire safety ' + run, trainer_name: 'S. Rao', training_type: 'internal', mode: 'classroom', venue: 'Hall ' + run, min_attendance_pct: '75', capacity: '3', issue_certificate: '1', require_assessment: '1' });
  const tid = await val('SELECT id FROM trainings WHERE code = ?', ['FIRE-' + run]);
  check('training: HR creates a programme', !!tid);
  const base = '/admin/training/' + tid;
  await hr.get(base);
  await hr.post(base + '/sessions', { session_date: day(0), start_time: '09:00', end_time: '11:00' });
  await hr.post(base + '/sessions', { session_date: day(0), start_time: '10:00', end_time: '12:00' });
  await hr.post(base + '/sessions', { session_date: day(0), start_time: '14:00', end_time: '13:00' });
  const sessionCount = () => val('SELECT COUNT(*) FROM training_sessions WHERE training_id = ?', [tid]);
  check('training: overlapping and backwards sessions are refused', Number(await sessionCount()) === 1);
  await hr.post(base + '/sessions', { session_date: day(7), start_time: '09:00', end_time: '11:00' });
  const [sess] = await db.query('SELECT id FROM training_sessions WHERE training_id = ? ORDER BY session_date', [tid]);
  r = await hr.get(`${base}/nominate?by=department&department_id=${dept}`);
  check('training: nomination preview shows who will be added', r.status === 200 && r.text.includes(emp.name) && r.text.includes(hod.name) && !r.text.includes(other.name));
  await hr.post(base + '/nominate', { users: [emp.id, hod.id] });
  await hr.post(base + '/nominate', { users: [emp.id] });
  const people = () => val('SELECT COUNT(*) FROM training_participants WHERE training_id = ?', [tid]);
  check('training: no duplicate nomination', Number(await people()) === 2);
  await hr.post(base + '/nominate', { users: [other.id, hr.id] });
  check('training: capacity is enforced', Number(await people()) === 2);
  check('training: participants are notified', Number(await val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND url = ?', [emp.id, '/training/' + tid])) >= 1);
  const pid = await val('SELECT id FROM training_participants WHERE training_id = ? AND user_id = ?', [tid, emp.id]);
  await emp.get('/training/' + tid);
  r = await emp.post(`${base}/attendance/${sess[0].id}`, { ['s' + emp.id]: 'present' });
  check('attendance: employees cannot mark themselves', r.status === 403 && Number(await val('SELECT COUNT(*) FROM training_attendance')) >= 0 && !(await val('SELECT status FROM training_attendance WHERE session_id = ? AND user_id = ?', [sess[0].id, emp.id])));
  await hr.get(`${base}/attendance/${sess[0].id}`);
  await hr.post(`${base}/attendance/${sess[1].id}`, { ['s' + emp.id]: 'present' });
  check('attendance: a future session cannot be marked', !(await val('SELECT status FROM training_attendance WHERE session_id = ?', [sess[1].id])));
  await hr.post(`${base}/attendance/${sess[0].id}`, { ['s' + emp.id]: 'late', ['s' + hod.id]: 'absent' });
  await hr.post(`${base}/attendance/${sess[0].id}`, { ['s' + emp.id]: 'present', ['r' + emp.id]: 'arrived before start', ['s' + hod.id]: 'absent' });
  check('attendance: corrections are audited', Number(await val('SELECT COUNT(*) FROM training_attendance_log WHERE session_id = ? AND user_id = ?', [sess[0].id, emp.id])) === 2);
  const state = () => val('SELECT completion_status FROM training_participants WHERE id = ?', [pid]);
  check('completion: attendance alone does not complete', await state() === 'pending');
  await hr.get(base);
  await hr.post(`${base}/participants/${pid}/complete`, { status: 'completed', assessment_passed: '1', outcome: '' });
  check('completion: refused while a session is still to come', await state() === 'pending');
  // the second day arrives
  await db.query('UPDATE training_sessions SET session_date = ? WHERE id = ?', [day(-1), sess[1].id]);
  await hr.post(`${base}/participants/${pid}/complete`, { status: 'completed', assessment_passed: '1', outcome: '' });
  check('completion: refused below the attendance rule (50% of 75%)', await state() === 'pending');
  await hr.post(`${base}/attendance/${sess[1].id}`, { ['s' + emp.id]: 'present' });
  await hr.post(`${base}/participants/${pid}/complete`, { status: 'completed', assessment_passed: '0', outcome: '' });
  check('completion: refused without a passed assessment', await state() === 'pending');
  await hr.post(`${base}/participants/${pid}/complete`, { status: 'completed', assessment_passed: '1', assessment_score: '82', outcome: 'Can use extinguishers' });
  check('completion: HR confirms once the rules are met', await state() === 'completed' && !!(await val('SELECT certificate_no FROM training_participants WHERE id = ?', [pid])));
  await hr.post(`${base}/attendance/${sess[0].id}`, { ['s' + emp.id]: 'absent' });
  check('completion: confirmed attendance cannot be changed silently', await val('SELECT status FROM training_attendance WHERE session_id = ? AND user_id = ?', [sess[0].id, emp.id]) === 'present');
  r = await emp.get(`/training/${tid}/certificate/${pid}`);
  check('training: certificate PDF for the participant', r.status === 200 && r.buf.subarray(0, 4).toString() === '%PDF');
  r = await other.get(`/training/${tid}/certificate/${pid}`);
  check('training: certificate is private', r.status === 404);
  await emp.get('/training/' + tid);
  await emp.post(`/training/${tid}/feedback`, { rating: '4', comment: 'Useful' });
  check('training: employee feedback is saved', Number(await val('SELECT employee_rating FROM training_participants WHERE id = ?', [pid])) === 4);
  r = await hr.get(base + '/export');
  check('training: attendance export', r.status === 200 && r.text.includes(emp.emp) && r.text.includes('completed'));
  r = await emp.get('/training/calendar');
  check('training: calendar shows own sessions', r.status === 200 && r.text.includes('Fire safety ' + run));
  r = await other.get('/training/calendar');
  check('training: calendar hides other people’s sessions', r.status === 200 && !r.text.includes('Fire safety ' + run));
  await hr.get(base);
  await hr.post(base + '/cancel', { reason: 'too late' });
  check('training: a training with completions cannot be cancelled', !(await val('SELECT cancelled_at FROM trainings WHERE id = ?', [tid])));

  // ================================================================ A. learning library
  await admin.get('/admin/courses/new');
  await admin.post('/admin/courses', { code: 'LIB' + run, title: 'Housekeeping ' + run, difficulty: 'beginner', objectives: 'Keep aisles clear' });
  const cid = await val('SELECT id FROM courses WHERE code = ?', ['LIB' + run]);
  await admin.post(`/admin/courses/${cid}/modules`, { title: 'M' });
  const mod = await val('SELECT id FROM course_modules WHERE course_id = ?', [cid]);
  for (const t of ['Text', 'Video link']) await admin.post(`/admin/courses/${cid}/lessons`, { title: t, module_id: mod });
  const [ls] = await db.query('SELECT id FROM lessons WHERE course_id = ? ORDER BY sort_order', [cid]);
  await admin.get('/admin/lessons/' + ls[0].id);
  await admin.post('/admin/lessons/' + ls[0].id, { title: 'Text', module_id: mod, status: 'published', body: 'Store coils on racks.' });
  await admin.post('/admin/lessons/' + ls[1].id, { title: 'Video link', module_id: mod, status: 'published', video_url: 'https://evil.example.com/watch?v=abcdefghijk' });
  check('library: only YouTube or Vimeo links are accepted', !(await val('SELECT video_url FROM lessons WHERE id = ?', [ls[1].id])));
  await admin.post('/admin/lessons/' + ls[1].id, { title: 'Video link', module_id: mod, status: 'published', video_url: 'https://youtu.be/abcdefghijk' });
  await admin.post(`/admin/courses/${cid}/reorder`, { module_id: mod, order: `${ls[1].id},${ls[0].id}` });
  check('library: lessons can be reordered', Number(await val('SELECT id FROM lessons WHERE course_id = ? ORDER BY sort_order LIMIT 1', [cid])) === Number(ls[1].id));
  await admin.post(`/admin/courses/${cid}/status`, { to: 'published' });
  await admin.post(`/admin/courses/${cid}/assign`, { target_type: 'all' });
  r = await emp.get('/course/' + cid);
  check('library: course shows its objectives', r.text.includes('Keep aisles clear'));
  r = await emp.get('/lesson/' + ls[1].id);
  check('library: video link plays in the no-cookie player', r.text.includes('https://www.youtube-nocookie.com/embed/abcdefghijk'));
  await emp.get('/lesson/' + ls[0].id);
  await emp.post(`/lesson/${ls[0].id}/complete`);
  const lessonDone = (l) => val('SELECT completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [emp.id, l]);
  check('library: opening and clicking at once does not complete', !Number(await lessonDone(ls[0].id)));
  await db.query('UPDATE lesson_progress SET opened_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR) WHERE user_id = ?', [emp.id]);
  for (const l of ls) { await emp.get('/lesson/' + l.id); await emp.post(`/lesson/${l.id}/complete`); }
  check('library: course completes and issues a certificate', await val('SELECT status FROM enrollments WHERE user_id = ? AND course_id = ?', [emp.id, cid]) === 'completed' && !!(await val('SELECT id FROM certificates WHERE user_id = ? AND course_id = ?', [emp.id, cid])));
  r = await admin.upload(`/admin/lessons/${ls[0].id}/resources`, null);
  check('library: an empty document upload is handled', r.status < 500);

  // ================================================================ one record, reports, roles
  r = await emp.get('/learning');
  check('record: all three channels in one history', ['Housekeeping ' + run, 'PMP ' + run, 'Fire safety ' + run, 'Learning library', 'Course request', 'HR training'].every((t) => r.text.includes(t)));
  r = await emp.get('/learning?source=HR_SCHEDULED_TRAINING');
  check('record: filter by source', r.text.includes('Fire safety ' + run) && !r.text.includes('PMP ' + run));
  r = await emp.get('/certificates');
  check('record: certificates of all three channels', ['Housekeeping ' + run, 'PMP ' + run, 'Fire safety ' + run].every((t) => r.text.includes(t)));
  r = await hod.get('/people/' + emp.id);
  check('record: HOD sees own team member', r.status === 200 && r.text.includes('PMP ' + run));
  r = await other.get('/people/' + emp.id);
  check('record: a colleague cannot see it', r.status === 404);
  for (const page of ['/', '/learning', '/requests', '/requests/new', '/training', '/courses', '/certificates']) check('employee page ' + page, (await emp.get(page)).status === 200);
  for (const page of ['/admin/learning', '/admin/learning?q=emp', '/admin/requests', '/admin/requests?status=all', '/admin/training', '/admin/training/new', base, base + '/edit', '/training/calendar']) check('HR page ' + page, (await hr.get(page)).status === 200);
  for (const page of ['/admin/learning', '/admin/requests', '/admin/training']) check('employee is refused ' + page, (await emp.get(page)).status === 403);
  for (const name of ['learning', 'requests', 'training', 'attendance']) {
    const csv = await hr.get(`/admin/reports/${name}/export/csv`); const pdf = await hr.get(`/admin/reports/${name}/export/pdf`); const page = await hr.get('/admin/reports/' + name);
    check(`report ${name}: page, CSV and PDF`, page.status === 200 && csv.status === 200 && csv.text.includes(emp.emp) && pdf.buf.subarray(0, 4).toString() === '%PDF', [page.status, csv.status, pdf.status].join(' '));
  }

  await db.end();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

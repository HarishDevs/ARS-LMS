/**
 * Business-rule, boundary and concurrency regression test. TEST database only: it writes to it directly.
 * Start the app, run e2e_smoke.js on a fresh database, then with the app's DB_* and STORAGE_DIR variables set:
 *   BASE=http://127.0.0.1:3100 ADMIN_EMAIL=.. node tests/e2e_rules.js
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
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); if (!ok) failed++; };

function client() {
  let cookie = ''; let csrf = '';
  async function req(method, path, body, headers = {}) {
    const r = await fetch(BASE + path, { method, redirect: 'manual', headers: { cookie, ...headers }, body });
    const set = r.headers.getSetCookie().find((c) => c.startsWith('ARSLMSSID='));
    if (set) cookie = set.split(';')[0];
    const text = await r.text();
    const m = /name="_csrf" value="([0-9a-f]+)"/.exec(text) || /data-csrf="([0-9a-f]+)"/.exec(text);
    if (m) csrf = m[1];
    return { status: r.status, text, location: r.headers.get('location') || '' };
  }
  const get = (p) => req('GET', p);
  const post = (p, data = {}) => req('POST', p, new URLSearchParams([['_csrf', csrf], ...Object.entries(data).flatMap(([k, v]) => [].concat(v).map((x) => [k, x]))]));
  const json = (p, data = {}) => req('POST', p, JSON.stringify(data), { 'content-type': 'application/json', accept: 'application/json', 'x-csrf-token': csrf });
  const upload = (p, field, buf, name, data = {}) => {
    const f = new FormData(); f.append('_csrf', csrf);
    for (const [k, v] of Object.entries(data)) f.append(k, v);
    f.append(field, new Blob([buf]), name);
    return req('POST', p, f);
  };
  const login = async (id, pw) => { await get('/login'); const r = await post('/login', { identifier: id, password: pw }); await get(r.location || '/'); return r; };
  return { req, get, post, json, upload, login };
}

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(2000)]);

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || process.env.DB_PASS, database: process.env.DB_NAME });
  const q = async (s, a) => (await db.query(s, a))[0];
  const val = async (s, a) => { const r = (await q(s, a))[0]; return r ? Object.values(r)[0] : null; };

  const admin = client();
  await admin.login(ADMIN, ADMIN_PW);

  async function person(key, extra = {}) {
    const emp = key + run; const email = `${key}-${run}@example.com`;
    await admin.get('/admin/users/new');
    const role = await val("SELECT id FROM roles WHERE slug = 'learner'");
    await admin.post('/admin/users', { employee_id: emp, name: `${key} ${run}`, email, password: TEMP, 'roles[]': role, ...extra });
    return { emp, email, id: await val('SELECT id FROM users WHERE employee_id = ?', [emp]) };
  }
  async function signIn(p) {
    const c = client();
    await c.login(p.email, TEMP);
    if ((await c.get('/')).status !== 200) await c.post('/account/password', { current: TEMP, password: PW, confirm: PW });
    return c;
  }
  async function course(code, { video = false, assign = true } = {}) {
    await admin.get('/admin/courses/new');
    await admin.post('/admin/courses', { code: code + run, title: `${code} ${run}`, difficulty: 'beginner' });
    const id = await val('SELECT id FROM courses WHERE code = ?', [code + run]);
    await admin.post(`/admin/courses/${id}/modules`, { title: 'M' });
    const mod = await val('SELECT id FROM course_modules WHERE course_id = ?', [id]);
    await admin.post(`/admin/courses/${id}/lessons`, { title: 'L', module_id: mod });
    const lesson = await val('SELECT id FROM lessons WHERE course_id = ?', [id]);
    if (video) {
      await admin.get(`/admin/lessons/${lesson}`);
      await admin.upload(`/admin/lessons/${lesson}/video`, 'video', MP4, 'a.mp4');
      await admin.post(`/admin/lessons/${lesson}`, { title: 'L', status: 'published', module_id: mod });
      await admin.post(`/admin/courses/${id}/status`, { to: 'published' });
      if (assign) await admin.post(`/admin/courses/${id}/assign`, { target_type: 'all' });
    }
    return { id, lesson, mod };
  }
  async function quiz(cid, { title = 'Quiz', questions = 1, link = true } = {}) {
    await admin.get(`/admin/courses/${cid}/assessments`);
    await admin.post(`/admin/courses/${cid}/assessments`, { title, pass_pct: '50', time_limit_minutes: '20' });
    const id = await val('SELECT MAX(id) FROM assessments WHERE course_id = ?', [cid]);
    const ids = [];
    for (let i = 0; i < questions; i++) {
      await admin.post(`/admin/courses/${cid}/questions`, { type: 'single', text: `Q${i} ${title}`, points: '1', 'opt[]': ['yes', 'no'], 'correct[]': '0' });
      ids.push(await val('SELECT MAX(id) FROM questions WHERE course_id = ?', [cid]));
    }
    if (link) {
      await admin.post(`/admin/courses/${cid}/assessments/${id}`, { action: 'link', 'questions[]': ids });
      await admin.post(`/admin/courses/${cid}/assessments/${id}`, { action: 'publish' });
    }
    return { id, ids };
  }
  const attemptId = (r) => (/attempt\/(\d+)/.exec(r.location) || [])[1];

  // ---- answer key
  const a = await course('KEY');
  await admin.get(`/admin/courses/${a.id}/assessments`);
  await admin.post(`/admin/courses/${a.id}/questions`, { type: 'single', text: 'blank first', points: '1', 'opt[]': ['', 'B', 'C', 'D'], 'correct[]': '1' });
  check('blank option keeps the ticked answer', await val("SELECT o.text FROM question_options o JOIN questions q ON q.id = o.question_id WHERE q.course_id = ? AND o.is_correct = 1", [a.id]) === 'B');

  const learner = await person('rule');
  const lc = await signIn(learner);

  // ---- question deleted while someone is taking the test
  const b = await course('DEL', { video: true });
  const bq = await quiz(b.id, { questions: 2 });
  await lc.get(`/assessment/${bq.id}`);
  const started = attemptId(await lc.post(`/assessment/${bq.id}/start`));
  const page = await lc.get(`/attempt/${started}`);
  check('timer is told the seconds left by the server', /data-left="\d+"/.test(page.text));
  await admin.post(`/admin/courses/${b.id}/questions/${bq.ids[1]}/delete`);
  const sub = await lc.post(`/attempt/${started}/submit`, { [`q[${bq.ids[0]}][]`]: '0' });
  check('submit works after a question was deleted', sub.status === 302, String(sub.status));

  // ---- published assessment cannot be emptied
  await admin.post(`/admin/courses/${b.id}/assessments/${bq.id}`, { action: 'link' });
  check('published assessment keeps its questions', Number(await val('SELECT COUNT(*) FROM assessment_questions WHERE assessment_id = ?', [bq.id])) > 0);

  // ---- double start
  const dq = await quiz(b.id, { title: 'Double' });
  await lc.get(`/assessment/${dq.id}`);
  const starts = await Promise.all(Array.from({ length: 6 }, () => lc.post(`/assessment/${dq.id}/start`)));
  check('six simultaneous starts: no server error', starts.every((r) => r.status < 500), starts.map((r) => r.status).join());
  check('six simultaneous starts: one attempt', Number(await val('SELECT COUNT(*) FROM assessment_attempts WHERE assessment_id = ?', [dq.id])) === 1);

  // ---- one video at a time, even for simultaneous requests
  await lc.get('/');
  const plays = await Promise.all(Array.from({ length: 6 }, () => lc.json(`/api/v1/lessons/${b.lesson}/playback`, {})));
  check('six simultaneous players: only one allowed', plays.filter((r) => r.status === 200).length === 1, plays.map((r) => r.status).join());

  // ---- completion after access is removed
  const v = await course('ACC', { video: true });
  await lc.json(`/api/v1/lessons/${v.lesson}/playback`, { takeover: true });
  const sid = await val('SELECT session_uid FROM video_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1', [learner.id]);
  await admin.post(`/admin/courses/${v.id}/status`, { to: 'archived' });
  const beat = await lc.json(`/api/v1/playback/${sid}/heartbeat`, { event: 'ended', position: 1, delta: 1 });
  check('no completion once access is gone', beat.status !== 200 && !(await val('SELECT completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [learner.id, v.lesson])), String(beat.status));

  // ---- revoked automatic assignment stays revoked
  await admin.get('/admin/org?tab=departments');
  await admin.post('/admin/org/departments', { name: 'Rule ' + run });
  const dept = await val('SELECT id FROM departments WHERE name = ?', ['Rule ' + run]);
  const ruled = await person('auto', { department_id: dept });
  const r1 = await course('RUL', { video: true, assign: false });
  await admin.get(`/admin/courses/${r1.id}/access`);
  await admin.post(`/admin/courses/${r1.id}/rules`, { department_id: dept });
  const active = () => val("SELECT COUNT(*) FROM course_assignments WHERE course_id = ? AND target_id = ? AND target_type = 'user' AND revoked_at IS NULL", [r1.id, ruled.id]);
  check('rule assigns the matching person', Number(await active()) === 1);
  await admin.post(`/admin/assignments/${await val("SELECT id FROM course_assignments WHERE course_id = ? AND target_id = ?", [r1.id, ruled.id])}/revoke`);
  await admin.post(`/admin/courses/${r1.id}/rules`, { department_id: dept });
  check('a revoked automatic assignment does not come back', Number(await active()) === 0);

  // ---- deleting a group must not lift a block
  await admin.get('/admin/org?tab=groups');
  await admin.post('/admin/org/groups', { name: 'Block ' + run });
  const group = await val('SELECT id FROM user_groups WHERE name = ?', ['Block ' + run]);
  await admin.post(`/admin/courses/${r1.id}/assign`, { target_type: 'group', target_id: group, effect: 'deny' });
  await admin.post(`/admin/org/groups/${group}/delete`);
  check('a group used to block access cannot be deleted', !!(await val('SELECT id FROM user_groups WHERE id = ?', [group])));

  // ---- report hours
  await q('INSERT INTO lesson_progress (user_id, lesson_id, course_id, watched_seconds) VALUES (?,?,?,3600) ON DUPLICATE KEY UPDATE watched_seconds = 3600', [ruled.id, b.lesson, b.id]);
  await q("INSERT IGNORE INTO enrollments (user_id, course_id, status) VALUES (?,?,'in_progress'), (?,?,'in_progress')", [ruled.id, b.id, ruled.id, v.id]);
  const csv = (await admin.get('/admin/reports/employees/export/csv')).text.split('\n').find((l) => l.includes(ruled.emp)) || '';
  check('hours are not multiplied by the number of courses', /(^|,)"?1(\.0+)?"?\s*$/.test(csv.trim()), csv);

  // ---- boundary values
  await admin.get(`/admin/courses/${r1.id}/edit`);
  const big = await admin.post(`/admin/courses/${r1.id}/edit`, { code: 'RUL' + run, title: 'RUL', difficulty: 'beginner', certificate_validity_days: '5000000' });
  check('impossible certificate validity is refused', big.status === 422, String(big.status));
  const huge = await admin.post(`/admin/courses/${r1.id}/edit`, { code: 'RUL' + run, title: 'RUL', difficulty: 'beginner', duration_minutes: '99999999999', category_id: '999999', trainer_id: '999999' });
  check('out-of-range course numbers and ids are refused', huge.status === 422, String(huge.status));
  const count = () => val('SELECT COUNT(*) FROM course_assignments WHERE course_id = ?', [r1.id]);
  const before = await count();
  const bad1 = await admin.post(`/admin/courses/${r1.id}/assign`, { target_type: 'all', due_at: '2026-13-45' });
  const bad2 = await admin.post(`/admin/courses/${r1.id}/assign`, { target_type: 'all', starts_at: '2027-05-01', expires_at: '2027-04-01' });
  check('impossible dates are refused', bad1.status < 500 && bad2.status < 500 && await count() === before, `${bad1.status} ${bad2.status}`);
  await admin.post(`/admin/courses/${r1.id}/questions`, { type: 'single', text: 'p', points: '100000', 'opt[]': ['a', 'b'], 'correct[]': '0' });
  const many = await admin.post(`/admin/courses/${r1.id}/assessments`, { title: 't', pass_pct: '50', max_attempts: '99999999999' });
  check('huge marks and attempt counts do not crash', many.status < 500, String(many.status));

  // ---- prerequisite loop
  const p1 = await course('PA'); const p2 = await course('PB');
  await admin.get(`/admin/courses/${p1.id}/edit`);
  await admin.post(`/admin/courses/${p1.id}/edit`, { code: 'PA' + run, title: 'PA', difficulty: 'beginner', 'prereq[]': p2.id });
  const loop = await admin.post(`/admin/courses/${p2.id}/edit`, { code: 'PB' + run, title: 'PB', difficulty: 'beginner', 'prereq[]': p1.id });
  check('two courses cannot require each other', loop.status === 422 && Number(await val('SELECT COUNT(*) FROM course_prerequisites WHERE course_id = ?', [p2.id])) === 0, String(loop.status));

  // ---- CSV update keeps what the file does not mention
  await admin.get('/admin/users/import');
  await admin.upload('/admin/users/import', 'csv', `employee_id,name,email\n${ruled.emp},Renamed,${ruled.email}\n`, 'u.csv');
  const kept = (await q('SELECT name, department_id FROM users WHERE id = ?', [ruled.id]))[0];
  check('CSV update keeps the department', kept.name === 'Renamed' && Number(kept.department_id) === Number(dept), JSON.stringify(kept));
  await admin.get('/admin/users/import');
  const long = await admin.upload('/admin/users/import', 'csv', `employee_id,name,email,mobile\nZ${run},Z,z-${run}@example.com,${'9'.repeat(60)}\n`, 'u.csv');
  check('over-long CSV value is reported with its line', long.status === 422 && long.text.includes('Line 2'), String(long.status));

  // ---- assigning a draft course tells people when it is published
  const d = await course('PUB');
  await admin.get(`/admin/courses/${d.id}/access`);
  await admin.post(`/admin/courses/${d.id}/assign`, { target_type: 'user', employee_ids: ruled.emp });
  await admin.get(`/admin/lessons/${d.lesson}`);
  await admin.upload(`/admin/lessons/${d.lesson}/video`, 'video', MP4, 'a.mp4');
  await admin.post(`/admin/lessons/${d.lesson}`, { title: 'L', status: 'published', module_id: d.mod });
  await admin.post(`/admin/courses/${d.id}/status`, { to: 'published' });
  check('publishing notifies the people already assigned', !!(await val("SELECT id FROM notifications WHERE user_id = ? AND url = ?", [ruled.id, '/course/' + d.id])));

  // ---- malformed requests are refused, not crashed on
  check('broken cookie is not a server error', (await fetch(BASE + '/login', { headers: { cookie: 'a=%' } })).status === 200);
  const broken = await fetch(BASE + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  check('broken JSON is a 400', broken.status === 400, String(broken.status));
  check('broken address is a 400 or 404', [400, 404].includes((await fetch(BASE + '/verify/%E0%A4%A')).status));
  await admin.get('/admin/courses/new');
  const arr = await admin.post('/admin/courses', { code: 'ARR' + run, title: 'x', difficulty: 'beginner', 'description[]': ['a', 'b'] });
  check('a list where text is expected is refused', arr.status < 500, String(arr.status));
  await admin.get(`/admin/courses/${r1.id}/access`);
  await admin.post(`/admin/courses/${r1.id}/rules`, { department_id: dept, due_days: '9999999' });
  check('impossible rule due days are not saved', !(await val('SELECT id FROM assignment_rules WHERE due_days > 3650')));
  check('a rule can be removed from the screen', /\/rules\/\d+\/delete/.test((await admin.get(`/admin/courses/${r1.id}/access`)).text));

  // ---- the last Super Admin cannot be demoted
  const boss = (await q('SELECT id, employee_id, name, email FROM users WHERE email = ?', [ADMIN]))[0];
  await admin.get(`/admin/users/${boss.id}`);
  await admin.post(`/admin/users/${boss.id}`, { employee_id: boss.employee_id, name: boss.name, email: boss.email, 'roles[]': await val("SELECT id FROM roles WHERE slug = 'learner'") });
  check('the only Super Admin keeps the role', !!(await val("SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.slug = 'super_admin'", [boss.id])));

  // ---- a background check does not keep an idle session alive
  await lc.get('/');
  await q('UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP() - INTERVAL 10 MINUTE WHERE user_id = ?', [learner.id]);
  await lc.get('/api/v1/notifications');
  check('notification poll does not extend the session', Number(await val('SELECT MIN(TIMESTAMPDIFF(SECOND, last_seen_at, UTC_TIMESTAMP())) FROM user_sessions WHERE user_id = ?', [learner.id])) > 300);

  // ---- old reset links die with the old password
  const token = crypto.randomBytes(32).toString('hex');
  await q('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?,?,UTC_TIMESTAMP() + INTERVAL 1 HOUR)', [learner.id, crypto.createHash('sha256').update(token).digest('hex')]);
  await lc.get('/account/password');
  await lc.post('/account/password', { current: PW, password: PW + 'x', confirm: PW + 'x' });
  const anon = client();
  await anon.get('/reset/' + token);
  const reuse = await anon.post('/reset/' + token, { password: PW + 'z', confirm: PW + 'z' });
  check('reset link is dead after a password change', reuse.status === 400, String(reuse.status));

  // ---- no reminders for people who are blocked from the course
  const w = await course('REM', { video: true, assign: false });
  await admin.get(`/admin/courses/${w.id}/access`);
  await admin.post(`/admin/courses/${w.id}/assign`, { target_type: 'user', employee_ids: [ruled.emp], due_at: '2020-01-01', mandatory: '1' });
  await admin.post(`/admin/courses/${w.id}/assign`, { target_type: 'user', employee_ids: [ruled.emp], effect: 'deny' });
  await require('../src/worker').tick();
  check('no overdue reminder when access is blocked', !(await val("SELECT id FROM notifications WHERE user_id = ? AND type = 'overdue' AND url = ?", [ruled.id, '/course/' + w.id])));
  check('blocked person is not listed as pending', !(await admin.get('/admin/reports/pending/export/csv')).text.split('\n').some((l) => l.includes(ruled.emp) && l.includes('REM ' + run)));

  // ---- the same thing saved many times at once
  await admin.get('/admin/users/new');
  const dup = await Promise.all(Array.from({ length: 8 }, () => admin.post('/admin/users', { employee_id: 'DUP' + run, name: 'd', email: `dup-${run}@example.com`, password: TEMP })));
  check('simultaneous duplicate users: one row, no server error', dup.every((r) => r.status < 500) && Number(await val('SELECT COUNT(*) FROM users WHERE employee_id = ?', ['DUP' + run])) === 1, dup.map((r) => r.status).join());
  const c2 = await course('SAME');
  await admin.get(`/admin/courses/${c2.id}/access`);
  await Promise.all(Array.from({ length: 8 }, () => admin.post(`/admin/courses/${c2.id}/assign`, { target_type: 'all' })));
  check('simultaneous identical assignments are stored once', Number(await val('SELECT COUNT(*) FROM course_assignments WHERE course_id = ?', [c2.id])) === 1);
  await Promise.all(Array.from({ length: 8 }, () => admin.post(`/admin/courses/${c2.id}/modules`, { title: 'n' })));
  check('simultaneous new modules get their own positions', Number(await val('SELECT COUNT(*) - COUNT(DISTINCT sort_order) FROM course_modules WHERE course_id = ?', [c2.id])) === 0);
  const vers = await Promise.all(Array.from({ length: 8 }, () => admin.post(`/admin/courses/${c2.id}/version`)));
  check('simultaneous new versions: no server error', vers.every((r) => r.status < 500), vers.map((r) => r.status).join());

  await db.end();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

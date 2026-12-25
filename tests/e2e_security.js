/**
 * Access-control regression test against a running app on a TEST database.
 * Run after e2e_smoke.js (which leaves the administrator on password Smoke@Test12345):
 *   BASE=http://127.0.0.1:3100 ADMIN_EMAIL=.. node tests/e2e_security.js
 */
'use strict';
const crypto = require('crypto');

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
  const get = (p, h) => req('GET', p, undefined, h);
  const post = (p, data = {}, h = {}) => req('POST', p, new URLSearchParams([['_csrf', csrf], ...Object.entries(data).flatMap(([k, v]) => [].concat(v).map((x) => [k, x]))]), h);
  const login = async (id, pw) => { await get('/login'); const r = await post('/login', { identifier: id, password: pw }); await get(r.location || '/'); return r; };
  return { req, get, post, login, csrf: () => csrf };
}

const option = (html, select, label) => (new RegExp(`name="${select}"[\\s\\S]*?<option value="(\\d+)"[^>]*>${label}`).exec(html) || [])[1];
const role = (html, label) => (new RegExp(`name="roles\\[\\]" value="(\\d+)"[^>]*>\\s*${label}`).exec(html) || [])[1];

(async () => {
  const admin = client();
  await admin.login(ADMIN, ADMIN_PW);
  await admin.get('/admin/org?tab=departments');
  await admin.post('/admin/org/departments', { name: 'Own ' + run });
  await admin.post('/admin/org/departments', { name: 'Other ' + run });
  let form = (await admin.get('/admin/users/new')).text;
  const own = option(form, 'department_id', 'Own ' + run);
  const other = option(form, 'department_id', 'Other ' + run);
  check('setup: departments', own && other);

  const people = {};
  async function make(key, roleLabel, dept) {
    const emp = key + run; const email = `${key}-${run}@example.com`;
    await admin.get('/admin/users/new');
    await admin.post('/admin/users', { employee_id: emp, name: `${key} ${run}`, email, password: TEMP, department_id: dept, 'roles[]': role(form, roleLabel) });
    const list = (await admin.get('/admin/users?q=' + emp)).text;
    people[key] = { emp, email, id: (/\/admin\/users\/(\d+)"/.exec(list) || /\/admin\/users\/(\d+)\//.exec(list) || [])[1] };
  }
  await make('lms', 'LMS Administrator', own);
  await make('head', 'Department Administrator', own);
  await make('trainer', 'Trainer', own);
  await make('mine', 'Employee', own);
  await make('theirs', 'Employee', other);
  check('setup: users', Object.values(people).every((p) => p.id), JSON.stringify(people));
  const superId = (/\/admin\/users\/(\d+)/.exec((await admin.get('/admin/users?q=' + encodeURIComponent(ADMIN))).text) || [])[1];

  async function signIn(key) {
    const c = client();
    await c.login(people[key].email, TEMP);
    await c.post('/account/password', { current: TEMP, password: PW, confirm: PW });
    return c;
  }

  // forced password change must block changes, not just page views
  const fresh = client();
  await fresh.login(people.mine.email, TEMP);
  const blocked = await fresh.post('/notifications/read');
  check('temporary password: POST is refused', blocked.location.endsWith('/account/password'), `${blocked.status} ${blocked.location}`);

  // a lower administrator cannot take over a higher one
  const lms = await signIn('lms');
  await lms.get('/admin/users');
  for (const [name, path, data] of [['reset password', 'reset-password', {}], ['deactivate', 'status?status=inactive', {}], ['sign out', 'revoke-sessions', {}]]) {
    const r = await lms.post(`/admin/users/${superId}/${path}`, data);
    check(`LMS admin cannot ${name} a Super Admin`, r.status === 403, String(r.status));
  }
  const edit = await lms.post(`/admin/users/${superId}`, { employee_id: 'ADMIN001', name: 'x', email: 'attacker@example.com', password: PW });
  check('LMS admin cannot edit a Super Admin', edit.status === 403, String(edit.status));
  await lms.get('/admin/users/import');
  const fd = new FormData();
  fd.append('_csrf', lms.csrf());
  fd.append('csv', new Blob([`employee_id,name,email\nADMIN001,x,attacker-${run}@example.com\n`]), 'u.csv');
  const imp = await lms.req('POST', '/admin/users/import', fd);
  check('CSV import cannot change a Super Admin', imp.status === 422, String(imp.status));
  check('Super Admin still signs in', (await client().login(ADMIN, ADMIN_PW)).status === 302);

  // department administrator stays inside the department
  await admin.get('/admin/courses/new');
  const made = await admin.post('/admin/courses', { code: 'SEC' + run, title: 'Sec ' + run, difficulty: 'beginner', trainer_id: people.trainer.id });
  const course = (/courses\/(\d+)/.exec(made.location) || [])[1];
  check('setup: course', course, made.location);
  const head = await signIn('head');
  const count = async () => (await admin.get(`/admin/courses/${course}/access`)).text.split('/revoke').length - 1;
  await head.get(`/admin/courses/${course}/access`);
  await head.post(`/admin/courses/${course}/assign`, { target_type: 'all' });
  await head.post(`/admin/courses/${course}/assign`, { target_type: 'user', employee_ids: people.theirs.emp });
  await head.post(`/admin/courses/${course}/assign`, { target_type: 'department', target_id: other });
  check('department admin cannot assign outside the department', await count() === 0);
  await head.post(`/admin/courses/${course}/assign`, { target_type: 'user', employee_ids: people.mine.emp });
  check('department admin can assign inside the department', await count() === 1);
  const csv = (await head.get('/admin/reports/employees/export/csv')).text;
  check('department report lists own people only', csv.includes(people.mine.emp) && !csv.includes(people.theirs.emp));

  // trainer previews the course they teach
  const trainer = await signIn('trainer');
  const preview = await trainer.get('/course/' + course);
  check('trainer can preview own draft course', preview.status === 200, String(preview.status));

  // learner is kept out
  const mine = await signIn('mine');
  check('learner: admin page is 403', (await mine.get('/admin/users')).status === 403);
  check('anonymous: API is 401', (await client().get('/api/v1/me')).status === 401);
  check('POST without CSRF token is refused', (await client().req('POST', '/login', new URLSearchParams({ identifier: ADMIN }))).status === 419);
  await mine.get('/notifications');
  const redirect = await mine.post('/notifications/read', { next: '/\\evil.example' });
  check('no open redirect', !redirect.location.includes('evil'), redirect.location);
  const big = new FormData(); big.append('video', new Blob([Buffer.alloc(1024)]), 'a.mp4');
  const anon = await client().req('POST', '/admin/lessons/1/video', big);
  check('anonymous upload is turned away before it is stored', [302, 401].includes(anon.status), String(anon.status));

  // two-factor codes cannot be guessed without limit
  await mine.get('/account'); await mine.post('/account/2fa/setup');
  const secret = (/<code[^>]*>([A-Z2-7]{16,})<\/code>/.exec((await mine.get('/account')).text) || [])[1];
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const key = Buffer.from([...(secret || '')].map((c) => A.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g)?.map((b) => parseInt(b, 2)) || []);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(msg).digest(); const o = h[h.length - 1] & 15;
  await mine.post('/account/2fa/enable', { code: String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0') });
  const guess = client();
  await guess.login(people.mine.email, PW);
  let last = 0;
  for (let i = 0; i < 8 && last !== 429; i++) last = (await guess.post('/login/2fa', { code: '000000' })).status;
  check('two-factor guessing is locked out', last === 429, String(last));

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

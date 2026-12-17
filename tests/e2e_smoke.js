'use strict';
/**
 * End-to-end smoke test against a running server + migrated DB (not part of `npm test`).
 *   BASE=http://127.0.0.1:3100 ADMIN_EMAIL=.. ADMIN_PASS=.. node tests/e2e_smoke.js
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
let jar = '';
const setCookie = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k] = kv.split('='); jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(/=\s*$/.test(kv) ? [] : [kv]).join('; '); } };
async function req(path, opt = {}) {
  const res = await fetch(BASE + path, { redirect: 'manual', ...opt, headers: { cookie: jar, ...(opt.headers || {}) } });
  setCookie(res); return res;
}
const csrfOf = (html) => (/name="_csrf" value="([^"]+)"/.exec(html) || [])[1];
const form = (o) => new URLSearchParams(o).toString();
const post = (path, o) => req(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(o) });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  let r = await req('/login'); let html = await r.text();
  ok(r.status === 200 && html.includes('<form'), 'GET /login renders');
  r = await post('/login', { _csrf: csrfOf(html), identifier: process.env.ADMIN_EMAIL, email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASS });
  ok(r.status === 302, 'login redirects (' + r.status + ' -> ' + r.headers.get('location') + ')');
  r = await req('/account/password'); html = await r.text();
  ok(r.status === 200, 'forced password-change page');
  const NEWPW = 'Smoke@Test12345';
  r = await post('/account/password', { _csrf: csrfOf(html), current: process.env.ADMIN_PASS, current_password: process.env.ADMIN_PASS, password: NEWPW, new_password: NEWPW, password_confirm: NEWPW, password_confirmation: NEWPW, confirm: NEWPW });
  ok([302, 303].includes(r.status), 'password changed (' + r.status + ')');
  const pages = ['/', '/courses', '/certificates', '/notifications', '/account', '/admin', '/admin/users', '/admin/users/new', '/admin/users/import', '/admin/org', '/admin/roles', '/admin/roles/new',
    '/admin/categories', '/admin/settings', '/admin/audit', '/admin/announce', '/admin/reports', '/admin/reports/departments', '/admin/media', '/admin/courses', '/admin/courses/new',
    '/manifest.webmanifest', '/offline', '/healthz', '/api/v1/me', '/api/v1/courses', '/sw.js', '/assets/css/app.css', '/assets/js/app.js'];
  for (const p of pages) {
    r = await req(p); const t = await r.text();
    ok(r.status === 200 && (p.startsWith('/assets') || p === '/sw.js') || r.status === 200 && !/undefined|\[object |NaN|<%/.test(t.replace(/typeof [a-z]+ !== 'undefined'/g, '')), `GET ${p} -> ${r.status}`);
  }
  r = await req('/nope'); ok(r.status === 404, '404 page');
  r = await req('/.env'); ok(r.status === 404, '/.env not served');
  r = await req('/src/server.js'); ok(r.status === 404, '/src not served');
  r = await post('/admin/org/departments', { name: 'x' }); ok(r.status === 419, 'POST without CSRF -> 419');
  html = await (await req('/admin')).text();
  r = await post('/logout', { _csrf: csrfOf(html) }); ok(r.status === 302, 'logout');
  r = await req('/admin'); ok(r.status === 302 && /login/.test(r.headers.get('location')), 'anonymous /admin redirects to login');
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();

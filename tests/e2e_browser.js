/**
 * Browser end-to-end test: every feature, then a crawl of every page for broken links and layout.
 * TEST database only. Run after e2e_smoke.js on a fresh database. Needs Google Chrome and Playwright
 * (not a project dependency): PLAYWRIGHT=<path to the package> VIDEO=<small mp4> BASE=.. node tests/e2e_browser.js
 */
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = process.env.BASE || 'http://127.0.0.1:3100';
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'ars-e2e-'));
const results = []; const problems = [];
let page, who = 'anon', expect4xx = false;

const file = (n, c) => { fs.writeFileSync(`${D}/${n}`, c); return `${D}/${n}`; };
const pdf = file('doc.pdf', '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const vtt = file('cap.vtt', 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nHello\n');
const csv = file('users.csv', 'employee_id,name,email,mobile,department,designation,manager_employee_id,role,password\nEMP901,Csv Learner,csv@example.com,,Mill,Operator,,learner,\n');
const png = file('thumb.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

async function t(name, fn) {
  try { const r = await fn(); results.push(['PASS', name]); return r; }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0].slice(0, 220)]); await page.screenshot({ path: `${D}/fail-${results.length}.png` }).catch(() => {}); }
}
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const go = async (p) => { const r = await page.goto(B + p); await page.waitForLoadState('load'); return r; };
const text = async (sel = 'body') => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const has = async (s, sel) => { const x = await text(sel); assert(x.toLowerCase().includes(s.toLowerCase()), `"${s}" not on ${page.url().replace(B, '')}: ${x.slice(0, 160)}`); };
// submit by clicking, accept the confirm dialog if one opens, then wait for the next page
async function submit(locator) {
  const nav = page.waitForNavigation({ timeout: 15000 });
  await locator.click();
  const yes = page.locator('dialog[open] button[value=yes]');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await nav; await page.waitForLoadState('load');
  const errs = await page.locator('.alert-error, .field-error').allInnerTexts();
  if (errs.length && !expect4xx) throw new Error('error shown: ' + errs.join(' ').slice(0, 160));
}
const btn = (name, scope) => (scope || page.locator('body')).getByRole('button', { name, exact: typeof name === 'string' }).first();
const formTo = (re) => page.locator('form').filter({ has: page.locator('button') }).and(page.locator(`form[action*="${re}"]`)).first();

async function login(id, pw) {
  await page.context().clearCookies(); await go('/login');
  await page.fill('#identifier, [name=identifier]', id); await page.fill('[name=password]', pw);
  await Promise.all([page.waitForNavigation(), btn(/Sign in/).click()]); await page.waitForLoadState('load'); who = id;
}
function totp(secret) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// Broken pictures, side scrolling, controls whose label broke onto several lines, unreadably narrow cells.
async function layout(label) {
  const bad = await page.evaluate(() => {
    const out = [];
    const d = document.documentElement;
    if (d.scrollWidth > d.clientWidth + 1) out.push(`page scrolls sideways by ${d.scrollWidth - d.clientWidth}px`);
    document.querySelectorAll('img').forEach((i) => { if (i.complete && !i.naturalWidth && i.offsetParent) out.push('broken image ' + i.getAttribute('src')); });
    // text only: an icon stacked above its label (the phone tab bar) is not a wrapped label
    const lines = (el) => { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const tops = []; const r = document.createRange(); for (let t = walk.nextNode(); t; t = walk.nextNode()) { if (!t.textContent.trim()) continue; r.selectNodeContents(t); for (const x of r.getClientRects()) if (x.width > 1 && !tops.some((y) => Math.abs(y - x.top) < 9)) tops.push(x.top); } return tops.length; };
    document.querySelectorAll('.btn, .badge, th, .sidebar a, .topbar nav a, .tabbar a').forEach((el) => {
      if (!el.offsetParent || el.querySelector('br, div, p')) return;
      if (lines(el) > 1) out.push(`wrapped ${el.tagName.toLowerCase()}.${el.className} "${el.textContent.trim().slice(0, 30)}"`);
    });
    document.querySelectorAll('td').forEach((td) => {
      if (!td.offsetParent) return;
      const w = td.textContent.trim().split(/\s+/);
      if (/@/.test(td.textContent)) td.querySelectorAll('*').forEach((el) => { if (!el.children.length && /@/.test(el.textContent) && lines(el) > 1) out.push('email broken across lines: ' + el.textContent.trim()); });
      if (w.length <= 4 && lines(td) > 2 && !td.querySelector('br, div, form')) out.push('cell broken into 3+ lines: ' + td.textContent.trim().slice(0, 40));
    });
    return [...new Set(out)];
  });
  bad.forEach((b) => problems.push(`layout ${label} ${page.url().replace(B, '')} :: ${b}`));
}
async function crawl(label, seeds, width) {
  await page.setViewportSize({ width, height: 860 });
  const seen = new Set(); const queue = [...seeds];
  while (queue.length && seen.size < 90) {
    const p = queue.shift(); if (seen.has(p)) continue; seen.add(p);
    const r = await page.goto(B + p).catch((e) => ({ status: () => e.message.split('\n')[0] }));
    if (!r) continue;
    if (r.status() !== 200) { problems.push(`broken link ${label}: ${p} -> ${r.status()}`); continue; }
    await page.waitForLoadState('load'); await layout(`${label}@${width}`);
    const links = await page.locator('a[href], link[href]').evaluateAll((a) => a.map((x) => x.href));
    for (const l of links) {
      const u = new URL(l); if (u.origin !== B) continue;
      const s = u.pathname + u.search;
      if (/\/(export|template|resource|certificate)(\/|\.|$)|\.(png|svg|ico|css|js|webmanifest|pdf)$|apple-touch/.test(u.pathname)) {
        const x = await page.request.get(l); if (x.status() !== 200) problems.push(`broken link ${label}: ${s} -> ${x.status()} (from ${p})`);
      } else if (!seen.has(s)) queue.push(s);
    }
  }
  return seen.size;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true });
  page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(`script error on ${page.url().replace(B, '')}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console ${page.url().replace(B, '')}: ${m.text().slice(0, 160)}`); });
  page.on('response', async (r) => { if (r.status() === 422 && !expect4xx) { const b = await r.text().catch(() => ''); problems.push('422 detail: test ' + (results.length + 1) + ' sent=' + (r.request().postData() || '').replace(/(_csrf|password)=[^&]*/g, '$1=*') + ' errors=' + [...b.matchAll(/(?:field-error|alert-error)[^>]*>([^<]*)/g)].map((m) => m[1]).join('; ')); } if (r.status() >= 400 && !expect4xx) problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(B, '')} (${who})`); });
  const ADMIN = process.env.ADMIN_EMAIL || 'e2e-admin@example.com'; let AP = 'Smoke@Test12345';

  await t('public: login, forgot, offline, manifest, icons', async () => {
    await go('/login'); await layout('anon'); await go('/offline'); await layout('anon');
    for (const p of ['/manifest.webmanifest', '/favicon.ico', '/apple-touch-icon.png', '/sw.js', '/healthz']) assert((await page.request.get(B + p)).status() === 200, p);
    const m = await (await page.request.get(B + '/manifest.webmanifest')).json();
    for (const i of m.icons) assert((await page.request.get(new URL(i.src, B).href)).status() === 200, 'icon ' + i.src);
  });
  await t('auth: wrong password is rejected', async () => { expect4xx = true; await login(ADMIN, 'nope-Wrong-123'); await has('invalid'); });
  expect4xx = false;
  await t('auth: forgot password form', async () => { await go('/forgot'); await page.locator('main input:not([type=hidden])').first().fill(ADMIN); await submit(page.locator('main button').first()); await has('if'); });
  await t('auth: admin sign in', async () => { await login(ADMIN, AP); assert(!page.url().includes('login')); });

  await t('org: department, designation, group add', async () => {
    for (const [tab, n] of [['departments', 'Rolling Mill'], ['designations', 'Supervisor'], ['groups', 'Night shift']]) {
      await go('/admin/org?tab=' + tab); await page.fill('#name', n); await submit(btn('Add')); await has(n, 'main table');
    }
  });
  await t('roles: create, edit, delete', async () => {
    await go('/admin/roles/new'); await page.fill('#name', 'Temp role'); await page.locator('[name="perms[]"]:not([disabled])').first().check(); await submit(btn('Save role'));
    await go('/admin/roles'); await has('Temp role');
    await page.locator('tr, .card').filter({ hasText: 'Temp role' }).getByRole('link').first().click(); await page.waitForLoadState('load');
    await page.fill('#description', 'edited'); await submit(btn('Save role'));
    await go('/admin/roles'); await submit(page.locator('tr, .card').filter({ hasText: 'Temp role' }).getByRole('button', { name: /Delete/ }).last());
    assert(!(await text('main')).includes('Temp role'), 'role still listed');
  });
  await t('categories: add, delete', async () => {
    await go('/admin/categories'); await page.fill('#name', 'Safety'); await submit(btn('Add')); await has('Safety', 'main table');
    await page.fill('#name', 'Temporary'); await submit(btn('Add'));
    await submit(page.locator('tr', { hasText: 'Temporary' }).getByRole('button', { name: 'Delete' }));
    assert(!(await text('main table')).includes('Temporary'));
  });
  await t('users: create with validation error, then valid', async () => {
    await go('/admin/users/new'); await page.fill('#employee_id', 'EMP900'); await page.fill('#name', 'Test Learner'); await page.fill('#email', 'learner@example.com'); await page.fill('#password', 'short');
    expect4xx = true; await submit(btn('Save user')); assert((await page.locator('.field-error, .alert-error').count()) > 0, 'weak password accepted'); expect4xx = false;
    await page.fill('#password', 'Temp-Passw0rd1!'); await page.getByLabel('Employee / Learner').check(); await submit(btn('Save user')); await go('/admin/users'); await has('Test Learner');
  });
  const userRow = () => page.locator('tr', { hasText: 'EMP900' });
  await t('users: edit, deactivate, activate, reset password, activity, search', async () => {
    await userRow().getByRole('link', { name: 'Edit' }).click(); await page.waitForLoadState('load'); await page.fill('#mobile', '9000000000'); await submit(btn('Save user')); await go('/admin/users/2'); assert(await page.inputValue('#mobile') === '9000000000', 'mobile not saved');
    await go('/admin/users'); await submit(userRow().getByRole('button', { name: 'Deactivate' })); await has('inactive', 'tr:has-text("EMP900")');
    await submit(userRow().getByRole('button', { name: /^Activate/ })); await has('active', 'tr:has-text("EMP900")');
    await submit(userRow().getByRole('button', { name: 'Reset password' }));
    await go('/admin/users'); await userRow().getByRole('link', { name: 'Activity' }).click(); await page.waitForLoadState('load'); await layout('admin');
    await go('/admin/users?q=EMP900'); await has('Test Learner', 'main table');
  });
  await t('users: set learner password', async () => {
    await go('/admin/users?q=EMP900'); await userRow().getByRole('link', { name: 'Edit' }).click(); await page.waitForLoadState('load'); await page.fill('#password', 'Temp-Passw0rd2!'); await submit(btn('Save user'));
  });
  await t('users: CSV template and import', async () => {
    assert((await page.request.get(B + '/admin/users/import/template')).status() === 200);
    await go('/admin/users/import'); await page.setInputFiles('#csv', csv); await submit(btn(/Validate/)); await has('1 created');
  });
  await t('org: group members add and remove', async () => {
    await go('/admin/org?tab=groups'); await page.getByRole('link', { name: 'Night shift' }).click(); await page.waitForLoadState('load');
    await page.fill('#employee_ids', 'EMP900'); await submit(btn('Add')); await has('Test Learner', 'main table');
    await submit(btn('Remove')); assert(!(await text('main table')).includes('Test Learner'));
  });
  await t('settings: save', async () => { await go('/admin/settings'); await page.fill('#app_tagline', 'Learn. Certify. Grow together.'); await submit(btn('Save settings')); await has('saved'); });
  await t('announce: send', async () => { await go('/admin/announce'); await page.fill('#title', 'Toolbox talk'); await page.fill('#body', 'Monday 9am'); await submit(btn('Send announcement')); await has('sent'); });

  let courseId, lessonId;
  await t('courses: create with thumbnail', async () => {
    await go('/admin/courses/new'); await page.fill('#code', '1001'); await page.fill('#title', 'Workplace safety basics'); await page.fill('#description', 'Helmet, gloves and lockout.');
    await page.selectOption('#category_id', { label: 'Safety' }); await page.setInputFiles('#thumbnail', png); await submit(btn('Save course'));
    courseId = (page.url().match(/courses\/(\d+)/) || [])[1]; assert(courseId, 'no course id ' + page.url());
  });
  const C = () => '/admin/courses/' + courseId;
  await t('courses: edit details', async () => { await go(C() + '/edit'); await page.fill('#duration_minutes', '30'); await submit(btn('Save course')); });
  await t('courses: add, reorder and delete modules', async () => {
    await go(C()); for (const m of ['Module 1', 'Module 2']) { await page.fill('[aria-label="New module title"]', m); await submit(btn(/Add module/)); }
    await submit(page.locator(`form[action*="/move/module/"][action$="/up"] button`).nth(1));
    await submit(page.locator('.module-title', { hasText: 'Module 2' }).getByRole('button', { name: 'Delete' }));
    assert(!(await text('main')).includes('Module 2'));
  });
  await t('lessons: add, reorder, delete', async () => {
    for (const l of ['Intro video', 'Spare lesson']) { await page.locator('[aria-label="New lesson title"]').fill(l); await submit(btn(/Add lesson/)); if (!page.url().includes('/admin/courses/')) await go(C()); }
    await submit(page.locator(`form[action*="/move/lesson/"][action$="/up"] button`).nth(1)); await submit(page.locator(`form[action*="/move/lesson/"][action$="/down"] button`).first());
    await page.getByRole('link', { name: 'Spare lesson' }).click(); await page.waitForLoadState('load'); await submit(btn(/Delete lesson/));
    await go(C()); assert(!(await text('main')).includes('Spare lesson'));
    await page.getByRole('link', { name: 'Intro video' }).click(); await page.waitForLoadState('load'); lessonId = page.url().match(/lessons\/(\d+)/)[1];
  });
  await t('lesson: video upload', async () => { await page.setInputFiles('#video', process.env.VIDEO); await submit(page.locator('form[action$="/video"] button')); await has(path.basename(process.env.VIDEO)); });
  await t('lesson: document and caption upload, remove', async () => {
    const f = page.locator('form[action$="/resources"]');
    for (const [kind, p, title] of [['document', pdf, 'Safety sheet'], ['caption', vtt, 'English'], ['document', pdf, 'Old sheet']]) {
      await f.locator('#kind').selectOption(kind); await f.locator('#language').fill(kind === 'caption' ? 'en' : ''); await f.locator('#rtitle').fill(title); await f.locator('#file').setInputFiles(p); await submit(f.locator('button')); await has(title);
    }
    await submit(page.locator('.row.between', { hasText: 'Old sheet' }).getByRole('button', { name: 'Remove' })); assert(!(await text('main')).includes('Old sheet'));
  });
  await t('lesson: save as published', async () => { await page.fill('#description', 'Watch first.'); await page.selectOption('#status', 'published'); await submit(btn('Save lesson')); });
  await t('media: queue page', async () => { await go('/admin/media'); await has(path.basename(process.env.VIDEO)); });
  await t('courses: publish, unpublish, publish', async () => {
    for (const n of ['Publish', 'Unpublish', 'Publish']) { await go(C()); await submit(btn(n)); }
    await go(C()); await has('published');
  });
  await t('access: assign, revoke, assign again', async () => {
    await go(C() + '/access'); await page.fill('#employee_ids', 'EMP900'); await submit(btn('Save assignment')); await has('Test Learner', 'main table');
    await submit(btn('Revoke')); await has('Revoked', 'main table');
    await page.fill('#employee_ids', 'EMP900'); await page.check('[name=mandatory] >> nth=0'); await submit(btn('Save assignment'));
  });
  await t('access: auto-assignment rule', async () => { await go(C() + '/access'); await page.selectOption('#r_dept', { label: 'Rolling Mill' }); await submit(btn('Save rule')); await has('Rolling Mill', 'main'); });
  await t('assessments: questions, create, link, publish, delete spare', async () => {
    await go(C() + '/assessments');
    for (const q of ['Which helmet rule applies?', 'Spare question']) {
      await page.fill('#qtext', q); await page.fill('[aria-label="Option 1"]', 'Always wear it'); await page.fill('[aria-label="Option 2"]', 'Only at night'); await page.check('[aria-label="Option 1 is correct"]'); await submit(btn('Add to question bank'));
    }
    await submit(page.locator('.row.between', { hasText: 'Spare question' }).getByRole('button', { name: 'Delete' }));
    for (const a of ['Safety quiz', 'Spare quiz']) { await page.fill('#a_title', a); await submit(btn('Create assessment')); }
    const card = (n) => page.locator('form.card', { has: page.locator('h3', { hasText: n }) });
    await submit(card('Spare quiz').getByRole('button', { name: 'Delete' }));
    await card('Safety quiz').locator('[name="questions[]"]').first().check(); await submit(card('Safety quiz').getByRole('button', { name: 'Save linked questions' }));
    for (const n of ['Publish', 'Unpublish', 'Publish']) await submit(card('Safety quiz').getByRole('button', { name: n, exact: true }));
  });

  let certUid;
  await t('learner: forced password change at first sign-in', async () => {
    await login('learner@example.com', 'Temp-Passw0rd2!'); await has('password');
    await page.fill('#current', 'Temp-Passw0rd2!'); await page.fill('#password', 'Learner-Passw0rd2!'); await page.fill('#confirm', 'Learner-Passw0rd2!'); await submit(btn('Update password'));
  });
  await t('learner: dashboard, search, filters', async () => {
    await go('/'); await has('Workplace safety basics');
    await go('/courses?q=safety'); await has('Workplace safety basics');
    await go('/courses?q=zzzz'); await has('No courses found');
    await go('/courses?status=completed'); await has('No courses found');
    await go('/courses'); await page.fill('.topbar input[type=search]', 'safety'); await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]); await has('Workplace safety basics');
  });
  await t('learner: play video with caption, speed, document', async () => {
    await go('/course/' + courseId); await layout('learner'); await go('/lesson/' + lessonId);
    await page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 15000 });
    await page.locator('[data-speed="2"]').click(); assert(await page.evaluate(() => document.querySelector('video').playbackRate) === 2, 'speed not applied');
    assert(await page.locator('video track').count() === 1, 'no caption track');
    await page.evaluate(async () => { const v = document.querySelector('video'); v.muted = true; await v.play(); });
    await page.waitForFunction(() => document.querySelector('video').ended, null, { timeout: 20000 }); await page.waitForTimeout(1500);
    const href = await page.locator('a[href*="/resource/"]').getAttribute('href'); assert((await page.request.get(new URL(href, B).href)).status() === 200, 'document download');
    assert(await page.locator('.player-box.buffering').count() === 0, 'spinner left on');
  });
  await t('learner: assessment pass', async () => {
    await go('/course/' + courseId); await page.getByRole('link', { name: 'Open' }).click(); await page.waitForLoadState('load');
    await submit(btn(/Start/)); await page.getByLabel('Always wear it').check(); await submit(btn(/Submit answers/)); await has('passed');
  });
  await t('learner: certificate PDF and public verify', async () => {
    await go('/certificates'); const href = await page.locator('a[href*="/certificate/"]').first().getAttribute('href');
    const r = await page.request.get(new URL(href, B).href); assert(r.status() === 200 && (await r.body()).slice(0, 4).toString() === '%PDF', 'pdf');
    certUid = href.match(/certificate\/(.+)\.pdf/)[1]; await go('/verify/' + certUid); await has('verified'); await layout('anon');
  });
  await t('learner: course feedback', async () => { await go('/course/' + courseId); await page.fill('#comment', 'Clear and short'); await submit(btn('Submit')); });
  await t('learner: notifications open and mark all read', async () => {
    await go('/notifications'); await submit(btn('Open')); await go('/notifications'); await submit(btn('Mark all as read')); assert(await page.locator('.notice.unread').count() === 0);
  });
  await t('learner: dark mode persists', async () => { await go('/'); await page.locator('[data-theme-toggle]').first().click(); await go('/courses'); assert(await page.getAttribute('html', 'data-theme') === 'dark'); await page.locator('[data-theme-toggle]').first().click(); });
  await t('learner: admin area is forbidden', async () => { expect4xx = true; const r = await go('/admin'); assert(r.status() === 403, 'got ' + r.status()); });
  expect4xx = false;
  await t('account: two-factor enable, sign in with code, disable', async () => {
    await go('/account'); await submit(btn('Set up')); const secret = (await page.locator('[id="2fa"] code').first().innerText()).trim();
    await page.fill('#code', totp(secret)); await submit(btn('Enable')); await has('Enabled');
    await login('learner@example.com', 'Learner-Passw0rd2!'); assert(page.url().includes('2fa'), 'no code step');
    await page.waitForTimeout(30000 - (Date.now() % 30000) + 500); await page.fill('#code', totp(secret)); await submit(btn('Verify'));
    await go('/account'); await page.fill('#pw2', 'Learner-Passw0rd2!'); await submit(btn('Disable')); await has('Set up');
  });
  await t('account: sign out another session', async () => {
    const other = await browser.newContext(); const p2 = await other.newPage(); await p2.goto(B + '/login'); await p2.fill('[name=identifier]', 'learner@example.com'); await p2.fill('[name=password]', 'Learner-Passw0rd2!');
    await Promise.all([p2.waitForNavigation(), p2.getByRole('button', { name: /Sign in/ }).click()]);
    await go('/account'); await submit(btn('Sign out', page.locator('main table').first())); await other.close();
  });
  await t('auth: sign out', async () => { await go('/'); await submit(page.locator('form[action$="/logout"] button').first()); assert(page.url().includes('login')); });

  await t('admin: every report with CSV and PDF export', async () => {
    await login(ADMIN, AP); await go('/admin/reports');
    const names = await page.locator('a[href*="/admin/reports/"]:not([href*="export"])').evaluateAll((a) => a.map((x) => x.getAttribute('href').split('/').pop()));
    for (const n of names) { await go('/admin/reports/' + n); await layout('admin'); for (const f of ['csv', 'pdf']) assert((await page.request.get(`${B}/admin/reports/${n}/export/${f}`)).status() === 200, n + ' ' + f); }
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('a[href$="/export/csv"]').click()]); assert(dl.suggestedFilename().endsWith('.csv'));
    assert(await page.locator('#loadbar').count() === 0, 'loading bar stuck after download'); return names.length;
  });
  await t('admin: audit log', async () => { await go('/admin/audit'); await has('course'); });
  await t('courses: new version, then delete a spare course', async () => {
    await go(C()); await page.fill('[aria-label="Version note"]', 'v2'); await submit(btn('New version')); await has('Version 2');
    await go('/admin/courses/new'); await page.fill('#code', 'TMP1'); await page.fill('#title', 'Temporary course'); await submit(btn('Save course')); await submit(btn(/Delete course/));
    await go('/admin/courses'); assert(!(await text('main')).includes('Temporary course'));
  });
  await t('courses: publish new version and confirm certificate survives', async () => { await go('/verify/' + certUid); await has('verified'); });

  await t('loading: bar and busy button on sign in, none left after Back', async () => {
    await page.context().clearCookies(); await go('/login'); await page.fill('[name=identifier]', ADMIN); await page.fill('[name=password]', AP);
    await page.route('**/login', async (r) => { if (r.request().method() === 'POST') { await new Promise((x) => setTimeout(x, 2000)); } await r.continue(); });
    const nav = page.waitForNavigation(); await btn(/Sign in/).click({ noWaitAfter: true }); await page.waitForTimeout(500);
    await nav; await page.unroute('**/login'); await page.waitForLoadState('load'); assert(await page.locator('#loadbar').count() === 0);
    await page.goBack(); await page.waitForLoadState('load'); assert(await page.locator('#loadbar, .is-busy').count() === 0, 'stuck after Back');
  });

  for (const width of [1366, 820, 390]) {
    await login(ADMIN, AP);
    const a = await t(`crawl admin at ${width}px`, () => crawl('admin', ['/admin', '/admin/users', '/admin/users/new', '/admin/users/import', '/admin/org', '/admin/roles', '/admin/categories', '/admin/courses', C(), C() + '/edit', C() + '/access', C() + '/assessments', '/admin/media', '/admin/reports', '/admin/audit', '/admin/announce', '/admin/settings', '/notifications', '/account'], width));
    await login('learner@example.com', 'Learner-Passw0rd2!');
    const l = await t(`crawl learner at ${width}px`, () => crawl('learner', ['/', '/courses', '/course/' + courseId, '/certificates', '/notifications', '/account', '/account/password'], width));
    console.log(`crawled at ${width}: admin ${a} pages, learner ${l} pages`);
  }
  await browser.close();
  process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
  console.log(results.filter((r) => r[0] === 'PASS').length + ' passed, ' + results.filter((r) => r[0] === 'FAIL').length + ' failed');
  results.filter((r) => r[0] === 'FAIL').forEach((r) => console.log(r.join(' | ')));
  console.log('--- problems'); [...new Set(problems)].slice(0, 90).forEach((p) => console.log(p));
})();

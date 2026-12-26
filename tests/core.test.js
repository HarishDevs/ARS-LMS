'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Totp = require('../src/services/totp');
const Tokens = require('../src/services/videotokens');
const Scoring = require('../src/services/scoring');
const Permissions = require('../src/services/permissions');
const Validator = require('../src/core/validator');
const Csv = require('../src/services/csv');
const CsvImport = require('../src/services/csvimport');
const Reports = require('../src/services/reports');
const Session = (() => { process.env.APP_KEY = 'x'.repeat(40); return require('../src/core/session'); })();
const { SimplePdf } = require('../src/services/simplepdf');
const helpers = require('../src/helpers');

const secret = Totp.base32Encode(Buffer.from('12345678901234567890'));
test('totp: base32 round trip + RFC 6238 vectors', () => {
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(Totp.base32Decode(secret).toString(), '12345678901234567890');
  assert.equal(Totp.code(secret, 59), '287082');
  assert.equal(Totp.code(secret, 1111111109), '081804');
  assert.equal(Totp.code(secret, 20000000000), '353130');
});
test('totp: verify accepts +-1 step, rejects far / wrong', () => {
  const c = Totp.code(secret, 1000000);
  assert.equal(Totp.verify(secret, c, 1000030), true);
  assert.equal(Totp.verify(secret, c, 1000300), false);
  assert.equal(Totp.verify(secret, '000000x', 1000000), false);
});
test('tokens: valid verifies; expired, tampered and wrong-secret rejected', () => {
  const t = Tokens.issue({ u: 1, l: 2 }, 'sec', 300, 1000);
  assert.equal(Tokens.verify(t, 'sec', 1100).u, 1);
  assert.equal(Tokens.verify(t, 'sec', 1301), null);
  assert.equal(Tokens.verify(t, 'other', 1100), null);
  assert.equal(Tokens.verify(t.slice(0, -2) + 'xx', 'sec', 1100), null);
  assert.equal(Tokens.verify('garbage', 'sec'), null);
});
const qs = [{ id: 1, points: 1, correct: [10] }, { id: 2, points: 2, correct: [20, 21] }, { id: 3, points: 1, correct: [30] }];
test('scoring: exact match; multi-select needs the full set; unanswered = 0', () => {
  const r = Scoring.score(qs, { 1: [10], 2: [21, 20], 3: [31] });
  assert.deepEqual([r.earned, r.total, r.pct, r.detail[3].correct], [3, 4, 75, false]);
  assert.equal(Scoring.score(qs, { 2: [20] }).pct, 0);
});
test('scoring: pass threshold, attempts, pick, completion', () => {
  assert.equal(Scoring.passed(70, 70), true); assert.equal(Scoring.passed(69.99, 70), false);
  assert.equal(Scoring.canAttempt(3, 3, null, 0).reason, 'attempt_limit');
  assert.equal(Scoring.canAttempt(0, 0, null, 0).ok, true);
  const last = '1970-01-01 00:16:40'; // epoch 1000
  assert.equal(Scoring.canAttempt(1, 3, last, 10, 1300).reason, 'retake_wait');
  assert.equal(Scoring.canAttempt(1, 3, last, 10, 1601).ok, true);
  const p = Scoring.pick([1, 2, 3, 4, 5], 3, true); assert.equal(p.length, 3); assert.ok(p.every((x) => x >= 1 && x <= 5));
  assert.deepEqual(Scoring.pick([1, 2, 3], null, false), [1, 2, 3]);
  assert.equal(Scoring.lessonComplete(90, 100, false), true); assert.equal(Scoring.lessonComplete(10, 100, true), true); assert.equal(Scoring.lessonComplete(89, 100, false), false);
  assert.equal(Scoring.courseProgress(4, 1), 25);
});
test('permissions: build merges roles and super flag', () => {
  const p = Permissions.build([{ is_super: 0, perm_key: 'a.b' }, { is_super: 0, perm_key: null }, { is_super: 1, perm_key: 'c.d' }]);
  assert.equal(p.super, true); assert.deepEqual(Object.keys(p.keys).sort(), ['a.b', 'c.d']);
  assert.equal(Permissions.has(Permissions.build([{ is_super: 0, perm_key: 'x' }]), 'y'), false);
});
test('validator: rules and password policy', () => {
  const [c, e] = Validator.check({ name: ' Ann ', email: 'bad', n: '12', k: 'z' }, { name: 'required|max:5', email: 'required|email', n: 'int|min:5', k: 'in:a,b', req: 'required' });
  assert.equal(c.name, 'Ann'); assert.ok(e.email && e.k && e.req); assert.equal(c.n, 12);
  assert.equal(Validator.passwordErrors('Abcdefghi1').length, 0);
  assert.ok(Validator.passwordErrors('short').length >= 3);
});
test('csv: round trip with quotes/newlines; injection neutralised', () => {
  const rows = [['a', 'b,c', 'd"e'], ['x\ny', '', '1']];
  assert.deepEqual(Csv.parse(Csv.stringify(rows)), rows);
  assert.equal(Reports.cell('=SUM(A1)'), "'=SUM(A1)"); assert.equal(Reports.cell('-5'), '-5'); assert.equal(Reports.cell('ok'), 'ok');
  assert.ok(Reports.csv([{ a: '@x' }]).startsWith('﻿a'));
});
test('csvimport.parse: whole-file validation with line numbers', () => {
  const ok = CsvImport.parse('employee_id,name,email\nE1,Ann,a@x.co\nE2,Bob,b@x.co\n');
  assert.equal(ok.errors.length, 0); assert.equal(ok.rows.length, 2);
  const bad = CsvImport.parse('employee_id,name,email\nE1,Ann,a@x.co\nE1,Bob,nope\n');
  assert.ok(bad.errors.some((m) => m.startsWith('Line 3') && /Duplicate employee_id/.test(m))); assert.ok(bad.errors.some((m) => /valid email/.test(m)));
  assert.ok(CsvImport.parse('name,email\nA,a@x.co\n').errors[0].includes('employee_id'));
  assert.equal(CsvImport.randomPassword().length, 15); assert.equal(Validator.passwordErrors(CsvImport.randomPassword()).length, 0);
});
test('session cookie: signed, tamper-proof', () => {
  const raw = Session.encode({ uid: 3, csrf: 'abc' });
  assert.equal(Session.decode(raw).uid, 3);
  assert.equal(Session.decode(raw.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
  assert.equal(Session.decode('x.y'), null);
});
test('pdf: valid structure, text and logo embedded', () => {
  const p = new SimplePdf(842, 595); p.text('Héllo (world) – ok', 50, 500, 12, true);
  const ok = p.imageFitWidth(require('path').join(__dirname, '..', 'public', require('../config/brand').LOGO_HORIZONTAL), 50, 300, 200);
  const buf = p.output();
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-'); assert.ok(buf.toString('latin1').trimEnd().endsWith('%%EOF'));
  assert.ok(ok === null || ok > 0);
});
test('helpers: escaping, dates, badges', () => {
  const h = helpers.forRequest({ session: { csrf: 'tok"' }, user: { id: 1 }, perms: { super: false, keys: { 'a.b': true } }, path: '/admin/users' });
  assert.equal(h.e('<script>"\''), '&lt;script&gt;&quot;&#039;');
  assert.equal(h.fdate('2026-12-09 23:30:00'), '10 Dec 2026'); assert.equal(h.fdate(null), '—'); assert.equal(h.fdur(3725), '1h 2m');
  assert.ok(h.csrf_field().includes('tok&quot;')); assert.equal(h.can('a.b'), true); assert.equal(h.can('x'), false);
  assert.equal(h.nav_current('/admin/users'), ' aria-current="page"'); assert.equal(h.nav_current('/admin', true), '');
  assert.ok(h.status_badge('in_progress').includes('badge-info'));
});

require('node:test')('business dates follow the local calendar, not UTC', () => {
  const assert = require('node:assert');
  const { todayStr } = require('../src/core/util');
  const real = Date.now; const zone = process.env.APP_TIMEZONE;
  process.env.APP_TIMEZONE = 'Asia/Kolkata';
  Date.now = () => Date.parse('2026-12-31T20:00:00Z'); // 01:30 on 1 January in India
  try { assert.strictEqual(todayStr(), '2027-01-01'); assert.strictEqual(todayStr(86400), '2027-01-02'); }
  finally { Date.now = real; if (zone === undefined) delete process.env.APP_TIMEZONE; else process.env.APP_TIMEZONE = zone; }
});
require('node:test')('all-digit text is checked by length, number fields by value', () => {
  const assert = require('node:assert');
  const { check } = require('../src/core/validator');
  assert.deepStrictEqual(check({ employee_id: '1001', mobile: '9000000000' }, { employee_id: 'required|max:50', mobile: 'max:30' })[1], {});
  assert.ok(check({ pass_pct: '150' }, { pass_pct: 'required|num|min:1|max:100' })[1].pass_pct);
  assert.ok(check({ days: '0' }, { days: 'int|min:1' })[1].days);
  assert.ok(check({ mobile: '1'.repeat(31) }, { mobile: 'max:30' })[1].mobile);
});

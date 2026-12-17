'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../src/services/accesspolicy');

const TODAY = '2026-12-09';
const user = { id: 5, status: 'active', department_id: 2, designation_id: 7, role_ids: [4], group_ids: [9], manage_all: false };
const course = { status: 'published', expires_at: null };
const A = (o) => ({ target_type: 'user', target_id: 5, effect: 'allow', is_mandatory: 0, starts_at: null, due_at: null, expires_at: null, revoked_at: null, ...o });
const ev = (assign, u = user, c = course, pre = [], done = []) => evaluate(u, c, assign, pre, done, TODAY);

test('no assignments -> default deny', () => assert.equal(ev([]).allowed, false));
test('user allow grants', () => assert.equal(ev([A({})]).allowed, true));
test('inactive account denies even with allow', () => assert.equal(ev([A({})], { ...user, status: 'inactive' }).reason, 'account_inactive'));
test('department allow grants', () => assert.equal(ev([A({ target_type: 'department', target_id: 2 })]).allowed, true));
test('designation / role / group / all allow', () => {
  for (const a of [{ target_type: 'designation', target_id: 7 }, { target_type: 'role', target_id: 4 }, { target_type: 'group', target_id: 9 }, { target_type: 'all', target_id: null }]) assert.equal(ev([A(a)]).allowed, true, a.target_type);
});
test('assignment for another department is ignored', () => assert.equal(ev([A({ target_type: 'department', target_id: 3 })]).allowed, false));
test('explicit user deny beats department allow', () => assert.equal(ev([A({ target_type: 'department', target_id: 2 }), A({ effect: 'deny' })]).reason, 'explicit_user_deny'));
test('explicit user allow beats org deny', () => assert.equal(ev([A({ target_type: 'department', target_id: 2, effect: 'deny' }), A({})]).allowed, true));
test('org deny beats org allow', () => assert.equal(ev([A({ target_type: 'all', target_id: null }), A({ target_type: 'department', target_id: 2, effect: 'deny' })]).reason, 'organizational_deny'));
test('revoked assignment ignored', () => assert.equal(ev([A({ revoked_at: '2026-12-01 00:00:00' })]).reason, 'assignment_revoked'));
test('expired assignment ignored; expiring today still valid', () => {
  assert.equal(ev([A({ expires_at: '2026-12-08' })]).reason, 'assignment_expired');
  assert.equal(ev([A({ expires_at: TODAY })]).allowed, true);
});
test('not-yet-started assignment ignored', () => assert.equal(ev([A({ starts_at: '2026-12-10' })]).reason, 'assignment_not_started'));
test('expired user deny no longer blocks', () => assert.equal(ev([A({ effect: 'deny', expires_at: '2026-12-01' }), A({ target_type: 'all', target_id: null })]).allowed, true));
test('draft / archived / expired course denied', () => {
  assert.equal(ev([A({})], user, { status: 'draft', expires_at: null }).reason, 'course_unavailable');
  assert.equal(ev([A({})], user, { status: 'archived', expires_at: null }).reason, 'course_unavailable');
  assert.equal(ev([A({})], user, { status: 'published', expires_at: '2026-12-01' }).reason, 'course_expired');
});
test('prerequisites unmet -> entitled but not allowed; met -> allowed', () => {
  const r = ev([A({})], user, course, [11], []);
  assert.deepEqual([r.allowed, r.entitled, r.reason, r.missing_prerequisites], [false, true, 'prerequisite_unmet', [11]]);
  assert.equal(ev([A({})], user, course, [11], [11]).allowed, true);
});
test('mandatory + earliest due date win across assignments', () => {
  const r = ev([A({ is_mandatory: 1, due_at: '2026-12-20' }), A({ due_at: '2026-12-15' })]);
  assert.equal(r.mandatory, true); assert.equal(r.due_at, '2026-12-15');
});
test('staff with manage_all previews an unpublished course', () => assert.equal(ev([], { ...user, manage_all: true }, { status: 'draft' }).reason, 'staff_preview'));

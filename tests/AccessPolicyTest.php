<?php
declare(strict_types=1);

use ArsLms\Services\AccessPolicy;

$now = new DateTimeImmutable('2026-12-09 10:00:00', new DateTimeZone('UTC'));
$user = ['id' => 5, 'status' => 'active', 'department_id' => 2, 'designation_id' => 7, 'role_ids' => [4], 'group_ids' => [9], 'manage_all' => false];
$course = ['status' => 'published', 'expires_at' => null];
$A = fn(array $o) => $o + ['target_type' => 'user', 'target_id' => 5, 'effect' => 'allow', 'is_mandatory' => 0,
    'starts_at' => null, 'due_at' => null, 'expires_at' => null, 'revoked_at' => null];
$ev = fn(array $assign, array $u = null, array $c = null, array $pre = [], array $done = []) =>
    AccessPolicy::evaluate($u ?? $user, $c ?? $course, $assign, $pre, $done, $now);

test('policy: no assignments -> default deny', function () use ($ev) {
    $r = $ev([]);
    eq($r['allowed'], false); eq($r['reason'], 'not_assigned');
});
test('policy: user allow grants', function () use ($ev, $A) {
    $r = $ev([$A([])]);
    eq($r['allowed'], true); eq($r['reason'], 'explicit_user_allow');
});
test('policy: inactive account denies even with allow', function () use ($ev, $A, $user) {
    $r = $ev([$A([])], ['status' => 'inactive'] + $user);
    eq($r['allowed'], false); eq($r['reason'], 'account_inactive');
});
test('policy: department allow grants', function () use ($ev, $A) {
    $r = $ev([$A(['target_type' => 'department', 'target_id' => 2])]);
    eq($r['allowed'], true); eq($r['reason'], 'organizational_allow');
});
test('policy: designation / role / group / all allow', function () use ($ev, $A) {
    foreach ([['designation', 7], ['role', 4], ['group', 9], ['all', null]] as [$t, $id]) {
        eq($ev([$A(['target_type' => $t, 'target_id' => $id])])['allowed'], true, $t);
    }
});
test('policy: assignment for other department ignored', function () use ($ev, $A) {
    eq($ev([$A(['target_type' => 'department', 'target_id' => 99])])['allowed'], false);
});
test('policy: explicit user deny beats department allow', function () use ($ev, $A) {
    $r = $ev([$A(['target_type' => 'department', 'target_id' => 2]), $A(['effect' => 'deny'])]);
    eq($r['allowed'], false); eq($r['reason'], 'explicit_user_deny');
});
test('policy: explicit user allow beats org deny', function () use ($ev, $A) {
    $r = $ev([$A(['target_type' => 'department', 'target_id' => 2, 'effect' => 'deny']), $A([])]);
    eq($r['allowed'], true); eq($r['reason'], 'explicit_user_allow');
});
test('policy: org deny beats org allow', function () use ($ev, $A) {
    $r = $ev([$A(['target_type' => 'all', 'target_id' => null]), $A(['target_type' => 'group', 'target_id' => 9, 'effect' => 'deny'])]);
    eq($r['allowed'], false); eq($r['reason'], 'organizational_deny');
});
test('policy: revoked assignment ignored', function () use ($ev, $A) {
    $r = $ev([$A(['revoked_at' => '2026-12-01 00:00:00'])]);
    eq($r['allowed'], false); eq($r['reason'], 'assignment_revoked');
});
test('policy: expired assignment ignored', function () use ($ev, $A) {
    $r = $ev([$A(['expires_at' => '2026-12-08'])]);
    eq($r['allowed'], false); eq($r['reason'], 'assignment_expired');
});
test('policy: assignment expiring today is still valid', function () use ($ev, $A) {
    eq($ev([$A(['expires_at' => '2026-12-09'])])['allowed'], true);
});
test('policy: not-yet-started assignment ignored', function () use ($ev, $A) {
    $r = $ev([$A(['starts_at' => '2026-12-10'])]);
    eq($r['allowed'], false); eq($r['reason'], 'assignment_not_started');
});
test('policy: expired user deny no longer blocks', function () use ($ev, $A) {
    $r = $ev([$A(['effect' => 'deny', 'expires_at' => '2026-01-01']), $A(['target_type' => 'all', 'target_id' => null])]);
    eq($r['allowed'], true);
});
test('policy: draft / archived course denied', function () use ($ev, $A) {
    foreach (['draft', 'archived'] as $s) {
        $r = $ev([$A([])], null, ['status' => $s, 'expires_at' => null]);
        eq($r['allowed'], false); eq($r['reason'], 'course_unavailable');
    }
});
test('policy: expired course denied', function () use ($ev, $A) {
    $r = $ev([$A([])], null, ['status' => 'published', 'expires_at' => '2026-12-01']);
    eq($r['reason'], 'course_expired');
});
test('policy: prerequisites unmet -> entitled but not allowed', function () use ($ev, $A) {
    $r = $ev([$A([])], null, null, [11, 12], [11]);
    eq($r['allowed'], false); eq($r['entitled'], true); eq($r['reason'], 'prerequisite_unmet'); eq($r['missing_prerequisites'], [12]);
});
test('policy: prerequisites met -> allowed', function () use ($ev, $A) {
    eq($ev([$A([])], null, null, [11], [11])['allowed'], true);
});
test('policy: mandatory + earliest due date win across assignments', function () use ($ev, $A) {
    $r = $ev([$A(['target_type' => 'department', 'target_id' => 2, 'due_at' => '2026-12-31']),
              $A(['target_type' => 'group', 'target_id' => 9, 'is_mandatory' => 1, 'due_at' => '2026-12-20'])]);
    eq($r['mandatory'], true); eq($r['due_at'], '2026-12-20');
});
test('policy: staff with manage_all previews unpublished course', function () use ($ev, $user) {
    $r = $ev([], ['manage_all' => true] + $user, ['status' => 'draft', 'expires_at' => null]);
    eq($r['allowed'], true); eq($r['reason'], 'staff_preview');
});

<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;
use DateTimeImmutable;

/**
 * Course access policy engine (DECISIONS D-07).
 *
 * Precedence:
 *  1 account inactive -> deny
 *  2 manage_all staff -> allow (preview)
 *  3 course not published / course expired -> deny
 *  4 inactive assignments (revoked / not started / expired) are ignored
 *  5 explicit user deny -> deny      6 explicit user allow -> allow
 *  7 org-level deny -> deny          8 org-level allow -> allow
 *  9 default deny
 * 10 entitled but prerequisites incomplete -> deny lessons (entitled=true so the course page can show "locked")
 */
final class AccessPolicy
{
    private const ORG_TYPES = ['department', 'designation', 'role', 'group', 'all'];

    /**
     * Pure function — no I/O. $user: id,status,department_id,designation_id,role_ids[],group_ids[],manage_all
     * $course: status, expires_at. $assignments: rows of course_assignments for this course.
     */
    public static function evaluate(
        array $user,
        array $course,
        array $assignments,
        array $prerequisiteIds,
        array $completedCourseIds,
        DateTimeImmutable $now
    ): array {
        $deny = fn(string $reason, bool $entitled = false) => [
            'allowed' => false, 'entitled' => $entitled, 'reason' => $reason,
            'mandatory' => false, 'due_at' => null, 'missing_prerequisites' => [],
        ];

        if (($user['status'] ?? '') !== 'active') {
            return $deny('account_inactive');
        }
        if (!empty($user['manage_all'])) {
            return ['allowed' => true, 'entitled' => true, 'reason' => 'staff_preview',
                'mandatory' => false, 'due_at' => null, 'missing_prerequisites' => []];
        }
        if (($course['status'] ?? '') !== 'published') {
            return $deny('course_unavailable');
        }
        $today = $now->format('Y-m-d');
        if (!empty($course['expires_at']) && $course['expires_at'] < $today) {
            return $deny('course_expired');
        }

        $active = [];
        $inactiveReason = null;
        foreach ($assignments as $a) {
            if (!self::targets($a, $user)) {
                continue;
            }
            if (!empty($a['revoked_at'])) {
                $inactiveReason ??= 'assignment_revoked';
                continue;
            }
            if (!empty($a['starts_at']) && $a['starts_at'] > $today) {
                $inactiveReason ??= 'assignment_not_started';
                continue;
            }
            if (!empty($a['expires_at']) && $a['expires_at'] < $today) {
                $inactiveReason = 'assignment_expired';
                continue;
            }
            $active[] = $a;
        }

        $userDeny = $userAllow = $orgDeny = $orgAllow = [];
        foreach ($active as $a) {
            $isUser = $a['target_type'] === 'user';
            if ($a['effect'] === 'deny') {
                $isUser ? $userDeny[] = $a : $orgDeny[] = $a;
            } else {
                $isUser ? $userAllow[] = $a : $orgAllow[] = $a;
            }
        }

        if ($userDeny) {
            return $deny('explicit_user_deny');
        }
        $winners = $userAllow ?: [];
        $reason = 'explicit_user_allow';
        if (!$winners) {
            if ($orgDeny) {
                return $deny('organizational_deny');
            }
            $winners = $orgAllow;
            $reason = 'organizational_allow';
        }
        if (!$winners) {
            return $deny($inactiveReason ?? 'not_assigned');
        }

        // Mandatory wins; earliest due date wins.
        $mandatory = false;
        $due = null;
        foreach ($winners as $w) {
            $mandatory = $mandatory || !empty($w['is_mandatory']);
            if (!empty($w['due_at']) && ($due === null || $w['due_at'] < $due)) {
                $due = $w['due_at'];
            }
        }

        $missing = array_values(array_diff($prerequisiteIds, $completedCourseIds));
        if ($missing) {
            return ['allowed' => false, 'entitled' => true, 'reason' => 'prerequisite_unmet',
                'mandatory' => $mandatory, 'due_at' => $due, 'missing_prerequisites' => $missing];
        }
        return ['allowed' => true, 'entitled' => true, 'reason' => $reason,
            'mandatory' => $mandatory, 'due_at' => $due, 'missing_prerequisites' => []];
    }

    private static function targets(array $a, array $user): bool
    {
        $id = (int)($a['target_id'] ?? 0);
        return match ($a['target_type']) {
            'user' => $id === (int)$user['id'],
            'department' => $id !== 0 && $id === (int)($user['department_id'] ?? 0),
            'designation' => $id !== 0 && $id === (int)($user['designation_id'] ?? 0),
            'role' => in_array($id, array_map('intval', $user['role_ids'] ?? []), true),
            'group' => in_array($id, array_map('intval', $user['group_ids'] ?? []), true),
            'all' => true,
            default => false,
        };
    }

    // ---------- DB-backed wrappers ----------

    public static function userContext(array $u): array
    {
        $roles = array_column(Db::all('SELECT role_id FROM user_roles WHERE user_id = ?', [$u['id']]), 'role_id');
        $groups = array_column(Db::all('SELECT group_id FROM user_group_members WHERE user_id = ?', [$u['id']]), 'group_id');
        return [
            'id' => (int)$u['id'], 'status' => $u['status'],
            'department_id' => $u['department_id'], 'designation_id' => $u['designation_id'],
            'role_ids' => $roles, 'group_ids' => $groups,
            'manage_all' => Permissions::can((int)$u['id'], 'courses.manage_all'),
        ];
    }

    /** Server-side authorization for one course for one user. Logs the decision. */
    public static function checkCourse(array $user, int $courseId, ?string $ip = null, ?int $lessonId = null, bool $log = true): array
    {
        $course = Db::one('SELECT id, status, expires_at FROM courses WHERE id = ?', [$courseId]);
        if (!$course) {
            return ['allowed' => false, 'entitled' => false, 'reason' => 'not_found', 'mandatory' => false, 'due_at' => null, 'missing_prerequisites' => []];
        }
        $assignments = Db::all('SELECT target_type, target_id, effect, is_mandatory, starts_at, due_at, expires_at, revoked_at
                                FROM course_assignments WHERE course_id = ?', [$courseId]);
        $pre = array_map('intval', array_column(Db::all('SELECT prerequisite_course_id AS id FROM course_prerequisites WHERE course_id = ?', [$courseId]), 'id'));
        $done = $pre ? array_map('intval', array_column(Db::all(
            'SELECT course_id AS id FROM enrollments WHERE user_id = ? AND status = ? AND course_id IN (' . Db::in($pre) . ')',
            array_merge([$user['id'], 'completed'], $pre)), 'id')) : [];
        $res = self::evaluate(self::userContext($user), $course, $assignments, $pre, $done, new DateTimeImmutable('now', new \DateTimeZone('UTC')));
        if ($log && !$res['allowed']) {
            self::log((int)$user['id'], $courseId, $lessonId, false, $res['reason'], $ip);
        }
        return $res;
    }

    public static function log(?int $userId, ?int $courseId, ?int $lessonId, bool $allowed, string $reason, ?string $ip): void
    {
        Db::insert('course_access_logs', [
            'user_id' => $userId, 'course_id' => $courseId, 'lesson_id' => $lessonId,
            'allowed' => $allowed ? 1 : 0, 'reason' => $reason, 'ip_address' => $ip,
        ]);
    }

    /** IDs of published courses a user is entitled to (used for dashboards / catalog). Applies same evaluate(). */
    public static function entitledCourses(array $user): array
    {
        $ctx = self::userContext($user);
        $now = new DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $courses = Db::all("SELECT id, status, expires_at FROM courses WHERE status = 'published'");
        $assignByCourse = [];
        foreach (Db::all('SELECT course_id, target_type, target_id, effect, is_mandatory, starts_at, due_at, expires_at, revoked_at FROM course_assignments') as $a) {
            $assignByCourse[$a['course_id']][] = $a;
        }
        $preByCourse = [];
        foreach (Db::all('SELECT course_id, prerequisite_course_id FROM course_prerequisites') as $p) {
            $preByCourse[$p['course_id']][] = (int)$p['prerequisite_course_id'];
        }
        $done = array_map('intval', array_column(Db::all("SELECT course_id FROM enrollments WHERE user_id = ? AND status = 'completed'", [$user['id']]), 'course_id'));
        $out = [];
        foreach ($courses as $c) {
            $r = self::evaluate($ctx, $c, $assignByCourse[$c['id']] ?? [], $preByCourse[$c['id']] ?? [], $done, $now);
            if ($r['entitled']) {
                $out[(int)$c['id']] = $r;
            }
        }
        return $out;
    }
}

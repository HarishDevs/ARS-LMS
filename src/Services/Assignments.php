<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

final class Assignments
{
    public const TYPES = ['user', 'department', 'designation', 'role', 'group', 'all'];

    public static function create(int $orgId, int $courseId, string $type, ?int $targetId, string $effect, bool $mandatory,
                                  ?string $starts, ?string $due, ?string $expires, ?int $by, string $note = ''): int
    {
        if (!in_array($type, self::TYPES, true) || !in_array($effect, ['allow', 'deny'], true)) {
            throw new \InvalidArgumentException('bad assignment');
        }
        $id = Db::insert('course_assignments', [
            'organization_id' => $orgId, 'course_id' => $courseId, 'target_type' => $type,
            'target_id' => $type === 'all' ? null : $targetId, 'effect' => $effect,
            'is_mandatory' => (int)$mandatory, 'starts_at' => $starts ?: null, 'due_at' => $due ?: null,
            'expires_at' => $expires ?: null, 'assigned_by' => $by, 'note' => $note ?: null,
        ]);
        Audit::log($by, 'assignment.create', 'course', $courseId, compact('type', 'targetId', 'effect', 'mandatory'));
        if ($effect === 'allow') {
            self::notifyTargets($courseId, $type, $targetId, $due);
        }
        return $id;
    }

    public static function revoke(int $id, ?int $by): void
    {
        Db::exec('UPDATE course_assignments SET revoked_at = UTC_TIMESTAMP(), revoked_by = ? WHERE id = ? AND revoked_at IS NULL', [$by, $id]);
        Audit::log($by, 'assignment.revoke', 'assignment', $id);
    }

    /** Users a given target resolves to. */
    public static function targetUserIds(string $type, ?int $targetId): array
    {
        $sql = match ($type) {
            'user' => 'SELECT id FROM users WHERE id = ?',
            'department' => 'SELECT id FROM users WHERE department_id = ?',
            'designation' => 'SELECT id FROM users WHERE designation_id = ?',
            'role' => 'SELECT user_id AS id FROM user_roles WHERE role_id = ?',
            'group' => 'SELECT user_id AS id FROM user_group_members WHERE group_id = ?',
            default => null,
        };
        $rows = $type === 'all' ? Db::all("SELECT id FROM users WHERE status = 'active'") : Db::all($sql, [$targetId]);
        return array_map('intval', array_column($rows, 'id'));
    }

    private static function notifyTargets(int $courseId, string $type, ?int $targetId, ?string $due): void
    {
        $c = Db::one('SELECT title, status FROM courses WHERE id = ?', [$courseId]);
        if (!$c || $c['status'] !== 'published') {
            return;
        }
        foreach (self::targetUserIds($type, $targetId) as $uid) {
            Notifier::send($uid, 'course_assigned', 'New course assigned', "\"{$c['title']}\" was assigned to you" . ($due ? " (due $due)." : '.'),
                "/course/$courseId", "assign:$courseId");
        }
    }

    /** Automatic assignment rules: materialise as per-user allow assignments for new / changed users. */
    public static function applyRulesToUser(int $userId): int
    {
        $u = Db::one('SELECT id, organization_id, department_id, designation_id FROM users WHERE id = ?', [$userId]);
        if (!$u) {
            return 0;
        }
        $roleIds = array_map('intval', array_column(Db::all('SELECT role_id FROM user_roles WHERE user_id = ?', [$userId]), 'role_id'));
        $n = 0;
        foreach (Db::all('SELECT * FROM assignment_rules WHERE organization_id = ? AND is_active = 1', [$u['organization_id']]) as $r) {
            if (($r['department_id'] && (int)$r['department_id'] !== (int)$u['department_id'])
                || ($r['designation_id'] && (int)$r['designation_id'] !== (int)$u['designation_id'])
                || ($r['role_id'] && !in_array((int)$r['role_id'], $roleIds, true))) {
                continue;
            }
            $exists = Db::val("SELECT id FROM course_assignments WHERE course_id = ? AND target_type = 'user' AND target_id = ?
                               AND effect = 'allow' AND revoked_at IS NULL AND note = 'auto-rule'", [$r['course_id'], $userId]);
            if ($exists) {
                continue;
            }
            $due = $r['due_days'] ? gmdate('Y-m-d', time() + 86400 * (int)$r['due_days']) : null;
            Db::insert('course_assignments', [
                'organization_id' => $u['organization_id'], 'course_id' => $r['course_id'], 'target_type' => 'user',
                'target_id' => $userId, 'effect' => 'allow', 'is_mandatory' => (int)$r['is_mandatory'],
                'due_at' => $due, 'note' => 'auto-rule',
            ]);
            $n++;
        }
        return $n;
    }
}

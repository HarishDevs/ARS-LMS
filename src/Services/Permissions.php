<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

/** Data-driven RBAC. Only roles.is_super is special-cased. Results cached per request. */
final class Permissions
{
    /** @var array<int,array{super:bool,keys:array<string,true>}> */
    private static array $cache = [];

    public static function forUser(int $userId): array
    {
        if (!isset(self::$cache[$userId])) {
            $rows = Db::all(
                'SELECT r.is_super, p.perm_key
                 FROM user_roles ur
                 JOIN roles r ON r.id = ur.role_id
                 LEFT JOIN role_permissions rp ON rp.role_id = r.id
                 LEFT JOIN permissions p ON p.id = rp.permission_id
                 WHERE ur.user_id = ?', [$userId]);
            self::$cache[$userId] = self::build($rows);
        }
        return self::$cache[$userId];
    }

    /** Pure: collapse rows to ['super'=>bool,'keys'=>[...]] (unit-tested). */
    public static function build(array $rows): array
    {
        $super = false;
        $keys = [];
        foreach ($rows as $r) {
            $super = $super || !empty($r['is_super']);
            if (!empty($r['perm_key'])) {
                $keys[$r['perm_key']] = true;
            }
        }
        return ['super' => $super, 'keys' => $keys];
    }

    public static function can(int $userId, string $perm): bool
    {
        $p = self::forUser($userId);
        return $p['super'] || isset($p['keys'][$perm]);
    }

    public static function canAny(int $userId, array $perms): bool
    {
        foreach ($perms as $p) {
            if (self::can($userId, $p)) {
                return true;
            }
        }
        return false;
    }

    public static function isStaff(int $userId): bool
    {
        $p = self::forUser($userId);
        return $p['super'] || $p['keys'] !== [];
    }

    public static function flush(): void
    {
        self::$cache = [];
    }
}

<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Logger};

final class Audit
{
    public static ?string $ip = null;

    public static function log(?int $userId, string $action, ?string $entityType = null, string|int|null $entityId = null, array|string $details = ''): void
    {
        try {
            Db::insert('audit_logs', [
                'user_id' => $userId,
                'action' => substr($action, 0, 80),
                'entity_type' => $entityType,
                'entity_id' => $entityId === null ? null : substr((string)$entityId, 0, 40),
                'details' => is_array($details) ? json_encode($details, JSON_UNESCAPED_UNICODE) : $details,
                'ip_address' => self::$ip,
            ]);
        } catch (\Throwable $e) {
            Logger::error('audit_failed', ['action' => $action, 'err' => $e->getMessage()]);
        }
    }

    public static function purge(int $days): int
    {
        return Db::exec('DELETE FROM audit_logs WHERE created_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)', [max(30, $days)]);
    }
}

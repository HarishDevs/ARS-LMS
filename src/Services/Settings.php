<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

/** Centralised configuration (table `settings`) with defaults from config/permissions.php. */
final class Settings
{
    private static ?array $cache = null;
    public static array $defaults = [];

    public static function all(): array
    {
        if (self::$cache === null) {
            self::$cache = self::$defaults;
            try {
                foreach (Db::all('SELECT setting_key, setting_value FROM settings') as $r) {
                    self::$cache[$r['setting_key']] = (string)$r['setting_value'];
                }
            } catch (\Throwable) {
                // DB not ready (installer) — defaults only.
            }
        }
        return self::$cache;
    }

    public static function get(string $key, ?string $default = null): string
    {
        return self::all()[$key] ?? $default ?? '';
    }

    public static function int(string $key, int $default = 0): int
    {
        $v = self::all()[$key] ?? null;
        return is_numeric($v) ? (int)$v : $default;
    }

    public static function bool(string $key): bool
    {
        return in_array(self::get($key), ['1', 'true', 'on', 'yes'], true);
    }

    public static function set(string $key, string $value): void
    {
        if (!array_key_exists($key, self::$defaults)) {
            throw new \InvalidArgumentException("Unknown setting: $key");
        }
        Db::q('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [$key, $value]);
        self::$cache = null;
    }

    public static function appName(): string
    {
        return self::get('app.name') ?: (string)\ArsLms\Brand::get('APP_NAME', 'ARS LMS');
    }
}

<?php
declare(strict_types=1);

namespace ArsLms;

use ArsLms\Core\{App, Env};

/** Read-only access to config/brand.php + helpers that build asset URLs. */
final class Brand
{
    private static ?array $cfg = null;

    public static function all(): array
    {
        return self::$cfg ??= require App::root() . '/config/brand.php';
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        return self::all()[$key] ?? $default;
    }

    /** Public URL of a brand asset (cache-busted by file mtime). */
    public static function url(string $key): string
    {
        $path = (string)self::get($key, '');
        return self::pathUrl($path);
    }

    public static function pathUrl(string $path): string
    {
        $f = App::root() . '/public/' . ltrim($path, '/');
        return rtrim((string)Env::get('APP_BASE_PATH', ''), '/') . '/' . ltrim($path, '/') . (is_file($f) ? '?v=' . filemtime($f) : '');
    }

    public static function icon(string $name): string
    {
        return self::pathUrl((string)(self::get('ICONS')[$name] ?? ''));
    }

    /** Every asset path referenced by config (used by the QA test to detect broken references). */
    public static function allPaths(): array
    {
        $out = [];
        foreach (self::all() as $k => $v) {
            if (is_string($v) && str_starts_with($v, 'assets/branding/')) {
                $out[$k] = $v;
            }
        }
        foreach (self::get('ICONS') as $k => $v) {
            $out["ICONS.$k"] = $v;
        }
        foreach (self::get('APP_ICONS') as [$size, $file]) {
            $out["APP_ICONS.$size"] = self::get('APP_ICON_DIR') . '/' . $file;
        }
        return $out;
    }
}

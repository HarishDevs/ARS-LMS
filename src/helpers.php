<?php
declare(strict_types=1);

use ArsLms\Core\{Csrf, Env};
use ArsLms\Services\{Auth, Permissions, Settings};

/** View helpers (global functions are acceptable here: they are template sugar, not business logic). */

function url(string $path = ''): string
{
    return rtrim((string)Env::get('APP_BASE_PATH', ''), '/') . '/' . ltrim($path, '/');
}

function asset(string $path): string
{
    $f = dirname(__DIR__) . '/public/' . ltrim($path, '/');
    return url($path) . (is_file($f) ? '?v=' . filemtime($f) : '');
}

function csrf_field(): string { return Csrf::field(); }

function can(string $perm): bool
{
    $id = Auth::id();
    return $id !== null && Permissions::can($id, $perm);
}

function can_any(string ...$perms): bool
{
    $id = Auth::id();
    return $id !== null && Permissions::canAny($id, $perms);
}

function app_name(): string { return Settings::appName(); }

/** Shows a stored UTC datetime in the configured display timezone. */
function fdate(?string $utc, string $fmt = 'd M Y'): string
{
    if (!$utc) {
        return '—';
    }
    try {
        $d = new DateTimeImmutable($utc, new DateTimeZone('UTC'));
        return $d->setTimezone(new DateTimeZone(Env::get('APP_TIMEZONE', 'Asia/Kolkata')))->format($fmt);
    } catch (Throwable) {
        return (string)$utc;
    }
}

function fdatetime(?string $utc): string { return fdate($utc, 'd M Y, H:i'); }

function fdur(int $seconds): string
{
    if ($seconds <= 0) {
        return '—';
    }
    $h = intdiv($seconds, 3600);
    $m = intdiv($seconds % 3600, 60);
    return $h > 0 ? "{$h}h {$m}m" : ($m > 0 ? "{$m}m" : "{$seconds}s");
}

function badge(string $text, string $tone = 'neutral'): string
{
    return '<span class="badge badge-' . e($tone) . '">' . e($text) . '</span>';
}

function status_badge(string $s): string
{
    $tone = match ($s) {
        'published', 'active', 'completed', 'ready', 'valid', 'passed', 'allow' => 'success',
        'draft', 'queued', 'processing', 'in_progress', 'pending', 'not_started' => 'info',
        'archived', 'inactive', 'expired', 'locked' => 'muted',
        'failed', 'revoked', 'overdue', 'deny' => 'danger',
        default => 'neutral',
    };
    return badge(ucwords(str_replace('_', ' ', $s)), $tone);
}

/** Inline SVG icon set (no external icon font => works offline + under strict CSP). */
function icon(string $name, int $size = 18): string
{
    static $p = [
        'home' => 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
        'book' => 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 1 2-2h13',
        'award' => 'M12 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 13.5L7 22l5-3 5 3-1.5-8.5',
        'bell' => 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 20a2 2 0 0 0 4 0',
        'user' => 'M20 21a8 8 0 0 0-16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
        'users' => 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
        'search' => 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
        'play' => 'M6 4l14 8-14 8z',
        'chart' => 'M3 3v18h18M7 15l4-4 3 3 5-6',
        'settings' => 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
        'folder' => 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
        'shield' => 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
        'log' => 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8',
        'check' => 'M20 6L9 17l-5-5',
        'clock' => 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
        'lock' => 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
        'plus' => 'M12 5v14M5 12h14',
        'menu' => 'M3 6h18M3 12h18M3 18h18',
        'logout' => 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
        'upload' => 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
        'moon' => 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
        'edit' => 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
        'trash' => 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
        'download' => 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
        'list' => 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    ];
    $d = $p[$name] ?? $p['book'];
    return '<svg class="i" width="' . $size . '" height="' . $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' . $d . '"/></svg>';
}

/** Render a pagination bar. */
function pager(int $page, int $pages, string $base): string
{
    if ($pages <= 1) {
        return '';
    }
    $sep = str_contains($base, '?') ? '&' : '?';
    $h = '<nav class="pager" aria-label="Pagination">';
    if ($page > 1) {
        $h .= '<a class="btn btn-ghost btn-sm" href="' . e($base . $sep . 'page=' . ($page - 1)) . '">‹ Prev</a>';
    }
    $h .= '<span class="muted">Page ' . $page . ' of ' . $pages . '</span>';
    if ($page < $pages) {
        $h .= '<a class="btn btn-ghost btn-sm" href="' . e($base . $sep . 'page=' . ($page + 1)) . '">Next ›</a>';
    }
    return $h . '</nav>';
}

function old(array $src, string $key, mixed $default = ''): string
{
    return e($src[$key] ?? $default);
}

/** aria-current="page" when the request path matches (exact or prefix). */
function nav_current(string $path, bool $exact = false): string
{
    $cur = '/' . trim((string)parse_url(rawurldecode($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH), '/');
    $base = rtrim((string)Env::get('APP_BASE_PATH', ''), '/');
    if ($base !== '' && str_starts_with($cur, $base)) {
        $cur = '/' . trim(substr($cur, strlen($base)), '/');
    }
    $path = '/' . trim($path, '/');
    $hit = $exact || $path === '/' ? $cur === $path : ($cur === $path || str_starts_with($cur, $path . '/'));
    return $hit ? ' aria-current="page"' : '';
}

/** Feature icon image (512px transparent PNG, no baked-in caption; shown at any size). */
function brand_icon(string $name, int $size = 132, string $alt = ''): string
{
    return '<img src="' . e(\ArsLms\Brand::icon($name)) . '" width="' . $size . '" height="' . $size . '" alt="' . e($alt) . '" loading="lazy" decoding="async">';
}

function base_path(): string { return rtrim((string)Env::get('APP_BASE_PATH', ''), '/'); }

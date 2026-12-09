<?php
declare(strict_types=1);

namespace ArsLms\Core;

final class Csrf
{
    public static function token(): string
    {
        if (empty($_SESSION['_csrf'])) {
            $_SESSION['_csrf'] = bin2hex(random_bytes(32));
        }
        return $_SESSION['_csrf'];
    }

    public static function field(): string
    {
        return '<input type="hidden" name="_csrf" value="' . htmlspecialchars(self::token(), ENT_QUOTES) . '">';
    }

    public static function valid(?string $given, ?string $expected = null): bool
    {
        $expected ??= $_SESSION['_csrf'] ?? '';
        return is_string($given) && $expected !== '' && hash_equals($expected, $given);
    }

    public static function check(Request $req): bool
    {
        $given = $req->post['_csrf'] ?? $req->header('X-CSRF-Token')
            ?? (str_starts_with($req->path, '/api/v1/playback/') ? ($req->query['_csrf'] ?? null) : null); // sendBeacon cannot set headers
        return self::valid(is_string($given) ? $given : null);
    }
}

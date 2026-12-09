<?php
declare(strict_types=1);

namespace ArsLms\Services;

/**
 * Short-lived HMAC tokens binding user + lesson + video session + purpose.
 * Format: base64url(payload-json) . '.' . base64url(hmac). No DB lookup needed to verify.
 */
final class VideoTokens
{
    public static function issue(array $claims, string $secret, int $ttl, ?int $now = null): string
    {
        $claims['exp'] = ($now ?? time()) + $ttl;
        $p = self::b64(json_encode($claims, JSON_UNESCAPED_SLASHES));
        return $p . '.' . self::b64(hash_hmac('sha256', $p, $secret, true));
    }

    /** @return array<string,mixed>|null claims when signature valid and not expired */
    public static function verify(string $token, string $secret, ?int $now = null): ?array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            return null;
        }
        $expected = self::b64(hash_hmac('sha256', $parts[0], $secret, true));
        if (!hash_equals($expected, $parts[1])) {
            return null;
        }
        $claims = json_decode((string)self::unb64($parts[0]), true);
        if (!is_array($claims) || ($claims['exp'] ?? 0) < ($now ?? time())) {
            return null;
        }
        return $claims;
    }

    private static function b64(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    private static function unb64(string $s): string|false
    {
        return base64_decode(strtr($s, '-_', '+/'), true);
    }
}

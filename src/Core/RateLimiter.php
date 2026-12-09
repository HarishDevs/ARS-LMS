<?php
declare(strict_types=1);

namespace ArsLms\Core;

/** File-based fixed-window limiter (no Redis/APCu needed). Swap for Redis later behind the same API. */
final class RateLimiter
{
    /** @return bool true when the call is allowed */
    public static function hit(string $key, int $max, int $windowSec, ?int $now = null, ?string $dir = null): bool
    {
        $now ??= time();
        $dir ??= App::root() . '/storage/cache/rate';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $file = $dir . '/' . hash('sha256', $key) . '.json';
        $fh = @fopen($file, 'c+');
        if (!$fh) {
            return true; // fail open rather than lock everyone out
        }
        flock($fh, LOCK_EX);
        $d = json_decode((string)stream_get_contents($fh), true);
        if (!is_array($d) || ($d['reset'] ?? 0) <= $now) {
            $d = ['count' => 0, 'reset' => $now + $windowSec];
        }
        $d['count']++;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($d));
        flock($fh, LOCK_UN);
        fclose($fh);
        return $d['count'] <= $max;
    }
}

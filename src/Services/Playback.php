<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\{Db, Env, Request};

/**
 * Playback authorization and protected delivery (DECISIONS D-10).
 * 1. authorize(): AccessPolicy + lesson/media state + concurrency -> video_session + signed token.
 * 2. Every playlist / key / segment / file request re-verifies token AND that the video session is still alive
 *    (heartbeat < 90 s) and the user's login session is valid — a leaked URL dies shortly after playback stops.
 */
final class Playback
{
    public const LIVE_SECONDS = 90;

    private static function secret(): string
    {
        $k = (string)Env::get('APP_KEY', '');
        if (strlen($k) < 32) {
            throw new \RuntimeException('APP_KEY must be set (>= 32 chars).');
        }
        return hash('sha256', 'playback|' . $k);
    }

    /** @return array{ok:bool,status:int,code?:string,message?:string,data?:array} */
    public static function authorize(array $user, int $lessonId, Request $req, bool $takeover = false): array
    {
        $lesson = Db::one("SELECT l.*, m.status AS media_status, m.hls_path, m.duration_seconds AS media_duration
                           FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.id = ?", [$lessonId]);
        if (!$lesson) {
            return self::fail(404, 'not_found', 'Lesson not found.');
        }
        $access = AccessPolicy::checkCourse($user, (int)$lesson['course_id'], $req->ip(), $lessonId);
        if (!$access['allowed']) {
            return self::fail($access['reason'] === 'prerequisite_unmet' ? 403 : 403, $access['reason'], 'You do not have access to this lesson.');
        }
        $staff = $access['reason'] === 'staff_preview';
        if ($lesson['status'] !== 'published' && !$staff) {
            return self::fail(403, 'lesson_unavailable', 'This lesson is not published.');
        }
        if (!$lesson['media_asset_id']) {
            return self::fail(404, 'no_video', 'This lesson has no video yet.');
        }
        if (!in_array($lesson['media_status'], ['ready', 'uploaded', 'queued', 'processing'], true)) {
            return self::fail(409, 'media_failed', 'Video processing failed. Contact your administrator.');
        }

        // Concurrency
        $max = max(1, Settings::int('video.max_concurrent', 1));
        $active = Db::all('SELECT id FROM video_sessions WHERE user_id = ? AND ended_at IS NULL
                           AND last_heartbeat_at > (UTC_TIMESTAMP() - INTERVAL ? SECOND)', [$user['id'], self::LIVE_SECONDS]);
        if (count($active) >= $max) {
            if (!$takeover) {
                return self::fail(409, 'playing_elsewhere', 'This account is already playing a video on another device or tab.');
            }
            Db::exec('UPDATE video_sessions SET ended_at = UTC_TIMESTAMP() WHERE user_id = ? AND ended_at IS NULL', [$user['id']]);
        }

        $uid = bin2hex(random_bytes(16));
        $sid = Db::insert('video_sessions', [
            'session_uid' => $uid, 'user_id' => $user['id'], 'lesson_id' => $lessonId,
            'ip_address' => $req->ip(), 'user_agent' => $req->ua(), 'last_heartbeat_at' => gmdate('Y-m-d H:i:s'),
        ]);

        $hls = $lesson['media_status'] === 'ready' && $lesson['hls_path'];
        $ttl = max(60, Settings::int('video.token_ttl_sec', 300));
        $dur = max((int)$lesson['duration_seconds'], (int)$lesson['media_duration']);
        $claims = ['u' => (int)$user['id'], 'l' => $lessonId, 's' => $uid, 'm' => (int)$lesson['media_asset_id'], 'k' => $hls ? 'hls' : 'file'];
        // First hop uses the short TTL; segments/key/file get a session-bound token valid for the video length.
        $entry = VideoTokens::issue($claims, self::secret(), $ttl);
        $long = VideoTokens::issue($claims, self::secret(), max($ttl, $dur + 900));

        $progress = Db::one('SELECT position_seconds, completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [$user['id'], $lessonId]);
        $captions = Db::all("SELECT id, language, title FROM lesson_resources WHERE lesson_id = ? AND kind = 'caption'", [$lessonId]);
        $base = rtrim((string)Env::get('APP_BASE_PATH', ''), '/');
        return ['ok' => true, 'status' => 200, 'data' => [
            'session_id' => $uid,
            'mode' => $hls ? 'hls' : 'file',
            'src' => $base . '/stream/' . ($hls ? $entry . '/index.m3u8' : $long . '/file'),
            'expires_in' => $ttl,
            'heartbeat_every' => 15,
            'resume_at' => $progress && !$progress['completed'] ? (int)$progress['position_seconds'] : 0,
            'duration' => $dur,
            'watermark' => Settings::bool('video.watermark') ? ($user['name'] . ' · ' . $user['employee_id'] . ' · ' . $user['email']) : null,
            'captions' => array_map(fn($c) => ['label' => $c['title'], 'lang' => $c['language'] ?: 'en', 'src' => $base . '/api/v1/lessons/' . $lessonId . '/captions/' . $c['id']], $captions),
            '_long_token' => $long,
        ]];
    }

    /** Verify stream token + live video session + login session. Returns claims or null. */
    public static function verifyStream(string $token, ?string $ip = null): ?array
    {
        $c = VideoTokens::verify($token, self::secret());
        if (!$c) {
            return null;
        }
        $row = Db::one('SELECT vs.id, vs.last_heartbeat_at, vs.ended_at, u.status
                        FROM video_sessions vs JOIN users u ON u.id = vs.user_id
                        WHERE vs.session_uid = ? AND vs.user_id = ? AND vs.lesson_id = ?', [$c['s'] ?? '', $c['u'] ?? 0, $c['l'] ?? 0]);
        if (!$row || $row['ended_at'] !== null || $row['status'] !== 'active') {
            return null;
        }
        if (time() - strtotime($row['last_heartbeat_at'] . ' UTC') > self::LIVE_SECONDS) {
            return null;
        }
        // Re-check access on every stream request (assignment may have been revoked mid-playback).
        $user = Db::one('SELECT * FROM users WHERE id = ?', [$c['u']]);
        $lesson = Db::one('SELECT course_id FROM lessons WHERE id = ?', [$c['l']]);
        if (!$user || !$lesson || !AccessPolicy::checkCourse($user, (int)$lesson['course_id'], $ip, (int)$c['l'], false)['allowed']) {
            return null;
        }
        return $c + ['vs_id' => (int)$row['id']];
    }

    public static function longToken(array $claims): string
    {
        $dur = (int)Db::val('SELECT GREATEST(duration_seconds, 0) FROM lessons WHERE id = ?', [$claims['l']]);
        unset($claims['exp']);
        return VideoTokens::issue($claims, self::secret(), max(300, $dur + 900));
    }

    public static function beat(string $sessionUid, int $userId, string $event, int $position): bool
    {
        $vs = Db::one('SELECT id, lesson_id, ended_at FROM video_sessions WHERE session_uid = ? AND user_id = ?', [$sessionUid, $userId]);
        if (!$vs || $vs['ended_at'] !== null) {
            return false;
        }
        Db::exec('UPDATE video_sessions SET last_heartbeat_at = UTC_TIMESTAMP()' . ($event === 'ended' ? ', ended_at = UTC_TIMESTAMP()' : '') . ' WHERE id = ?', [$vs['id']]);
        if ($event !== 'heartbeat' && in_array($event, ['play', 'pause', 'seek', 'ended', 'rate'], true)) {
            Db::insert('video_view_events', ['video_session_id' => $vs['id'], 'user_id' => $userId, 'lesson_id' => $vs['lesson_id'], 'event' => $event, 'position_seconds' => max(0, $position)]);
        }
        return true;
    }

    public static function end(string $sessionUid, int $userId): void
    {
        Db::exec('UPDATE video_sessions SET ended_at = UTC_TIMESTAMP() WHERE session_uid = ? AND user_id = ? AND ended_at IS NULL', [$sessionUid, $userId]);
    }

    private static function fail(int $status, string $code, string $msg): array
    {
        return ['ok' => false, 'status' => $status, 'code' => $code, 'message' => $msg];
    }
}

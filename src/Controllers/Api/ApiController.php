<?php
declare(strict_types=1);

namespace ArsLms\Controllers\Api;

use ArsLms\Controllers\Controller;
use ArsLms\Core\{Db, RateLimiter, Request, Response};
use ArsLms\Services\{AccessPolicy, Media, Notifier, Playback, Progress};

/** Learner-facing JSON API (/api/v1). Cookie session + X-CSRF-Token on mutations. Uniform {ok,data|error} envelope. */
final class ApiController extends Controller
{
    private function limited(Request $req): ?Response
    {
        return RateLimiter::hit('api:' . $this->uid(), 300, 60) ? null : Response::error('rate_limited', 'Too many requests. Slow down.', 429)->withHeader('Retry-After', '60');
    }

    public function me(Request $req): Response
    {
        $u = $this->user();
        return Response::ok([
            'id' => (int)$u['id'], 'name' => $u['name'], 'email' => $u['email'], 'employee_id' => $u['employee_id'],
            'unread_notifications' => Notifier::unreadCount((int)$u['id']), 'csrf' => $_SESSION['_csrf'] ?? null,
        ]);
    }

    public function courses(Request $req): Response
    {
        if ($r = $this->limited($req)) {
            return $r;
        }
        $ent = AccessPolicy::entitledCourses($this->user());
        if (!$ent) {
            return Response::ok([], ['page' => 1, 'per_page' => 20, 'total' => 0]);
        }
        $ids = array_keys($ent);
        $q = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $req->str('q')) . '%';
        $per = max(1, min(50, $req->int('per_page', 20)));
        $page = max(1, $req->int('page', 1));
        $where = 'c.id IN (' . Db::in($ids) . ') AND (c.title LIKE ? OR c.code LIKE ?)';
        $params = array_merge($ids, [$q, $q]);
        $total = (int)Db::val("SELECT COUNT(*) FROM courses c WHERE $where", $params);
        $rows = Db::all("SELECT c.id, c.code, c.title, c.difficulty, c.duration_minutes, COALESCE(e.progress_pct,0) AS progress_pct, COALESCE(e.status,'not_started') AS status
                         FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
                         WHERE $where ORDER BY c.title LIMIT $per OFFSET " . (($page - 1) * $per), array_merge([$this->uid()], $params));
        foreach ($rows as &$r) {
            $a = $ent[(int)$r['id']];
            $r['mandatory'] = $a['mandatory'];
            $r['due_at'] = $a['due_at'];
            $r['locked'] = !$a['allowed'];
        }
        return Response::ok($rows, ['page' => $page, 'per_page' => $per, 'total' => $total]);
    }

    public function playback(Request $req): Response
    {
        if ($r = $this->limited($req)) {
            return $r;
        }
        $res = Playback::authorize($this->user(), (int)$req->params['id'], $req, !empty($req->json()['takeover']));
        if (!$res['ok']) {
            return Response::error($res['code'], $res['message'], $res['status']);
        }
        unset($res['data']['_long_token']);
        return Response::ok($res['data']);
    }

    public function heartbeat(Request $req): Response
    {
        if ($r = $this->limited($req)) {
            return $r;
        }
        $b = $req->json();
        $sid = (string)$req->params['sid'];
        $event = in_array($b['event'] ?? 'heartbeat', ['heartbeat', 'play', 'pause', 'seek', 'ended', 'rate'], true) ? $b['event'] : 'heartbeat';
        $pos = max(0, (int)($b['position'] ?? 0));
        if (!Playback::beat($sid, $this->uid(), $event, $pos)) {
            return Response::error('session_ended', 'Playback session has ended.', 409);
        }
        $lesson = Db::one('SELECT l.* FROM video_sessions vs JOIN lessons l ON l.id = vs.lesson_id WHERE vs.session_uid = ? AND vs.user_id = ?', [$sid, $this->uid()]);
        $out = ['alive' => true];
        if ($lesson) {
            // Count watch time only while actually playing (client sends delta); server caps it.
            $out += Progress::heartbeat($this->uid(), $lesson, $pos, (int)($b['delta'] ?? 0), $event === 'ended');
        }
        return Response::ok($out);
    }

    public function endPlayback(Request $req): Response
    {
        Playback::end((string)$req->params['sid'], $this->uid());
        return Response::ok(['ended' => true]);
    }

    public function caption(Request $req): Response
    {
        $r = Db::one("SELECT r.*, l.course_id FROM lesson_resources r JOIN lessons l ON l.id = r.lesson_id WHERE r.id = ? AND r.lesson_id = ? AND r.kind = 'caption'", [(int)$req->params['rid'], (int)$req->params['id']]);
        if (!$r || !AccessPolicy::checkCourse($this->user(), (int)$r['course_id'], $req->ip(), null, false)['allowed']) {
            return Response::error('forbidden', 'Not available.', 403);
        }
        $path = Media::path($r['storage_path']);
        if (!$path) {
            return Response::error('not_found', 'Not found.', 404);
        }
        $body = (string)file_get_contents($path);
        if (str_ends_with($path, '.srt')) {  // browsers need WebVTT
            $body = "WEBVTT\n\n" . preg_replace('/(\d{2}:\d{2}:\d{2}),(\d{3})/', '$1.$2', $body);
        }
        return new Response(200, $body, ['Content-Type' => 'text/vtt; charset=utf-8', 'Cache-Control' => 'private, no-store']);
    }

    public function notifications(Request $req): Response
    {
        return Response::ok(['unread' => Notifier::unreadCount($this->uid()), 'items' => Notifier::recent($this->uid(), 15)]);
    }

    public function notificationsRead(Request $req): Response
    {
        Notifier::markRead($this->uid(), (int)($req->json()['id'] ?? 0) ?: null);
        return Response::ok(['unread' => Notifier::unreadCount($this->uid())]);
    }

    public function pushSubscribe(Request $req): Response
    {
        $b = $req->json();
        $ep = (string)($b['endpoint'] ?? '');
        if (!str_starts_with($ep, 'https://')) {
            return Response::error('validation', 'Invalid subscription.', 422);
        }
        Db::q('INSERT INTO push_subscriptions (user_id, endpoint_hash, endpoint, p256dh, auth_key) VALUES (?,?,?,?,?)
               ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)', [$this->uid(), hash('sha256', $ep), $ep, $b['keys']['p256dh'] ?? null, $b['keys']['auth'] ?? null]);
        return Response::ok(['subscribed' => true]);
    }
}

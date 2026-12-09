<?php
declare(strict_types=1);

/**
 * Background worker. Run from cron every minute:  * * * * * php /path/ars-lms/bin/worker.php
 * (or loop:  php bin/worker.php --loop). Tasks: video processing, email queue, deadline reminders, housekeeping.
 */
require __DIR__ . '/_boot.php';

use ArsLms\Core\{Db, Logger};
use ArsLms\Services\{Audit, Media, Notifier, Settings};

$lock = fopen(sys_get_temp_dir() . '/ars-lms-worker.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) { exit(0); } // another worker is running

$tick = function (): void {
    // 1) transcode queued videos (a few per tick)
    for ($i = 0; $i < 3 && ($r = Media::processNext()); $i++) { echo "media {$r['id']}: {$r['status']}\n"; }

    // 2) email queue
    $sent = Notifier::flushEmails(50);
    if ($sent) { echo "emails sent: $sent\n"; }

    // 3) deadline reminders (due soon / overdue), de-duplicated by notifications.dedupe_key
    $days = Settings::int('notify.due_soon_days', 3);
    $rows = Db::all("SELECT a.course_id, a.due_at, c.title, a.target_type, a.target_id FROM course_assignments a JOIN courses c ON c.id = a.course_id
                     WHERE a.effect = 'allow' AND a.revoked_at IS NULL AND a.due_at IS NOT NULL AND c.status = 'published'
                       AND a.due_at <= DATE_ADD(UTC_DATE(), INTERVAL ? DAY)", [$days]);
    foreach ($rows as $a) {
        foreach (\ArsLms\Services\Assignments::targetUserIds($a['target_type'], $a['target_id'] ? (int)$a['target_id'] : null) as $uid) {
            if (Db::val("SELECT id FROM enrollments WHERE user_id = ? AND course_id = ? AND status = 'completed'", [$uid, $a['course_id']])) { continue; }
            $over = $a['due_at'] < gmdate('Y-m-d');
            Notifier::send($uid, $over ? 'overdue' : 'due_soon', ($over ? 'Overdue: ' : 'Due soon: ') . $a['title'],
                'Due ' . $a['due_at'], '/course/' . $a['course_id'], ($over ? 'ov:' : 'ds:') . $a['course_id'] . ':' . $uid . ':' . $a['due_at']);
        }
    }

    // 4) housekeeping: stale video sessions, expired reset tokens, old audit rows
    Db::exec('DELETE FROM video_sessions WHERE last_heartbeat_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    Db::exec('DELETE FROM password_resets WHERE expires_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    if (random_int(1, 60) === 1) { Audit::purge(Settings::int('audit.retention_days', 365)); }
};

$loop = in_array('--loop', $argv, true);
do {
    try { $tick(); } catch (\Throwable $e) { Logger::error('worker_failed', ['err' => $e->getMessage()]); fwrite(STDERR, 'worker error: ' . $e->getMessage() . "\n"); }
    if ($loop) { sleep(30); }
} while ($loop);

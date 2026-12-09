<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

/** Lesson/course progress. Completion = all published lessons complete (+ required assessments passed). */
final class Progress
{
    public static function heartbeat(int $userId, array $lesson, int $position, int $watchedDelta, bool $ended): array
    {
        $watchedDelta = max(0, min(60, $watchedDelta)); // cap per beat — blocks inflated watch time
        $position = max(0, min($position, (int)$lesson['duration_seconds'] ?: $position));
        Db::q('INSERT INTO lesson_progress (user_id, lesson_id, course_id, position_seconds, watched_seconds)
               VALUES (?,?,?,?,?)
               ON DUPLICATE KEY UPDATE position_seconds = VALUES(position_seconds),
                                       watched_seconds = watched_seconds + VALUES(watched_seconds)',
            [$userId, $lesson['id'], $lesson['course_id'], $position, $watchedDelta]);
        $p = Db::one('SELECT watched_seconds, completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [$userId, $lesson['id']]);
        $justCompleted = false;
        if (!$p['completed'] && Scoring::lessonComplete((int)$p['watched_seconds'], (int)$lesson['duration_seconds'], $ended)) {
            Db::exec('UPDATE lesson_progress SET completed = 1, completed_at = UTC_TIMESTAMP() WHERE user_id = ? AND lesson_id = ?', [$userId, $lesson['id']]);
            $justCompleted = true;
        }
        $course = self::recalc($userId, (int)$lesson['course_id']);
        return ['lesson_completed' => $justCompleted || (bool)$p['completed'], 'course' => $course];
    }

    /** Recompute enrollment; complete + issue certificate when criteria are met. */
    public static function recalc(int $userId, int $courseId): array
    {
        $total = (int)Db::val("SELECT COUNT(*) FROM lessons WHERE course_id = ? AND status = 'published'", [$courseId]);
        $done = (int)Db::val("SELECT COUNT(*) FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
                              WHERE lp.user_id = ? AND lp.course_id = ? AND lp.completed = 1 AND l.status = 'published'", [$userId, $courseId]);
        $pct = Scoring::courseProgress($total, $done);
        $pendingAssess = (int)Db::val("SELECT COUNT(*) FROM assessments a WHERE a.course_id = ? AND a.status = 'published' AND a.required_for_completion = 1
            AND NOT EXISTS (SELECT 1 FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ? AND t.passed = 1)", [$courseId, $userId]);
        $complete = $total > 0 && $done >= $total && $pendingAssess === 0;
        $status = $complete ? 'completed' : ($done > 0 || $pct > 0 ? 'in_progress' : 'in_progress');

        $course = Db::one('SELECT id, title, current_version FROM courses WHERE id = ?', [$courseId]);
        $existing = Db::one('SELECT status FROM enrollments WHERE user_id = ? AND course_id = ?', [$userId, $courseId]);
        Db::q('INSERT INTO enrollments (user_id, course_id, status, progress_pct, first_accessed_at, last_accessed_at)
               VALUES (?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())
               ON DUPLICATE KEY UPDATE progress_pct = VALUES(progress_pct), last_accessed_at = UTC_TIMESTAMP()',
            [$userId, $courseId, 'in_progress', $pct]);
        if ($complete && ($existing['status'] ?? '') !== 'completed') {
            Db::exec("UPDATE enrollments SET status = 'completed', completed_at = UTC_TIMESTAMP(), completed_version = ? WHERE user_id = ? AND course_id = ?",
                [$course['current_version'], $userId, $courseId]);
            Notifier::send($userId, 'course_completed', 'Course completed', "You completed \"{$course['title']}\".", '/certificates', "done:$courseId");
            Certificates::issue($userId, $courseId);
        }
        return ['progress_pct' => $pct, 'completed' => $complete, 'status' => $complete ? 'completed' : $status];
    }

    public static function continueWatching(int $userId, int $limit = 4): array
    {
        return Db::all("SELECT l.id AS lesson_id, l.title AS lesson_title, c.id AS course_id, c.title AS course_title,
                               lp.position_seconds, l.duration_seconds, lp.updated_at
                        FROM lesson_progress lp
                        JOIN lessons l ON l.id = lp.lesson_id JOIN courses c ON c.id = l.course_id
                        WHERE lp.user_id = ? AND lp.completed = 0 AND lp.position_seconds > 0 AND c.status = 'published'
                        ORDER BY lp.updated_at DESC LIMIT " . (int)$limit, [$userId]);
    }
}

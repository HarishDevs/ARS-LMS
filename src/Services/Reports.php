<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

/** Analytics queries. Learner-level numbers derive from enrollments + the assignment engine, not from copies. */
final class Reports
{
    public static function summary(): array
    {
        return [
            'users' => (int)Db::val("SELECT COUNT(*) FROM users WHERE status = 'active'"),
            'courses' => (int)Db::val("SELECT COUNT(*) FROM courses WHERE status = 'published'"),
            'completions' => (int)Db::val("SELECT COUNT(*) FROM enrollments WHERE status = 'completed'"),
            'hours' => round((float)Db::val('SELECT COALESCE(SUM(watched_seconds),0) FROM lesson_progress') / 3600, 1),
            'certificates' => (int)Db::val('SELECT COUNT(*) FROM certificates WHERE revoked_at IS NULL'),
            'pass_rate' => (float)(Db::val('SELECT ROUND(100 * AVG(passed), 1) FROM assessment_attempts WHERE status = ?', ['submitted']) ?? 0),
        ];
    }

    public static function employeeProgress(?int $departmentId = null): array
    {
        $w = $departmentId ? 'WHERE u.department_id = ' . (int)$departmentId : '';
        return Db::all("SELECT u.employee_id, u.name, d.name AS department, g.name AS designation,
                        COUNT(e.id) AS courses_started, SUM(e.status = 'completed') AS completed,
                        ROUND(COALESCE(SUM(lp_s.sec),0)/3600, 2) AS hours
                 FROM users u
                 LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id
                 LEFT JOIN enrollments e ON e.user_id = u.id
                 LEFT JOIN (SELECT user_id, SUM(watched_seconds) sec FROM lesson_progress GROUP BY user_id) lp_s ON lp_s.user_id = u.id AND e.id IS NOT NULL
                 $w GROUP BY u.id ORDER BY u.name");
    }

    public static function departmentCompletion(): array
    {
        return Db::all("SELECT COALESCE(d.name,'(none)') AS department, COUNT(DISTINCT u.id) AS users,
                               COUNT(e.id) AS enrollments, SUM(e.status = 'completed') AS completed,
                               ROUND(100 * SUM(e.status = 'completed') / NULLIF(COUNT(e.id),0), 1) AS completion_pct
                        FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN enrollments e ON e.user_id = u.id
                        GROUP BY d.id ORDER BY department");
    }

    public static function courseEnrollment(): array
    {
        return Db::all("SELECT c.code, c.title, c.status, COUNT(e.id) AS enrolled, SUM(e.status='completed') AS completed,
                               ROUND(AVG(e.progress_pct),1) AS avg_progress, ROUND((SELECT AVG(rating) FROM course_feedback f WHERE f.course_id = c.id),1) AS rating
                        FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id GROUP BY c.id ORDER BY c.title");
    }

    public static function lessonWatch(): array
    {
        return Db::all("SELECT c.title AS course, l.title AS lesson, COUNT(DISTINCT lp.user_id) AS viewers,
                               ROUND(COALESCE(SUM(lp.watched_seconds),0)/3600, 2) AS hours, SUM(lp.completed) AS completions
                        FROM lessons l JOIN courses c ON c.id = l.course_id LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
                        GROUP BY l.id ORDER BY c.title, l.sort_order");
    }

    /** Mandatory-pending + overdue, computed from active allow assignments expanded to users and compared with enrollments. */
    public static function pendingMandatory(): array
    {
        $out = [];
        $assignments = Db::all("SELECT a.course_id, a.target_type, a.target_id, a.due_at, c.title
                                FROM course_assignments a JOIN courses c ON c.id = a.course_id
                                WHERE a.is_mandatory = 1 AND a.effect = 'allow' AND a.revoked_at IS NULL AND c.status = 'published'
                                  AND (a.expires_at IS NULL OR a.expires_at >= UTC_DATE()) AND (a.starts_at IS NULL OR a.starts_at <= UTC_DATE())");
        $today = gmdate('Y-m-d');
        $done = [];
        foreach (Db::all("SELECT user_id, course_id FROM enrollments WHERE status = 'completed'") as $r) {
            $done[$r['user_id'] . ':' . $r['course_id']] = true;
        }
        $users = [];
        foreach (Db::all("SELECT id, employee_id, name, email FROM users WHERE status = 'active'") as $u) {
            $users[$u['id']] = $u;
        }
        foreach ($assignments as $a) {
            foreach (Assignments::targetUserIds($a['target_type'], $a['target_id'] ? (int)$a['target_id'] : null) as $uid) {
                if (!isset($users[$uid]) || isset($done[$uid . ':' . $a['course_id']])) {
                    continue;
                }
                $key = $uid . ':' . $a['course_id'];
                $overdue = $a['due_at'] && $a['due_at'] < $today;
                if (!isset($out[$key]) || ($a['due_at'] && (!$out[$key]['due_at'] || $a['due_at'] < $out[$key]['due_at']))) {
                    $out[$key] = ['employee_id' => $users[$uid]['employee_id'], 'name' => $users[$uid]['name'], 'course' => $a['title'],
                        'due_at' => $a['due_at'], 'status' => $overdue ? 'overdue' : 'pending'];
                }
            }
        }
        return array_values($out);
    }

    public static function assessmentScores(): array
    {
        return Db::all("SELECT c.title AS course, a.title AS assessment, COUNT(t.id) AS attempts,
                               ROUND(AVG(t.score_pct),1) AS avg_score, ROUND(100 * AVG(t.passed),1) AS pass_pct
                        FROM assessments a JOIN courses c ON c.id = a.course_id
                        LEFT JOIN assessment_attempts t ON t.assessment_id = a.id AND t.status = 'submitted'
                        GROUP BY a.id ORDER BY c.title");
    }

    public static function trainerPerformance(): array
    {
        return Db::all("SELECT COALESCE(t.name,'(unassigned)') AS trainer, COUNT(DISTINCT c.id) AS courses, COUNT(e.id) AS enrollments,
                               SUM(e.status='completed') AS completed, ROUND((SELECT AVG(f.rating) FROM course_feedback f JOIN courses c2 ON c2.id = f.course_id WHERE c2.trainer_id <=> c.trainer_id),1) AS avg_rating
                        FROM courses c LEFT JOIN users t ON t.id = c.trainer_id LEFT JOIN enrollments e ON e.course_id = c.id
                        GROUP BY c.trainer_id ORDER BY trainer");
    }

    /** Branded PDF export (A4 landscape, ARS LMS logo header, paginated table). */
    public static function pdf(string $title, array $rows, string $generatedBy = ''): string
    {
        $deep = [0.0, 0.176, 0.404];
        $red = [0.898, 0.106, 0.165];
        $text = [0.09, 0.17, 0.27];
        $pdf = new SimplePdf(842, 595);
        $logo = \ArsLms\Core\App::root() . '/public/' . \ArsLms\Brand::get('LOGO_HORIZONTAL');
        $header = function () use ($pdf, $logo, $title, $deep, $red, $text, $generatedBy): float {
            $lh = $pdf->imageFitWidth($logo, 36, 595 - 30 - 190 * 475 / 2000, 190) ?? 0;
            $pdf->text($title, 260, 595 - 52, 16, true, $deep);
            $pdf->text('Generated ' . gmdate('d M Y H:i') . ' UTC' . ($generatedBy ? ' by ' . $generatedBy : ''), 260, 595 - 68, 8, false, $text);
            $pdf->rect(36, 595 - 92, 770, 2.5, $red);
            return 595 - 110;
        };
        $y = $header();
        if (!$rows) {
            $pdf->text('No data.', 36, $y, 11);
            return $pdf->output();
        }
        $cols = array_keys($rows[0]);
        $cw = 770 / count($cols);
        $max = max(4, (int)floor($cw / 4.4));
        $drawRow = function (array $cells, bool $head) use ($pdf, &$y, $cw, $max, $deep, $text) {
            if ($head) {
                $pdf->rect(36, $y - 4, 770, 15, $deep);
            }
            foreach (array_values($cells) as $i => $c) {
                $s = (string)$c;
                $pdf->text(mb_strlen($s) > $max ? mb_substr($s, 0, $max - 1) . '…' : $s, 40 + $i * $cw, $y, 8, $head, $head ? [1, 1, 1] : $text);
            }
            $y -= 16;
        };
        $drawRow(array_map(fn($c) => strtoupper(str_replace('_', ' ', $c)), $cols), true);
        foreach ($rows as $n => $r) {
            if ($y < 50) {
                $pdf->text('ARS LMS — page break', 36, 28, 7, false, $text);
                $pdf->newPage();
                $y = $header();
                $drawRow(array_map(fn($c) => strtoupper(str_replace('_', ' ', $c)), $cols), true);
            }
            if ($n % 2 === 0) {
                $pdf->rect(36, $y - 4, 770, 16, [0.957, 0.969, 0.984]);
            }
            $drawRow($r, false);
        }
        $pdf->text(\ArsLms\Brand::get('APP_FULL_NAME') . ' · ' . count($rows) . ' rows', 36, 28, 7, false, $text);
        return $pdf->output();
    }

    /** Streams CSV (UTF-8 BOM so Excel opens it correctly). Cells starting with = + - @ are neutralised (CSV injection). */
    public static function csv(array $rows): string
    {
        $fh = fopen('php://memory', 'r+');
        fwrite($fh, "\xEF\xBB\xBF");
        if ($rows) {
            fputcsv($fh, array_keys($rows[0]), ',', '"', '\\');
            foreach ($rows as $r) {
                fputcsv($fh, array_map([self::class, 'cell'], array_values($r)), ',', '"', '\\');
            }
        }
        rewind($fh);
        return (string)stream_get_contents($fh);
    }

    public static function cell(mixed $v): string
    {
        $s = (string)($v ?? '');
        return ($s !== '' && in_array($s[0], ['=', '+', '-', '@', "\t", "\r"], true) && !is_numeric($s)) ? "'" . $s : $s;
    }
}

<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Brand;
use ArsLms\Core\{App, Db};

final class Certificates
{
    /** Issue (or renew when the previous one expired) a certificate. Snapshot keeps history stable. */
    public static function issue(int $userId, int $courseId, ?float $score = null): ?int
    {
        $user = Db::one('SELECT u.name, u.employee_id, d.name AS department FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?', [$userId]);
        $course = Db::one('SELECT title, code, current_version, certificate_validity_days FROM courses WHERE id = ?', [$courseId]);
        if (!$user || !$course) {
            return null;
        }
        $valid = Db::one('SELECT id FROM certificates WHERE user_id = ? AND course_id = ? AND revoked_at IS NULL
                          AND (expires_at IS NULL OR expires_at >= UTC_DATE()) AND course_version = ?',
            [$userId, $courseId, $course['current_version']]);
        if ($valid) {
            return (int)$valid['id'];
        }
        $score ??= Db::val('SELECT MAX(t.score_pct) FROM assessment_attempts t JOIN assessments a ON a.id = t.assessment_id
                            WHERE t.user_id = ? AND a.course_id = ? AND t.passed = 1', [$userId, $courseId]);
        $uid = strtoupper(bin2hex(random_bytes(8)));
        $expires = $course['certificate_validity_days'] ? gmdate('Y-m-d', time() + 86400 * (int)$course['certificate_validity_days']) : null;
        $id = Db::insert('certificates', [
            'certificate_uid' => $uid, 'user_id' => $userId, 'course_id' => $courseId,
            'course_version' => $course['current_version'], 'score_pct' => $score,
            'issued_at' => gmdate('Y-m-d H:i:s'), 'expires_at' => $expires,
            'snapshot' => json_encode([
                'learner' => $user['name'], 'employee_id' => $user['employee_id'], 'department' => $user['department'],
                'course' => $course['title'], 'course_code' => $course['code'], 'org' => Brand::get('APP_FULL_NAME'),
            ], JSON_UNESCAPED_UNICODE),
        ]);
        Audit::log($userId, 'certificate.issued', 'certificate', $uid);
        return $id;
    }

    public static function status(array $c): string
    {
        if (!empty($c['revoked_at'])) {
            return 'revoked';
        }
        if (!empty($c['expires_at']) && $c['expires_at'] < gmdate('Y-m-d')) {
            return 'expired';
        }
        return 'valid';
    }

    /** Branded A4-landscape certificate: ARS LMS horizontal logo, deep-blue frame, red accent rule. */
    public static function pdf(array $cert, string $verifyUrl): string
    {
        $s = json_decode($cert['snapshot'], true) ?: [];
        $deep = [0.0, 0.176, 0.404];     // #002D67
        $primary = [0.024, 0.290, 0.596]; // #064A98
        $red = [0.898, 0.106, 0.165];    // #E51B2A
        $text = [0.09, 0.17, 0.27];      // #172B45
        $pdf = new SimplePdf(842, 595);
        $pdf->rect(22, 22, 798, 551, null, $deep, 3);
        $pdf->rect(32, 32, 778, 531, null, $primary, 0.75);
        $logo = App::root() . '/public/' . Brand::get('LOGO_HORIZONTAL');
        $lw = 330;
        $lh = $pdf->imageFitWidth($logo, (842 - $lw) / 2, 595 - 60 - 330 * 475 / 2000, $lw) ?? 0;
        if ($lh === 0) {
            $pdf->textCentered(strtoupper((string)Brand::get('APP_NAME')), 500, 26, true, $deep);
        }
        $pdf->rect(321, 405, 200, 3, $red);
        $pdf->textCentered('Certificate of Completion', 365, 34, true, $deep);
        $pdf->textCentered('This is to certify that', 330, 14, false, $text);
        $pdf->textCentered((string)($s['learner'] ?? ''), 288, 28, true, $primary);
        $pdf->textCentered('has successfully completed the course', 256, 14, false, $text);
        $pdf->textCentered((string)($s['course'] ?? ''), 222, 22, true, $deep);
        $when = 'Completed on ' . date('d M Y', strtotime($cert['issued_at'])) . ($cert['score_pct'] !== null ? '   |   Score ' . rtrim(rtrim(number_format((float)$cert['score_pct'], 1), '0'), '.') . '%' : '')
            . ($cert['expires_at'] ? '   |   Valid until ' . date('d M Y', strtotime($cert['expires_at'])) : '');
        $pdf->textCentered($when, 182, 12, false, $text);
        $pdf->textCentered('Certificate ID: ' . $cert['certificate_uid'], 110, 11, true, $deep);
        $pdf->textCentered('Verify authenticity: ' . $verifyUrl, 92, 9, false, $text);
        $pdf->textCentered((string)Brand::get('APP_FULL_NAME') . '  |  ' . Brand::get('APP_TAGLINE'), 56, 9, false, $primary);
        return $pdf->output();
    }
}

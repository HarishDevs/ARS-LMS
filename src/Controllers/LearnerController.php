<?php
declare(strict_types=1);

namespace ArsLms\Controllers;

use ArsLms\Brand;
use ArsLms\Core\{App, Db, Request, Response};
use ArsLms\Services\{AccessPolicy, Assessments, Certificates, Media, Notifier, Progress, Settings};

final class LearnerController extends Controller
{
    /** Published courses the user is entitled to, enriched with progress. */
    private function myCourses(): array
    {
        $ent = AccessPolicy::entitledCourses($this->user());
        if (!$ent) {
            return [];
        }
        $ids = array_keys($ent);
        $rows = Db::all('SELECT c.id, c.code, c.title, c.description, c.thumbnail_path, c.difficulty, c.duration_minutes, c.published_at, c.category_id,
                                cat.name AS category, e.status AS enr_status, e.progress_pct, e.completed_at
                         FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id
                         LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
                         WHERE c.id IN (' . Db::in($ids) . ')', array_merge([$this->uid()], $ids));
        foreach ($rows as &$r) {
            $a = $ent[(int)$r['id']];
            $r += ['mandatory' => $a['mandatory'], 'due_at' => $a['due_at'], 'locked' => !$a['allowed'], 'reason' => $a['reason']];
            $r['progress_pct'] = (float)($r['progress_pct'] ?? 0);
            $r['enr_status'] = $r['enr_status'] ?? 'not_started';
        }
        return $rows;
    }

    public function dashboard(Request $req): Response
    {
        $courses = $this->myCourses();
        $today = gmdate('Y-m-d');
        $mandatory = array_values(array_filter($courses, fn($c) => $c['mandatory'] && $c['enr_status'] !== 'completed'));
        $deadlines = array_values(array_filter($courses, fn($c) => $c['due_at'] && $c['enr_status'] !== 'completed'));
        usort($deadlines, fn($a, $b) => strcmp($a['due_at'], $b['due_at']));
        $recent = $courses;
        usort($recent, fn($a, $b) => strcmp((string)$b['published_at'], (string)$a['published_at']));
        $recommended = array_values(array_filter($courses, fn($c) => !$c['mandatory'] && $c['enr_status'] === 'not_started' && !$c['locked']));
        $stats = [
            'assigned' => count($courses),
            'completed' => count(array_filter($courses, fn($c) => $c['enr_status'] === 'completed')),
            'in_progress' => count(array_filter($courses, fn($c) => $c['enr_status'] === 'in_progress')),
            'hours' => round((float)Db::val('SELECT COALESCE(SUM(watched_seconds),0) FROM lesson_progress WHERE user_id = ?', [$this->uid()]) / 3600, 1),
            'certificates' => (int)Db::val('SELECT COUNT(*) FROM certificates WHERE user_id = ? AND revoked_at IS NULL', [$this->uid()]),
        ];
        return $this->view('learner/dashboard', [
            'courses' => $courses, 'mandatory' => $mandatory, 'deadlines' => array_slice($deadlines, 0, 5), 'today' => $today,
            'recent' => array_slice($recent, 0, 6), 'recommended' => array_slice($recommended, 0, 4),
            'continue' => Progress::continueWatching($this->uid()), 'stats' => $stats,
            'history' => Db::all("SELECT c.id, c.title, e.completed_at FROM enrollments e JOIN courses c ON c.id = e.course_id
                                  WHERE e.user_id = ? AND e.status = 'completed' ORDER BY e.completed_at DESC LIMIT 5", [$this->uid()]),
        ]);
    }

    public function catalog(Request $req): Response
    {
        $courses = $this->myCourses();
        $q = mb_strtolower($req->str('q'));
        $status = $req->str('status');
        $cat = $req->int('category');
        $filtered = array_values(array_filter($courses, function ($c) use ($q, $status, $cat) {
            return ($q === '' || str_contains(mb_strtolower($c['title'] . ' ' . $c['description'] . ' ' . $c['code']), $q))
                && ($status === '' || ($status === 'mandatory' ? $c['mandatory'] : $c['enr_status'] === $status))
                && (!$cat || (int)$c['category_id'] === $cat);
        }));
        usort($filtered, fn($a, $b) => strcasecmp($a['title'], $b['title']));
        $cats = Db::all('SELECT id, name FROM course_categories WHERE organization_id = ? ORDER BY name', [$this->orgId()]);
        return $this->view('learner/catalog', ['courses' => $filtered, 'cats' => $cats, 'q' => $req->str('q'), 'status' => $status, 'cat' => $cat]);
    }

    public function course(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $access = AccessPolicy::checkCourse($this->user(), $id, $req->ip());
        if (!$access['entitled'] && !$access['allowed']) {
            return $this->forbidden('This course is not assigned to you.');
        }
        $course = Db::one('SELECT c.*, cat.name AS category, t.name AS trainer FROM courses c
                           LEFT JOIN course_categories cat ON cat.id = c.category_id LEFT JOIN users t ON t.id = c.trainer_id WHERE c.id = ?', [$id]);
        if (!$course) {
            return $this->notFound();
        }
        $staff = $access['reason'] === 'staff_preview';
        $modules = Db::all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order, id', [$id]);
        $lessons = Db::all("SELECT l.*, COALESCE(lp.completed,0) AS done, COALESCE(lp.position_seconds,0) AS pos
                            FROM lessons l LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ?
                            WHERE l.course_id = ? " . ($staff ? '' : "AND l.status = 'published'") . ' ORDER BY l.sort_order, l.id', [$this->uid(), $id]);
        $byModule = [];
        foreach ($lessons as $l) {
            $byModule[$l['module_id']][] = $l;
        }
        $prereq = Db::all('SELECT c.id, c.title FROM course_prerequisites p JOIN courses c ON c.id = p.prerequisite_course_id WHERE p.course_id = ?', [$id]);
        $enr = Db::one('SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?', [$this->uid(), $id]);
        $assessments = Db::all("SELECT a.*, (SELECT COUNT(*) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ?) AS used,
                                (SELECT MAX(t.score_pct) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ? AND t.status = 'submitted') AS best,
                                (SELECT MAX(t.passed) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ?) AS passed
                                FROM assessments a WHERE a.course_id = ? AND a.status = 'published'", [$this->uid(), $this->uid(), $this->uid(), $id]);
        $cert = Db::one('SELECT * FROM certificates WHERE user_id = ? AND course_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1', [$this->uid(), $id]);
        $feedback = Db::one('SELECT * FROM course_feedback WHERE user_id = ? AND course_id = ?', [$this->uid(), $id]);
        $resume = Progress::continueWatching($this->uid(), 20);
        $resume = array_values(array_filter($resume, fn($r) => (int)$r['course_id'] === $id))[0] ?? null;
        return $this->view('learner/course', compact('course', 'modules', 'byModule', 'prereq', 'enr', 'access', 'assessments', 'cert', 'feedback', 'resume', 'staff'));
    }

    public function lesson(Request $req): Response
    {
        $lessonId = (int)$req->params['id'];
        $lesson = Db::one('SELECT l.*, c.title AS course_title FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?', [$lessonId]);
        if (!$lesson) {
            return $this->notFound();
        }
        $access = AccessPolicy::checkCourse($this->user(), (int)$lesson['course_id'], $req->ip(), $lessonId);
        if (!$access['allowed']) {
            return $access['entitled'] ? $this->redirectLocked((int)$lesson['course_id']) : $this->forbidden('You do not have access to this lesson.');
        }
        $staff = $access['reason'] === 'staff_preview';
        if ($lesson['status'] !== 'published' && !$staff) {
            return $this->notFound();
        }
        $playlist = Db::all("SELECT l.id, l.title, l.duration_seconds, l.module_id, COALESCE(lp.completed,0) AS done, m.title AS module_title
                             FROM lessons l JOIN course_modules m ON m.id = l.module_id
                             LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ?
                             WHERE l.course_id = ? " . ($staff ? '' : "AND l.status = 'published'") . ' ORDER BY m.sort_order, m.id, l.sort_order, l.id', [$this->uid(), $lesson['course_id']]);
        $idx = array_search($lessonId, array_column($playlist, 'id'));
        $next = ($idx !== false && isset($playlist[$idx + 1])) ? $playlist[$idx + 1] : null;
        $prev = ($idx !== false && $idx > 0) ? $playlist[$idx - 1] : null;
        $resources = Db::all("SELECT id, title, mime_type, size_bytes FROM lesson_resources WHERE lesson_id = ? AND kind = 'document'", [$lessonId]);
        return $this->view('learner/lesson', compact('lesson', 'playlist', 'next', 'prev', 'resources'));
    }

    private function redirectLocked(int $courseId): Response
    {
        $this->flash('error', 'Complete the prerequisite course(s) first.');
        return $this->redirect('/course/' . $courseId);
    }

    public function certificates(Request $req): Response
    {
        $certs = Db::all('SELECT ct.*, c.title FROM certificates ct JOIN courses c ON c.id = ct.course_id WHERE ct.user_id = ? ORDER BY ct.issued_at DESC', [$this->uid()]);
        return $this->view('learner/certificates', compact('certs'));
    }

    public function certificatePdf(Request $req): Response
    {
        $c = Db::one('SELECT * FROM certificates WHERE certificate_uid = ? AND user_id = ?', [$req->params['uid'], $this->uid()]);
        if (!$c || Certificates::status($c) === 'revoked') {
            return $this->notFound();
        }
        $verify = rtrim((string)\ArsLms\Core\Env::get('APP_URL', ''), '/') . url('/verify/' . $c['certificate_uid']);
        return new Response(200, Certificates::pdf($c, $verify), [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'inline; filename="certificate-' . $c['certificate_uid'] . '.pdf"',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public function verify(Request $req): Response
    {
        $c = Db::one('SELECT ct.*, c.title FROM certificates ct JOIN courses c ON c.id = ct.course_id WHERE ct.certificate_uid = ?', [strtoupper($req->params['uid'])]);
        return $this->view('public/verify', ['cert' => $c, 'status' => $c ? Certificates::status($c) : null], 'layouts/auth', $c ? 200 : 404);
    }

    public function feedback(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $r = max(1, min(5, $req->int('rating', 5)));
        $a = AccessPolicy::checkCourse($this->user(), $id, $req->ip(), null, false);
        if (!$a['entitled']) {
            return $this->forbidden();
        }
        Db::q('INSERT INTO course_feedback (course_id, user_id, rating, comment) VALUES (?,?,?,?)
               ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment)', [$id, $this->uid(), $r, mb_substr($req->str('comment'), 0, 1000) ?: null]);
        $this->flash('success', 'Thanks for your feedback.');
        return $this->redirect("/course/$id");
    }

    // ---- notifications ----
    public function notifications(Request $req): Response
    {
        $items = Notifier::recent($this->uid(), 100);
        return $this->view('learner/notifications', compact('items'));
    }

    public function notificationsRead(Request $req): Response
    {
        Notifier::markRead($this->uid(), $req->int('id') ?: null);
        return $this->redirect($req->str('next') && str_starts_with($req->str('next'), '/') && !str_starts_with($req->str('next'), '//') ? $req->str('next') : '/notifications');
    }

    // ---- assessments ----
    private function assessmentFor(int $id): ?array
    {
        $a = Db::one("SELECT a.*, c.title AS course_title FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = ? AND a.status = 'published'", [$id]);
        if (!$a) {
            return null;
        }
        return AccessPolicy::checkCourse($this->user(), (int)$a['course_id'], null, null, false)['allowed'] ? $a : null;
    }

    public function assessmentIntro(Request $req): Response
    {
        $a = $this->assessmentFor((int)$req->params['id']);
        if (!$a) {
            return $this->forbidden();
        }
        $attempts = Db::all('SELECT * FROM assessment_attempts WHERE assessment_id = ? AND user_id = ? ORDER BY attempt_no DESC', [$a['id'], $this->uid()]);
        return $this->view('learner/assessment_intro', compact('a', 'attempts'));
    }

    public function assessmentStart(Request $req): Response
    {
        $a = $this->assessmentFor((int)$req->params['id']);
        if (!$a) {
            return $this->forbidden();
        }
        $r = Assessments::start($this->uid(), $a);
        if (!$r['ok']) {
            $this->flash('error', $r['error']);
            return $this->redirect('/assessment/' . $a['id']);
        }
        return $this->redirect('/attempt/' . $r['attempt']['id']);
    }

    private function attemptFor(int $id): ?array
    {
        $t = Db::one('SELECT * FROM assessment_attempts WHERE id = ? AND user_id = ?', [$id, $this->uid()]);
        return $t;
    }

    public function attempt(Request $req): Response
    {
        $t = $this->attemptFor((int)$req->params['id']);
        if (!$t) {
            return $this->notFound();
        }
        $a = $this->assessmentFor((int)$t['assessment_id']);
        if (!$a) {
            return $this->forbidden();
        }
        if ($t['status'] !== 'in_progress') {
            return $this->redirect('/attempt/' . $t['id'] . '/result');
        }
        return $this->view('learner/attempt', ['t' => $t, 'a' => $a, 'questions' => Assessments::questionsFor($t)]);
    }

    public function attemptSubmit(Request $req): Response
    {
        $t = $this->attemptFor((int)$req->params['id']);
        $a = $t ? $this->assessmentFor((int)$t['assessment_id']) : null;
        if (!$t || !$a) {
            return $this->forbidden();
        }
        $answers = [];
        foreach ((array)($req->post['q'] ?? []) as $qid => $opts) {
            $answers[(int)$qid] = array_map('intval', (array)$opts);
        }
        $r = Assessments::submit($t, $a, $answers);
        if (!$r['ok']) {
            $this->flash('error', $r['error']);
        }
        return $this->redirect('/attempt/' . $t['id'] . '/result');
    }

    public function attemptResult(Request $req): Response
    {
        $t = $this->attemptFor((int)$req->params['id']);
        $a = $t ? Db::one('SELECT a.*, c.title AS course_title FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = ?', [$t['assessment_id']]) : null;
        if (!$t || !$a) {
            return $this->notFound();
        }
        $answers = Db::all('SELECT q.text, q.explanation, an.is_correct, an.selected_option_ids FROM assessment_answers an JOIN questions q ON q.id = an.question_id WHERE an.attempt_id = ?', [$t['id']]);
        return $this->view('learner/attempt_result', compact('t', 'a', 'answers'));
    }

    // ---- authorised file delivery ----
    public function resource(Request $req): Response
    {
        $r = Db::one('SELECT r.*, l.course_id FROM lesson_resources r JOIN lessons l ON l.id = r.lesson_id WHERE r.id = ?', [(int)$req->params['id']]);
        if (!$r || !AccessPolicy::checkCourse($this->user(), (int)$r['course_id'], $req->ip(), null, false)['allowed']) {
            return $this->forbidden();
        }
        $path = Media::path($r['storage_path']);
        if (!$path) {
            return $this->notFound();
        }
        $name = preg_replace('/[^A-Za-z0-9._ -]/', '_', $r['title']) . '.' . pathinfo($path, PATHINFO_EXTENSION);
        return Response::file($path, $r['mime_type'], null, ['Content-Disposition' => 'attachment; filename="' . $name . '"', 'X-Content-Type-Options' => 'nosniff']);
    }

    public function thumb(Request $req): Response
    {
        $kind = $req->params['kind'];
        $id = (int)$req->params['id'];
        $row = $kind === 'course'
            ? Db::one('SELECT thumbnail_path AS p, id AS course_id FROM courses WHERE id = ?', [$id])
            : Db::one('SELECT thumbnail_path AS p, course_id FROM lessons WHERE id = ?', [$id]);
        if (!$row || !$row['p'] || !AccessPolicy::checkCourse($this->user(), (int)$row['course_id'], null, null, false)['entitled']) {
            return $this->notFound();
        }
        $path = Media::path($row['p']);
        if (!$path) {
            return $this->notFound();
        }
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($path);
        return Response::file($path, $mime, null, ['Cache-Control' => 'private, max-age=3600']);
    }

    // ---- PWA ----
    public function manifest(Request $req): Response
    {
        $icons = [];
        foreach (Brand::get('APP_ICONS') as [$size, $file]) {
            // 'any' only: the supplied icon has opaque white corners, so it is NOT safe as a maskable icon (see docs/BRANDING.md).
            $icons[] = ['src' => url(Brand::get('APP_ICON_DIR') . '/' . $file), 'sizes' => "{$size}x{$size}", 'type' => 'image/png', 'purpose' => 'any'];
        }
        $m = [
            'id' => url('/'), 'name' => Brand::get('APP_NAME'), 'short_name' => Brand::get('APP_SHORT_NAME'),
            'description' => Brand::get('APP_FULL_NAME') . ' — ' . Brand::get('APP_TAGLINE'),
            'start_url' => url('/') . '?source=pwa', 'scope' => url('/'), 'display' => 'standalone',
            'orientation' => 'any', 'background_color' => Brand::get('BACKGROUND_COLOR'), 'theme_color' => Brand::get('THEME_COLOR'),
            'lang' => 'en', 'categories' => ['education'], 'icons' => $icons,
        ];
        return new Response(200, json_encode($m, JSON_UNESCAPED_SLASHES), ['Content-Type' => 'application/manifest+json', 'Cache-Control' => 'public, max-age=3600']);
    }

    /** /favicon.ico and /apple-touch-icon.png resolve to the single supplied files (no duplicate copies). */
    public function favicon(Request $req): Response
    {
        $isApple = str_contains($req->path, 'apple-touch');
        $path = App::root() . '/public/' . Brand::get($isApple ? 'APPLE_TOUCH_ICON' : 'FAVICON');
        return Response::file($path, $isApple ? 'image/png' : 'image/vnd.microsoft.icon', null, ['Cache-Control' => 'public, max-age=86400']);
    }

    public function offline(Request $req): Response
    {
        return $this->view('public/offline', [], 'layouts/auth');
    }
}

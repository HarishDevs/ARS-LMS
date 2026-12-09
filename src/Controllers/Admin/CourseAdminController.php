<?php
declare(strict_types=1);

namespace ArsLms\Controllers\Admin;

use ArsLms\Controllers\Controller;
use ArsLms\Core\{Db, Request, Response, Validator};
use ArsLms\Services\{Assignments, Media, Notifier, Permissions, Settings};

/** Courses, modules, lessons, media upload, access/assignments, assessments & question bank. */
final class CourseAdminController extends Controller
{
    /** Trainers without courses.manage_all may only change courses they own or train. */
    private function course(int $id, bool $forEdit = true): ?array
    {
        $c = Db::one('SELECT * FROM courses WHERE id = ?', [$id]);
        if (!$c) { return null; }
        if ($forEdit && !$this->can('courses.manage_all') && (int)$c['owner_id'] !== $this->uid() && (int)$c['trainer_id'] !== $this->uid()) { return null; }
        return $c;
    }

    // ------------------------------------------------------------------ list / create / edit
    public function index(Request $req): Response
    {
        $q = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $req->str('q')) . '%';
        $where = 'WHERE (c.title LIKE ? OR c.code LIKE ?)';
        $params = [$q, $q];
        if (in_array($req->str('status'), ['draft', 'published', 'archived'], true)) { $where .= ' AND c.status = ?'; $params[] = $req->str('status'); }
        if (!$this->can('courses.manage_all')) { $where .= ' AND (c.owner_id = ? OR c.trainer_id = ?)'; array_push($params, $this->uid(), $this->uid()); }
        $p = $this->paginate($req, "SELECT COUNT(*) FROM courses c $where",
            "SELECT c.id, c.code, c.title, c.status, c.current_version, c.updated_at, cat.name AS category, t.name AS trainer,
                    (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS enrolled
             FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id LEFT JOIN users t ON t.id = c.trainer_id $where ORDER BY c.updated_at DESC", $params);
        return $this->admin('admin/courses', ['title' => 'Courses', 'q' => $req->str('q'), 'status' => $req->str('status')] + $p);
    }

    private function formData(?array $c): array
    {
        return ['cats' => Db::all('SELECT id, name FROM course_categories ORDER BY name'),
            'trainers' => Db::all("SELECT u.id, u.name FROM users u WHERE u.status = 'active' ORDER BY u.name"),
            'others' => Db::all('SELECT id, title FROM courses WHERE id <> ? ORDER BY title', [$c['id'] ?? 0]),
            'prereq' => $c ? array_map('intval', array_column(Db::all('SELECT prerequisite_course_id AS id FROM course_prerequisites WHERE course_id = ?', [$c['id']]), 'id')) : []];
    }

    public function form(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $c = $id ? $this->course($id) : null;
        if ($id && !$c) { return $this->forbidden(); }
        return $this->admin('admin/course_form', ['title' => $c ? 'Edit course' : 'New course', 'c' => $c ?? [], 'errors' => []] + $this->formData($c));
    }

    public function save(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $existing = $id ? $this->course($id) : null;
        if ($id && !$existing) { return $this->forbidden(); }
        [$d, $err] = Validator::check($req->post, ['code' => 'required|max:40|regex:/^[A-Za-z0-9._-]+$/', 'title' => 'required|max:255', 'description' => 'max:5000', 'category_id' => 'int', 'trainer_id' => 'int',
            'difficulty' => 'required|in:beginner,intermediate,advanced', 'duration_minutes' => 'int|min:0', 'expires_at' => 'date', 'certificate_validity_days' => 'int|min:1']);
        if (!$err && Db::val('SELECT id FROM courses WHERE organization_id = ? AND code = ? AND id <> ?', [$this->orgId(), $d['code'], $id])) { $err['code'] = 'Course code already exists.'; }
        $pre = array_values(array_unique(array_filter(array_map('intval', (array)($req->post['prereq'] ?? [])), fn($p) => $p !== $id)));
        if ($err) { return $this->admin('admin/course_form', ['title' => $id ? 'Edit course' : 'New course', 'c' => $req->post + ($existing ?? []), 'errors' => $err] + $this->formData($existing), 422); }
        $data = ['code' => $d['code'], 'title' => $d['title'], 'description' => $d['description'], 'category_id' => $d['category_id'] ?: null, 'trainer_id' => $d['trainer_id'] ?: null,
            'difficulty' => $d['difficulty'], 'duration_minutes' => (int)$d['duration_minutes'], 'expires_at' => $d['expires_at'], 'certificate_validity_days' => $d['certificate_validity_days'] ?: null];
        $thumb = $req->files['thumbnail'] ?? null;
        if ($thumb && $thumb['error'] !== UPLOAD_ERR_NO_FILE) {
            $r = Media::storeFile($thumb, Media::IMAGE_MIMES, 'thumbs', 5);
            if (!$r['ok']) { $err['thumbnail'] = $r['error']; return $this->admin('admin/course_form', ['title' => 'Course', 'c' => $req->post + ($existing ?? []), 'errors' => $err] + $this->formData($existing), 422); }
            $data['thumbnail_path'] = $r['path'];
        }
        Db::transaction(function () use (&$id, $data, $pre) {
            if ($id) { Db::update('courses', $data, 'id = ?', [$id]); }
            else { $id = Db::insert('courses', $data + ['organization_id' => $this->orgId(), 'owner_id' => $this->uid()]); }
            Db::exec('DELETE FROM course_prerequisites WHERE course_id = ?', [$id]);
            foreach ($pre as $p) { Db::insert('course_prerequisites', ['course_id' => $id, 'prerequisite_course_id' => $p]); }
        });
        $this->audit($existing ? 'course.update' : 'course.create', 'course', $id, $data['title']);
        $this->flash('success', 'Course saved.');
        return $this->redirect("/admin/courses/$id");
    }

    public function status(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $c = $this->course($id);
        $to = $req->str('to');
        if (!$c || !in_array($to, ['draft', 'published', 'archived'], true)) { return $this->forbidden(); }
        if (!$this->can('courses.publish')) { return $this->forbidden('You cannot publish or archive courses.'); }
        if ($to === 'published' && !Db::val("SELECT COUNT(*) FROM lessons WHERE course_id = ? AND status = 'published'", [$id])) {
            $this->flash('error', 'Publish at least one lesson before publishing the course.');
            return $this->redirect("/admin/courses/$id");
        }
        Db::update('courses', ['status' => $to, 'published_at' => $to === 'published' ? gmdate('Y-m-d H:i:s') : $c['published_at']], 'id = ?', [$id]);
        $this->audit('course.status', 'course', $id, ['to' => $to]);
        $this->flash('success', "Course is now $to.");
        return $this->redirect("/admin/courses/$id");
    }

    /** New version: snapshot the structure so history/certificates stay intact when content changes. */
    public function newVersion(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $c = $this->course($id);
        if (!$c) { return $this->forbidden(); }
        $snap = ['course' => $c, 'modules' => Db::all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order', [$id]), 'lessons' => Db::all('SELECT id, module_id, title, sort_order, status, duration_seconds, media_asset_id FROM lessons WHERE course_id = ? ORDER BY sort_order', [$id])];
        $v = (int)$c['current_version'];
        Db::transaction(function () use ($id, $v, $snap, $req) {
            Db::q('INSERT IGNORE INTO course_versions (course_id, version_no, note, snapshot, created_by) VALUES (?,?,?,?,?)', [$id, $v, mb_substr($req->str('note'), 0, 255) ?: null, json_encode($snap, JSON_UNESCAPED_UNICODE), $this->uid()]);
            Db::exec('UPDATE courses SET current_version = current_version + 1 WHERE id = ?', [$id]);
        });
        $this->audit('course.version', 'course', $id, ['from' => $v, 'to' => $v + 1]);
        $this->flash('success', "Version $v archived; course is now version " . ($v + 1) . '. Learners who completed an earlier version keep their certificates.');
        return $this->redirect("/admin/courses/$id");
    }

    public function delete(Request $req): Response
    {
        $id = (int)$req->params['id'];
        if (!$this->course($id) || !$this->can('courses.delete')) { return $this->forbidden(); }
        if (Db::val('SELECT COUNT(*) FROM certificates WHERE course_id = ?', [$id])) {
            $this->flash('error', 'This course has issued certificates. Archive it instead of deleting.');
            return $this->redirect("/admin/courses/$id");
        }
        Db::exec('DELETE FROM courses WHERE id = ?', [$id]);
        $this->audit('course.delete', 'course', $id);
        $this->flash('success', 'Course deleted.');
        return $this->redirect('/admin/courses');
    }

    // ------------------------------------------------------------------ editor (modules + lessons)
    public function editor(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $c = $this->course($id);
        if (!$c) { return $this->forbidden(); }
        $modules = Db::all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order, id', [$id]);
        $lessons = Db::all('SELECT l.*, m.status AS media_status, m.original_name FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.course_id = ? ORDER BY l.sort_order, l.id', [$id]);
        $by = [];
        foreach ($lessons as $l) { $by[$l['module_id']][] = $l; }
        $stats = Db::one("SELECT COUNT(*) enrolled, SUM(status='completed') completed FROM enrollments WHERE course_id = ?", [$id]);
        return $this->admin('admin/course_editor', ['title' => $c['title'], 'c' => $c, 'modules' => $modules, 'by' => $by, 'stats' => $stats,
            'versions' => Db::all('SELECT version_no, note, created_at FROM course_versions WHERE course_id = ? ORDER BY version_no DESC', [$id])]);
    }

    public function moduleSave(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid)) { return $this->forbidden(); }
        $title = mb_substr($req->str('title'), 0, 255);
        if ($title === '') { $this->flash('error', 'Module title is required.'); return $this->redirect("/admin/courses/$cid"); }
        if ($mid = $req->int('module_id')) { Db::update('course_modules', ['title' => $title, 'description' => $req->str('description') ?: null], 'id = ? AND course_id = ?', [$mid, $cid]); }
        else { Db::insert('course_modules', ['course_id' => $cid, 'title' => $title, 'description' => $req->str('description') ?: null, 'sort_order' => 1 + (int)Db::val('SELECT COALESCE(MAX(sort_order),0) FROM course_modules WHERE course_id = ?', [$cid])]); }
        $this->audit('module.save', 'course', $cid, $title);
        return $this->redirect("/admin/courses/$cid");
    }

    public function moduleDelete(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if ($this->course($cid)) { Db::exec('DELETE FROM course_modules WHERE id = ? AND course_id = ?', [(int)$req->params['mid'], $cid]); $this->audit('module.delete', 'course', $cid); $this->flash('success', 'Module deleted.'); }
        return $this->redirect("/admin/courses/$cid");
    }

    /** Move a module or lesson up/down by swapping sort_order with its neighbour. */
    public function move(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid)) { return $this->forbidden(); }
        $type = $req->params['type'];
        $table = $type === 'module' ? 'course_modules' : 'lessons';
        $row = Db::one("SELECT id, sort_order" . ($type === 'lesson' ? ', module_id' : '') . " FROM $table WHERE id = ? AND course_id = ?", [(int)$req->params['item'], $cid]);
        if ($row) {
            $dir = $req->params['dir'] === 'up' ? '<' : '>';
            $ord = $req->params['dir'] === 'up' ? 'DESC' : 'ASC';
            $scope = $type === 'lesson' ? ' AND module_id = ' . (int)$row['module_id'] : '';
            $n = Db::one("SELECT id, sort_order FROM $table WHERE course_id = ? $scope AND (sort_order $dir ? OR (sort_order = ? AND id $dir ?)) ORDER BY sort_order $ord, id $ord LIMIT 1", [$cid, $row['sort_order'], $row['sort_order'], $row['id']]);
            if ($n) {
                $a = (int)$row['sort_order']; $b = (int)$n['sort_order'];
                if ($a === $b) { $b = $a + ($req->params['dir'] === 'up' ? -1 : 1); }
                Db::transaction(function () use ($table, $row, $n, $a, $b) { Db::exec("UPDATE $table SET sort_order = ? WHERE id = ?", [$b, $row['id']]); Db::exec("UPDATE $table SET sort_order = ? WHERE id = ?", [$a, $n['id']]); });
            }
        }
        return $this->redirect("/admin/courses/$cid");
    }

    // ------------------------------------------------------------------ lessons
    private function lesson(int $id): ?array
    {
        $l = Db::one('SELECT l.*, m.status AS media_status, m.original_name, m.error_message FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.id = ?', [$id]);
        return ($l && $this->course((int)$l['course_id'])) ? $l : null;
    }

    public function lessonNew(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        $mid = $req->int('module_id');
        if (!$this->course($cid) || !Db::val('SELECT id FROM course_modules WHERE id = ? AND course_id = ?', [$mid, $cid])) { return $this->forbidden(); }
        $title = mb_substr($req->str('title'), 0, 255);
        if ($title === '') { $this->flash('error', 'Lesson title is required.'); return $this->redirect("/admin/courses/$cid"); }
        $id = Db::insert('lessons', ['course_id' => $cid, 'module_id' => $mid, 'title' => $title, 'sort_order' => 1 + (int)Db::val('SELECT COALESCE(MAX(sort_order),0) FROM lessons WHERE module_id = ?', [$mid])]);
        $this->audit('lesson.create', 'lesson', $id, $title);
        return $this->redirect("/admin/lessons/$id");
    }

    public function lessonForm(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if (!$l) { return $this->forbidden(); }
        return $this->admin('admin/lesson_form', ['title' => 'Lesson · ' . $l['title'], 'l' => $l, 'course' => Db::one('SELECT id, title FROM courses WHERE id = ?', [$l['course_id']]),
            'modules' => Db::all('SELECT id, title FROM course_modules WHERE course_id = ? ORDER BY sort_order', [$l['course_id']]),
            'resources' => Db::all('SELECT id, kind, language, title, size_bytes FROM lesson_resources WHERE lesson_id = ? ORDER BY id', [$l['id']]),
            'maxMb' => Settings::int('upload.max_video_mb', 500), 'phpLimit' => ini_get('upload_max_filesize')]);
    }

    public function lessonSave(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if (!$l) { return $this->forbidden(); }
        $title = mb_substr($req->str('title'), 0, 255);
        $status = $req->str('status') === 'published' ? 'published' : 'draft';
        if ($title === '') { $this->flash('error', 'Title is required.'); return $this->redirect('/admin/lessons/' . $l['id']); }
        if ($status === 'published' && !$l['media_asset_id']) { $this->flash('error', 'Upload a video before publishing this lesson.'); $status = 'draft'; }
        $data = ['title' => $title, 'description' => $req->str('description') ?: null, 'status' => $status];
        if (Db::val('SELECT id FROM course_modules WHERE id = ? AND course_id = ?', [$req->int('module_id'), $l['course_id']])) { $data['module_id'] = $req->int('module_id'); }
        if ($req->int('duration_minutes') > 0 && (int)$l['duration_seconds'] === 0) { $data['duration_seconds'] = $req->int('duration_minutes') * 60; }
        Db::update('lessons', $data, 'id = ?', [$l['id']]);
        $this->audit('lesson.update', 'lesson', $l['id'], $title);
        $this->flash('success', 'Lesson saved.');
        return $this->redirect('/admin/lessons/' . $l['id']);
    }

    public function lessonVideo(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if (!$l || !$this->can('media.upload')) { return $this->forbidden(); }
        $r = Media::storeVideo($req->files['video'] ?? [], $this->orgId(), $this->uid());
        if (!$r['ok']) { $this->flash('error', $r['error']); return $this->redirect('/admin/lessons/' . $l['id']); }
        Db::update('lessons', ['media_asset_id' => $r['id'], 'duration_seconds' => 0], 'id = ?', [$l['id']]);
        $this->audit('lesson.video', 'lesson', $l['id'], ['media' => $r['id']]);
        $this->flash('success', 'Video uploaded and queued for secure processing. It is playable immediately; HLS encryption finishes in the background.');
        return $this->redirect('/admin/lessons/' . $l['id']);
    }

    public function lessonResource(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if (!$l || !$this->can('media.upload')) { return $this->forbidden(); }
        $kind = $req->str('kind') === 'caption' ? 'caption' : 'document';
        $r = Media::storeFile($req->files['file'] ?? [], $kind === 'caption' ? ['vtt' => Media::DOC_MIMES['vtt'], 'srt' => Media::DOC_MIMES['srt']] : array_diff_key(Media::DOC_MIMES, ['vtt' => 1, 'srt' => 1]), 'resources', Settings::int('upload.max_resource_mb', 25));
        if (!$r['ok']) { $this->flash('error', $r['error']); return $this->redirect('/admin/lessons/' . $l['id']); }
        Db::insert('lesson_resources', ['lesson_id' => $l['id'], 'kind' => $kind, 'language' => $kind === 'caption' ? (mb_substr($req->str('language'), 0, 10) ?: 'en') : null,
            'title' => mb_substr($req->str('title'), 0, 255) ?: pathinfo((string)$req->files['file']['name'], PATHINFO_FILENAME), 'storage_path' => $r['path'], 'mime_type' => $r['mime'], 'size_bytes' => $r['size']]);
        $this->audit('lesson.resource', 'lesson', $l['id'], $kind);
        $this->flash('success', ucfirst($kind) . ' added.');
        return $this->redirect('/admin/lessons/' . $l['id']);
    }

    public function resourceDelete(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if ($l) { Db::exec('DELETE FROM lesson_resources WHERE id = ? AND lesson_id = ?', [(int)$req->params['rid'], $l['id']]); $this->flash('success', 'Removed.'); }
        return $this->redirect('/admin/lessons/' . (int)$req->params['id']);
    }

    public function lessonDelete(Request $req): Response
    {
        $l = $this->lesson((int)$req->params['id']);
        if (!$l) { return $this->forbidden(); }
        Db::exec('DELETE FROM lessons WHERE id = ?', [$l['id']]);
        $this->audit('lesson.delete', 'lesson', $l['id'], $l['title']);
        $this->flash('success', 'Lesson deleted.');
        return $this->redirect('/admin/courses/' . $l['course_id']);
    }

    // ------------------------------------------------------------------ access / assignments
    public function access(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $c = $this->course($id, false);
        if (!$c) { return $this->notFound(); }
        $rows = Db::all("SELECT a.*, CASE a.target_type
              WHEN 'user' THEN (SELECT CONCAT(name,' (',employee_id,')') FROM users WHERE id = a.target_id)
              WHEN 'department' THEN (SELECT name FROM departments WHERE id = a.target_id)
              WHEN 'designation' THEN (SELECT name FROM designations WHERE id = a.target_id)
              WHEN 'role' THEN (SELECT name FROM roles WHERE id = a.target_id)
              WHEN 'group' THEN (SELECT name FROM user_groups WHERE id = a.target_id) ELSE 'Everyone' END AS target_name,
              (SELECT name FROM users WHERE id = a.assigned_by) AS by_name
              FROM course_assignments a WHERE a.course_id = ? ORDER BY a.revoked_at IS NOT NULL, a.id DESC", [$id]);
        return $this->admin('admin/course_access', ['title' => 'Access · ' . $c['title'], 'c' => $c, 'rows' => $rows,
            'depts' => Db::all('SELECT id, name FROM departments ORDER BY name'), 'desigs' => Db::all('SELECT id, name FROM designations ORDER BY name'),
            'roles' => Db::all('SELECT id, name FROM roles ORDER BY name'), 'groups' => Db::all('SELECT id, name FROM user_groups ORDER BY name'),
            'rules' => Db::all('SELECT r.*, d.name AS dept, g.name AS desig, ro.name AS role FROM assignment_rules r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN designations g ON g.id = r.designation_id LEFT JOIN roles ro ON ro.id = r.role_id WHERE r.course_id = ?', [$id])]);
    }

    public function assign(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid, false)) { return $this->notFound(); }
        $type = $req->str('target_type');
        $effect = $req->str('effect') === 'deny' ? 'deny' : 'allow';
        foreach (['starts_at', 'due_at', 'expires_at'] as $f) {
            if ($req->str($f) !== '' && !\DateTime::createFromFormat('Y-m-d', $req->str($f))) { $this->flash('error', 'Dates must be YYYY-MM-DD.'); return $this->redirect("/admin/courses/$cid/access"); }
        }
        $targets = [];
        if ($type === 'user') {
            foreach (preg_split('/[\s,;]+/', $req->str('employee_ids'), -1, PREG_SPLIT_NO_EMPTY) as $emp) {
                $uid = Db::val('SELECT id FROM users WHERE organization_id = ? AND (employee_id = ? OR email = ?)', [$this->orgId(), $emp, $emp]);
                if ($uid) { $targets[] = (int)$uid; } else { $this->flash('error', "Unknown employee: $emp"); }
            }
        } elseif (in_array($type, ['department', 'designation', 'role', 'group'], true)) { $targets[] = $req->int('target_id'); }
        elseif ($type === 'all') { $targets[] = null; }
        if (!$targets) { $this->flash('error', 'Choose who to assign.'); return $this->redirect("/admin/courses/$cid/access"); }
        foreach ($targets as $t) {
            Assignments::create($this->orgId(), $cid, $type, $t, $effect, $req->str('mandatory') === '1', $req->str('starts_at') ?: null, $req->str('due_at') ?: null, $req->str('expires_at') ?: null, $this->uid(), $req->str('note'));
        }
        $this->flash('success', count($targets) . ' assignment(s) created.');
        return $this->redirect("/admin/courses/$cid/access");
    }

    public function revoke(Request $req): Response
    {
        $a = Db::one('SELECT course_id FROM course_assignments WHERE id = ?', [(int)$req->params['aid']]);
        if ($a) { Assignments::revoke((int)$req->params['aid'], $this->uid()); $this->flash('success', 'Access revoked.'); }
        return $this->redirect('/admin/courses/' . (int)($a['course_id'] ?? 0) . '/access');
    }

    public function ruleSave(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid, false)) { return $this->notFound(); }
        $dept = $req->int('department_id') ?: null; $des = $req->int('designation_id') ?: null; $role = $req->int('role_id') ?: null;
        if (!$dept && !$des && !$role) { $this->flash('error', 'Pick at least one condition (department, designation or role).'); return $this->redirect("/admin/courses/$cid/access"); }
        Db::insert('assignment_rules', ['organization_id' => $this->orgId(), 'course_id' => $cid, 'department_id' => $dept, 'designation_id' => $des, 'role_id' => $role, 'is_mandatory' => $req->str('mandatory') === '1' ? 1 : 0, 'due_days' => $req->int('due_days') ?: null]);
        // Apply to everyone who already matches.
        $n = 0;
        foreach (Db::all("SELECT id FROM users WHERE status = 'active'") as $u) { $n += Assignments::applyRulesToUser((int)$u['id']); }
        $this->audit('rule.create', 'course', $cid, ['applied' => $n]);
        $this->flash('success', "Rule saved; $n existing user(s) assigned.");
        return $this->redirect("/admin/courses/$cid/access");
    }

    public function ruleDelete(Request $req): Response
    {
        Db::exec('DELETE FROM assignment_rules WHERE id = ?', [(int)$req->params['rid']]);
        return $this->redirect('/admin/courses/' . (int)$req->params['id'] . '/access');
    }

    // ------------------------------------------------------------------ assessments & question bank
    public function assessments(Request $req): Response
    {
        $id = (int)$req->params['id'];
        $c = $this->course($id);
        if (!$c || !$this->can('assessments.manage')) { return $this->forbidden(); }
        $assess = Db::all('SELECT a.*, (SELECT COUNT(*) FROM assessment_questions aq WHERE aq.assessment_id = a.id) AS qcount FROM assessments a WHERE a.course_id = ? ORDER BY a.id', [$id]);
        $qs = Db::all('SELECT q.*, (SELECT GROUP_CONCAT(CONCAT(IF(o.is_correct,"✔ ",""),o.text) SEPARATOR " | ") FROM question_options o WHERE o.question_id = q.id) AS opts FROM questions q WHERE q.course_id = ? ORDER BY q.id DESC', [$id]);
        $linked = [];
        foreach (Db::all('SELECT aq.assessment_id, aq.question_id FROM assessment_questions aq JOIN assessments a ON a.id = aq.assessment_id WHERE a.course_id = ?', [$id]) as $r) { $linked[$r['assessment_id']][] = (int)$r['question_id']; }
        return $this->admin('admin/assessments', ['title' => 'Assessments · ' . $c['title'], 'c' => $c, 'assess' => $assess, 'qs' => $qs, 'linked' => $linked]);
    }

    public function assessmentSave(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid) || !$this->can('assessments.manage')) { return $this->forbidden(); }
        [$d, $err] = Validator::check($req->post, ['title' => 'required|max:255', 'pass_pct' => 'required|min:1|max:100', 'max_attempts' => 'int|min:0', 'time_limit_minutes' => 'int|min:1', 'question_count' => 'int|min:1', 'retake_wait_minutes' => 'int|min:0']);
        if ($err) { foreach ($err as $e) { $this->flash('error', $e); } return $this->redirect("/admin/courses/$cid/assessments"); }
        $id = Db::insert('assessments', ['course_id' => $cid, 'title' => $d['title'], 'instructions' => $req->str('instructions') ?: null, 'pass_pct' => (float)$d['pass_pct'], 'max_attempts' => (int)$d['max_attempts'],
            'time_limit_minutes' => $d['time_limit_minutes'] ?: null, 'question_count' => $d['question_count'] ?: null, 'retake_wait_minutes' => (int)$d['retake_wait_minutes'], 'shuffle' => $req->str('shuffle') === '1' ? 1 : 0,
            'required_for_completion' => $req->str('required') === '1' ? 1 : 0, 'status' => 'draft']);
        $this->audit('assessment.create', 'assessment', $id, $d['title']);
        $this->flash('success', 'Assessment created (draft). Link questions, then publish.');
        return $this->redirect("/admin/courses/$cid/assessments");
    }

    public function assessmentUpdate(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        $aid = (int)$req->params['aid'];
        if (!$this->course($cid) || !$this->can('assessments.manage') || !Db::val('SELECT id FROM assessments WHERE id = ? AND course_id = ?', [$aid, $cid])) { return $this->forbidden(); }
        $act = $req->str('action');
        if ($act === 'delete') { Db::exec('DELETE FROM assessments WHERE id = ?', [$aid]); }
        elseif ($act === 'publish') {
            if (!Db::val('SELECT COUNT(*) FROM assessment_questions WHERE assessment_id = ?', [$aid])) { $this->flash('error', 'Link at least one question first.'); return $this->redirect("/admin/courses/$cid/assessments"); }
            Db::exec("UPDATE assessments SET status = 'published' WHERE id = ?", [$aid]);
        } elseif ($act === 'unpublish') { Db::exec("UPDATE assessments SET status = 'draft' WHERE id = ?", [$aid]); }
        elseif ($act === 'link') {
            Db::exec('DELETE FROM assessment_questions WHERE assessment_id = ?', [$aid]);
            foreach (array_map('intval', (array)($req->post['questions'] ?? [])) as $qid) { Db::q('INSERT IGNORE INTO assessment_questions (assessment_id, question_id) SELECT ?, id FROM questions WHERE id = ? AND course_id = ?', [$aid, $qid, $cid]); }
        }
        $this->audit('assessment.' . $act, 'assessment', $aid);
        $this->flash('success', 'Updated.');
        return $this->redirect("/admin/courses/$cid/assessments");
    }

    public function questionSave(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if (!$this->course($cid) || !$this->can('assessments.manage')) { return $this->forbidden(); }
        $type = in_array($req->str('type'), ['single', 'multiple', 'truefalse'], true) ? $req->str('type') : 'single';
        $text = mb_substr($req->str('text'), 0, 2000);
        $opts = $type === 'truefalse' ? ['True', 'False'] : array_values(array_filter(array_map(fn($o) => mb_substr(trim((string)$o), 0, 500), (array)($req->post['opt'] ?? [])), fn($o) => $o !== ''));
        $correct = array_map('intval', (array)($req->post['correct'] ?? []));
        $valid = array_values(array_filter($correct, fn($i) => isset($opts[$i])));
        if ($text === '' || count($opts) < 2 || !$valid || ($type !== 'multiple' && count($valid) !== 1)) {
            $this->flash('error', 'A question needs text, at least two options and the correct answer(s) (exactly one unless multiple-select).');
            return $this->redirect("/admin/courses/$cid/assessments");
        }
        Db::transaction(function () use ($cid, $type, $text, $opts, $valid, $req) {
            $qid = Db::insert('questions', ['course_id' => $cid, 'type' => $type, 'text' => $text, 'explanation' => $req->str('explanation') ?: null, 'points' => max(0.5, (float)($req->post['points'] ?? 1))]);
            foreach ($opts as $i => $o) { Db::insert('question_options', ['question_id' => $qid, 'text' => $o, 'is_correct' => in_array($i, $valid, true) ? 1 : 0, 'sort_order' => $i]); }
        });
        $this->audit('question.create', 'course', $cid);
        $this->flash('success', 'Question added to the bank.');
        return $this->redirect("/admin/courses/$cid/assessments");
    }

    public function questionDelete(Request $req): Response
    {
        $cid = (int)$req->params['id'];
        if ($this->course($cid) && $this->can('assessments.manage')) { Db::exec('DELETE FROM questions WHERE id = ? AND course_id = ?', [(int)$req->params['qid'], $cid]); }
        return $this->redirect("/admin/courses/$cid/assessments");
    }
}

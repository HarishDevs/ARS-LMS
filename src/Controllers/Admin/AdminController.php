<?php
declare(strict_types=1);

namespace ArsLms\Controllers\Admin;

use ArsLms\Controllers\Controller;
use ArsLms\Core\{Db, Request, Response, Validator};
use ArsLms\Services\{Assignments, Audit, Auth, CsvImport, Notifier, Permissions, Reports, Settings};

/** People, organisation, roles, categories, settings, audit, announcements, reports, media. */
final class AdminController extends Controller
{
    // ------------------------------------------------------------------ dashboard
    public function dashboard(Request $req): Response
    {
        $s = Reports::summary();
        $top = Db::all("SELECT c.title, COUNT(e.id) AS enrolled, SUM(e.status='completed') AS done FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id
                        WHERE c.status = 'published' GROUP BY c.id ORDER BY enrolled DESC LIMIT 6");
        $dept = Reports::departmentCompletion();
        $recent = Db::all('SELECT a.action, a.entity_type, a.entity_id, a.created_at, u.name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 8');
        $pending = array_slice(array_filter(Reports::pendingMandatory(), fn($r) => $r['status'] === 'overdue'), 0, 6);
        $media = Db::all("SELECT status, COUNT(*) c FROM media_assets GROUP BY status");
        return $this->admin('admin/dashboard', ['title' => 'Dashboard', 's' => $s, 'top' => $top, 'dept' => $dept, 'recent' => $recent, 'pending' => $pending, 'media' => $media]);
    }

    // ------------------------------------------------------------------ users
    /** Department Administrators (no users.manage_all) are confined to their own department. */
    private function scopeSql(string $alias = 'u'): array
    {
        if ($this->can('users.manage_all')) {
            return ['', []];
        }
        $dept = (int)($this->user()['department_id'] ?? 0);
        return [" AND $alias.department_id = ?", [$dept ?: -1]];
    }

    private function userInScope(int $id): ?array
    {
        [$sc, $sp] = $this->scopeSql();
        return Db::one("SELECT u.* FROM users u WHERE u.id = ?$sc", array_merge([$id], $sp));
    }

    public function users(Request $req): Response
    {
        [$sc, $sp] = $this->scopeSql();
        $q = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $req->str('q')) . '%';
        $where = "WHERE (u.name LIKE ? OR u.email LIKE ? OR u.employee_id LIKE ?)$sc";
        $params = array_merge([$q, $q, $q], $sp);
        if ($d = $req->int('department')) { $where .= ' AND u.department_id = ?'; $params[] = $d; }
        if (in_array($req->str('status'), ['active', 'inactive', 'locked'], true)) { $where .= ' AND u.status = ?'; $params[] = $req->str('status'); }
        $p = $this->paginate($req, "SELECT COUNT(*) FROM users u $where",
            "SELECT u.id, u.employee_id, u.name, u.email, u.status, u.last_login_at, d.name AS department, g.name AS designation,
                    (SELECT GROUP_CONCAT(r.name SEPARATOR ', ') FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
             FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id $where ORDER BY u.name", $params);
        $depts = Db::all('SELECT id, name FROM departments ORDER BY name');
        return $this->admin('admin/users', ['title' => 'Users'] + $p + ['depts' => $depts, 'q' => $req->str('q'), 'dept' => $req->int('department'), 'status' => $req->str('status')]);
    }

    private function userFormData(?array $u): array
    {
        return [
            'depts' => Db::all('SELECT id, name FROM departments ORDER BY name'), 'desigs' => Db::all('SELECT id, name FROM designations ORDER BY name'),
            'roles' => Db::all('SELECT id, name, is_super FROM roles ORDER BY name'),
            'managers' => Db::all("SELECT id, name, employee_id FROM users WHERE status = 'active' ORDER BY name"),
            'userRoles' => $u ? array_map('intval', array_column(Db::all('SELECT role_id FROM user_roles WHERE user_id = ?', [$u['id']]), 'role_id')) : [],
        ];
    }

    public function userForm(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $u = $id ? $this->userInScope($id) : null;
        if ($id && !$u) { return $this->notFound(); }
        return $this->admin('admin/user_form', ['title' => $u ? 'Edit user' : 'New user', 'u' => $u ?? [], 'errors' => []] + $this->userFormData($u));
    }

    /** May the acting user grant this role? Blocks privilege escalation (super roles / permissions the actor lacks). */
    private function canGrantRole(int $roleId): bool
    {
        $r = Db::one('SELECT is_super FROM roles WHERE id = ?', [$roleId]);
        if (!$r) { return false; }
        $mine = Permissions::forUser($this->uid());
        if ($mine['super']) { return true; }
        if ($r['is_super']) { return false; }
        $keys = array_column(Db::all('SELECT p.perm_key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', [$roleId]), 'perm_key');
        return array_diff($keys, array_keys($mine['keys'])) === [];
    }

    public function userSave(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $existing = $id ? $this->userInScope($id) : null;
        if ($id && !$existing) { return $this->notFound(); }
        [$c, $err] = Validator::check($req->post, [
            'employee_id' => 'required|max:50', 'name' => 'required|max:150', 'email' => 'required|email|max:190', 'mobile' => 'max:30',
            'department_id' => 'int', 'designation_id' => 'int', 'manager_id' => 'int',
        ]);
        $pw = (string)($req->post['password'] ?? '');
        if (!$id && $pw === '') { $pw = CsvImport::randomPassword(); $generated = $pw; }
        if ($pw !== '' && ($pe = Validator::passwordErrors($pw, Settings::int('security.password_min_len', 10)))) { $err['password'] = implode(' ', $pe); }
        if (!$this->can('users.manage_all')) { $c['department_id'] = $this->user()['department_id']; } // dept admins cannot move users out of scope
        if (!$err && Db::val('SELECT id FROM users WHERE email = ? AND id <> ?', [$c['email'], $id])) { $err['email'] = 'Email already in use.'; }
        if (!$err && Db::val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ? AND id <> ?', [$this->orgId(), $c['employee_id'], $id])) { $err['employee_id'] = 'Employee ID already in use.'; }
        $roleIds = array_map('intval', (array)($req->post['roles'] ?? []));
        foreach ($roleIds as $rid) { if (!$this->canGrantRole($rid)) { $err['roles'] = 'You cannot grant a role with more privileges than your own.'; } }
        if ($err) {
            return $this->admin('admin/user_form', ['title' => $id ? 'Edit user' : 'New user', 'u' => $req->post + ($existing ?? []), 'errors' => $err] + $this->userFormData($existing), 422);
        }
        $data = ['employee_id' => $c['employee_id'], 'name' => $c['name'], 'email' => $c['email'], 'mobile' => $c['mobile'] ?: null,
            'department_id' => $c['department_id'] ?: null, 'designation_id' => $c['designation_id'] ?: null, 'manager_id' => ($c['manager_id'] && $c['manager_id'] !== $id) ? $c['manager_id'] : null];
        Db::transaction(function () use ($id, $data, $pw, $roleIds, &$uid, $existing) {
            if ($id) {
                Db::update('users', $data, 'id = ?', [$id]);
                if ($pw !== '') { Db::update('users', ['password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'must_change_password' => 1], 'id = ?', [$id]); }
                $uid = $id;
            } else {
                $uid = Db::insert('users', $data + ['organization_id' => $this->orgId(), 'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'must_change_password' => 1]);
            }
            // Only touch roles the actor is allowed to grant; keep any others as they were.
            $keep = $existing ? array_filter(array_column(Db::all('SELECT role_id FROM user_roles WHERE user_id = ?', [$uid]), 'role_id'), fn($r) => !$this->canGrantRole((int)$r)) : [];
            Db::exec('DELETE FROM user_roles WHERE user_id = ?', [$uid]);
            $final = array_unique(array_merge($roleIds ?: [(int)Db::val("SELECT id FROM roles WHERE slug = 'learner'")], array_map('intval', $keep)));
            foreach ($final as $rid) { Db::insert('user_roles', ['user_id' => $uid, 'role_id' => $rid]); }
        });
        Permissions::flush();
        Assignments::applyRulesToUser((int)$uid);
        $this->audit($id ? 'user.update' : 'user.create', 'user', $uid, ['email' => $data['email']]);
        if (isset($generated)) { $this->flash('success', "User created. One-time temporary password: $generated (they must change it at first sign-in)."); }
        else { $this->flash('success', 'User saved.'); }
        return $this->redirect('/admin/users');
    }

    public function userStatus(Request $req): Response
    {
        $u = $this->userInScope((int)$req->params['id']);
        $to = $req->str('status');
        if (!$u || !in_array($to, ['active', 'inactive', 'locked'], true) || (int)$u['id'] === $this->uid()) {
            $this->flash('error', 'Cannot change that account.');
            return $this->redirect('/admin/users');
        }
        Db::update('users', ['status' => $to], 'id = ?', [$u['id']]);
        if ($to !== 'active') { Auth::revokeAllSessions((int)$u['id']); }
        $this->audit('user.status', 'user', $u['id'], ['to' => $to]);
        $this->flash('success', "Account set to $to.");
        return $this->redirect('/admin/users');
    }

    public function userResetPassword(Request $req): Response
    {
        $u = $this->userInScope((int)$req->params['id']);
        if (!$u) { return $this->notFound(); }
        $pw = CsvImport::randomPassword();
        Db::update('users', ['password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'must_change_password' => 1], 'id = ?', [$u['id']]);
        Auth::revokeAllSessions((int)$u['id']);
        $this->audit('user.password_reset', 'user', $u['id']);
        $this->flash('success', "Temporary password for {$u['name']}: $pw (shown once; they must change it at next sign-in).");
        return $this->redirect('/admin/users');
    }

    public function userActivity(Request $req): Response
    {
        $u = $this->userInScope((int)$req->params['id']);
        if (!$u) { return $this->notFound(); }
        return $this->admin('admin/user_activity', ['title' => 'Activity · ' . $u['name'], 'u' => $u,
            'logins' => Db::all('SELECT * FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 30', [$u['id']]),
            'sessions' => Db::all('SELECT * FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC', [$u['id']]),
            'actions' => Db::all('SELECT * FROM audit_logs WHERE user_id = ? OR (entity_type = ? AND entity_id = ?) ORDER BY id DESC LIMIT 30', [$u['id'], 'user', (string)$u['id']]),
            'courses' => Db::all('SELECT c.title, e.status, e.progress_pct, e.completed_at FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = ? ORDER BY e.last_accessed_at DESC', [$u['id']])]);
    }

    public function userRevokeSessions(Request $req): Response
    {
        $u = $this->userInScope((int)$req->params['id']);
        if ($u) { Auth::revokeAllSessions((int)$u['id']); $this->audit('user.sessions_revoked', 'user', $u['id']); $this->flash('success', 'All sessions signed out.'); }
        return $this->redirect('/admin/users');
    }

    public function importForm(Request $req): Response
    {
        return $this->admin('admin/import', ['title' => 'Import users', 'result' => null, 'errors' => []]);
    }

    public function import(Request $req): Response
    {
        $f = $req->files['csv'] ?? null;
        if (!$f || $f['error'] !== UPLOAD_ERR_OK || $f['size'] > 2 * 1048576 || strtolower(pathinfo($f['name'], PATHINFO_EXTENSION)) !== 'csv') {
            return $this->admin('admin/import', ['title' => 'Import users', 'result' => null, 'errors' => ['Upload a .csv file up to 2 MB.']], 422);
        }
        $parsed = CsvImport::parse((string)file_get_contents($f['tmp_name']));
        if ($parsed['errors']) {
            return $this->admin('admin/import', ['title' => 'Import users', 'result' => null, 'errors' => $parsed['errors']], 422);
        }
        if (!$this->can('users.manage_all')) {
            $dn = Db::val('SELECT name FROM departments WHERE id = ?', [$this->user()['department_id']]);
            foreach ($parsed['rows'] as $r) { if (($r['department'] ?? '') !== $dn) { return $this->admin('admin/import', ['title' => 'Import users', 'result' => null, 'errors' => ["Rows must belong to your department ($dn)."]], 422); } }
        }
        foreach ($parsed['rows'] as $r) { // refuse to grant roles the actor may not grant
            if (!empty($r['role'])) { $rid = (int)Db::val('SELECT id FROM roles WHERE slug = ?', [$r['role']]); if ($rid && !$this->canGrantRole($rid)) { return $this->admin('admin/import', ['title' => 'Import users', 'result' => null, 'errors' => ["Role '{$r['role']}' cannot be granted by you."]], 422); } }
        }
        $res = CsvImport::commit($parsed['rows'], $this->orgId(), $this->uid());
        return $this->admin('admin/import', ['title' => 'Import users', 'result' => $res, 'errors' => []]);
    }

    public function importTemplate(Request $req): Response
    {
        return new Response(200, "employee_id,name,email,mobile,department,designation,manager_employee_id,role,password\nE1001,Asha Verma,asha@example.com,9999999999,Operations,Engineer,,learner,\n",
            ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => 'attachment; filename="ars-lms-user-import-template.csv"']);
    }

    // ------------------------------------------------------------------ organisation
    public function org(Request $req): Response
    {
        $tab = in_array($req->str('tab'), ['departments', 'designations', 'groups'], true) ? $req->str('tab') : 'departments';
        $rows = match ($tab) {
            'departments' => Db::all('SELECT d.id, d.name, d.code, p.name AS parent, (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id) AS members FROM departments d LEFT JOIN departments p ON p.id = d.parent_id ORDER BY d.name'),
            'designations' => Db::all('SELECT g.id, g.name, g.level_no, (SELECT COUNT(*) FROM users u WHERE u.designation_id = g.id) AS members FROM designations g ORDER BY g.level_no, g.name'),
            default => Db::all('SELECT g.id, g.name, g.description, (SELECT COUNT(*) FROM user_group_members m WHERE m.group_id = g.id) AS members FROM user_groups g ORDER BY g.name'),
        };
        return $this->admin('admin/org', ['title' => 'Departments & Groups', 'tab' => $tab, 'rows' => $rows, 'depts' => Db::all('SELECT id, name FROM departments ORDER BY name')]);
    }

    public function orgSave(Request $req): Response
    {
        $tab = $req->params['type'];
        $name = mb_substr($req->str('name'), 0, 150);
        if ($name === '' || !in_array($tab, ['departments', 'designations', 'groups'], true)) { $this->flash('error', 'Name is required.'); return $this->redirect('/admin/org'); }
        $org = $this->orgId();
        try {
            if ($tab === 'departments') { $id = Db::insert('departments', ['organization_id' => $org, 'name' => $name, 'code' => mb_substr($req->str('code'), 0, 30) ?: null, 'parent_id' => $req->int('parent_id') ?: null]); }
            elseif ($tab === 'designations') { $id = Db::insert('designations', ['organization_id' => $org, 'name' => $name, 'level_no' => $req->int('level_no')]); }
            else { $id = Db::insert('user_groups', ['organization_id' => $org, 'name' => $name, 'description' => mb_substr($req->str('description'), 0, 255) ?: null]); }
            $this->audit("org.$tab.create", $tab, $id, $name);
            $this->flash('success', 'Saved.');
        } catch (\PDOException) { $this->flash('error', 'That name already exists.'); }
        return $this->redirect("/admin/org?tab=$tab");
    }

    public function orgDelete(Request $req): Response
    {
        $tab = $req->params['type'];
        $table = ['departments' => 'departments', 'designations' => 'designations', 'groups' => 'user_groups'][$tab] ?? null;
        if ($table) { Db::exec("DELETE FROM $table WHERE id = ?", [(int)$req->params['id']]); $this->audit("org.$tab.delete", $tab, (int)$req->params['id']); $this->flash('success', 'Deleted.'); }
        return $this->redirect("/admin/org?tab=$tab");
    }

    public function group(Request $req): Response
    {
        $g = Db::one('SELECT * FROM user_groups WHERE id = ?', [(int)$req->params['id']]);
        if (!$g) { return $this->notFound(); }
        $members = Db::all('SELECT u.id, u.name, u.employee_id FROM user_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.name', [$g['id']]);
        return $this->admin('admin/group', ['title' => 'Group · ' . $g['name'], 'g' => $g, 'members' => $members]);
    }

    public function groupMembers(Request $req): Response
    {
        $gid = (int)$req->params['id'];
        if ($req->str('remove')) { Db::exec('DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?', [$gid, $req->int('remove')]); }
        $added = 0;
        foreach (preg_split('/[\s,;]+/', $req->str('employee_ids'), -1, PREG_SPLIT_NO_EMPTY) as $emp) {
            $uid = Db::val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [$this->orgId(), $emp]);
            if ($uid) { $added += Db::exec('INSERT IGNORE INTO user_group_members (group_id, user_id) VALUES (?,?)', [$gid, $uid]); }
        }
        $this->audit('group.members', 'group', $gid, ['added' => $added]);
        $this->flash('success', $added ? "$added member(s) added." : 'Updated.');
        return $this->redirect("/admin/groups/$gid");
    }

    // ------------------------------------------------------------------ roles & permissions
    public function roles(Request $req): Response
    {
        return $this->admin('admin/roles', ['title' => 'Roles & Permissions', 'roles' => Db::all('SELECT r.*, (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id = r.id) AS members, (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_id = r.id) AS perms FROM roles r ORDER BY r.is_super DESC, r.name')]);
    }

    public function roleForm(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $r = $id ? Db::one('SELECT * FROM roles WHERE id = ?', [$id]) : [];
        if ($id && !$r) { return $this->notFound(); }
        $perms = Db::all('SELECT * FROM permissions ORDER BY module, perm_key');
        $has = $id ? array_map('intval', array_column(Db::all('SELECT permission_id FROM role_permissions WHERE role_id = ?', [$id]), 'permission_id')) : [];
        return $this->admin('admin/role_form', ['title' => $id ? 'Edit role' : 'New role', 'r' => $r, 'perms' => $perms, 'has' => $has, 'mine' => Permissions::forUser($this->uid())]);
    }

    public function roleSave(Request $req): Response
    {
        $id = (int)($req->params['id'] ?? 0);
        $r = $id ? Db::one('SELECT * FROM roles WHERE id = ?', [$id]) : null;
        if ($id && !$r) { return $this->notFound(); }
        $mine = Permissions::forUser($this->uid());
        if ($r && $r['is_super']) { $this->flash('error', 'The Super Admin role is fixed and cannot be edited.'); return $this->redirect('/admin/roles'); }
        $name = mb_substr($req->str('name'), 0, 100);
        if ($name === '') { $this->flash('error', 'Role name is required.'); return $this->redirect($id ? "/admin/roles/$id" : '/admin/roles/new'); }
        $ids = array_map('intval', (array)($req->post['perms'] ?? []));
        $allowed = [];
        foreach (Db::all('SELECT id, perm_key FROM permissions') as $p) {
            if (in_array((int)$p['id'], $ids, true) && ($mine['super'] || isset($mine['keys'][$p['perm_key']]))) { $allowed[] = (int)$p['id']; } // cannot grant what you do not hold
        }
        Db::transaction(function () use (&$id, $r, $name, $req, $allowed) {
            if ($id) { Db::update('roles', ['name' => $name, 'description' => mb_substr($req->str('description'), 0, 255) ?: null], 'id = ?', [$id]); }
            else { $id = Db::insert('roles', ['slug' => 'custom_' . bin2hex(random_bytes(4)), 'name' => $name, 'description' => mb_substr($req->str('description'), 0, 255) ?: null]); }
            Db::exec('DELETE FROM role_permissions WHERE role_id = ?', [$id]);
            foreach ($allowed as $pid) { Db::insert('role_permissions', ['role_id' => $id, 'permission_id' => $pid]); }
        });
        Permissions::flush();
        $this->audit('role.save', 'role', $id, ['perms' => count($allowed)]);
        $this->flash('success', 'Role saved.');
        return $this->redirect('/admin/roles');
    }

    public function roleDelete(Request $req): Response
    {
        $r = Db::one('SELECT * FROM roles WHERE id = ?', [(int)$req->params['id']]);
        if (!$r || $r['is_system'] || $r['is_super'] || Db::val('SELECT COUNT(*) FROM user_roles WHERE role_id = ?', [$r['id']])) { $this->flash('error', 'Only unused custom roles can be deleted.'); }
        else { Db::exec('DELETE FROM roles WHERE id = ?', [$r['id']]); $this->audit('role.delete', 'role', $r['id']); $this->flash('success', 'Role deleted.'); }
        return $this->redirect('/admin/roles');
    }

    // ------------------------------------------------------------------ categories
    public function categories(Request $req): Response
    {
        return $this->admin('admin/categories', ['title' => 'Categories', 'cats' => Db::all('SELECT c.*, p.name AS parent, (SELECT COUNT(*) FROM courses x WHERE x.category_id = c.id) AS courses FROM course_categories c LEFT JOIN course_categories p ON p.id = c.parent_id ORDER BY COALESCE(p.name, c.name), c.parent_id IS NOT NULL, c.name'),
            'tops' => Db::all('SELECT id, name FROM course_categories WHERE parent_id IS NULL ORDER BY name')]);
    }

    public function categorySave(Request $req): Response
    {
        $name = mb_substr($req->str('name'), 0, 150);
        $id = (int)($req->params['id'] ?? 0);
        $parent = $req->int('parent_id') ?: null;
        if ($name === '' || ($id && $parent === $id)) { $this->flash('error', 'Enter a valid name.'); return $this->redirect('/admin/categories'); }
        if ($id) { Db::update('course_categories', ['name' => $name, 'parent_id' => $parent], 'id = ?', [$id]); }
        else { $id = Db::insert('course_categories', ['organization_id' => $this->orgId(), 'name' => $name, 'parent_id' => $parent]); }
        $this->audit('category.save', 'category', $id, $name);
        $this->flash('success', 'Category saved.');
        return $this->redirect('/admin/categories');
    }

    public function categoryDelete(Request $req): Response
    {
        Db::exec('DELETE FROM course_categories WHERE id = ?', [(int)$req->params['id']]);
        $this->audit('category.delete', 'category', (int)$req->params['id']);
        $this->flash('success', 'Category deleted (its courses are kept, uncategorised).');
        return $this->redirect('/admin/categories');
    }

    // ------------------------------------------------------------------ settings
    private const SETTING_GROUPS = [
        'Branding' => ['app.name' => 'Application name', 'app.tagline' => 'Tagline', 'app.support_email' => 'Support email'],
        'Security' => ['security.session_timeout_min' => 'Idle session timeout (minutes)', 'security.max_sessions' => 'Max concurrent logins per user', 'security.password_min_len' => 'Minimum password length', 'security.login_max_fails' => 'Failed logins before lock', 'security.login_lock_min' => 'Lock window (minutes)'],
        'Video & uploads' => ['video.max_concurrent' => 'Max concurrent playbacks per user', 'video.token_ttl_sec' => 'Playback token lifetime (seconds)', 'video.watermark' => 'Dynamic watermark (1 = on)', 'video.provider' => 'Streaming provider (local)', 'upload.max_video_mb' => 'Max video size (MB)', 'upload.max_resource_mb' => 'Max document size (MB)'],
        'Email & reminders' => ['mail.from_email' => 'From email', 'mail.from_name' => 'From name', 'notify.due_soon_days' => 'Due-soon reminder (days before)'],
        'Operations' => ['audit.retention_days' => 'Audit retention (days)', 'backup.enabled' => 'Backups enabled (1 = on)', 'maintenance.enabled' => 'Maintenance mode (1 = on)', 'maintenance.message' => 'Maintenance message'],
    ];

    public function settings(Request $req): Response
    {
        return $this->admin('admin/settings', ['title' => 'Settings', 'groups' => self::SETTING_GROUPS, 'values' => Settings::all()]);
    }

    public function settingsSave(Request $req): Response
    {
        $numeric = ['security.session_timeout_min' => [5, 1440], 'security.max_sessions' => [1, 20], 'security.password_min_len' => [8, 64], 'security.login_max_fails' => [3, 20], 'security.login_lock_min' => [1, 1440],
            'video.max_concurrent' => [1, 10], 'video.token_ttl_sec' => [60, 3600], 'upload.max_video_mb' => [1, 10240], 'upload.max_resource_mb' => [1, 500], 'notify.due_soon_days' => [1, 60], 'audit.retention_days' => [30, 3650]];
        $bools = ['video.watermark', 'backup.enabled', 'maintenance.enabled'];
        $errs = [];
        $changed = [];
        foreach (self::SETTING_GROUPS as $keys) {
            foreach (array_keys($keys) as $k) {
                $v = trim((string)($req->post[str_replace('.', '_', $k)] ?? ''));
                if (isset($numeric[$k]) && (!ctype_digit($v) || (int)$v < $numeric[$k][0] || (int)$v > $numeric[$k][1])) { $errs[] = "$k must be between {$numeric[$k][0]} and {$numeric[$k][1]}."; continue; }
                if (in_array($k, $bools, true)) { $v = $v === '1' ? '1' : '0'; }
                if ($k === 'video.provider' && $v !== 'local') { $errs[] = 'Only the built-in "local" provider is available in this release.'; continue; }
                if ($k === 'mail.from_email' && $v !== '' && !filter_var($v, FILTER_VALIDATE_EMAIL)) { $errs[] = 'From email is invalid.'; continue; }
                if ($k === 'app.name' && $v === '') { $errs[] = 'Application name is required.'; continue; }
                if (Settings::get($k) !== $v) { $changed[$k] = $v; }
            }
        }
        if ($errs) { foreach ($errs as $e) { $this->flash('error', $e); } return $this->redirect('/admin/settings'); }
        foreach ($changed as $k => $v) { Settings::set($k, $v); }
        $this->audit('settings.update', 'settings', null, array_keys($changed));
        $this->flash('success', $changed ? 'Settings saved.' : 'No changes.');
        return $this->redirect('/admin/settings');
    }

    // ------------------------------------------------------------------ audit
    public function auditLog(Request $req): Response
    {
        $tab = $req->str('tab') === 'logins' ? 'logins' : 'audit';
        $q = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $req->str('q')) . '%';
        if ($tab === 'logins') {
            $p = $this->paginate($req, 'SELECT COUNT(*) FROM login_history WHERE identifier LIKE ? OR ip_address LIKE ?', 'SELECT * FROM login_history WHERE identifier LIKE ? OR ip_address LIKE ? ORDER BY id DESC', [$q, $q], 30);
        } else {
            $p = $this->paginate($req, 'SELECT COUNT(*) FROM audit_logs a WHERE a.action LIKE ? OR a.details LIKE ?', 'SELECT a.*, u.name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE a.action LIKE ? OR a.details LIKE ? ORDER BY a.id DESC', [$q, $q], 30);
        }
        return $this->admin('admin/audit', ['title' => 'Audit & Logins', 'tab' => $tab, 'q' => $req->str('q')] + $p);
    }

    // ------------------------------------------------------------------ announcements
    public function announceForm(Request $req): Response
    {
        return $this->admin('admin/announce', ['title' => 'Announcements', 'depts' => Db::all('SELECT id, name FROM departments ORDER BY name'), 'roles' => Db::all('SELECT id, name FROM roles ORDER BY name')]);
    }

    public function announce(Request $req): Response
    {
        $title = mb_substr($req->str('title'), 0, 255);
        $body = mb_substr($req->str('body'), 0, 1000);
        if ($title === '') { $this->flash('error', 'Title is required.'); return $this->redirect('/admin/announce'); }
        $type = $req->str('target');
        $ids = in_array($type, ['department', 'role', 'all'], true) ? Assignments::targetUserIds($type, $req->int('target_id') ?: null) : [];
        $key = 'ann:' . bin2hex(random_bytes(6));
        foreach ($ids as $uid) { Notifier::send($uid, 'announcement', $title, $body, '/notifications', $key); }
        $this->audit('announce', 'notification', null, ['recipients' => count($ids), 'title' => $title]);
        $this->flash('success', 'Announcement sent to ' . count($ids) . ' user(s).');
        return $this->redirect('/admin/announce');
    }

    // ------------------------------------------------------------------ reports
    private function reportRows(string $name): ?array
    {
        return match ($name) {
            'employees' => Reports::employeeProgress(), 'departments' => Reports::departmentCompletion(), 'courses' => Reports::courseEnrollment(),
            'lessons' => Reports::lessonWatch(), 'pending' => Reports::pendingMandatory(), 'assessments' => Reports::assessmentScores(), 'trainers' => Reports::trainerPerformance(),
            default => null,
        };
    }

    private const REPORTS = ['employees' => 'Employee progress', 'departments' => 'Department completion', 'courses' => 'Course enrollment', 'lessons' => 'Lesson watch time', 'pending' => 'Mandatory pending / overdue', 'assessments' => 'Assessment scores', 'trainers' => 'Trainer performance'];

    public function reports(Request $req): Response
    {
        $name = $req->params['name'] ?? 'employees';
        $rows = $this->reportRows($name);
        if ($rows === null) { return $this->notFound(); }
        return $this->admin('admin/reports', ['title' => 'Analytics & Reports', 'reports' => self::REPORTS, 'name' => $name, 'rows' => $rows, 'summary' => Reports::summary(), 'canExport' => $this->can('reports.export')]);
    }

    public function reportExport(Request $req): Response
    {
        $name = $req->params['name'];
        $rows = $this->reportRows($name);
        if ($rows === null) { return $this->notFound(); }
        $this->audit('report.export', 'report', $name, $req->params['format']);
        $file = 'ars-lms-' . $name . '-' . gmdate('Ymd');
        if ($req->params['format'] === 'pdf') {
            return new Response(200, Reports::pdf(self::REPORTS[$name], $rows, $this->user()['name']), ['Content-Type' => 'application/pdf', 'Content-Disposition' => 'attachment; filename="' . $file . '.pdf"', 'Cache-Control' => 'private, no-store']);
        }
        return new Response(200, Reports::csv($rows), ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => 'attachment; filename="' . $file . '.csv"', 'Cache-Control' => 'private, no-store']);
    }

    // ------------------------------------------------------------------ media
    public function media(Request $req): Response
    {
        $p = $this->paginate($req, 'SELECT COUNT(*) FROM media_assets', "SELECT m.id, m.original_name, m.size_bytes, m.status, m.duration_seconds, m.error_message, m.created_at,
            (SELECT GROUP_CONCAT(l.title SEPARATOR ', ') FROM lessons l WHERE l.media_asset_id = m.id) AS lessons FROM media_assets m ORDER BY m.id DESC", [], 25);
        return $this->admin('admin/media', ['title' => 'Video Processing'] + $p);
    }

    public function mediaRetry(Request $req): Response
    {
        $id = (int)$req->params['id'];
        if (Db::val("SELECT id FROM media_assets WHERE id = ? AND status = 'failed'", [$id])) {
            Db::exec("UPDATE media_assets SET status = 'queued', error_message = NULL WHERE id = ?", [$id]);
            Db::insert('media_processing_jobs', ['media_asset_id' => $id]);
            $this->flash('success', 'Re-queued for processing.');
        }
        return $this->redirect('/admin/media');
    }
}

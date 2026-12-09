<?php
declare(strict_types=1);

/**
 * Copy the legacy SF Courses catalogue into ARS LMS as DRAFT courses. The legacy database and files are only READ / COPIED, never changed.
 *   php bin/import_legacy.php --legacy-db=dbname --legacy-user=u --legacy-pass=p [--legacy-host=localhost] --legacy-root=/path/to/legacy [--dry-run]
 * Each legacy category that has videos becomes one draft course (one module), each video one draft lesson + media asset (file copied into
 * private storage and queued for HLS). Legacy admins are NOT imported (re-create staff in ARS LMS). Re-running skips already-imported rows.
 */
require __DIR__ . '/_boot.php';

use ArsLms\Core\Db;
use ArsLms\Services\Media;

$o = [];
foreach (array_slice($argv, 1) as $a) { if (preg_match('/^--([a-z-]+)(?:=(.*))?$/', $a, $m)) { $o[$m[1]] = $m[2] ?? '1'; } }
foreach (['legacy-db', 'legacy-user', 'legacy-root'] as $req) {
    if (empty($o[$req])) { fwrite(STDERR, "Missing --$req (see header of this script).\n"); exit(1); }
}
$dry = isset($o['dry-run']);
$root = rtrim($o['legacy-root'], '/\\');
$old = new PDO(sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $o['legacy-host'] ?? 'localhost', $o['legacy-db']), $o['legacy-user'], $o['legacy-pass'] ?? '',
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);

$orgId = (int)Db::val('SELECT id FROM organizations ORDER BY id LIMIT 1') ?: throw new RuntimeException('Run bin/install.php first.');
$owner = (int)Db::val('SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_super = 1 LIMIT 1') ?: null;
$cats = $old->query('SELECT id, name, parent_id FROM categories ORDER BY id')->fetchAll();
$byId = array_column($cats, null, 'id');
$path = function (int $id) use ($byId): string { $n = []; while ($id && isset($byId[$id])) { array_unshift($n, $byId[$id]['name']); $id = (int)$byId[$id]['parent_id']; } return implode(' › ', $n); };

$courses = $lessons = $skipped = 0;
foreach ($cats as $c) {
    $vids = $old->prepare('SELECT * FROM videos WHERE category_id = ? ORDER BY id');
    $vids->execute([$c['id']]);
    $vids = $vids->fetchAll();
    if (!$vids) { continue; }
    $code = 'LEG-' . $c['id'];
    $title = $path((int)$c['id']);
    echo ($dry ? '[dry] ' : '') . "Course $code: $title (" . count($vids) . " videos)\n";
    if ($dry) { $courses++; $lessons += count($vids); continue; }
    $cid = (int)Db::val('SELECT id FROM courses WHERE organization_id = ? AND code = ?', [$orgId, $code]);
    if (!$cid) {
        $catId = (int)Db::val('SELECT id FROM course_categories WHERE organization_id = ? AND name = ?', [$orgId, $byId[$c['id']]['name']])
            ?: Db::insert('course_categories', ['organization_id' => $orgId, 'name' => $byId[$c['id']]['name']]);
        $cid = Db::insert('courses', ['organization_id' => $orgId, 'code' => $code, 'title' => mb_substr($title, 0, 255), 'category_id' => $catId, 'owner_id' => $owner, 'status' => 'draft']);
        Db::insert('course_modules', ['course_id' => $cid, 'title' => 'Lessons', 'sort_order' => 1]);
        $courses++;
    }
    $mid = (int)Db::val('SELECT id FROM course_modules WHERE course_id = ? ORDER BY id LIMIT 1', [$cid]);
    foreach ($vids as $i => $v) {
        $marker = 'legacy-video-' . $v['id'];
        if (Db::val('SELECT id FROM media_assets WHERE original_name = ? AND organization_id = ?', [$marker . '-' . basename((string)$v['file_path']), $orgId])) { $skipped++; continue; }
        $src = $root . '/' . ltrim((string)$v['file_path'], '/\\');
        $real = realpath($src);
        if (!$real || !str_starts_with($real, realpath($root) ?: $root) || !is_file($real)) { echo "  ! missing file for video {$v['id']}: {$v['file_path']}\n"; continue; }
        $ext = strtolower(pathinfo($real, PATHINFO_EXTENSION));
        if (!isset(Media::VIDEO_MIMES[$ext])) { echo "  ! unsupported type for video {$v['id']}\n"; continue; }
        $rel = 'videos/' . bin2hex(random_bytes(16)) . '.' . $ext;
        $dest = Media::root() . '/' . $rel;
        if (!is_dir(dirname($dest))) { mkdir(dirname($dest), 0750, true); }
        if (!copy($real, $dest)) { echo "  ! copy failed for video {$v['id']}\n"; continue; } // COPY, legacy file stays in place
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($dest);
        $aid = Db::insert('media_assets', ['organization_id' => $orgId, 'original_name' => mb_substr($marker . '-' . basename($real), 0, 255), 'storage_path' => $rel,
            'mime_type' => $mime, 'size_bytes' => filesize($dest), 'sha256' => hash_file('sha256', $dest), 'status' => 'queued', 'created_by' => $owner]);
        Db::insert('media_processing_jobs', ['media_asset_id' => $aid]);
        Db::insert('lessons', ['course_id' => $cid, 'module_id' => $mid, 'title' => mb_substr((string)$v['title'], 0, 255), 'description' => $v['description'] ?: null,
            'sort_order' => $i + 1, 'status' => 'draft', 'media_asset_id' => $aid]);
        $lessons++;
    }
}
echo ($dry ? 'Dry run: ' : 'Imported: ') . "$courses course(s), $lessons lesson(s), $skipped already imported.\nAll imported courses are DRAFT. Review, publish and assign them in the admin area.\n";

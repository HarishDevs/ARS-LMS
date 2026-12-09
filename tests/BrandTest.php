<?php
declare(strict_types=1);

use ArsLms\Brand;
use ArsLms\Core\App;

require_once App::root() . '/src/helpers.php';

// ---- Branding QA: every referenced asset exists, is a valid image, and no legacy brand name leaks in ----
test('brand: every configured asset file exists and is non-empty', function () {
    $missing = [];
    foreach (Brand::allPaths() as $key => $path) {
        $f = App::root() . '/public/' . $path;
        if (is_dir($f)) { continue; }
        if (!is_file($f) || filesize($f) === 0) { $missing[] = "$key=$path"; }
    }
    eq($missing, [], 'missing assets');
});

test('brand: PNG assets are real PNGs with expected PWA icon sizes', function () {
    foreach (Brand::get('APP_ICONS') as [$size, $file]) {
        $f = App::root() . '/public/' . Brand::get('APP_ICON_DIR') . '/' . $file;
        $i = @getimagesize($f);
        truthy($i !== false, "$file unreadable");
        eq([$i[0], $i[1]], [$size, $size], $file);
        eq($i['mime'], 'image/png');
    }
    $a = getimagesize(App::root() . '/public/' . Brand::get('APPLE_TOUCH_ICON'));
    eq([$a[0], $a[1]], [180, 180], 'apple-touch-icon');
});

test('brand: identity constants', function () {
    eq(Brand::get('APP_NAME'), 'ARS LMS');
    eq(Brand::get('THEME_COLOR'), '#064A98');
    eq(Brand::get('BACKGROUND_COLOR'), '#002D67');
});

test('brand: no legacy "SF Courses" name in the new application', function () {
    $hits = [];
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(App::root(), FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) {
        $p = str_replace('\\', '/', $f->getPathname());
        if (!preg_match('/\.(php|js|css|json|sql|conf|example)$/', $p) || str_contains($p, '/vendor/') || str_contains($p, '/tests/') || str_contains($p, '/docs/') || str_ends_with($p, '/bin/import_legacy.php')) { continue; } // importer legitimately names the legacy app
        if (preg_match('/SF\s*Courses/i', (string)file_get_contents($p))) { $hits[] = substr($p, strlen(App::root())); }
    }
    eq($hits, [], 'legacy name found in');
});

test('brand: views use no external image/font hosts (CSP + offline safe)', function () {
    $bad = [];
    foreach (glob(App::root() . '/views/{*,*/*}.php', GLOB_BRACE) as $f) {
        if (preg_match('#(src|href)=["\']https?://#i', (string)file_get_contents($f))) { $bad[] = basename($f); }
    }
    eq($bad, [], 'external references');
});

test('brand: manifest icons list matches the config', function () {
    $ctl = new ArsLms\Controllers\LearnerController();
    $res = $ctl->manifest(new ArsLms\Core\Request('GET', '/manifest.webmanifest', [], [], [], []));
    $m = json_decode($res->body, true);
    eq($m['name'], 'ARS LMS');
    eq($m['theme_color'], '#064A98');
    eq($m['display'], 'standalone');
    eq(count($m['icons']), count(Brand::get('APP_ICONS')));
    foreach ($m['icons'] as $ic) { eq($ic['purpose'] ?? 'any', 'any', 'only claim purposes we really have'); }
});

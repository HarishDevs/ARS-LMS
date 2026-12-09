<?php
declare(strict_types=1);

use ArsLms\Core\View;

// Regression tests for defects found during the first real-database run (2026-12-09).

test('bootstrap: view helpers are always loaded (url, asset, can, icon...)', function () {
    foreach (['url', 'asset', 'can', 'app_name', 'icon', 'brand_icon', 'fdate', 'badge', 'nav_current'] as $fn) {
        truthy(function_exists($fn), "helper $fn() is not loaded by the autoloader");
    }
});

test('view: $title and $scripts set inside a view reach the layout', function () {
    $dir = sys_get_temp_dir() . '/ars_view_' . bin2hex(random_bytes(4));
    mkdir($dir . '/layouts', 0777, true);
    file_put_contents($dir . '/page.php', '<?php $title = "My page"; $scripts = ["assets/js/x.js"]; ?>body');
    file_put_contents($dir . '/layouts/l.php', '<?= $title ?? "none" ?>|<?= implode(",", $scripts ?? []) ?>|<?= $content ?>');
    $old = View::$dir;
    View::$dir = $dir;
    try {
        eq(View::render('page', [], 'layouts/l'), 'My page|assets/js/x.js|body');
        eq(View::render('page', ['title' => 'from controller'], 'layouts/l'), 'My page|assets/js/x.js|body', 'view value wins');
    } finally {
        View::$dir = $old;
        @unlink($dir . '/page.php');
        @unlink($dir . '/layouts/l.php');
        @rmdir($dir . '/layouts');
        @rmdir($dir);
    }
});

test('media: ffmpeg is invoked with an argument array (no shell quoting of the % segment template)', function () {
    $src = (string)file_get_contents(ArsLms\Core\App::root() . '/src/Services/Media.php');
    truthy(str_contains($src, 'proc_open($args'), 'HLS encoding must use proc_open with an argument array');
    truthy(!str_contains($src, "escapeshellarg(\$outDir . '/seg_%04d.ts')"), 'escapeshellarg breaks %04d on Windows');
});

test('media: a missing ffmpeg binary is detected (videos then fall back to the protected file stream)', function () {
    putenv('FFMPEG_BIN=/definitely/not/here/ffmpeg');
    $_ENV['FFMPEG_BIN'] = '/definitely/not/here/ffmpeg';
    try {
        eq(ArsLms\Services\Media::ffmpegAvailable(), false);
    } finally {
        putenv('FFMPEG_BIN');
        unset($_ENV['FFMPEG_BIN']);
    }
});

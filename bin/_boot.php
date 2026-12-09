<?php
declare(strict_types=1);

// Shared CLI bootstrap. Refuses to run through a web server.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/src/autoload.php';
ArsLms\Core\App::boot();

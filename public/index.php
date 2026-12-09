<?php
declare(strict_types=1);

// Front controller. Only this directory is web-accessible; code, .env, storage and views live above it.
require dirname(__DIR__) . '/src/autoload.php';

ArsLms\Core\App::handle();

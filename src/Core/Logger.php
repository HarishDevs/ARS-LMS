<?php
declare(strict_types=1);

namespace ArsLms\Core;

final class Logger
{
    public static string $dir = '';

    public static function error(string $msg, array $ctx = []): void { self::write('ERROR', $msg, $ctx); }
    public static function info(string $msg, array $ctx = []): void { self::write('INFO', $msg, $ctx); }

    private static function write(string $level, string $msg, array $ctx): void
    {
        if (self::$dir === '') {
            error_log("[$level] $msg");
            return;
        }
        $line = sprintf("%s [%s] %s %s\n", gmdate('c'), $level, $msg, $ctx ? json_encode($ctx, JSON_UNESCAPED_SLASHES) : '');
        @file_put_contents(self::$dir . '/app-' . gmdate('Y-m-d') . '.log', $line, FILE_APPEND | LOCK_EX);
    }
}

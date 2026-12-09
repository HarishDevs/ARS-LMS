<?php
declare(strict_types=1);

/**
 * Database migrations with rollback.
 *   php bin/migrate.php up            apply all pending
 *   php bin/migrate.php down [N]      roll back the last N batches' files (default 1 file)
 *   php bin/migrate.php status
 * Files: database/migrations/NNN_name.up.sql / .down.sql. Note: MySQL DDL auto-commits, so a failed
 * file may be partly applied; its .down.sql is written to be re-runnable (DROP IF EXISTS).
 */
require __DIR__ . '/_boot.php';

use ArsLms\Core\Db;

$dir = dirname(__DIR__) . '/database/migrations';
$cmd = $argv[1] ?? 'status';
Db::pdo()->exec('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
$applied = array_column(Db::all('SELECT name FROM schema_migrations ORDER BY name'), 'name');
$all = array_map(fn($f) => basename($f, '.up.sql'), glob($dir . '/*.up.sql') ?: []);
sort($all);

/** Run a multi-statement SQL file (statements separated by ';' at line end; our files contain no procedures). */
$run = function (string $file): void {
    $sql = (string)file_get_contents($file);
    foreach (preg_split('/;\s*(?:\r?\n|$)/', $sql) as $stmt) {
        $stmt = trim($stmt);
        if ($stmt !== '' && !str_starts_with($stmt, '--')) {
            Db::pdo()->exec($stmt);
        } elseif ($stmt !== '') {
            $clean = trim(preg_replace('/^--.*$/m', '', $stmt));
            if ($clean !== '') { Db::pdo()->exec($clean); }
        }
    }
};

switch ($cmd) {
    case 'up':
        $pending = array_values(array_diff($all, $applied));
        if (!$pending) { echo "Nothing to migrate.\n"; break; }
        foreach ($pending as $name) {
            echo "Applying $name ... ";
            $run("$dir/$name.up.sql");
            Db::exec('INSERT INTO schema_migrations (name) VALUES (?)', [$name]);
            echo "ok\n";
        }
        break;
    case 'down':
        $n = max(1, (int)($argv[2] ?? 1));
        foreach (array_slice(array_reverse($applied), 0, $n) as $name) {
            echo "Rolling back $name ... ";
            $run("$dir/$name.down.sql");
            Db::exec('DELETE FROM schema_migrations WHERE name = ?', [$name]);
            echo "ok\n";
        }
        break;
    default:
        foreach ($all as $name) { echo (in_array($name, $applied, true) ? '[x] ' : '[ ] ') . $name . "\n"; }
}

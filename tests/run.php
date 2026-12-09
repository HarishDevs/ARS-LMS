<?php
declare(strict_types=1);

/**
 * Dependency-free test runner:  php tests/run.php
 * Pure-logic tests only (no database needed). See docs/DECISIONS.md D-19.
 */
require __DIR__ . '/../src/autoload.php';

$GLOBALS['__t'] = ['pass' => 0, 'fail' => 0, 'failures' => []];

function test(string $name, callable $fn): void
{
    try {
        $fn();
        $GLOBALS['__t']['pass']++;
        echo "  ok   $name\n";
    } catch (\Throwable $e) {
        $GLOBALS['__t']['fail']++;
        $GLOBALS['__t']['failures'][] = "$name: " . $e->getMessage();
        echo "  FAIL $name -> " . $e->getMessage() . "\n";
    }
}

function eq(mixed $actual, mixed $expected, string $msg = ''): void
{
    if ($actual !== $expected) {
        throw new \RuntimeException(($msg ? "$msg: " : '') . 'expected ' . var_export($expected, true) . ' got ' . var_export($actual, true));
    }
}

function truthy(mixed $v, string $msg = 'expected truthy'): void
{
    if (!$v) {
        throw new \RuntimeException($msg);
    }
}

foreach (glob(__DIR__ . '/*Test.php') as $file) {
    echo basename($file) . "\n";
    require $file;
}

$t = $GLOBALS['__t'];
echo "\n{$t['pass']} passed, {$t['fail']} failed\n";
exit($t['fail'] === 0 ? 0 : 1);

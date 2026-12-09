<?php
declare(strict_types=1);

/**
 * First-run installer: creates the organisation and the first Super Admin.
 *   php bin/install.php --email=you@company.com --name="Your Name" [--employee-id=ADMIN001] [--org="Company"]
 * The password is generated and printed ONCE (or typed interactively with --prompt). No default accounts exist.
 */
require __DIR__ . '/_boot.php';

use ArsLms\Core\Db;
use ArsLms\Services\{CsvImport, Audit};

$opt = [];
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--([a-z-]+)(?:=(.*))?$/', $a, $m)) { $opt[$m[1]] = $m[2] ?? '1'; }
}
$email = trim($opt['email'] ?? '');
$name = trim($opt['name'] ?? '');
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '') {
    fwrite(STDERR, "Usage: php bin/install.php --email=you@company.com --name=\"Your Name\" [--employee-id=ADMIN001] [--org=\"Company\"] [--prompt]\n");
    exit(1);
}
if (!Db::val("SELECT id FROM roles WHERE slug = 'super_admin'")) {
    fwrite(STDERR, "Run 'php bin/migrate.php up' and 'php bin/seed.php' first.\n");
    exit(1);
}
if (Db::val('SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_super = 1') && empty($opt['force'])) {
    fwrite(STDERR, "A Super Admin already exists. Use --force to add another.\n");
    exit(1);
}
if (isset($opt['prompt'])) {
    echo 'Password (min 10 chars, upper/lower/digit): ';
    $pw = trim((string)fgets(STDIN));
    if ($errs = \ArsLms\Core\Validator::passwordErrors($pw)) { fwrite(STDERR, implode(' ', $errs) . "\n"); exit(1); }
    $generated = false;
} else {
    $pw = CsvImport::randomPassword();
    $generated = true;
}
$orgName = $opt['org'] ?? 'ARS Steels';
$orgId = (int)Db::val('SELECT id FROM organizations ORDER BY id LIMIT 1');
if (!$orgId) { $orgId = Db::insert('organizations', ['name' => $orgName, 'slug' => strtolower(preg_replace('/[^a-z0-9]+/i', '-', $orgName))]); }
$uid = Db::insert('users', ['organization_id' => $orgId, 'employee_id' => $opt['employee-id'] ?? 'ADMIN001', 'name' => $name, 'email' => $email,
    'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'must_change_password' => $generated ? 1 : 0]);
Db::exec("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE slug IN ('super_admin','learner')", [$uid]);
Audit::log($uid, 'install.super_admin', 'user', $uid);
echo "Super Admin created: $email\n";
if ($generated) { echo "Temporary password (shown once, you must change it at first sign-in): $pw\n"; }

<?php
declare(strict_types=1);

/** Idempotent seed: permission catalogue, default roles + matrix, default settings. Never overwrites existing roles' permissions. */
require __DIR__ . '/_boot.php';

use ArsLms\Core\{App, Db};

$cfg = require App::root() . '/config/permissions.php';
Db::transaction(function () use ($cfg) {
    foreach ($cfg['permissions'] as $key => [$module, $label]) {
        Db::exec('INSERT INTO permissions (perm_key, module, label) VALUES (?,?,?) ON DUPLICATE KEY UPDATE module = VALUES(module), label = VALUES(label)', [$key, $module, $label]);
    }
    foreach ($cfg['roles'] as $slug => [$name, $desc, $super, $perms]) {
        $existing = Db::val('SELECT id FROM roles WHERE slug = ?', [$slug]);
        if ($existing) { continue; } // admins may have customised it; do not reset
        $rid = Db::insert('roles', ['slug' => $slug, 'name' => $name, 'description' => $desc, 'is_system' => 1, 'is_super' => $super ? 1 : 0]);
        foreach ($perms as $p) {
            Db::exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE perm_key = ?', [$rid, $p]);
        }
    }
    foreach (\ArsLms\Services\Settings::$defaults as $k => $v) {
        Db::exec('INSERT IGNORE INTO settings (setting_key, setting_value) VALUES (?,?)', [$k, $v]);
    }
});
echo "Seed complete: " . count($cfg['permissions']) . " permissions, " . count($cfg['roles']) . " roles.\n";

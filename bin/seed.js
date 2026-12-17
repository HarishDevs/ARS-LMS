'use strict';
/** Idempotent seed: permission catalogue, default roles + matrix, default settings. Never resets existing roles. */
const { Db } = require('./_boot');
const cfg = require('../config/permissions');
const Settings = require('../src/services/settings');

(async () => {
  try {
    await Db.transaction(async () => {
      for (const [key, [module_, label]] of Object.entries(cfg.permissions)) {
        await Db.exec('INSERT INTO permissions (perm_key, module, label) VALUES (?,?,?) ON DUPLICATE KEY UPDATE module = VALUES(module), label = VALUES(label)', [key, module_, label]);
      }
      for (const [slug, [name, desc, isSuper, perms]] of Object.entries(cfg.roles)) {
        if (await Db.val('SELECT id FROM roles WHERE slug = ?', [slug])) continue; // admins may have customised it
        const rid = await Db.insert('roles', { slug, name, description: desc, is_system: 1, is_super: isSuper ? 1 : 0 });
        for (const p of perms) await Db.exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE perm_key = ?', [rid, p]);
      }
      for (const [k, v] of Object.entries(Settings.defaults)) await Db.exec('INSERT IGNORE INTO settings (setting_key, setting_value) VALUES (?,?)', [k, v]);
    });
    console.log(`Seed complete: ${Object.keys(cfg.permissions).length} permissions, ${Object.keys(cfg.roles).length} roles.`);
  } catch (e) { console.error('Seed failed:', e.message); process.exitCode = 1; }
  finally { await Db.close(); }
})();

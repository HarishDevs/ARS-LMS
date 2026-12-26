'use strict';
/**
 * Database setup: migrations, seed, first admin. GoDaddy Node.js Hosting only runs install/build/start,
 * so start() calls run(). Safe to repeat and safe when preview and publish boot at once (MySQL named lock).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Env = require('./core/env');
const Db = require('./core/db');
const Logger = require('./core/logger');

const DIR = path.join(Env.ROOT, 'database', 'migrations');

async function migrateUp(conn) {
  await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
  const applied = (await conn.query('SELECT name FROM schema_migrations'))[0].map((r) => r.name);
  const pending = fs.readdirSync(DIR).filter((f) => f.endsWith('.up.sql')).map((f) => f.replace('.up.sql', '')).sort().filter((n) => !applied.includes(n));
  for (const n of pending) {
    await conn.query(fs.readFileSync(path.join(DIR, n + '.up.sql'), 'utf8'));
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [n]);
  }
  return pending;
}

const CATEGORIES = ['Technical Skills', 'Safety Training', 'HR Policies', 'IT Training', 'Soft Skills', 'Product Knowledge', 'Management Development', 'Compliance Training'];

/** Idempotent: permission catalogue, default roles + matrix, default settings. Never resets existing roles. */
async function seed() {
  const cfg = require('../config/permissions');
  const Settings = require('./services/settings');
  await Db.transaction(async () => {
    const fresh = []; // permissions that did not exist before this start
    for (const [key, [module_, label]] of Object.entries(cfg.permissions)) {
      if (!(await Db.val('SELECT id FROM permissions WHERE perm_key = ?', [key]))) fresh.push(key);
      await Db.exec('INSERT INTO permissions (perm_key, module, label) VALUES (?,?,?) ON DUPLICATE KEY UPDATE module = VALUES(module), label = VALUES(label)', [key, module_, label]);
    }
    for (const [slug, [name, desc, isSuper, perms]] of Object.entries(cfg.roles)) {
      const have = await Db.val('SELECT id FROM roles WHERE slug = ?', [slug]);
      if (have) { // admins may have customised it: only brand-new permissions are added to their default roles
        for (const p of perms.filter((x) => fresh.includes(x))) await Db.exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE perm_key = ?', [have, p]);
        continue;
      }
      const rid = await Db.insert('roles', { slug, name, description: desc, is_system: 1, is_super: isSuper ? 1 : 0 });
      for (const p of perms) await Db.exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE perm_key = ?', [rid, p]);
    }
    const org = await Db.val('SELECT id FROM organizations ORDER BY id LIMIT 1');
    if (org && fresh.includes('training.manage')) { // suggested library categories, added once
      for (const name of CATEGORIES) if (!(await Db.val('SELECT id FROM course_categories WHERE organization_id = ? AND name = ?', [org, name]))) await Db.insert('course_categories', { organization_id: org, name });
    }
    for (const [k, v] of Object.entries(Settings.defaults)) await Db.exec('INSERT IGNORE INTO settings (setting_key, setting_value) VALUES (?,?)', [k, v]);
  });
  return { permissions: Object.keys(cfg.permissions).length, roles: Object.keys(cfg.roles).length };
}

/** First Super Admin from the ADMIN_EMAIL / ADMIN_PASSWORD secrets; only when none exists. The password is never logged. */
async function ensureAdmin() {
  if (Number(await Db.val('SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_super = 1'))) return;
  const email = String(Env.get('ADMIN_EMAIL', '')).trim();
  const password = String(Env.get('ADMIN_PASSWORD', ''));
  if (!email || !password) return Logger.error('no_admin_yet: add the ADMIN_EMAIL and ADMIN_PASSWORD secrets, then restart');
  const errors = require('./core/validator').passwordErrors(password);
  if (errors.length) return Logger.error('admin_not_created: ADMIN_PASSWORD is too weak', { errors });
  const Auth = require('./services/auth');
  await Db.transaction(async () => {
    let org = Number(await Db.val('SELECT id FROM organizations ORDER BY id LIMIT 1'));
    if (!org) {
      org = await Db.insert('organizations', { name: 'ARS Steels', slug: 'ars-steels' });
      for (const name of CATEGORIES) await Db.insert('course_categories', { organization_id: org, name });
    }
    const id = await Db.insert('users', { organization_id: org, employee_id: 'ADMIN001', name: Env.get('ADMIN_NAME', 'Administrator'), email, password_hash: Auth.hashPassword(password), must_change_password: 1 });
    await Db.exec("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE slug IN ('super_admin','learner')", [id]);
  });
  Logger.info('admin_created: remove the ADMIN_PASSWORD secret after your first sign-in');
}

/**
 * Recovery for a lost or unknown admin password: with the ADMIN_RESET=true secret, give the ADMIN_EMAIL account
 * the ADMIN_PASSWORD (creating the account if needed) and Super Admin rights. No forced change afterwards: whoever
 * set the secret chose the password. Each email+password pair is applied
 * once, so a forgotten ADMIN_RESET never undoes a password the admin changes later.
 */
async function resetAdmin() {
  if (!Env.bool('ADMIN_RESET')) return;
  const email = String(Env.get('ADMIN_EMAIL', '')).trim();
  const password = String(Env.get('ADMIN_PASSWORD', ''));
  if (!email || !password) return Logger.error('admin_not_reset: add the ADMIN_EMAIL and ADMIN_PASSWORD secrets');
  const errors = require('./core/validator').passwordErrors(password);
  if (errors.length) return Logger.error('admin_not_reset: ADMIN_PASSWORD is too weak', { errors });
  const mark = crypto.createHmac('sha256', String(Env.get('APP_KEY', ''))).update(email.toLowerCase() + '\n' + password).digest('hex');
  if (await Db.val("SELECT setting_value FROM settings WHERE setting_key = 'admin.reset_applied'") === mark) {
    return Logger.info('admin_reset_already_done: remove the ADMIN_RESET secret');
  }
  const Auth = require('./services/auth');
  await Db.transaction(async () => {
    let id = await Db.val('SELECT id FROM users WHERE email = ?', [email]);
    const fields = { password_hash: Auth.hashPassword(password), must_change_password: 0, status: 'active' };
    if (id) {
      await Db.update('users', fields, 'id = ?', [id]);
      await Auth.revokeAllSessions(id);
    } else {
      let org = Number(await Db.val('SELECT id FROM organizations ORDER BY id LIMIT 1'));
      if (!org) org = await Db.insert('organizations', { name: 'ARS Steels', slug: 'ars-steels' });
      const taken = await Db.val("SELECT id FROM users WHERE employee_id = 'ADMIN001'");
      id = await Db.insert('users', { organization_id: org, employee_id: taken ? 'ADMIN' + Date.now() : 'ADMIN001', name: Env.get('ADMIN_NAME', 'Administrator'), email, ...fields });
    }
    await Db.exec("INSERT IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE slug IN ('super_admin','learner')", [id]);
    await Db.exec("INSERT INTO settings (setting_key, setting_value) VALUES ('admin.reset_applied', ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)", [mark]);
  });
  Logger.info('admin_password_reset: sign in, then remove the ADMIN_RESET and ADMIN_PASSWORD secrets');
}

async function run() {
  const conn = await Db.rawConnection();
  try {
    const [[row]] = await conn.query("SELECT GET_LOCK('ars_lms_setup', 60) AS ok");
    if (Number(row.ok) !== 1) throw new Error('Could not get the database setup lock');
    const applied = await migrateUp(conn);
    await seed();
    await ensureAdmin();
    await resetAdmin();
    Logger.info('database_ready', { applied });
  } finally { await conn.end(); } // closing the connection releases the lock
}

module.exports = { run, migrateUp, seed, ensureAdmin, resetAdmin };

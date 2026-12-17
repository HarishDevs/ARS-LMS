'use strict';
/**
 * First-run installer: creates the organisation and the first Super Admin.
 *   node bin/install.js --email=you@company.com --name="Your Name" [--employee-id=ADMIN001] [--org="Company"] [--prompt]
 * The password is generated and printed ONCE (or typed with --prompt). No default accounts exist.
 */
const readline = require('readline');
const { Db } = require('./_boot');
const Auth = require('../src/services/auth');
const Audit = require('../src/services/audit');
const Validator = require('../src/core/validator');
const CsvImport = require('../src/services/csvimport');

const opt = {};
for (const a of process.argv.slice(2)) { const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a); if (m) opt[m[1]] = m[2] ?? '1'; }
const fail = (m) => { console.error(m); process.exit(1); };

(async () => {
  const email = (opt.email || '').trim(); const name = (opt.name || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !name) fail('Usage: node bin/install.js --email=you@company.com --name="Your Name" [--employee-id=ADMIN001] [--org="Company"] [--prompt]');
  try {
    if (!(await Db.val("SELECT id FROM roles WHERE slug = 'super_admin'"))) fail("Run 'node bin/migrate.js up' and 'node bin/seed.js' first.");
    if (Number(await Db.val('SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_super = 1')) && !opt.force) fail('A Super Admin already exists. Use --force to add another.');
    let pw; let generated = true;
    if (opt.prompt) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      pw = await new Promise((r) => rl.question('Password (min 10 chars, upper/lower/digit): ', (a) => { rl.close(); r(a.trim()); }));
      const errs = Validator.passwordErrors(pw); if (errs.length) fail(errs.join(' '));
      generated = false;
    } else pw = CsvImport.randomPassword();
    const orgName = opt.org || 'ARS Steels';
    let orgId = Number(await Db.val('SELECT id FROM organizations ORDER BY id LIMIT 1'));
    if (!orgId) orgId = await Db.insert('organizations', { name: orgName, slug: orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-') });
    const uid = await Db.insert('users', { organization_id: orgId, employee_id: opt['employee-id'] || 'ADMIN001', name, email, password_hash: Auth.hashPassword(pw), must_change_password: generated ? 1 : 0 });
    await Db.exec("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE slug IN ('super_admin','learner')", [uid]);
    await Audit.log(uid, 'install.super_admin', 'user', uid);
    console.log(`Super Admin created: ${email}`);
    if (generated) console.log(`Temporary password (shown once, you must change it at first sign-in): ${pw}`);
  } catch (e) { console.error('Install failed:', e.message); process.exitCode = 1; }
  finally { await Db.close(); }
})();

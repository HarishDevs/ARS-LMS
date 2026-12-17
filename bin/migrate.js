'use strict';
/**
 * Database migrations with rollback.
 *   node bin/migrate.js up            apply all pending
 *   node bin/migrate.js down [N]      roll back the last N migration files (default 1)
 *   node bin/migrate.js status
 * Files: database/migrations/NNN_name.up.sql / .down.sql (MySQL DDL auto-commits; down files are re-runnable).
 */
const fs = require('fs');
const path = require('path');
const { Db } = require('./_boot');
const dir = path.join(__dirname, '..', 'database', 'migrations');

(async () => {
  const cmd = process.argv[2] || 'status';
  const conn = await Db.rawConnection();
  try {
    await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    const applied = (await conn.query('SELECT name FROM schema_migrations ORDER BY name'))[0].map((r) => r.name);
    const all = fs.readdirSync(dir).filter((f) => f.endsWith('.up.sql')).map((f) => f.replace('.up.sql', '')).sort();
    if (cmd === 'up') {
      const pending = all.filter((n) => !applied.includes(n));
      if (!pending.length) console.log('Nothing to migrate.');
      for (const n of pending) {
        process.stdout.write(`Applying ${n} ... `);
        await conn.query(fs.readFileSync(path.join(dir, n + '.up.sql'), 'utf8'));
        await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [n]);
        console.log('ok');
      }
    } else if (cmd === 'down') {
      const n = Math.max(1, parseInt(process.argv[3], 10) || 1);
      for (const name of [...applied].reverse().slice(0, n)) {
        process.stdout.write(`Rolling back ${name} ... `);
        await conn.query(fs.readFileSync(path.join(dir, name + '.down.sql'), 'utf8'));
        await conn.query('DELETE FROM schema_migrations WHERE name = ?', [name]);
        console.log('ok');
      }
    } else {
      for (const n of all) console.log((applied.includes(n) ? '[x] ' : '[ ] ') + n);
    }
  } catch (e) { console.error('Migration failed:', e.message); process.exitCode = 1; }
  finally { await conn.end(); }
})();

'use strict';
/** Idempotent seed: permission catalogue, default roles + matrix, default settings. Never resets existing roles. */
const { Db } = require('./_boot');
const Setup = require('../src/setup');

(async () => {
  try {
    const n = await Setup.seed();
    console.log(`Seed complete: ${n.permissions} permissions, ${n.roles} roles.`);
  } catch (e) { console.error('Seed failed:', e.message); process.exitCode = 1; }
  finally { await Db.close(); }
})();

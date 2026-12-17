'use strict';
const Db = require('../core/db');

/** Data-driven RBAC. Only roles.is_super is special-cased. Short per-process cache (3 s) keeps pages fast. */
const cache = new Map();
const TTL_MS = 3000;

function build(rows) {
  let superRole = false;
  const keys = {};
  for (const r of rows) {
    superRole = superRole || !!r.is_super;
    if (r.perm_key) keys[r.perm_key] = true;
  }
  return { super: superRole, keys };
}

async function forUser(userId) {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const rows = await Db.all(
    `SELECT r.is_super, p.perm_key FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ?`, [userId]);
  const p = build(rows);
  cache.set(userId, { p, at: Date.now() });
  return p;
}
const has = (p, perm) => p.super || !!p.keys[perm];
async function can(userId, perm) { return has(await forUser(userId), perm); }
async function canAny(userId, perms) { const p = await forUser(userId); return perms.some((x) => has(p, x)); }
async function isStaff(userId) { const p = await forUser(userId); return p.super || Object.keys(p.keys).length > 0; }
const flush = () => cache.clear();

module.exports = { build, forUser, has, can, canAny, isStaff, flush };

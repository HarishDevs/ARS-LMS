'use strict';
const crypto = require('crypto');
const Db = require('../core/db');
const Validator = require('../core/validator');
const Auth = require('./auth');
const Assignments = require('./assignments');
const Audit = require('./audit');
const Csv = require('./csv');

const COLUMNS = ['employee_id', 'name', 'email', 'mobile', 'department', 'designation', 'manager_employee_id', 'role', 'password'];

/** Pure: parse CSV text into header-keyed rows with per-line validation errors. */
function parse(text) {
  text = String(text).replace(/^﻿/, '');
  const grid = Csv.parse(text);
  if (!grid.length || (grid.length === 1 && grid[0].every((c) => c === ''))) return { rows: [], errors: ['File is empty.'] };
  const header = grid[0].map((h) => String(h).trim().toLowerCase());
  const errors = [];
  for (const req of ['employee_id', 'name', 'email']) if (!header.includes(req)) errors.push(`Missing required column: ${req}`);
  if (errors.length) return { rows: [], errors };
  const rows = []; const seenEmp = new Set(); const seenEmail = new Set();
  grid.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    if (r.every((c) => c === '')) return;
    const row = {};
    header.forEach((h, i) => { row[h] = String(r[i] ?? '').trim(); });
    const [, e] = Validator.check(row, { employee_id: 'required|max:50', name: 'required|max:150', email: 'required|email|max:190', mobile: 'max:30', department: 'max:150', designation: 'max:150' });
    if (seenEmp.has(row.employee_id)) e.employee_id = 'Duplicate employee_id in file.';
    if (seenEmail.has(String(row.email).toLowerCase())) e.email = 'Duplicate email in file.';
    seenEmp.add(row.employee_id); seenEmail.add(String(row.email).toLowerCase());
    for (const msg of Object.values(e)) errors.push(`Line ${line}: ${msg}`);
    rows.push(row);
  });
  if (!rows.length && !errors.length) errors.push('No data rows found.');
  return { rows, errors };
}

function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let pw = ''; for (let i = 0; i < 12; i++) pw += chars[crypto.randomInt(chars.length)];
  return pw + 'aA1'; // guarantees policy compliance
}

async function lookup(table, orgId, name) {
  if (!name || !['departments', 'designations'].includes(table)) return null;
  const id = await Db.val(`SELECT id FROM ${table} WHERE organization_id = ? AND name = ?`, [orgId, name]);
  return id ? Number(id) : Db.insert(table, { organization_id: orgId, name });
}

/** Commit rows (only when parse() reported zero errors). Existing employee_id => update. */
async function commit(rows, orgId, actorId) {
  let created = 0; let updated = 0; const generated = {};
  await Db.transaction(async () => {
    for (const r of rows) {
      const dept = await lookup('departments', orgId, r.department || '');
      const desig = await lookup('designations', orgId, r.designation || '');
      const existing = await Db.one('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [orgId, r.employee_id]);
      // an update changes only what the file actually fills in
      const data = { name: r.name, email: r.email, ...(r.mobile ? { mobile: r.mobile } : {}), ...(dept ? { department_id: dept } : {}), ...(desig ? { designation_id: desig } : {}) };
      let uid;
      if (existing) { await Db.update('users', data, 'id = ?', [existing.id]); uid = Number(existing.id); updated++; }
      else {
        let pw = r.password || '';
        if (pw === '' || Validator.passwordErrors(pw).length) { pw = randomPassword(); generated[r.employee_id] = pw; }
        uid = await Db.insert('users', { ...data, organization_id: orgId, employee_id: r.employee_id, password_hash: Auth.hashPassword(pw), must_change_password: 1 });
        created++;
        const role = (await Db.val('SELECT id FROM roles WHERE slug = ?', [r.role || 'learner'])) || (await Db.val("SELECT id FROM roles WHERE slug = 'learner'"));
        await Db.insert('user_roles', { user_id: uid, role_id: role });
      }
      await Assignments.applyRulesToUser(uid);
    }
    for (const r of rows) {
      if (!r.manager_employee_id) continue;
      const m = await Db.val('SELECT id FROM users WHERE organization_id = ? AND employee_id = ?', [orgId, r.manager_employee_id]);
      if (m) await Db.exec('UPDATE users SET manager_id = ? WHERE organization_id = ? AND employee_id = ?', [m, orgId, r.employee_id]);
    }
  });
  await Audit.log(actorId, 'users.import', 'user', null, { created, updated });
  return { created, updated, generated_passwords: generated };
}

module.exports = { COLUMNS, parse, commit, randomPassword };

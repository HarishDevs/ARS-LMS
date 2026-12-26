'use strict';

const label = (f) => {
  const s = f.replace(/_id$/, '').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const len = (v) => (typeof v === 'string' ? [...v].length : -Infinity);
const isNum = (v) => v !== '' && v !== null && !Number.isNaN(Number(v)) && /^-?\d+(\.\d+)?$/.test(String(v).trim());
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Same rule syntax as the PHP Validator. Returns [clean, errors]. */
function check(input, rules) {
  const clean = {};
  const errors = {};
  for (const [field, ruleStr] of Object.entries(rules)) {
    const rs = Array.isArray(ruleStr) ? ruleStr : ruleStr.split('|');
    let v = input[field];
    if (typeof v === 'string') v = v.trim();
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (rs.includes('required')) errors[field] = `${label(field)} is required.`;
      clean[field] = null;
      continue;
    }
    if (typeof v === 'object') { errors[field] = `${label(field)} has an invalid value.`; continue; }
    // min/max mean the value for number fields and the length for text: an employee ID "1001" is text
    const numeric = rs.includes('int') || rs.includes('num');
    for (const r of rs) {
      const idx = r.indexOf(':');
      const name = idx < 0 ? r : r.slice(0, idx);
      const arg = idx < 0 ? null : r.slice(idx + 1);
      let err = null;
      switch (name) {
        case 'string': err = typeof v === 'string' ? null : 'must be text'; break;
        case 'int': err = /^-?\d+$/.test(String(v).trim()) ? null : 'must be a whole number'; break;
        case 'email': err = EMAIL.test(String(v)) ? null : 'must be a valid email'; break;
        case 'min': err = (numeric ? isNum(v) && Number(v) >= Number(arg) : len(v) >= Number(arg)) ? null : `must be at least ${arg}`; break;
        case 'max': err = (numeric ? isNum(v) && Number(v) <= Number(arg) : len(String(v)) <= Number(arg)) ? null : `must be at most ${arg}`; break;
        case 'in': err = String(arg).split(',').includes(String(v)) ? null : 'has an invalid value'; break;
        case 'date': {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
          const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
          err = d && d.getUTCMonth() === +m[2] - 1 ? null : 'must be a date (YYYY-MM-DD)';
          break;
        }
        case 'bool': err = [0, 1, '0', '1', true, false, 'on'].includes(v) ? null : 'must be yes/no'; break;
        case 'regex': err = new RegExp(arg).test(String(v)) ? null : 'has an invalid format'; break;
        default: break;
      }
      if (err !== null) { errors[field] = `${label(field)} ${err}.`; break; }
    }
    if (!(field in errors)) clean[field] = rs.includes('int') ? parseInt(v, 10) : v;
  }
  return [clean, errors];
}

function passwordErrors(pw, minLen = 10) {
  const e = [];
  if ([...pw].length < minLen) e.push(`At least ${minLen} characters.`);
  if (!/[a-z]/.test(pw)) e.push('At least one lowercase letter.');
  if (!/[A-Z]/.test(pw)) e.push('At least one uppercase letter.');
  if (!/\d/.test(pw)) e.push('At least one digit.');
  return e;
}

module.exports = { check, passwordErrors };

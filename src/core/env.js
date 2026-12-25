'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** Load .env (KEY=VALUE, # comments, optional quotes). Real environment variables win (cPanel "Environment variables"). */
function load(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (let line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line[0] === '#' || !line.includes('=')) continue;
    const i = line.indexOf('=');
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

function get(key, def = null) {
  const v = process.env[key];
  return v === undefined || v === '' || v.startsWith('PASTE_') ? def : v; // PASTE_* = unfilled template value
}

/** GoDaddy's managed MySQL injects DB_PASSWORD; DB_PASS is kept for other hosts and local .env files. */
function dbPassword() {
  return get('DB_PASSWORD') || get('DB_PASS', '');
}

function bool(key, def = false) {
  const v = process.env[key];
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function int(key, def = 0) {
  const v = parseInt(process.env[key], 10);
  return Number.isFinite(v) ? v : def;
}

/** URL prefix when the app is mounted in a sub-folder, e.g. "/lms" (empty string for a root/sub-domain install). */
function basePath() {
  return String(get('APP_BASE_PATH', '')).replace(/\/+$/, '');
}

module.exports = { ROOT, load, dbPassword, get, bool, int, basePath };

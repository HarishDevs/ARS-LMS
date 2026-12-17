'use strict';
const Db = require('../core/db');
const Brand = require('../brand');
const defaults = { ...require('../../config/permissions').settings };
// Brand config is the single source for name/tagline/colour; the settings table may still override at runtime.
defaults['app.name'] = Brand.get('APP_NAME');
defaults['app.tagline'] = Brand.get('APP_TAGLINE');
defaults['app.primary_color'] = Brand.get('BRAND_PRIMARY_COLOR');
defaults['mail.from_name'] = Brand.get('APP_NAME');

let cache = null;
let cacheAt = 0;
const TTL_MS = 5000; // several Passenger processes may run: keep staleness short

async function all() {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;
  const c = { ...defaults };
  try {
    for (const r of await Db.all('SELECT setting_key, setting_value FROM settings')) c[r.setting_key] = String(r.setting_value ?? '');
  } catch (_) { /* DB not ready (installer): defaults only */ }
  cache = c; cacheAt = Date.now();
  return c;
}
async function get(key, def = null) { const a = await all(); return a[key] ?? def ?? ''; }
async function int(key, def = 0) { const v = (await all())[key]; return v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? parseInt(v, 10) : def; }
async function bool(key) { return ['1', 'true', 'on', 'yes'].includes(await get(key)); }
async function set(key, value) {
  if (!(key in defaults)) throw new Error('Unknown setting: ' + key);
  await Db.q('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [key, value]);
  cache = null;
}
async function appName() { return (await get('app.name')) || Brand.get('APP_NAME', 'ARS LMS'); }
const flush = () => { cache = null; };

module.exports = { defaults, all, get, int, bool, set, appName, flush };

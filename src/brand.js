'use strict';
const fs = require('fs');
const path = require('path');
const Env = require('./core/env');
const cfg = require('../config/brand');

const get = (key, def = null) => (cfg[key] !== undefined ? cfg[key] : def);
const all = () => cfg;

/** Public URL of an asset under public/, cache-busted by mtime. */
function pathUrl(p) {
  const f = path.join(Env.ROOT, 'public', String(p).replace(/^\/+/, ''));
  let v = '';
  try { v = '?v=' + Math.floor(fs.statSync(f).mtimeMs / 1000); } catch (_) { /* missing file: no buster */ }
  return Env.basePath() + '/' + String(p).replace(/^\/+/, '') + v;
}
const url = (key) => pathUrl(String(get(key, '')));
const icon = (name) => pathUrl(String((cfg.ICONS || {})[name] || ''));

/** Every asset path referenced by config (used by the QA test). */
function allPaths() {
  const out = {};
  for (const [k, v] of Object.entries(cfg)) if (typeof v === 'string' && v.startsWith('assets/branding/') && !k.endsWith('_DIR')) out[k] = v;
  for (const [k, v] of Object.entries(cfg.ICONS)) out['ICONS.' + k] = v;
  for (const [size, file] of cfg.APP_ICONS) out['APP_ICONS.' + size] = cfg.APP_ICON_DIR + '/' + file;
  return out;
}

module.exports = { get, all, url, pathUrl, icon, allPaths };

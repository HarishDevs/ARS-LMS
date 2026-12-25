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
  for (const [k, v] of Object.entries(cfg)) if (typeof v === 'string' && v.startsWith('assets/brand/') && !k.endsWith('_DIR')) out[k] = v;
  for (const group of ['ICONS', 'EMPTY', 'COVERS']) for (const [k, v] of Object.entries(cfg[group])) out[group + '.' + k] = v;
  for (const [size, file] of cfg.APP_ICONS) out['APP_ICONS.' + size] = cfg.APP_ICON_DIR + '/' + file;
  return out;
}

const empty = (name) => pathUrl(String(cfg.EMPTY[name] || cfg.EMPTY.page));

/** Cover art for a course without its own thumbnail: by subject words, else a stable pick from the id. */
function cover(course) {
  const text = `${course.category || ''} ${course.title || course.lesson_title || ''} ${course.course_title || ''}`.toLowerCase();
  const rules = [['safety', /safety|fire|hazard|ppe|health/], ['quality', /quality|iso|audit|compliance/], ['operations', /operation|mill|plant|maintenance|production|furnace/],
    ['technology', /\bit\b|software|computer|cyber|salesforce|system/], ['people', /hr\b|induction|onboard|leadership|people|conduct/]];
  const hit = rules.find(([, re]) => re.test(text));
  const keys = Object.keys(cfg.COVERS);
  return pathUrl(cfg.COVERS[hit ? hit[0] : keys[Number(course.course_id || course.id || 0) % keys.length]]);
}

module.exports = { empty, cover, get, all, url, pathUrl, icon, allPaths };

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Brand = require('../src/brand');

const pub = path.join(__dirname, '..', 'public');
test('brand: every configured asset exists and is non-empty', () => {
  for (const [k, v] of Object.entries(Brand.allPaths())) { const f = path.join(pub, v); assert.ok(fs.existsSync(f) && fs.statSync(f).size > 0, `${k} -> ${v}`); }
});
test('brand: identity constants and manifest icon list', () => {
  assert.equal(Brand.get('APP_NAME'), 'ARS LMS'); assert.equal(Brand.get('BRAND_PRIMARY_COLOR'), '#064A98');
  assert.equal(Brand.get('APP_ICONS').length, 8);
});
test('brand: no legacy "SF Courses" name and no external hosts in views', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of [...walk(path.join(__dirname, '..', 'views')), ...walk(path.join(__dirname, '..', 'src'))]) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/SF Courses|sfcourses/i.test(s), 'legacy name in ' + f);
    if (f.endsWith('.ejs')) assert.ok(!/(src|href)=["']https?:\/\/(?!www\.w3\.org)/.test(s), 'external asset host in ' + f);
  }
});

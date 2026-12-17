'use strict';
/**
 * Copy the legacy SF Courses catalogue into ARS LMS as DRAFT courses. The legacy database and files are only READ / COPIED, never changed.
 *   node bin/import_legacy.js --legacy-db=dbname --legacy-user=u --legacy-pass=p [--legacy-host=localhost] --legacy-root=/path/to/legacy [--dry-run]
 * Each legacy category that has videos becomes one draft course (one module), each video one draft lesson + media asset (file copied into
 * private storage and queued for HLS). Legacy admins are NOT imported (re-create staff in ARS LMS). Re-running skips already-imported rows.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const { Db } = require('./_boot');
const Media = require('../src/services/media');

const o = {};
for (const a of process.argv.slice(2)) { const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a); if (m) o[m[1]] = m[2] ?? '1'; }
for (const req of ['legacy-db', 'legacy-user', 'legacy-root']) if (!o[req]) { console.error(`Missing --${req} (see header of this script).`); process.exit(1); }
const dry = !!o['dry-run'];
const root = o['legacy-root'].replace(/[\\/]+$/, '');

(async () => {
  const old = await mysql.createConnection({ host: o['legacy-host'] || 'localhost', database: o['legacy-db'], user: o['legacy-user'], password: o['legacy-pass'] || '', charset: 'utf8mb4' });
  try {
    const orgId = Number(await Db.val('SELECT id FROM organizations ORDER BY id LIMIT 1'));
    if (!orgId) throw new Error('Run bin/install.js first.');
    const owner = Number(await Db.val('SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.is_super = 1 LIMIT 1')) || null;
    const [cats] = await old.query('SELECT id, name, parent_id FROM categories ORDER BY id');
    const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
    const pathOf = (id) => { const n = []; while (id && byId[id]) { n.unshift(byId[id].name); id = Number(byId[id].parent_id); } return n.join(' › '); };
    let courses = 0; let lessons = 0; let skipped = 0;
    for (const c of cats) {
      const [vids] = await old.query('SELECT * FROM videos WHERE category_id = ? ORDER BY id', [c.id]);
      if (!vids.length) continue;
      const code = 'LEG-' + c.id; const title = pathOf(Number(c.id));
      console.log(`${dry ? '[dry] ' : ''}Course ${code}: ${title} (${vids.length} videos)`);
      if (dry) { courses++; lessons += vids.length; continue; }
      let cid = Number(await Db.val('SELECT id FROM courses WHERE organization_id = ? AND code = ?', [orgId, code]));
      if (!cid) {
        const catId = Number(await Db.val('SELECT id FROM course_categories WHERE organization_id = ? AND name = ?', [orgId, c.name])) || await Db.insert('course_categories', { organization_id: orgId, name: c.name });
        cid = await Db.insert('courses', { organization_id: orgId, code, title: title.slice(0, 255), category_id: catId, owner_id: owner, status: 'draft' });
        await Db.insert('course_modules', { course_id: cid, title: 'Lessons', sort_order: 1 });
        courses++;
      }
      const mid = Number(await Db.val('SELECT id FROM course_modules WHERE course_id = ? ORDER BY id LIMIT 1', [cid]));
      for (const [i, v] of vids.entries()) {
        const marker = 'legacy-video-' + v.id;
        if (await Db.val('SELECT id FROM media_assets WHERE original_name = ? AND organization_id = ?', [marker + '-' + path.basename(String(v.file_path)), orgId])) { skipped++; continue; }
        let real;
        try { real = fs.realpathSync(path.join(root, String(v.file_path).replace(/^[\\/]+/, ''))); } catch (_) { real = null; }
        const rootReal = fs.realpathSync(root);
        if (!real || !real.startsWith(rootReal) || !fs.statSync(real).isFile()) { console.log(`  ! missing file for video ${v.id}: ${v.file_path}`); continue; }
        const ext = path.extname(real).slice(1).toLowerCase();
        if (!Media.VIDEO_MIMES[ext]) { console.log(`  ! unsupported type for video ${v.id}`); continue; }
        const rel = 'videos/' + crypto.randomBytes(16).toString('hex') + '.' + ext;
        const dest = path.join(Media.root(), rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o750 });
        fs.copyFileSync(real, dest); // COPY: the legacy file stays in place
        const sha = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
        const aid = await Db.insert('media_assets', { organization_id: orgId, original_name: (marker + '-' + path.basename(real)).slice(0, 255), storage_path: rel,
          mime_type: Media.VIDEO_MIMES[ext], size_bytes: fs.statSync(dest).size, sha256: sha, status: 'queued', created_by: owner });
        await Db.insert('media_processing_jobs', { media_asset_id: aid });
        await Db.insert('lessons', { course_id: cid, module_id: mid, title: String(v.title).slice(0, 255), description: v.description || null, sort_order: i + 1, status: 'draft', media_asset_id: aid });
        lessons++;
      }
    }
    console.log(`${dry ? 'Dry run: ' : 'Imported: '}${courses} course(s), ${lessons} lesson(s), ${skipped} already imported.\nAll imported courses are DRAFT. Review, publish and assign them in the admin area.`);
  } catch (e) { console.error('Import failed:', e.message); process.exitCode = 1; }
  finally { await old.end(); await Db.close(); }
})();

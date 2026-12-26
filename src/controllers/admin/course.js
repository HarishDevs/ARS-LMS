'use strict';
/** Courses, modules, lessons, media upload, access/assignments, assessments & question bank (port of CourseAdminController). */
const path = require('path');
const Db = require('../../core/db');
const Env = require('../../core/env');
const Validator = require('../../core/validator');
const { nowStr } = require('../../core/util');
const Audit = require('../../services/audit');
const Assignments = require('../../services/assignments');
const Cloud = require('../../services/cloud');
const Media = require('../../services/media');
const Permissions = require('../../services/permissions');
const Settings = require('../../services/settings');
const { embedUrl } = require('../../core/embed');

const uid = (req) => Number(req.user.id);
const orgId = (req) => Number(req.user.organization_id || 1);
const can = (req, p) => Permissions.has(req.perms, p);
const audit = (req, action, type, id, details = '') => Audit.log(uid(req), action, type, id, details);
const substr = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const toArr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : typeof v === 'object' ? Object.values(v) : [v]);
const intval = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const floatval = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/** Trainers without courses.manage_all may only change courses they own or train. */
async function course(req, id, forEdit = true) {
  const c = await Db.one('SELECT * FROM courses WHERE id = ?', [id]);
  if (!c) return null;
  if (forEdit && !can(req, 'courses.manage_all') && Number(c.owner_id) !== uid(req) && Number(c.trainer_id) !== uid(req)) return null;
  return c;
}

async function paginate(req, countSql, sql, params, per = 20) {
  const total = Number(await Db.val(countSql, params));
  const pages = Math.max(1, Math.ceil(total / per));
  const page = Math.min(pages, Math.max(1, req.int('page', 1)));
  const rows = await Db.all(`${sql} LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  return { rows, page, pages, total };
}

async function formData(c) {
  return {
    cats: await Db.all('SELECT id, name FROM course_categories ORDER BY name'),
    trainers: await Db.all("SELECT u.id, u.name FROM users u WHERE u.status = 'active' ORDER BY u.name"),
    others: await Db.all('SELECT id, title FROM courses WHERE id <> ? ORDER BY title', [(c && c.id) || 0]),
    prereq: c ? (await Db.all('SELECT prerequisite_course_id AS id FROM course_prerequisites WHERE course_id = ?', [c.id])).map((r) => Number(r.id)) : [],
  };
}

/** A department administrator may only grant or remove access for their own department. */
async function inOwnDept(req, type, targetId) {
  const own = Permissions.scopedDept(req.perms, req.user);
  if (!own) return true;
  if (type === 'department') return Number(targetId) === own;
  if (type === 'user') return Number(await Db.val('SELECT department_id FROM users WHERE id = ?', [targetId])) === own;
  return false;
}
const OWN_DEPT = 'You can only manage access for your own department and its people.';

const lessonRow = async (req, id) => {
  const l = await Db.one('SELECT l.*, m.status AS media_status, m.original_name, m.error_message FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.id = ?', [id]);
  return (l && await course(req, Number(l.course_id))) ? l : null;
};

module.exports = {
  // ------------------------------------------------------------------ list / create / edit
  index: async (req, res) => {
    const q = '%' + req.str('q').replace(/[%_]/g, '\\$&') + '%';
    let where = 'WHERE (c.title LIKE ? OR c.code LIKE ?)';
    const params = [q, q];
    if (['draft', 'published', 'archived'].includes(req.str('status'))) { where += ' AND c.status = ?'; params.push(req.str('status')); }
    if (!can(req, 'courses.manage_all')) { where += ' AND (c.owner_id = ? OR c.trainer_id = ?)'; params.push(uid(req), uid(req)); }
    const p = await paginate(req, `SELECT COUNT(*) FROM courses c ${where}`,
      `SELECT c.id, c.code, c.title, c.status, c.current_version, c.updated_at, cat.name AS category, t.name AS trainer,
              (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS enrolled
       FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id LEFT JOIN users t ON t.id = c.trainer_id ${where} ORDER BY c.updated_at DESC`, params);
    return res.admin('admin/courses', { title: 'Courses', q: req.str('q'), status: req.str('status'), ...p });
  },

  form: async (req, res) => {
    const id = intval(req.params.id);
    const c = id ? await course(req, id) : null;
    if (id && !c) return res.forbidden();
    return res.admin('admin/course_form', { title: c ? 'Edit course' : 'New course', c: c || {}, errors: {}, ...(await formData(c)) });
  },

  save: async (req, res) => {
    let id = intval(req.params.id);
    const existing = id ? await course(req, id) : null;
    if (id && !existing) return res.forbidden();
    const body = req.body || {};
    const [d, err] = Validator.check(body, { code: 'required|max:40|regex:^[A-Za-z0-9._-]+$', title: 'required|max:255', description: 'max:5000', objectives: 'max:5000', category_id: 'int', trainer_id: 'int',
      difficulty: 'required|in:beginner,intermediate,advanced', duration_minutes: 'int|min:0|max:100000', expires_at: 'date', certificate_validity_days: 'int|min:1|max:36500' });
    if (!Object.keys(err).length && await Db.val('SELECT id FROM courses WHERE organization_id = ? AND code = ? AND id <> ?', [orgId(req), d.code, id])) err.code = 'Course code already exists.';
    const pre = [...new Set(toArr(body.prereq).map(intval).filter((p) => p !== 0 && p !== id))];
    if (d.category_id && !(await Db.val('SELECT id FROM course_categories WHERE id = ? AND organization_id = ?', [d.category_id, orgId(req)]))) err.category_id = 'Category does not exist.';
    if (d.trainer_id && !(await Db.val('SELECT id FROM users WHERE id = ? AND organization_id = ?', [d.trainer_id, orgId(req)]))) err.trainer_id = 'Trainer does not exist.';
    for (const p of pre) {
      if (!(await Db.val('SELECT id FROM courses WHERE id = ? AND organization_id = ?', [p, orgId(req)]))) { err.prereq = 'A prerequisite course does not exist.'; break; }
      // walk what p itself requires: reaching this course again would lock both forever
      const seen = new Set(); const todo = [p];
      while (id && todo.length) {
        const next = todo.pop();
        if (next === id) { err.prereq = 'These courses would require each other.'; break; }
        if (seen.has(next)) continue;
        seen.add(next);
        for (const r of await Db.all('SELECT prerequisite_course_id AS p FROM course_prerequisites WHERE course_id = ?', [next])) todo.push(Number(r.p));
      }
    }
    const title = id ? 'Edit course' : 'New course';
    if (Object.keys(err).length) return res.admin('admin/course_form', { title, c: { ...(existing || {}), ...body }, errors: err, ...(await formData(existing)) }, 422);
    const data = { code: d.code, title: d.title, description: d.description, objectives: d.objectives || null, category_id: d.category_id || null, trainer_id: d.trainer_id || null,
      difficulty: d.difficulty, duration_minutes: d.duration_minutes || 0, expires_at: d.expires_at, certificate_validity_days: d.certificate_validity_days || null };
    if (req.file) {
      const r = await Media.storeFile(req.file, Media.IMAGE_MIMES, 'thumbs', 5);
      if (!r.ok) { err.thumbnail = r.error; return res.admin('admin/course_form', { title: 'Course', c: { ...(existing || {}), ...body }, errors: err, ...(await formData(existing)) }, 422); }
      data.thumbnail_path = r.path;
    }
    await Db.transaction(async () => {
      if (id) await Db.update('courses', data, 'id = ?', [id]);
      else id = await Db.insert('courses', { ...data, organization_id: orgId(req), owner_id: uid(req) });
      await Db.exec('DELETE FROM course_prerequisites WHERE course_id = ?', [id]);
      for (const p of pre) await Db.insert('course_prerequisites', { course_id: id, prerequisite_course_id: p });
    });
    await audit(req, existing ? 'course.update' : 'course.create', 'course', id, data.title);
    res.flash('success', 'Course saved.');
    return res.go(`/admin/courses/${id}`);
  },

  status: async (req, res) => {
    const id = intval(req.params.id);
    const c = await course(req, id);
    const to = req.str('to');
    if (!c || !['draft', 'published', 'archived'].includes(to)) return res.forbidden();
    if (!can(req, 'courses.publish')) return res.forbidden('You cannot publish or archive courses.');
    if (to === 'published' && !Number(await Db.val("SELECT COUNT(*) FROM lessons WHERE course_id = ? AND status = 'published'", [id]))) {
      res.flash('error', 'Publish at least one lesson before publishing the course.');
      return res.go(`/admin/courses/${id}`);
    }
    await Db.update('courses', { status: to, published_at: to === 'published' ? nowStr() : c.published_at }, 'id = ?', [id]);
    await audit(req, 'course.status', 'course', id, { to });
    if (to === 'published' && c.status !== 'published') {
      for (const a of await Db.all("SELECT target_type, target_id, due_at FROM course_assignments WHERE course_id = ? AND effect = 'allow' AND revoked_at IS NULL", [id])) {
        await Assignments.notifyTargets(id, a.target_type, a.target_id ? Number(a.target_id) : null, a.due_at);
      }
    }
    res.flash('success', `Course is now ${to}.`);
    return res.go(`/admin/courses/${id}`);
  },

  /** New version: snapshot the structure so history/certificates stay intact when content changes. */
  newVersion: async (req, res) => {
    const id = intval(req.params.id);
    const c = await course(req, id);
    if (!c) return res.forbidden();
    const snap = { course: c, modules: await Db.all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order', [id]),
      lessons: await Db.all('SELECT id, module_id, title, sort_order, status, duration_seconds, media_asset_id, video_url, body FROM lessons WHERE course_id = ? ORDER BY sort_order', [id]) };
    let v;
    await Db.transaction(async () => {
      // lock first and read the number inside: simultaneous requests then take turns instead of deadlocking
      v = Number((await Db.one('SELECT current_version FROM courses WHERE id = ? FOR UPDATE', [id])).current_version);
      await Db.q('INSERT IGNORE INTO course_versions (course_id, version_no, note, snapshot, created_by) VALUES (?,?,?,?,?)', [id, v, substr(req.str('note'), 255) || null, JSON.stringify(snap), uid(req)]);
      await Db.exec('UPDATE courses SET current_version = current_version + 1 WHERE id = ?', [id]);
    });
    await audit(req, 'course.version', 'course', id, { from: v, to: v + 1 });
    res.flash('success', `Version ${v} archived; course is now version ${v + 1}. Learners who completed an earlier version keep their certificates.`);
    return res.go(`/admin/courses/${id}`);
  },

  delete: async (req, res) => {
    const id = intval(req.params.id);
    if (!(await course(req, id)) || !can(req, 'courses.delete')) return res.forbidden();
    if (Number(await Db.val('SELECT COUNT(*) FROM certificates WHERE course_id = ?', [id]))) {
      res.flash('error', 'This course has issued certificates. Archive it instead of deleting.');
      return res.go(`/admin/courses/${id}`);
    }
    await Db.exec('DELETE FROM courses WHERE id = ?', [id]);
    await audit(req, 'course.delete', 'course', id);
    res.flash('success', 'Course deleted.');
    return res.go('/admin/courses');
  },

  // ------------------------------------------------------------------ editor (modules + lessons)
  editor: async (req, res) => {
    const id = intval(req.params.id);
    const c = await course(req, id);
    if (!c) return res.forbidden();
    const modules = await Db.all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order, id', [id]);
    const lessons = await Db.all('SELECT l.*, m.status AS media_status, m.original_name FROM lessons l LEFT JOIN media_assets m ON m.id = l.media_asset_id WHERE l.course_id = ? ORDER BY l.sort_order, l.id', [id]);
    const by = {};
    for (const l of lessons) (by[l.module_id] ||= []).push(l);
    const s = await Db.one("SELECT COUNT(*) enrolled, SUM(status='completed') completed FROM enrollments WHERE course_id = ?", [id]);
    return res.admin('admin/course_editor', { title: c.title, c, modules, by, stats: { enrolled: Number(s.enrolled) || 0, completed: Number(s.completed) || 0 },
      versions: await Db.all('SELECT version_no, note, created_at FROM course_versions WHERE course_id = ? ORDER BY version_no DESC', [id]) });
  },

  moduleSave: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid))) return res.forbidden();
    const title = substr(req.str('title'), 255);
    if (title === '') { res.flash('error', 'Module title is required.'); return res.go(`/admin/courses/${cid}`); }
    const mid = req.int('module_id');
    if (mid) await Db.update('course_modules', { title, description: req.str('description') || null }, 'id = ? AND course_id = ?', [mid, cid]);
    else await Db.transaction(async () => {
      await Db.one('SELECT id FROM courses WHERE id = ? FOR UPDATE', [cid]); // one position each
      await Db.insert('course_modules', { course_id: cid, title, description: req.str('description') || null, sort_order: 1 + Number(await Db.val('SELECT COALESCE(MAX(sort_order),0) FROM course_modules WHERE course_id = ?', [cid])) });
    });
    await audit(req, 'module.save', 'course', cid, title);
    return res.go(`/admin/courses/${cid}`);
  },

  moduleDelete: async (req, res) => {
    const cid = intval(req.params.id);
    if (await course(req, cid)) {
      await Db.exec('DELETE FROM course_modules WHERE id = ? AND course_id = ?', [intval(req.params.mid), cid]);
      await audit(req, 'module.delete', 'course', cid);
      res.flash('success', 'Module deleted.');
    }
    return res.go(`/admin/courses/${cid}`);
  },

  /** Move a module or lesson up/down by swapping sort_order with its neighbour. */
  move: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid))) return res.forbidden();
    const type = req.params.type;
    const table = type === 'module' ? 'course_modules' : 'lessons';
    const row = await Db.one(`SELECT id, sort_order${type === 'lesson' ? ', module_id' : ''} FROM ${table} WHERE id = ? AND course_id = ?`, [intval(req.params.item), cid]);
    if (row) {
      const up = req.params.dir === 'up';
      const dir = up ? '<' : '>';
      const ord = up ? 'DESC' : 'ASC';
      const scope = type === 'lesson' ? ' AND module_id = ' + intval(row.module_id) : '';
      const n = await Db.one(`SELECT id, sort_order FROM ${table} WHERE course_id = ? ${scope} AND (sort_order ${dir} ? OR (sort_order = ? AND id ${dir} ?)) ORDER BY sort_order ${ord}, id ${ord} LIMIT 1`, [cid, row.sort_order, row.sort_order, row.id]);
      if (n) {
        const a = Number(row.sort_order); let b = Number(n.sort_order);
        if (a === b) b = a + (up ? -1 : 1);
        await Db.transaction(async () => {
          await Db.exec(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [b, row.id]);
          await Db.exec(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [a, n.id]);
        });
      }
    }
    return res.go(`/admin/courses/${cid}`);
  },

  /** Drag and drop: the new order of one module's lessons. */
  reorder: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid))) return res.forbidden();
    const ids = String((req.body || {}).order || '').split(',').map(intval).filter(Boolean);
    const mid = req.int('module_id');
    const have = (await Db.all('SELECT id FROM lessons WHERE course_id = ? AND module_id = ?', [cid, mid])).map((r) => Number(r.id));
    if (ids.length === have.length && new Set(ids).size === ids.length && ids.every((i) => have.includes(i))) {
      await Db.transaction(async () => { for (let i = 0; i < ids.length; i++) await Db.exec('UPDATE lessons SET sort_order = ? WHERE id = ?', [i + 1, ids[i]]); });
      await audit(req, 'lesson.reorder', 'course', cid, { module: mid });
    } else res.flash('error', 'The lessons changed meanwhile. Try again.');
    return res.go(`/admin/courses/${cid}`);
  },

  // ------------------------------------------------------------------ lessons
  lessonNew: async (req, res) => {
    const cid = intval(req.params.id);
    const mid = req.int('module_id');
    if (!(await course(req, cid)) || !(await Db.val('SELECT id FROM course_modules WHERE id = ? AND course_id = ?', [mid, cid]))) return res.forbidden();
    const title = substr(req.str('title'), 255);
    if (title === '') { res.flash('error', 'Lesson title is required.'); return res.go(`/admin/courses/${cid}`); }
    const id = await Db.transaction(async () => {
      await Db.one('SELECT id FROM course_modules WHERE id = ? FOR UPDATE', [mid]);
      return Db.insert('lessons', { course_id: cid, module_id: mid, title, sort_order: 1 + Number(await Db.val('SELECT COALESCE(MAX(sort_order),0) FROM lessons WHERE module_id = ?', [mid])) });
    });
    await audit(req, 'lesson.create', 'lesson', id, title);
    return res.go(`/admin/lessons/${id}`);
  },

  lessonForm: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (!l) return res.forbidden();
    return res.admin('admin/lesson_form', { title: 'Lesson · ' + l.title, l, cloud: Cloud.enabled(), course: await Db.one('SELECT id, title FROM courses WHERE id = ?', [l.course_id]),
      modules: await Db.all('SELECT id, title FROM course_modules WHERE course_id = ? ORDER BY sort_order', [l.course_id]),
      resources: await Db.all('SELECT id, kind, language, title, size_bytes FROM lesson_resources WHERE lesson_id = ? ORDER BY id', [l.id]),
      maxMb: Math.min(await Settings.int('upload.max_video_mb', 500), Env.int('UPLOAD_MAX_MB', 600)), phpLimit: Env.int('UPLOAD_MAX_MB', 600) + 'M' });
  },

  lessonSave: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (!l) return res.forbidden();
    const title = substr(req.str('title'), 255);
    let status = req.str('status') === 'published' ? 'published' : 'draft';
    if (title === '') { res.flash('error', 'Title is required.'); return res.go('/admin/lessons/' + l.id); }
    const link = req.str('video_url');
    if (link && !embedUrl(link)) { res.flash('error', 'Only YouTube and Vimeo video links are supported.'); return res.go('/admin/lessons/' + l.id); }
    const text = [...String((req.body || {}).body || '')].slice(0, 100000).join('').trim();
    if (status === 'published' && !l.media_asset_id && !link && !text && !(await Db.val("SELECT 1 FROM lesson_resources WHERE lesson_id = ? AND kind = 'document' LIMIT 1", [l.id]))) {
      res.flash('error', 'Add a video, a video link, lesson text or a document before publishing this lesson.'); status = 'draft';
    }
    const data = { title, description: req.str('description') || null, status, video_url: link || null, body: text || null };
    if (await Db.val('SELECT id FROM course_modules WHERE id = ? AND course_id = ?', [req.int('module_id'), l.course_id])) data.module_id = req.int('module_id');
    if (req.int('duration_minutes') > 0 && Number(l.duration_seconds) === 0) data.duration_seconds = req.int('duration_minutes') * 60;
    await Db.update('lessons', data, 'id = ?', [l.id]);
    await audit(req, 'lesson.update', 'lesson', l.id, title);
    res.flash('success', 'Lesson saved.');
    return res.go('/admin/lessons/' + l.id);
  },

  lessonVideo: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (!l || !can(req, 'media.upload')) return res.forbidden();
    const r = await Media.storeVideo(req.file, orgId(req), uid(req));
    if (!r.ok) { res.flash('error', r.error); return res.go('/admin/lessons/' + l.id); }
    await Db.update('lessons', { media_asset_id: r.id, duration_seconds: r.duration }, 'id = ?', [l.id]);
    await audit(req, 'lesson.video', 'lesson', l.id, { media: r.id });
    res.flash('success', 'Video uploaded and queued for secure processing. It is playable immediately; HLS encryption finishes in the background.');
    return res.go('/admin/lessons/' + l.id);
  },

  lessonResource: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (!l || !can(req, 'media.upload')) return res.forbidden();
    const kind = req.str('kind') === 'caption' ? 'caption' : 'document';
    const allowed = {};
    for (const [ext, mime] of Object.entries(kind === 'caption' ? Media.DOC_MIMES : { ...Media.DOC_MIMES, ...Media.IMAGE_MIMES })) { if ((ext === 'vtt' || ext === 'srt') === (kind === 'caption')) allowed[ext] = mime; }
    const r = await Media.storeFile(req.file, allowed, 'resources', await Settings.int('upload.max_resource_mb', 25));
    if (!r.ok) { res.flash('error', r.error); return res.go('/admin/lessons/' + l.id); }
    await Db.insert('lesson_resources', { lesson_id: l.id, kind, language: kind === 'caption' ? (substr(req.str('language'), 10) || 'en') : null,
      title: substr(req.str('title'), 255) || path.parse(String(req.file.originalname)).name, storage_path: r.path, mime_type: r.mime, size_bytes: r.size });
    await audit(req, 'lesson.resource', 'lesson', l.id, kind);
    res.flash('success', kind.charAt(0).toUpperCase() + kind.slice(1) + ' added.');
    return res.go('/admin/lessons/' + l.id);
  },

  resourceDelete: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (l) { await Db.exec('DELETE FROM lesson_resources WHERE id = ? AND lesson_id = ?', [intval(req.params.rid), l.id]); res.flash('success', 'Removed.'); }
    return res.go('/admin/lessons/' + intval(req.params.id));
  },

  lessonDelete: async (req, res) => {
    const l = await lessonRow(req, intval(req.params.id));
    if (!l) return res.forbidden();
    await Db.exec('DELETE FROM lessons WHERE id = ?', [l.id]);
    await audit(req, 'lesson.delete', 'lesson', l.id, l.title);
    res.flash('success', 'Lesson deleted.');
    return res.go('/admin/courses/' + l.course_id);
  },

  // ------------------------------------------------------------------ access / assignments
  access: async (req, res) => {
    const id = intval(req.params.id);
    const c = await course(req, id, false);
    if (!c) return res.notFound();
    const rows = await Db.all(`SELECT a.*, CASE a.target_type
          WHEN 'user' THEN (SELECT CONCAT(name,' (',employee_id,')') FROM users WHERE id = a.target_id)
          WHEN 'department' THEN (SELECT name FROM departments WHERE id = a.target_id)
          WHEN 'designation' THEN (SELECT name FROM designations WHERE id = a.target_id)
          WHEN 'role' THEN (SELECT name FROM roles WHERE id = a.target_id)
          WHEN 'group' THEN (SELECT name FROM user_groups WHERE id = a.target_id) ELSE 'Everyone' END AS target_name,
          (SELECT name FROM users WHERE id = a.assigned_by) AS by_name
          FROM course_assignments a WHERE a.course_id = ? ORDER BY a.revoked_at IS NOT NULL, a.id DESC`, [id]);
    return res.admin('admin/course_access', { title: 'Access · ' + c.title, c, rows,
      depts: await Db.all('SELECT id, name FROM departments ORDER BY name'), desigs: await Db.all('SELECT id, name FROM designations ORDER BY name'),
      roles: await Db.all('SELECT id, name FROM roles ORDER BY name'), groups: await Db.all('SELECT id, name FROM user_groups ORDER BY name'),
      rules: await Db.all('SELECT r.*, d.name AS dept, g.name AS desig, ro.name AS role FROM assignment_rules r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN designations g ON g.id = r.designation_id LEFT JOIN roles ro ON ro.id = r.role_id WHERE r.course_id = ?', [id]) });
  },

  assign: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid, false))) return res.notFound();
    const type = req.str('target_type');
    const effect = req.str('effect') === 'deny' ? 'deny' : 'allow';
    const [dates, bad] = Validator.check(req.body || {}, { starts_at: 'date', due_at: 'date', expires_at: 'date' });
    if (dates.starts_at && [dates.due_at, dates.expires_at].some((v) => v && v < dates.starts_at)) bad.order = 'Due and expiry dates cannot be before the start date.';
    if (Object.keys(bad).length) { res.flash('error', Object.values(bad).join(' ')); return res.go(`/admin/courses/${cid}/access`); }
    const targets = [];
    if (type === 'user') {
      for (const emp of req.str('employee_ids').split(/[\s,;]+/).filter(Boolean)) {
        const u = await Db.val('SELECT id FROM users WHERE organization_id = ? AND (employee_id = ? OR email = ?)', [orgId(req), emp, emp]);
        if (u) targets.push(Number(u)); else res.flash('error', `Unknown employee: ${emp}`);
      }
    } else if (['department', 'designation', 'role', 'group'].includes(type)) targets.push(req.int('target_id'));
    else if (type === 'all') targets.push(null);
    if (!targets.length) { res.flash('error', 'Choose who to assign.'); return res.go(`/admin/courses/${cid}/access`); }
    for (const t of targets) {
      if (!(await inOwnDept(req, type, t))) { res.flash('error', OWN_DEPT); return res.go(`/admin/courses/${cid}/access`); }
    }
    for (const t of targets) {
      await Assignments.create(orgId(req), cid, type, t, effect, req.str('mandatory') === '1', req.str('starts_at') || null, req.str('due_at') || null, req.str('expires_at') || null, uid(req), substr(req.str('note'), 255));
    }
    res.flash('success', `${targets.length} assignment(s) created.`);
    return res.go(`/admin/courses/${cid}/access`);
  },

  revoke: async (req, res) => {
    const aid = intval(req.params.aid);
    const a = await Db.one('SELECT course_id, target_type, target_id FROM course_assignments WHERE id = ?', [aid]);
    if (a && !(await inOwnDept(req, a.target_type, a.target_id))) res.flash('error', OWN_DEPT);
    else if (a) { await Assignments.revoke(aid, uid(req)); res.flash('success', 'Access revoked.'); }
    return res.go('/admin/courses/' + Number(a ? a.course_id : 0) + '/access');
  },

  ruleSave: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid, false))) return res.notFound();
    const dept = req.int('department_id') || null; const des = req.int('designation_id') || null; const role = req.int('role_id') || null;
    if (!dept && !des && !role) { res.flash('error', 'Pick at least one condition (department, designation or role).'); return res.go(`/admin/courses/${cid}/access`); }
    const own = Permissions.scopedDept(req.perms, req.user);
    if (own && dept !== own) { res.flash('error', OWN_DEPT); return res.go(`/admin/courses/${cid}/access`); }
    const days = req.str('due_days');
    if (days !== '' && !(/^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 3650)) { res.flash('error', 'Due days must be between 1 and 3650.'); return res.go(`/admin/courses/${cid}/access`); }
    await Db.insert('assignment_rules', { organization_id: orgId(req), course_id: cid, department_id: dept, designation_id: des, role_id: role, is_mandatory: req.str('mandatory') === '1' ? 1 : 0, due_days: req.int('due_days') || null });
    // Apply to everyone who already matches.
    let n = 0;
    for (const u of await Db.all("SELECT id FROM users WHERE status = 'active'")) n += Number(await Assignments.applyRulesToUser(Number(u.id))) || 0;
    await audit(req, 'rule.create', 'course', cid, { applied: n });
    res.flash('success', `Rule saved; ${n} existing user(s) assigned.`);
    return res.go(`/admin/courses/${cid}/access`);
  },

  ruleDelete: async (req, res) => {
    const own = Permissions.scopedDept(req.perms, req.user);
    await Db.exec('DELETE FROM assignment_rules WHERE id = ? AND course_id = ?' + (own ? ' AND department_id = ' + Number(own) : ''), [intval(req.params.rid), intval(req.params.id)]);
    return res.go('/admin/courses/' + intval(req.params.id) + '/access');
  },

  // ------------------------------------------------------------------ assessments & question bank
  assessments: async (req, res) => {
    const id = intval(req.params.id);
    const c = await course(req, id);
    if (!c || !can(req, 'assessments.manage')) return res.forbidden();
    const assess = await Db.all('SELECT a.*, (SELECT COUNT(*) FROM assessment_questions aq WHERE aq.assessment_id = a.id) AS qcount FROM assessments a WHERE a.course_id = ? ORDER BY a.id', [id]);
    const qs = await Db.all(`SELECT q.*, (SELECT GROUP_CONCAT(CONCAT(IF(o.is_correct,'✔ ',''),o.text) SEPARATOR ' | ') FROM question_options o WHERE o.question_id = q.id) AS opts FROM questions q WHERE q.course_id = ? ORDER BY q.id DESC`, [id]);
    const linked = {};
    for (const r of await Db.all('SELECT aq.assessment_id, aq.question_id FROM assessment_questions aq JOIN assessments a ON a.id = aq.assessment_id WHERE a.course_id = ?', [id])) (linked[r.assessment_id] ||= []).push(Number(r.question_id));
    return res.admin('admin/assessments', { title: 'Assessments · ' + c.title, c, assess, qs, linked });
  },

  assessmentSave: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid)) || !can(req, 'assessments.manage')) return res.forbidden();
    const [d, err] = Validator.check(req.body || {}, { title: 'required|max:255', pass_pct: 'required|num|min:1|max:100', max_attempts: 'int|min:0|max:1000', time_limit_minutes: 'int|min:1|max:1440', question_count: 'int|min:1|max:1000', retake_wait_minutes: 'int|min:0|max:525600' });
    if (Object.keys(err).length) { for (const e of Object.values(err)) res.flash('error', e); return res.go(`/admin/courses/${cid}/assessments`); }
    const id = await Db.insert('assessments', { course_id: cid, title: d.title, instructions: req.str('instructions') || null, pass_pct: floatval(d.pass_pct), max_attempts: d.max_attempts || 0,
      time_limit_minutes: d.time_limit_minutes || null, question_count: d.question_count || null, retake_wait_minutes: d.retake_wait_minutes || 0, shuffle: req.str('shuffle') === '1' ? 1 : 0,
      required_for_completion: req.str('required') === '1' ? 1 : 0, status: 'draft' });
    await audit(req, 'assessment.create', 'assessment', id, d.title);
    res.flash('success', 'Assessment created (draft). Link questions, then publish.');
    return res.go(`/admin/courses/${cid}/assessments`);
  },

  assessmentUpdate: async (req, res) => {
    const cid = intval(req.params.id);
    const aid = intval(req.params.aid);
    if (!(await course(req, cid)) || !can(req, 'assessments.manage') || !(await Db.val('SELECT id FROM assessments WHERE id = ? AND course_id = ?', [aid, cid]))) return res.forbidden();
    const act = req.str('action');
    if (act === 'delete') await Db.exec('DELETE FROM assessments WHERE id = ?', [aid]);
    else if (act === 'publish') {
      if (!Number(await Db.val('SELECT COUNT(*) FROM assessment_questions WHERE assessment_id = ?', [aid]))) { res.flash('error', 'Link at least one question first.'); return res.go(`/admin/courses/${cid}/assessments`); }
      await Db.exec("UPDATE assessments SET status = 'published' WHERE id = ?", [aid]);
    } else if (act === 'unpublish') await Db.exec("UPDATE assessments SET status = 'draft' WHERE id = ?", [aid]);
    else if (act === 'link') {
      const wanted = toArr((req.body || {}).questions).map((v) => intval(v)).filter(Boolean);
      if (!wanted.length && await Db.val("SELECT id FROM assessments WHERE id = ? AND status = 'published'", [aid])) {
        res.flash('error', 'A published assessment needs at least one question. Unpublish it first.'); return res.go(`/admin/courses/${cid}/assessments`);
      }
      await Db.transaction(async () => {
        await Db.exec('DELETE FROM assessment_questions WHERE assessment_id = ?', [aid]);
        for (const qid of wanted) await Db.q('INSERT IGNORE INTO assessment_questions (assessment_id, question_id) SELECT ?, id FROM questions WHERE id = ? AND course_id = ?', [aid, qid, cid]);
      });
    }
    await audit(req, 'assessment.' + act, 'assessment', aid);
    res.flash('success', 'Updated.');
    return res.go(`/admin/courses/${cid}/assessments`);
  },

  questionSave: async (req, res) => {
    const cid = intval(req.params.id);
    if (!(await course(req, cid)) || !can(req, 'assessments.manage')) return res.forbidden();
    const body = req.body || {};
    const type = ['single', 'multiple', 'truefalse'].includes(req.str('type')) ? req.str('type') : 'single';
    const text = substr(req.str('text'), 2000);
    // blank rows are dropped, so pair every option with its tick BEFORE filtering
    const ticked = new Set(toArr(body.correct).map((v) => intval(v)));
    const rows = (type === 'truefalse' ? ['True', 'False'] : toArr(body.opt))
      .map((o, i) => ({ text: substr(String(o ?? '').trim(), 500), ok: ticked.has(i) })).filter((o) => o.text !== '');
    const opts = rows.map((o) => o.text);
    const valid = rows.map((o, i) => (o.ok ? i : -1)).filter((i) => i >= 0);
    const points = floatval(body.points === undefined ? 1 : body.points);
    if (points > 100) { res.flash('error', 'Marks for one question cannot exceed 100.'); return res.go(`/admin/courses/${cid}/assessments`); }
    if (text === '' || opts.length < 2 || !valid.length || (type !== 'multiple' && valid.length !== 1)) {
      res.flash('error', 'A question needs text, at least two options and the correct answer(s) (exactly one unless multiple-select).');
      return res.go(`/admin/courses/${cid}/assessments`);
    }
    await Db.transaction(async () => {
      const qid = await Db.insert('questions', { course_id: cid, type, text, explanation: req.str('explanation') || null, points: Math.max(0.5, points) });
      for (const [i, o] of opts.entries()) await Db.insert('question_options', { question_id: qid, text: o, is_correct: valid.includes(i) ? 1 : 0, sort_order: i });
    });
    await audit(req, 'question.create', 'course', cid);
    res.flash('success', 'Question added to the bank.');
    return res.go(`/admin/courses/${cid}/assessments`);
  },

  questionDelete: async (req, res) => {
    const cid = intval(req.params.id);
    if ((await course(req, cid)) && can(req, 'assessments.manage')) {
      await Db.exec('DELETE FROM questions WHERE id = ? AND course_id = ?', [intval(req.params.qid), cid]);
      await Db.exec("UPDATE assessments SET status = 'draft' WHERE course_id = ? AND status = 'published' AND NOT EXISTS (SELECT 1 FROM assessment_questions aq WHERE aq.assessment_id = assessments.id)", [cid]);
    }
    return res.go(`/admin/courses/${cid}/assessments`);
  },
};

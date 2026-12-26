'use strict';
const fs = require('fs');
const path = require('path');
const Db = require('../core/db');
const Env = require('../core/env');
const { todayStr } = require('../core/util');
const Brand = require('../brand');
const AccessPolicy = require('../services/accesspolicy');
const Learning = require('../services/learning');
const Requests = require('../services/requests');
const { embedUrl } = require('../core/embed');
const Assessments = require('../services/assessments');
const Certificates = require('../services/certificates');
const Media = require('../services/media');
const Notifier = require('../services/notifier');
const Progress = require('../services/progress');
const url = (p = '') => Env.basePath() + '/' + String(p).replace(/^\/+/, '');

const uid = (req) => Number(req.user.id);
const orgId = (req) => Number(req.user.organization_id || 1);
const utcTs = (s) => { const t = Date.parse(String(s).replace(' ', 'T') + 'Z'); return Number.isFinite(t) ? Math.floor(t / 1000) : 0; };

/** Published courses the user is entitled to, enriched with progress. */
async function myCourses(req) {
  const ent = await AccessPolicy.entitledCourses(req.user);
  const ids = Object.keys(ent).map(Number);
  if (!ids.length) return [];
  const rows = await Db.all(`SELECT c.id, c.code, c.title, c.description, c.thumbnail_path, c.difficulty, c.duration_minutes, c.published_at, c.category_id,
                                    cat.name AS category, e.status AS enr_status, e.progress_pct, e.completed_at
                             FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id
                             LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
                             WHERE c.id IN (${Db.in(ids)})`, [uid(req), ...ids]);
  for (const r of rows) {
    const a = ent[Number(r.id)];
    r.mandatory = a.mandatory; r.due_at = a.due_at; r.locked = !a.allowed; r.reason = a.reason;
    r.progress_pct = Number(r.progress_pct || 0);
    r.enr_status = r.enr_status || 'not_started';
  }
  return rows;
}

/** Content type from magic bytes (PHP finfo). */
function sniffImage(file) {
  const b = Buffer.alloc(12);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, b, 0, 12, 0); } finally { fs.closeSync(fd); }
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

async function assessmentFor(req, id) {
  const a = await Db.one("SELECT a.*, c.title AS course_title FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = ? AND a.status = 'published'", [id]);
  if (!a) return null;
  return (await AccessPolicy.checkCourse(req.user, Number(a.course_id), null, null, false)).allowed ? a : null;
}
const attemptFor = (req, id) => Db.one('SELECT * FROM assessment_attempts WHERE id = ? AND user_id = ?', [id, uid(req)]);

module.exports = {
  dashboard: async (req, res) => {
    const courses = await myCourses(req);
    const today = todayStr();
    const mandatory = courses.filter((c) => c.mandatory && c.enr_status !== 'completed');
    const deadlines = courses.filter((c) => c.due_at && c.enr_status !== 'completed').sort((a, b) => (a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : 0));
    const recent = [...courses].sort((a, b) => { const x = String(a.published_at || ''); const y = String(b.published_at || ''); return y < x ? -1 : y > x ? 1 : 0; });
    const recommended = courses.filter((c) => !c.mandatory && c.enr_status === 'not_started' && !c.locked);
    const secs = Number(await Db.val('SELECT COALESCE(SUM(watched_seconds),0) FROM lesson_progress WHERE user_id = ?', [uid(req)]));
    const stats = {
      assigned: courses.length,
      completed: courses.filter((c) => c.enr_status === 'completed').length,
      in_progress: courses.filter((c) => c.enr_status === 'in_progress').length,
      hours: Math.round((secs / 3600) * 10) / 10,
      certificates: Number(await Db.val('SELECT COUNT(*) FROM certificates WHERE user_id = ? AND revoked_at IS NULL', [uid(req)])),
    };
    const record = Learning.summary(await Learning.history(req.user));
    const requests = await Db.all("SELECT id, title, status FROM course_requests WHERE user_id = ? AND status NOT IN ('completed','cancelled','hod_rejected','hr_rejected') ORDER BY updated_at DESC LIMIT 5", [uid(req)]);
    const training = await Db.all(`SELECT t.id, t.title, MIN(s.session_date) AS next_date FROM training_participants p JOIN trainings t ON t.id = p.training_id AND t.cancelled_at IS NULL
      JOIN training_sessions s ON s.training_id = t.id AND s.session_date >= ? WHERE p.user_id = ? GROUP BY t.id ORDER BY next_date LIMIT 5`, [today, uid(req)]);
    return res.view('learner/dashboard', {
      record, requests, training, REQUEST_STATUS: Requests.STATUS,
      courses, mandatory, deadlines: deadlines.slice(0, 5), today, recent: recent.slice(0, 6), recommended: recommended.slice(0, 4),
      continue_items: await Progress.continueWatching(uid(req)), stats,
      history: await Db.all(`SELECT c.id, c.title, e.completed_at FROM enrollments e JOIN courses c ON c.id = e.course_id
                             WHERE e.user_id = ? AND e.status = 'completed' ORDER BY e.completed_at DESC LIMIT 5`, [uid(req)]),
    });
  },

  catalog: async (req, res) => {
    const courses = await myCourses(req);
    const q = req.str('q').toLowerCase();
    const status = req.str('status');
    const cat = req.int('category');
    const filtered = courses.filter((c) => (q === '' || `${c.title} ${c.description || ''} ${c.code}`.toLowerCase().includes(q))
      && (status === '' || (status === 'mandatory' ? c.mandatory : c.enr_status === status))
      && (!cat || Number(c.category_id) === cat));
    filtered.sort((a, b) => { const x = String(a.title).toLowerCase(); const y = String(b.title).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    const cats = await Db.all('SELECT id, name FROM course_categories WHERE organization_id = ? ORDER BY name', [orgId(req)]);
    return res.view('learner/catalog', { courses: filtered, cats, q: req.str('q'), status, cat });
  },

  course: async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const access = await AccessPolicy.checkCourse(req.user, id, req.ip);
    if (!access.entitled && !access.allowed) return res.forbidden('This course is not assigned to you.');
    const course = await Db.one(`SELECT c.*, cat.name AS category, t.name AS trainer FROM courses c
                                 LEFT JOIN course_categories cat ON cat.id = c.category_id LEFT JOIN users t ON t.id = c.trainer_id WHERE c.id = ?`, [id]);
    if (!course) return res.notFound();
    const staff = access.reason === 'staff_preview';
    const modules = await Db.all('SELECT * FROM course_modules WHERE course_id = ? ORDER BY sort_order, id', [id]);
    const lessons = await Db.all(`SELECT l.*, COALESCE(lp.completed,0) AS done, COALESCE(lp.position_seconds,0) AS pos
                                  FROM lessons l LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ?
                                  WHERE l.course_id = ? ${staff ? '' : "AND l.status = 'published'"} ORDER BY l.sort_order, l.id`, [uid(req), id]);
    const byModule = {};
    for (const l of lessons) (byModule[l.module_id] ||= []).push(l);
    const prereq = await Db.all('SELECT c.id, c.title FROM course_prerequisites p JOIN courses c ON c.id = p.prerequisite_course_id WHERE p.course_id = ?', [id]);
    const enr = await Db.one('SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?', [uid(req), id]);
    const assessments = await Db.all(`SELECT a.*, (SELECT COUNT(*) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ?) AS used,
                                      (SELECT MAX(t.score_pct) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ? AND t.status = 'submitted') AS best,
                                      (SELECT MAX(t.passed) FROM assessment_attempts t WHERE t.assessment_id = a.id AND t.user_id = ?) AS passed
                                      FROM assessments a WHERE a.course_id = ? AND a.status = 'published'`, [uid(req), uid(req), uid(req), id]);
    const cert = await Db.one('SELECT * FROM certificates WHERE user_id = ? AND course_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1', [uid(req), id]);
    const feedback = await Db.one('SELECT * FROM course_feedback WHERE user_id = ? AND course_id = ?', [uid(req), id]);
    const resume = (await Progress.continueWatching(uid(req), 20)).find((r) => Number(r.course_id) === id) || null;
    return res.view('learner/course', { course, modules, byModule, prereq, enr, access, assessments, cert, feedback, resume, staff });
  },

  lesson: async (req, res) => {
    const lessonId = parseInt(req.params.id, 10) || 0;
    const lesson = await Db.one('SELECT l.*, c.title AS course_title FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?', [lessonId]);
    if (!lesson) return res.notFound();
    const access = await AccessPolicy.checkCourse(req.user, Number(lesson.course_id), req.ip, lessonId);
    if (!access.allowed) {
      if (access.entitled) {
        res.flash('error', 'Complete the prerequisite course(s) first.');
        return res.go('/course/' + lesson.course_id);
      }
      return res.forbidden('You do not have access to this lesson.');
    }
    const staff = access.reason === 'staff_preview';
    if (lesson.status !== 'published' && !staff) return res.notFound();
    const playlist = await Db.all(`SELECT l.id, l.title, l.duration_seconds, l.module_id, COALESCE(lp.completed,0) AS done, m.title AS module_title
                                   FROM lessons l JOIN course_modules m ON m.id = l.module_id
                                   LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ?
                                   WHERE l.course_id = ? ${staff ? '' : "AND l.status = 'published'"} ORDER BY m.sort_order, m.id, l.sort_order, l.id`, [uid(req), lesson.course_id]);
    const idx = playlist.findIndex((p) => Number(p.id) === lessonId);
    const next = idx >= 0 && playlist[idx + 1] ? playlist[idx + 1] : null;
    const prev = idx > 0 ? playlist[idx - 1] : null;
    const resources = await Db.all("SELECT id, title, mime_type, size_bytes FROM lesson_resources WHERE lesson_id = ? AND kind = 'document'", [lessonId]);
    const manual = !lesson.media_asset_id;
    if (manual && lesson.status === 'published') await Progress.opened(uid(req), lesson);
    const done = !!Number(await Db.val('SELECT completed FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [uid(req), lessonId]));
    return res.view('learner/lesson', { lesson, playlist, next, prev, resources, manual, done, embed: embedUrl(lesson.video_url), minimum: Progress.minimumOpen(lesson) });
  },

  lessonComplete: async (req, res) => {
    const lessonId = parseInt(req.params.id, 10) || 0;
    const lesson = await Db.one("SELECT * FROM lessons WHERE id = ? AND status = 'published' AND media_asset_id IS NULL", [lessonId]);
    if (!lesson) return res.notFound();
    if (!(await AccessPolicy.checkCourse(req.user, Number(lesson.course_id), req.ip, lessonId)).allowed) return res.forbidden('You do not have access to this lesson.');
    const r = await Progress.markComplete(uid(req), lesson);
    res.flash(r.ok ? 'success' : 'error', r.ok ? 'Lesson marked as completed.' : `Spend a little longer on this lesson first (about ${r.wait} more seconds).`);
    return res.go('/lesson/' + lessonId);
  },

  certificates: async (req, res) => {
    // library certificates come from the certificates table; verified external and HR training ones from the learning record
    const other = (await Learning.history(req.user)).filter((i) => i.certificate && i.source !== 'GENERAL_LIBRARY');
    const certs = await Db.all('SELECT ct.*, c.title FROM certificates ct JOIN courses c ON c.id = ct.course_id WHERE ct.user_id = ? ORDER BY ct.issued_at DESC', [uid(req)]);
    for (const c of certs) c.cert_status = Certificates.status(c);
    return res.view('learner/certificates', { certs, other, SOURCES: Learning.SOURCES });
  },

  certificatePdf: async (req, res) => {
    const c = await Db.one('SELECT * FROM certificates WHERE certificate_uid = ? AND user_id = ?', [req.params.uid, uid(req)]);
    if (!c || Certificates.status(c) === 'revoked') return res.notFound();
    let origin = String(Env.get('APP_URL', '')).replace(/\/+$/, '');
    if (!origin) origin = (req.isHttps ? 'https://' : 'http://') + (req.headers.host || '');
    const verify = origin + url('/verify/' + c.certificate_uid);
    const buf = Certificates.pdf(c, verify);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="certificate-${c.certificate_uid}.pdf"`, 'Cache-Control': 'private, no-store' });
    return res.status(200).send(buf);
  },

  verify: async (req, res) => {
    const c = await Db.one('SELECT ct.*, c.title FROM certificates ct JOIN courses c ON c.id = ct.course_id WHERE ct.certificate_uid = ?', [String(req.params.uid).toUpperCase()]);
    return res.view('public/verify', { cert: c || null, status: c ? Certificates.status(c) : null }, 'layouts/auth', c ? 200 : 404);
  },

  feedback: async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const r = Math.max(1, Math.min(5, req.int('rating', 5)));
    const a = await AccessPolicy.checkCourse(req.user, id, req.ip, null, false);
    if (!a.entitled) return res.forbidden();
    const comment = [...req.str('comment')].slice(0, 1000).join('') || null;
    await Db.q(`INSERT INTO course_feedback (course_id, user_id, rating, comment) VALUES (?,?,?,?)
                ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment)`, [id, uid(req), r, comment]);
    res.flash('success', 'Thanks for your feedback.');
    return res.go(`/course/${id}`);
  },

  // ---- notifications ----
  notifications: async (req, res) => res.view('learner/notifications', { items: await Notifier.recent(uid(req), 100) }),

  notificationsRead: async (req, res) => {
    await Notifier.markRead(uid(req), req.int('id') || null);
    const next = req.str('next');
    return res.go(next && next && /^\/(?![\/\\])[^\\\s]*$/.test(next) ? next : '/notifications');
  },

  // ---- assessments ----
  assessmentIntro: async (req, res) => {
    const a = await assessmentFor(req, parseInt(req.params.id, 10) || 0);
    if (!a) return res.forbidden();
    const attempts = await Db.all('SELECT * FROM assessment_attempts WHERE assessment_id = ? AND user_id = ? ORDER BY attempt_no DESC', [a.id, uid(req)]);
    return res.view('learner/assessment_intro', { a, attempts });
  },

  assessmentStart: async (req, res) => {
    const a = await assessmentFor(req, parseInt(req.params.id, 10) || 0);
    if (!a) return res.forbidden();
    const r = await Assessments.start(uid(req), a);
    if (!r.ok) {
      res.flash('error', r.error);
      return res.go('/assessment/' + a.id);
    }
    return res.go('/attempt/' + r.attempt.id);
  },

  attempt: async (req, res) => {
    const t = await attemptFor(req, parseInt(req.params.id, 10) || 0);
    if (!t) return res.notFound();
    const a = await assessmentFor(req, Number(t.assessment_id));
    if (!a) return res.forbidden();
    if (t.status !== 'in_progress') return res.go('/attempt/' + t.id + '/result');
    return res.view('learner/attempt', { t, a, questions: await Assessments.questionsFor(t), seconds_left: t.deadline_at ? Math.max(0, utcTs(t.deadline_at) - Math.floor(Date.now() / 1000)) : 0 });
  },

  attemptSubmit: async (req, res) => {
    const t = await attemptFor(req, parseInt(req.params.id, 10) || 0);
    const a = t ? await assessmentFor(req, Number(t.assessment_id)) : null;
    if (!t || !a) return res.forbidden();
    // Re-parse the raw body: qs would turn q[5][]=x into a compacted array and lose the question id.
    const answers = {};
    for (const [k, v] of new URLSearchParams(req.rawBody || '')) {
      const m = /^q\[(\d+)\](?:\[\d*\])?$/.exec(k);
      if (!m) continue;
      const n = parseInt(v, 10);
      (answers[parseInt(m[1], 10)] ||= []).push(Number.isFinite(n) ? n : 0);
    }
    if (!req.rawBody && req.body && req.body.q && typeof req.body.q === 'object') { // JSON fallback
      for (const [qid, opts] of Object.entries(req.body.q)) answers[parseInt(qid, 10)] = [].concat(opts).map((x) => parseInt(x, 10) || 0);
    }
    const r = await Assessments.submit(t, a, answers);
    if (!r.ok) res.flash('error', r.error);
    return res.go('/attempt/' + t.id + '/result');
  },

  attemptResult: async (req, res) => {
    const t = await attemptFor(req, parseInt(req.params.id, 10) || 0);
    const a = t ? await Db.one('SELECT a.*, c.title AS course_title FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = ?', [t.assessment_id]) : null;
    if (!t || !a) return res.notFound();
    const answers = await Db.all('SELECT q.text, q.explanation, an.is_correct, an.selected_option_ids FROM assessment_answers an JOIN questions q ON q.id = an.question_id WHERE an.attempt_id = ?', [t.id]);
    return res.view('learner/attempt_result', { t, a, answers });
  },

  // ---- authorised file delivery ----
  resource: async (req, res) => {
    const r = await Db.one('SELECT r.*, l.course_id, l.status AS lesson_status FROM lesson_resources r JOIN lessons l ON l.id = r.lesson_id WHERE r.id = ?', [parseInt(req.params.id, 10) || 0]);
    const acc = r ? await AccessPolicy.checkCourse(req.user, Number(r.course_id), req.ip, null, false) : null;
    if (!r || !acc.allowed || (r.lesson_status !== 'published' && acc.reason !== 'staff_preview')) return res.forbidden();
    const file = await Media.fetchFile(r.storage_path);
    if (!file) return res.notFound();
    const name = String(r.title).replace(/[^A-Za-z0-9._ -]/g, '_') + '.' + path.extname(file).replace(/^\./, '');
    return res.sendRange(file, r.mime_type, { 'Content-Disposition': `attachment; filename="${name}"`, 'X-Content-Type-Options': 'nosniff' });
  },

  thumb: async (req, res) => {
    const kind = req.params.kind;
    const id = parseInt(req.params.id, 10) || 0;
    const row = kind === 'course'
      ? await Db.one('SELECT thumbnail_path AS p, id AS course_id FROM courses WHERE id = ?', [id])
      : await Db.one('SELECT thumbnail_path AS p, course_id FROM lessons WHERE id = ?', [id]);
    if (!row || !row.p || !(await AccessPolicy.checkCourse(req.user, Number(row.course_id), null, null, false)).entitled) return res.notFound();
    const file = await Media.fetchFile(row.p);
    if (!file) return res.notFound();
    return res.sendRange(file, sniffImage(file), { 'Cache-Control': 'private, max-age=3600' });
  },

  // ---- PWA ----
  manifest: async (req, res) => {
    const icons = Brand.get('APP_ICONS').map(([size, file]) => ({
      src: url(Brand.get('APP_ICON_DIR') + '/' + file), sizes: `${size}x${size}`, type: 'image/png', purpose: 'any',
    }));
    icons.push({ src: url(Brand.get('MASKABLE_ICON')), sizes: '512x512', type: 'image/png', purpose: 'maskable' });
    const m = {
      id: url('/'), name: Brand.get('APP_NAME'), short_name: Brand.get('APP_SHORT_NAME'),
      description: Brand.get('APP_FULL_NAME') + ' — ' + Brand.get('APP_TAGLINE'),
      start_url: url('/') + '?source=pwa', scope: url('/'), display: 'standalone',
      orientation: 'any', background_color: Brand.get('BACKGROUND_COLOR'), theme_color: Brand.get('THEME_COLOR'),
      lang: 'en', categories: ['education'], icons,
    };
    res.set('Cache-Control', 'public, max-age=3600');
    return res.status(200).type('application/manifest+json').send(JSON.stringify(m));
  },

  /** /favicon.ico and /apple-touch-icon.png resolve to the single supplied files (no duplicate copies). */
  favicon: async (req, res) => {
    const isApple = req.path.includes('apple-touch');
    const file = path.join(Env.ROOT, 'public', Brand.get(isApple ? 'APPLE_TOUCH_ICON' : 'FAVICON'));
    if (!fs.existsSync(file)) return res.notFound();
    return res.sendRange(file, isApple ? 'image/png' : 'image/vnd.microsoft.icon', { 'Cache-Control': 'public, max-age=86400' });
  },

  offline: async (req, res) => res.view('public/offline', {}, 'layouts/auth'),
};

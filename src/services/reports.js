'use strict';
const path = require('path');
const Db = require('../core/db');
const Env = require('../core/env');
const Brand = require('../brand');
const Assignments = require('./assignments');
const Csv = require('./csv');
const { SimplePdf } = require('./simplepdf');
const { todayStr } = require('../core/util');

const num = (v) => (v === null || v === undefined ? 0 : Number(v));

async function summary(departmentId = null) {
  const d = departmentId ? parseInt(departmentId, 10) : 0;
  const mine = d ? ` AND user_id IN (SELECT id FROM users WHERE department_id = ${d})` : '';
  return {
    users: num(await Db.val("SELECT COUNT(*) FROM users WHERE status = 'active'" + (d ? ` AND department_id = ${d}` : ''))),
    courses: num(await Db.val("SELECT COUNT(*) FROM courses WHERE status = 'published'")),
    completions: num(await Db.val("SELECT COUNT(*) FROM enrollments WHERE status = 'completed'" + mine)),
    hours: Math.round((num(await Db.val('SELECT COALESCE(SUM(watched_seconds),0) FROM lesson_progress WHERE 1=1' + mine)) / 3600) * 10) / 10,
    certificates: num(await Db.val('SELECT COUNT(*) FROM certificates WHERE revoked_at IS NULL' + mine)),
    pass_rate: num(await Db.val('SELECT ROUND(100 * AVG(passed), 1) FROM assessment_attempts WHERE status = ?' + mine, ['submitted'])),
  };
}

const employeeProgress = (departmentId = null) => Db.all(
  `SELECT u.employee_id, u.name, d.name AS department, g.name AS designation, COUNT(e.id) AS courses_started, SUM(e.status = 'completed') AS completed,
          ROUND(COALESCE(MAX(lp_s.sec),0)/3600, 2) AS hours
   FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN designations g ON g.id = u.designation_id
   LEFT JOIN enrollments e ON e.user_id = u.id
   LEFT JOIN (SELECT user_id, SUM(watched_seconds) sec FROM lesson_progress GROUP BY user_id) lp_s ON lp_s.user_id = u.id AND e.id IS NOT NULL
   ${departmentId ? 'WHERE u.department_id = ' + parseInt(departmentId, 10) : ''} GROUP BY u.id ORDER BY u.name`);

const departmentCompletion = (departmentId = null) => Db.all(
  `SELECT COALESCE(d.name,'(none)') AS department, COUNT(DISTINCT u.id) AS users, COUNT(e.id) AS enrollments, SUM(e.status = 'completed') AS completed,
          ROUND(100 * SUM(e.status = 'completed') / NULLIF(COUNT(e.id),0), 1) AS completion_pct
   FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN enrollments e ON e.user_id = u.id ${departmentId ? 'WHERE u.department_id = ' + parseInt(departmentId, 10) : ''} GROUP BY d.id ORDER BY department`);

const courseEnrollment = () => Db.all(
  `SELECT c.code, c.title, c.status, COUNT(e.id) AS enrolled, SUM(e.status='completed') AS completed, ROUND(AVG(e.progress_pct),1) AS avg_progress,
          ROUND((SELECT AVG(rating) FROM course_feedback f WHERE f.course_id = c.id),1) AS rating
   FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id GROUP BY c.id ORDER BY c.title`);

const lessonWatch = () => Db.all(
  `SELECT c.title AS course, l.title AS lesson, COUNT(DISTINCT lp.user_id) AS viewers, ROUND(COALESCE(SUM(lp.watched_seconds),0)/3600, 2) AS hours, SUM(lp.completed) AS completions
   FROM lessons l JOIN courses c ON c.id = l.course_id LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id GROUP BY l.id ORDER BY c.title, l.sort_order`);

/** Mandatory-pending + overdue: active allow assignments expanded to users and compared with enrollments. */
async function pendingMandatory(departmentId = null) {
  const out = new Map();
  const assignments = await Db.all(
    `SELECT a.course_id, a.target_type, a.target_id, a.due_at, c.title FROM course_assignments a JOIN courses c ON c.id = a.course_id
     WHERE a.is_mandatory = 1 AND a.effect = 'allow' AND a.revoked_at IS NULL AND c.status = 'published'
       AND (a.expires_at IS NULL OR a.expires_at >= ?) AND (a.starts_at IS NULL OR a.starts_at <= ?)`, [todayStr(), todayStr()]);
  const today = todayStr();
  const done = new Set((await Db.all("SELECT user_id, course_id FROM enrollments WHERE status = 'completed'")).map((r) => `${r.user_id}:${r.course_id}`));
  const users = new Map((await Db.all("SELECT id, employee_id, name, email FROM users WHERE status = 'active'" + (departmentId ? ` AND department_id = ${parseInt(departmentId, 10)}` : ''))).map((u) => [Number(u.id), u]));
  const blocked = new Set();
  for (const d of await Db.all("SELECT course_id, target_type, target_id FROM course_assignments WHERE effect = 'deny' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at >= ?) AND (starts_at IS NULL OR starts_at <= ?)", [todayStr(), todayStr()])) {
    for (const id of await Assignments.targetUserIds(d.target_type, d.target_id ? Number(d.target_id) : null)) blocked.add(`${id}:${d.course_id}`);
  }
  for (const a of assignments) {
    for (const uid of await Assignments.targetUserIds(a.target_type, a.target_id ? Number(a.target_id) : null)) {
      const key = `${uid}:${a.course_id}`;
      if (!users.has(uid) || done.has(key) || blocked.has(key)) continue;
      const overdue = a.due_at && a.due_at < today;
      const cur = out.get(key);
      if (!cur || (a.due_at && (!cur.due_at || a.due_at < cur.due_at))) {
        out.set(key, { employee_id: users.get(uid).employee_id, name: users.get(uid).name, course: a.title, due_at: a.due_at, status: overdue ? 'overdue' : 'pending' });
      }
    }
  }
  return [...out.values()];
}

const assessmentScores = () => Db.all(
  `SELECT c.title AS course, a.title AS assessment, COUNT(t.id) AS attempts, ROUND(AVG(t.score_pct),1) AS avg_score, ROUND(100 * AVG(t.passed),1) AS pass_pct
   FROM assessments a JOIN courses c ON c.id = a.course_id LEFT JOIN assessment_attempts t ON t.assessment_id = a.id AND t.status = 'submitted'
   GROUP BY a.id ORDER BY c.title`);

const trainerPerformance = () => Db.all(
  `SELECT COALESCE(t.name,'(unassigned)') AS trainer, COUNT(DISTINCT c.id) AS courses, COUNT(e.id) AS enrollments, SUM(e.status='completed') AS completed,
          ROUND((SELECT AVG(f.rating) FROM course_feedback f JOIN courses c2 ON c2.id = f.course_id WHERE c2.trainer_id <=> c.trainer_id),1) AS rating
   FROM courses c LEFT JOIN users t ON t.id = c.trainer_id LEFT JOIN enrollments e ON e.course_id = c.id GROUP BY c.trainer_id ORDER BY trainer`);

/** Branded PDF export (A4 landscape, ARS LMS logo header, paginated table). Returns a Buffer. */
function pdf(title, rows, generatedBy = '') {
  const deep = [0.0, 0.176, 0.404]; const red = [0.898, 0.106, 0.165]; const text = [0.09, 0.17, 0.27];
  const p = new SimplePdf(842, 595);
  const logo = path.join(Env.ROOT, 'public', Brand.get('LOGO_HORIZONTAL'));
  const header = () => {
    p.imageFitWidth(logo, 36, 595 - 30 - (190 * 475) / 2000, 190);
    p.text(title, 260, 595 - 52, 16, true, deep);
    p.text('Generated ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC' + (generatedBy ? ' by ' + generatedBy : ''), 260, 595 - 68, 8, false, text);
    p.rect(36, 595 - 92, 770, 2.5, red);
    return 595 - 110;
  };
  let y = header();
  if (!rows.length) { p.text('No data.', 36, y, 11); return p.output(); }
  const cols = Object.keys(rows[0]); const cw = 770 / cols.length; const max = Math.max(4, Math.floor(cw / 4.4));
  const drawRow = (cells, head) => {
    if (head) p.rect(36, y - 4, 770, 15, deep);
    cells.forEach((c, i) => {
      const s = String(c ?? '');
      p.text([...s].length > max ? [...s].slice(0, max - 1).join('') + '…' : s, 40 + i * cw, y, 8, head, head ? [1, 1, 1] : text);
    });
    y -= 16;
  };
  const head = cols.map((c) => c.replace(/_/g, ' ').toUpperCase());
  drawRow(head, true);
  rows.forEach((r, n) => {
    if (y < 50) { p.text('ARS LMS — page break', 36, 28, 7, false, text); p.newPage(); y = header(); drawRow(head, true); }
    if (n % 2 === 0) p.rect(36, y - 4, 770, 16, [0.957, 0.969, 0.984]);
    drawRow(Object.values(r), false);
  });
  p.text(`${Brand.get('APP_FULL_NAME')} · ${rows.length} rows`, 36, 28, 7, false, text);
  return p.output();
}

/** CSV with UTF-8 BOM (Excel). Cells starting with = + - @ are neutralised (CSV injection). */
function cell(v) {
  const s = String(v ?? '');
  return s !== '' && ['=', '+', '-', '@', '\t', '\r'].includes(s[0]) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
}
function csv(rows) {
  let out = '﻿';
  if (rows.length) out += Csv.stringify([Object.keys(rows[0]), ...rows.map((r) => Object.values(r).map(cell))]);
  return out;
}

module.exports = { summary, employeeProgress, departmentCompletion, courseEnrollment, lessonWatch, pendingMandatory, assessmentScores, trainerPerformance, pdf, csv, cell };

'use strict';
/** Company-wide figures and reports across the three channels. Every number is a query on real records. */
const Db = require('../core/db');
const { todayStr } = require('../core/util');

const n = async (sql, args) => Number(await Db.val(sql, args)) || 0;
const r1 = (x) => Math.round(x * 10) / 10;
const PRESENT = "a.status IN ('present','late')";
const HOURS = '(TIME_TO_SEC(s.end_time) - TIME_TO_SEC(s.start_time)) / 3600';

/** Completed learning per person and source. */
const COMPLETIONS = `SELECT e.user_id, 'GENERAL_LIBRARY' AS source, e.completed_at AS done FROM enrollments e WHERE e.status = 'completed'
  UNION ALL SELECT q.user_id, 'EMPLOYEE_COURSE_REQUEST', q.completed_at FROM course_requests q WHERE q.status = 'completed'
  UNION ALL SELECT p.user_id, 'HR_SCHEDULED_TRAINING', p.completed_at FROM training_participants p WHERE p.completion_status = 'completed'`;

async function overview(org) {
  const today = todayStr();
  const enrolled = await n('SELECT COUNT(*) FROM enrollments');
  const done = await n("SELECT COUNT(*) FROM enrollments WHERE status = 'completed'");
  const marked = await n("SELECT COUNT(*) FROM training_attendance WHERE status <> 'excused'");
  const attended = await n(`SELECT COUNT(*) FROM training_attendance a WHERE ${PRESENT}`);
  const sources = await Db.all(`SELECT x.source, COUNT(*) AS n FROM (${COMPLETIONS}) x GROUP BY x.source`);
  const months = await Db.all(`SELECT DATE_FORMAT(s.session_date, '%Y-%m') AS month, ROUND(SUM(${HOURS}),1) AS hours FROM training_attendance a
    JOIN training_sessions s ON s.id = a.session_id WHERE ${PRESENT} AND s.session_date >= DATE_SUB(?, INTERVAL 6 MONTH) GROUP BY month ORDER BY month`, [today]);
  const departments = await Db.all(`SELECT COALESCE(d.name,'(none)') AS department, COUNT(DISTINCT u.id) AS employees, COUNT(x.user_id) AS completed,
      SUM(x.source = 'GENERAL_LIBRARY') AS library, SUM(x.source = 'EMPLOYEE_COURSE_REQUEST') AS requests, SUM(x.source = 'HR_SCHEDULED_TRAINING') AS training
    FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN (${COMPLETIONS}) x ON x.user_id = u.id
    WHERE u.status = 'active' AND u.organization_id = ? GROUP BY d.id ORDER BY department`, [org]);
  return {
    employees: await n("SELECT COUNT(*) FROM users WHERE status = 'active' AND organization_id = ?", [org]),
    trained: await n(`SELECT COUNT(DISTINCT x.user_id) FROM (${COMPLETIONS}) x`),
    courses: await n("SELECT COUNT(*) FROM courses WHERE status = 'published'"),
    assignments: await n("SELECT COUNT(*) FROM course_assignments WHERE revoked_at IS NULL AND effect = 'allow'"),
    library_pct: enrolled ? Math.round((done / enrolled) * 100) : 0,
    hod_pending: await n("SELECT COUNT(*) FROM course_requests WHERE status = 'hod_pending'"),
    hr_pending: await n("SELECT COUNT(*) FROM course_requests WHERE status = 'hr_pending'"),
    verify_pending: await n("SELECT COUNT(*) FROM course_requests WHERE status = 'verify_pending'"),
    upcoming: await n('SELECT COUNT(*) FROM training_sessions s JOIN trainings t ON t.id = s.training_id WHERE t.cancelled_at IS NULL AND s.session_date BETWEEN ? AND DATE_ADD(?, INTERVAL 30 DAY)', [today, today]),
    attendance_pct: marked ? Math.round((attended / marked) * 100) : 0,
    programmes_done: await n("SELECT COUNT(DISTINCT training_id) FROM training_participants WHERE completion_status = 'completed'"),
    spend_requests: await n("SELECT COALESCE(SUM(COALESCE(approved_budget, fee)),0) FROM course_requests WHERE status IN ('approved','in_progress','verify_pending','verify_rejected','completed') AND currency = 'INR'"),
    spend_training: await n('SELECT COALESCE(SUM(cost),0) FROM trainings WHERE cancelled_at IS NULL'),
    sources: Object.fromEntries(sources.map((s) => [s.source, Number(s.n)])),
    months: months.map((m) => ({ month: m.month, hours: r1(Number(m.hours)) })),
    departments,
  };
}

/** Report rows; dept limits a Department Administrator to their own people. */
function report(name, dept = null) {
  const own = dept ? ' AND u.department_id = ' + parseInt(dept, 10) : '';
  if (name === 'learning') {
    return Db.all(`SELECT u.employee_id, u.name AS employee, d.name AS department, SUM(x.source = 'GENERAL_LIBRARY') AS library_completed,
        SUM(x.source = 'EMPLOYEE_COURSE_REQUEST') AS requests_completed, SUM(x.source = 'HR_SCHEDULED_TRAINING') AS training_completed, COUNT(x.user_id) AS total
      FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN (${COMPLETIONS}) x ON x.user_id = u.id
      WHERE u.status = 'active'${own} GROUP BY u.id ORDER BY u.name`);
  }
  if (name === 'requests') {
    return Db.all(`SELECT q.id AS request_id, u.employee_id, u.name AS employee, d.name AS department, q.title AS course, q.provider, q.status, q.start_date, q.fee, q.currency,
        q.approved_budget, q.completion_date FROM course_requests q JOIN users u ON u.id = q.user_id LEFT JOIN departments d ON d.id = q.department_id
      WHERE q.status <> 'draft'${own} ORDER BY q.id DESC`);
  }
  if (name === 'training') {
    return Db.all(`SELECT t.code AS training_id, t.title, u.employee_id, u.name AS employee, d.name AS department, p.completion_status, p.assessment_score, p.certificate_no, p.completed_at
      FROM training_participants p JOIN trainings t ON t.id = p.training_id JOIN users u ON u.id = p.user_id LEFT JOIN departments d ON d.id = u.department_id
      WHERE t.cancelled_at IS NULL${own} ORDER BY t.id DESC, u.name`);
  }
  return Db.all(`SELECT t.code AS training_id, t.title, s.session_date, s.start_time, u.employee_id, u.name AS employee, COALESCE(a.status,'not marked') AS attendance, a.remarks
    FROM training_participants p JOIN trainings t ON t.id = p.training_id JOIN training_sessions s ON s.training_id = t.id JOIN users u ON u.id = p.user_id
    LEFT JOIN training_attendance a ON a.session_id = s.id AND a.user_id = p.user_id WHERE t.cancelled_at IS NULL${own} ORDER BY s.session_date DESC, t.title, u.name`);
}

module.exports = { overview, report };

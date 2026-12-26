'use strict';
/** One learning record per person, read from the three channels' own tables so it can never drift from them. */
const Db = require('../core/db');
const AccessPolicy = require('./accesspolicy');
const Requests = require('./requests');
const Training = require('./training');
const { todayStr } = require('../core/util');

const SOURCES = { GENERAL_LIBRARY: 'Learning library', EMPLOYEE_COURSE_REQUEST: 'Course request', HR_SCHEDULED_TRAINING: 'HR training' };
const STATES = { completed: 'Completed', in_progress: 'In progress', pending: 'Pending', overdue: 'Overdue', closed: 'Closed' };
const round = (n) => Math.round(n * 10) / 10;

async function history(user) {
  const uid = Number(user.id); const today = todayStr(); const out = [];
  const entitled = await AccessPolicy.entitledCourses(user);
  const enrolled = await Db.all('SELECT course_id FROM enrollments WHERE user_id = ?', [uid]);
  const ids = [...new Set([...Object.keys(entitled).map(Number), ...enrolled.map((r) => Number(r.course_id))])];
  if (ids.length) {
    const rows = await Db.all(`SELECT c.id, c.title, c.duration_minutes, cat.name AS category, e.status, e.progress_pct, e.completed_at, e.last_accessed_at,
        (SELECT COALESCE(SUM(watched_seconds),0) FROM lesson_progress lp WHERE lp.user_id = ? AND lp.course_id = c.id) AS secs,
        (SELECT certificate_uid FROM certificates x WHERE x.user_id = ? AND x.course_id = c.id AND x.revoked_at IS NULL ORDER BY x.id DESC LIMIT 1) AS cert,
        (SELECT MAX(t.score_pct) FROM assessment_attempts t JOIN assessments a ON a.id = t.assessment_id WHERE t.user_id = ? AND a.course_id = c.id) AS score
      FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id LEFT JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?
      WHERE c.id IN (${Db.in(ids)})`, [uid, uid, uid, uid, ...ids]);
    for (const r of rows) {
      const a = entitled[r.id] || {};
      const done = r.status === 'completed';
      const state = done ? 'completed' : a.due_at && a.due_at < today ? 'overdue' : r.status === 'in_progress' ? 'in_progress' : 'pending';
      out.push({ source: 'GENERAL_LIBRARY', title: r.title, category: r.category, url: '/course/' + r.id, date: r.completed_at || r.last_accessed_at, due: a.due_at || null,
        hours: round(Number(r.secs) / 3600), state, status: done ? 'Completed' : `${STATES[state]} (${Math.round(Number(r.progress_pct || 0))}%)`,
        completed_at: done ? r.completed_at : null, certificate: r.cert ? '/certificate/' + r.cert + '.pdf' : null, score: r.score, mandatory: !!a.mandatory });
    }
  }
  const reqs = await Db.all(`SELECT q.*, c.name AS category,
      (SELECT f.id FROM course_request_files f WHERE f.request_id = q.id AND f.kind = 'certificate' ORDER BY f.id DESC LIMIT 1) AS cert
    FROM course_requests q LEFT JOIN course_categories c ON c.id = q.category_id WHERE q.user_id = ? AND q.status <> 'draft'`, [uid]);
  for (const r of reqs) {
    const state = r.status === 'completed' ? 'completed' : ['hod_rejected', 'hr_rejected', 'cancelled'].includes(r.status) ? 'closed'
      : ['approved', 'in_progress', 'verify_rejected'].includes(r.status) && r.end_date < today ? 'overdue' : ['approved', 'in_progress', 'verify_pending', 'verify_rejected'].includes(r.status) ? 'in_progress' : 'pending';
    out.push({ source: 'EMPLOYEE_COURSE_REQUEST', title: r.title, category: r.category, url: '/requests/' + r.id, date: r.completion_date || r.start_date, due: null,
      hours: state === 'completed' ? Number(r.actual_hours || r.duration_hours) : 0, state, status: Requests.STATUS[r.status],
      completed_at: r.status === 'completed' ? r.completion_date : null, certificate: r.status === 'completed' && r.cert ? `/requests/${r.id}/files/${r.cert}` : null, score: null });
  }
  const parts = await Db.all(`SELECT p.*, t.title, t.cancelled_at, t.is_mandatory, c.name AS category FROM training_participants p
    JOIN trainings t ON t.id = p.training_id LEFT JOIN course_categories c ON c.id = t.category_id WHERE p.user_id = ?`, [uid]);
  for (const p of parts) {
    const sess = await Training.sessions(p.training_id);
    const marks = {};
    for (const m of await Db.all('SELECT a.session_id, a.status FROM training_attendance a JOIN training_sessions s ON s.id = a.session_id WHERE s.training_id = ? AND a.user_id = ?', [p.training_id, uid])) marks[m.session_id] = m.status;
    const att = Training.attendance(sess, marks);
    const last = sess.length ? sess[sess.length - 1].session_date : null;
    const state = p.completion_status === 'completed' ? 'completed' : t_closed(p) ? 'closed' : last && last < today ? 'pending' : last && sess[0].session_date <= today ? 'in_progress' : 'pending';
    out.push({ source: 'HR_SCHEDULED_TRAINING', title: p.title, category: p.category, url: '/training/' + p.training_id, date: p.completed_at || (sess[0] && sess[0].session_date) || null, due: null,
      hours: round(att.minutes / 60), state, status: p.cancelled_at ? 'Cancelled' : p.completion_status === 'pending' ? (last && last < today ? 'Awaiting completion' : 'Scheduled') : p.completion_status === 'completed' ? 'Completed' : 'Incomplete',
      completed_at: p.completion_status === 'completed' ? p.completed_at : null, attendance: att, sessions_attended: att.attended,
      certificate: p.completion_status === 'completed' && (p.certificate_path || p.certificate_no) ? `/training/${p.training_id}/certificate/${p.id}` : null, score: p.assessment_score, mandatory: !!Number(p.is_mandatory) });
  }
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}
function t_closed(p) { return !!p.cancelled_at || p.completion_status === 'incomplete'; }

function summary(items) {
  const count = (f) => items.filter(f).length;
  const lib = (i) => i.source === 'GENERAL_LIBRARY';
  const req = (i) => i.source === 'EMPLOYEE_COURSE_REQUEST';
  return {
    assigned: count((i) => lib(i)) + count((i) => i.source === 'HR_SCHEDULED_TRAINING'),
    completed: count((i) => i.state === 'completed'), in_progress: count((i) => i.state === 'in_progress'),
    pending: count((i) => i.state === 'pending'), overdue: count((i) => i.state === 'overdue'),
    hours: round(items.reduce((n, i) => n + (i.hours || 0), 0)), certificates: count((i) => i.certificate),
    sessions_attended: items.reduce((n, i) => n + (i.sessions_attended || 0), 0),
    requests: count(req),
    requests_approved: count((i) => req(i) && ['Approved', 'In progress', 'Certificate awaiting verification', 'Certificate rejected', 'Completed'].includes(i.status)),
    requests_rejected: count((i) => req(i) && i.status.startsWith('Rejected')),
  };
}

/** Narrow by source, state, category and date range. */
function filter(items, f) {
  return items.filter((i) => (!f.source || i.source === f.source) && (!f.state || i.state === f.state) && (!f.category || i.category === f.category)
    && (!f.from || (i.date && String(i.date).slice(0, 10) >= f.from)) && (!f.to || (i.date && String(i.date).slice(0, 10) <= f.to)));
}

module.exports = { SOURCES, STATES, history, summary, filter };

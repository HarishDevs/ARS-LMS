'use strict';
/**
 * HR scheduled training: programme -> sessions -> nominations -> session-wise attendance -> completion confirmed by HR.
 * Attendance and completion are separate records: being present never completes a training by itself.
 */
const Db = require('../core/db');
const Notifier = require('./notifier');
const Audit = require('./audit');
const { nowStr, todayStr, randomHex } = require('../core/util');

const MODES = { classroom: 'Classroom', online: 'Online', hybrid: 'Hybrid', ojt: 'On-the-job', external: 'External' };
const MARKS = ['present', 'absent', 'late', 'excused'];
const STATE = { scheduled: 'Scheduled', ongoing: 'Ongoing', attendance_pending: 'Attendance pending', awaiting_review: 'Awaiting completion review', completed: 'Completed', incomplete: 'Incomplete', cancelled: 'Cancelled' };
const hm = (t) => String(t).slice(0, 5);
const minutes = (s) => { const [a, b] = [s.start_time, s.end_time].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))); return b - a; };

const get = (id) => Db.one('SELECT t.*, c.name AS category FROM trainings t LEFT JOIN course_categories c ON c.id = t.category_id WHERE t.id = ?', [id]);
const sessions = (id) => Db.all('SELECT * FROM training_sessions WHERE training_id = ? ORDER BY session_date, start_time', [id]);

/** Attended share of the sessions that count (excused ones do not); unmarked counts as not attended. */
function attendance(sess, marks) {
  const counted = sess.filter((s) => marks[s.id] !== 'excused');
  const hit = counted.filter((s) => marks[s.id] === 'present' || marks[s.id] === 'late');
  return { attended: hit.length, counted: counted.length, pct: counted.length ? Math.round((hit.length / counted.length) * 100) : 0, minutes: hit.reduce((n, s) => n + minutes(s), 0) };
}

/** Participants with their marks and computed attendance. */
async function participants(trainingId, sess) {
  const rows = await Db.all(`SELECT p.*, u.name, u.employee_id AS emp_no, d.name AS department, g.name AS designation
    FROM training_participants p JOIN users u ON u.id = p.user_id LEFT JOIN departments d ON d.id = u.department_id
    LEFT JOIN designations g ON g.id = u.designation_id WHERE p.training_id = ? ORDER BY u.name`, [trainingId]);
  const marks = await Db.all('SELECT a.* FROM training_attendance a JOIN training_sessions s ON s.id = a.session_id WHERE s.training_id = ?', [trainingId]);
  for (const p of rows) {
    p.marks = {}; p.remarks = {};
    for (const m of marks) if (Number(m.user_id) === Number(p.user_id)) { p.marks[m.session_id] = m.status; p.remarks[m.session_id] = m.remarks; }
    p.att = attendance(sess, p.marks);
  }
  return rows;
}

function state(t, sess, people) {
  if (t.cancelled_at) return 'cancelled';
  const today = todayStr();
  if (!sess.length || today < sess[0].session_date) return 'scheduled';
  if (today <= sess[sess.length - 1].session_date) return 'ongoing';
  if (!people.length) return 'completed';
  if (people.some((p) => p.completion_status === 'pending' && sess.some((s) => !p.marks[s.id]))) return 'attendance_pending';
  if (people.some((p) => p.completion_status === 'pending')) return 'awaiting_review';
  return people.some((p) => p.completion_status === 'completed') ? 'completed' : 'incomplete';
}

/** Why HR may not mark this person complete yet; [] = may. */
function blockers(t, sess, p) {
  const out = [];
  if (t.cancelled_at) out.push('the training is cancelled');
  if (!sess.length) out.push('no session is scheduled');
  else if (sess[sess.length - 1].session_date > todayStr()) out.push('sessions are still to come');
  if (p.att.pct < Number(t.min_attendance_pct)) out.push(`attendance ${p.att.pct}% is below ${t.min_attendance_pct}%`);
  if (Number(t.require_assessment) && !Number(p.assessment_passed)) out.push('the assessment is not passed');
  return out;
}

/** Add one session, optionally repeated weekly. Refuses overlaps within the programme and double-booked venues. */
async function addSessions(t, s, weeks = 1) {
  const rows = [];
  for (let i = 0; i < weeks; i++) {
    const d = new Date(s.session_date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7 * i);
    rows.push({ ...s, session_date: d.toISOString().slice(0, 10) });
  }
  return Db.transaction(async () => {
    await Db.one('SELECT id FROM organizations WHERE id = ? FOR UPDATE', [t.organization_id]); // two bookings of one room take turns
    for (const r of rows) {
      const venue = r.venue || t.venue;
      const clash = await Db.one(`SELECT t.title, t.id FROM training_sessions s JOIN trainings t ON t.id = s.training_id
        WHERE t.cancelled_at IS NULL AND s.session_date = ? AND s.start_time < ? AND s.end_time > ?
          AND (s.training_id = ? OR (? <> '' AND LOWER(COALESCE(s.venue, t.venue)) = LOWER(?))) LIMIT 1`,
      [r.session_date, r.end_time, r.start_time, t.id, venue || '', venue || '']);
      if (clash) return { ok: false, error: Number(clash.id) === Number(t.id) ? `This training already has a session at that time on ${r.session_date}.` : `${venue} is already booked on ${r.session_date} for "${clash.title}".` };
    }
    for (const r of rows) await Db.insert('training_sessions', { training_id: t.id, ...r });
    return { ok: true, added: rows.length };
  });
}

async function scheduleText(t) {
  const sess = await sessions(t.id);
  return sess.length ? sess.slice(0, 5).map((s) => `${s.session_date} ${hm(s.start_time)}-${hm(s.end_time)} ${s.venue || t.venue || ''}`.trim()).join('; ') : 'Schedule to follow';
}
async function notifyAll(t, title, body, keyPart) {
  for (const p of await Db.all('SELECT user_id FROM training_participants WHERE training_id = ?', [t.id])) {
    await Notifier.send(Number(p.user_id), 'training', title, body, '/training/' + t.id, `tr:${t.id}:${keyPart}:${p.user_id}`);
  }
}

/** People who have another training at the same time as this one. */
async function clashes(trainingId, userIds) {
  if (!userIds.length) return [];
  return Db.all(`SELECT DISTINCT p.user_id, t.title FROM training_sessions mine
    JOIN training_sessions s ON s.session_date = mine.session_date AND s.start_time < mine.end_time AND s.end_time > mine.start_time AND s.training_id <> mine.training_id
    JOIN trainings t ON t.id = s.training_id AND t.cancelled_at IS NULL JOIN training_participants p ON p.training_id = t.id
    WHERE mine.training_id = ? AND p.user_id IN (${Db.in(userIds)})`, [trainingId, ...userIds]);
}

async function nominate(t, userIds, by) {
  const busy = new Set((await clashes(t.id, userIds)).map((c) => Number(c.user_id)));
  const added = [];
  const result = await Db.transaction(async () => {
    await Db.one('SELECT id FROM trainings WHERE id = ? FOR UPDATE', [t.id]); // capacity holds under simultaneous saves
    const have = new Set((await Db.all('SELECT user_id FROM training_participants WHERE training_id = ?', [t.id])).map((r) => Number(r.user_id)));
    const fresh = [...new Set(userIds)].filter((id) => !have.has(id) && !busy.has(id));
    if (t.capacity && have.size + fresh.length > Number(t.capacity)) return { ok: false, error: `Capacity is ${t.capacity}; ${have.size} already nominated, so ${fresh.length} more do not fit.` };
    for (const id of fresh) { await Db.insert('training_participants', { training_id: t.id, user_id: id, nominated_by: by }); added.push(id); }
    return { ok: true, added: added.length, skippedBusy: busy.size, skippedDuplicate: userIds.filter((id) => have.has(id)).length };
  });
  if (result.ok) {
    const when = await scheduleText(t);
    for (const id of added) await Notifier.send(id, 'training', 'Training assigned: ' + t.title, `${when}. ${t.instructions || ''}`.trim(), '/training/' + t.id, `tr:${t.id}:nom:${id}`);
    await Audit.log(by, 'training.nominate', 'training', t.id, { added: added.length });
  }
  return result;
}

/** Marks for one session: { userId: {status, remarks} }. Every change is logged. */
async function mark(t, session, marks, by) {
  if (t.cancelled_at) return { ok: false, error: 'This training is cancelled.' };
  if (session.session_date > todayStr()) return { ok: false, error: 'Attendance can be recorded on or after the session date.' };
  let changed = 0; const skipped = [];
  await Db.transaction(async () => {
    await Db.one('SELECT id FROM training_sessions WHERE id = ? FOR UPDATE', [session.id]);
    const people = await Db.all('SELECT p.user_id, p.completion_status, u.name FROM training_participants p JOIN users u ON u.id = p.user_id WHERE p.training_id = ?', [t.id]);
    for (const p of people) {
      const m = marks[p.user_id];
      if (!m || !MARKS.includes(m.status)) continue;
      const old = await Db.one('SELECT status, remarks FROM training_attendance WHERE session_id = ? AND user_id = ?', [session.id, p.user_id]);
      const remarks = [...String(m.remarks || '')].slice(0, 255).join('') || null;
      if (old && old.status === m.status && (old.remarks || null) === remarks) continue;
      // nobody records their own attendance, and a confirmed completion is reopened before its attendance changes
      if (Number(p.user_id) === Number(by) || p.completion_status === 'completed') { skipped.push(p.name); continue; }
      await Db.q(`INSERT INTO training_attendance (session_id, user_id, status, remarks, marked_by, marked_at) VALUES (?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks), marked_by = VALUES(marked_by), marked_at = VALUES(marked_at)`,
      [session.id, p.user_id, m.status, remarks, by, nowStr()]);
      await Db.insert('training_attendance_log', { session_id: session.id, user_id: p.user_id, old_status: old ? old.status : null, new_status: m.status, remarks, changed_by: by });
      await Notifier.send(Number(p.user_id), 'training', 'Attendance recorded: ' + t.title, `${session.session_date}: ${m.status}.`, '/training/' + t.id, `tr:${t.id}:att:${session.id}:${p.user_id}:${m.status}`);
      changed++;
    }
  });
  if (changed) await Audit.log(by, 'training.attendance', 'training_session', session.id, { changed });
  return { ok: true, changed, skipped };
}

/** HR's decision for one participant. status: pending (reopen) | completed | incomplete. */
async function decide(t, p, sess, status, by) {
  if (Number(p.user_id) === Number(by)) return { ok: false, error: 'You cannot confirm your own training.' };
  if (status === 'completed') {
    const why = blockers(t, sess, p);
    if (why.length) return { ok: false, error: `${p.name}: ${why.join(', ')}.` };
  }
  const set = { completion_status: status, completed_at: status === 'completed' ? nowStr() : null, confirmed_by: status === 'pending' ? null : by };
  if (status === 'completed' && Number(t.issue_certificate) && !p.certificate_no) { set.certificate_no = 'TR' + randomHex(7).toUpperCase(); set.certificate_issued_on = todayStr(); }
  if (status !== 'completed') { set.certificate_no = null; set.certificate_issued_on = null; }
  await Db.update('training_participants', set, 'id = ?', [p.id]);
  await Audit.log(by, 'training.completion', 'training_participant', p.id, { from: p.completion_status, to: status, certificate: p.certificate_no || set.certificate_no || null });
  if (status !== 'pending') await Notifier.send(Number(p.user_id), 'training', `Training ${status}: ${t.title}`, `HR marked your training as ${status}.`, '/training/' + t.id, `tr:${t.id}:done:${p.id}:${status}`);
  return { ok: true };
}

module.exports = { MODES, MARKS, STATE, hm, minutes, get, sessions, attendance, participants, state, blockers, addSessions, nominate, mark, decide, clashes, notifyAll, scheduleText };

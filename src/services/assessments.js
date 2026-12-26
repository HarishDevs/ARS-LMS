'use strict';
const Db = require('../core/db');
const Scoring = require('./scoring');
const Notifier = require('./notifier');
const Progress = require('./progress');
const { utcSec, nowSec, nowStr } = require('../core/util');

async function expire(attempt) {
  await Db.exec("UPDATE assessment_attempts SET status = 'expired', submitted_at = UTC_TIMESTAMP(), score_pct = 0, passed = 0 WHERE id = ? AND status = 'in_progress'", [attempt.id]);
}

/** @returns {{ok:boolean,error?:string,attempt?:object}} */
async function start(userId, assessment) {
  // one start at a time per person: simultaneous clicks would otherwise create the same attempt number twice
  return Db.transaction(async () => {
    await Db.one('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    return startLocked(userId, assessment);
  });
}

async function startLocked(userId, assessment) {
  const open = await Db.one("SELECT * FROM assessment_attempts WHERE assessment_id = ? AND user_id = ? AND status = 'in_progress'", [assessment.id, userId]);
  if (open) {
    if (open.deadline_at && utcSec(open.deadline_at) + 30 < nowSec()) await expire(open);
    else return { ok: true, attempt: open };
  }
  const used = Number(await Db.val('SELECT COUNT(*) FROM assessment_attempts WHERE assessment_id = ? AND user_id = ?', [assessment.id, userId]));
  const last = await Db.val('SELECT MAX(submitted_at) FROM assessment_attempts WHERE assessment_id = ? AND user_id = ?', [assessment.id, userId]);
  const can = Scoring.canAttempt(used, Number(assessment.max_attempts), last, Number(assessment.retake_wait_minutes));
  if (!can.ok) return { ok: false, error: can.reason === 'attempt_limit' ? 'You have used all attempts for this assessment.' : 'Please wait before retaking this assessment.' };
  const ids = (await Db.all('SELECT q.id FROM assessment_questions aq JOIN questions q ON q.id = aq.question_id WHERE aq.assessment_id = ? AND q.is_active = 1', [assessment.id])).map((r) => Number(r.id));
  if (!ids.length) return { ok: false, error: 'This assessment has no questions yet.' };
  const picked = Scoring.pick(ids, assessment.question_count ? Number(assessment.question_count) : null, !!Number(assessment.shuffle));
  const deadline = assessment.time_limit_minutes ? nowStr(60 * Number(assessment.time_limit_minutes)) : null;
  const id = await Db.insert('assessment_attempts', {
    assessment_id: assessment.id, user_id: userId, attempt_no: used + 1, question_ids: JSON.stringify(picked), started_at: nowStr(), deadline_at: deadline,
  });
  return { ok: true, attempt: await Db.one('SELECT * FROM assessment_attempts WHERE id = ?', [id]) };
}

/** Questions for taking an attempt: correct answers are never sent. */
async function questionsFor(attempt) {
  const ids = (typeof attempt.question_ids === 'string' ? JSON.parse(attempt.question_ids) : attempt.question_ids) || [];
  if (!ids.length) return [];
  const qs = {};
  for (const q of await Db.all(`SELECT id, type, text, points FROM questions WHERE id IN (${Db.in(ids)})`, ids)) qs[q.id] = { ...q, options: [] };
  for (const o of await Db.all(`SELECT id, question_id, text FROM question_options WHERE question_id IN (${Db.in(ids)}) ORDER BY sort_order, id`, ids)) {
    if (qs[o.question_id]) qs[o.question_id].options.push({ id: o.id, text: o.text });
  }
  return ids.filter((id) => qs[id]).map((id) => qs[id]);
}

/** @param answers {[questionId]: number[]} */
async function submit(attempt, assessment, answers) {
  if (attempt.status !== 'in_progress') return { ok: false, error: 'This attempt is already closed.' };
  if (attempt.deadline_at && utcSec(attempt.deadline_at) + 30 < nowSec()) {
    await expire(attempt);
    return { ok: false, error: 'Time is up — this attempt was submitted as expired.' };
  }
  const ids = (typeof attempt.question_ids === 'string' ? JSON.parse(attempt.question_ids) : attempt.question_ids) || [];
  const qrows = ids.length ? await Db.all(`SELECT id, points FROM questions WHERE id IN (${Db.in(ids)})`, ids) : [];
  const correct = {}; const valid = {};
  if (ids.length) {
    for (const o of await Db.all(`SELECT question_id, id FROM question_options WHERE is_correct = 1 AND question_id IN (${Db.in(ids)})`, ids)) (correct[o.question_id] ||= []).push(Number(o.id));
    for (const o of await Db.all(`SELECT question_id, id FROM question_options WHERE question_id IN (${Db.in(ids)})`, ids)) (valid[o.question_id] ||= {})[Number(o.id)] = true;
  }
  const questions = qrows.map((q) => ({ id: Number(q.id), points: Number(q.points), correct: correct[q.id] || [] }));
  // Only accept option ids that belong to the question (blocks forged ids).
  const clean = {};
  for (const qid of ids) {
    const given = [].concat(answers[qid] ?? []).map((v) => parseInt(v, 10)).filter((v) => Number.isFinite(v));
    clean[qid] = given.filter((o) => valid[qid] && valid[qid][o]);
  }
  const res = Scoring.score(questions, clean);
  const passed = Scoring.passed(res.pct, Number(assessment.pass_pct));
  const won = await Db.transaction(async () => {
    // the first submit closes the attempt; a second one arriving at the same time changes nothing
    if (!(await Db.exec("UPDATE assessment_attempts SET status='submitted', submitted_at = UTC_TIMESTAMP(), score_pct = ?, passed = ? WHERE id = ? AND status = 'in_progress'", [res.pct, passed ? 1 : 0, attempt.id]))) return false;
    for (const [qid, sel] of Object.entries(clean)) {
      if (!res.detail[qid]) continue; // question deleted while the attempt was open
      await Db.q(`INSERT INTO assessment_answers (attempt_id, question_id, selected_option_ids, is_correct, points_awarded) VALUES (?,?,?,?,?)
                  ON DUPLICATE KEY UPDATE selected_option_ids = VALUES(selected_option_ids), is_correct = VALUES(is_correct), points_awarded = VALUES(points_awarded)`,
      [attempt.id, qid, sel.join(','), res.detail[qid].correct ? 1 : 0, res.detail[qid].points]);
    }
    return true;
  });
  if (!won) return { ok: false, error: 'This attempt is already closed.' };
  await Notifier.send(Number(attempt.user_id), 'assessment_result', passed ? 'Assessment passed' : 'Assessment not passed',
    `${assessment.title}: ${res.pct}% (pass mark ${assessment.pass_pct}%).`, '/course/' + assessment.course_id);
  await Progress.recalc(Number(attempt.user_id), Number(assessment.course_id));
  return { ok: true, pct: res.pct, passed };
}

module.exports = { start, questionsFor, submit };

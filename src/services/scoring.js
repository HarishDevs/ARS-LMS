'use strict';
const { shuffle } = require('../core/util');

/** Pure assessment logic. Exact-match scoring: full points only if the selected set equals the correct set. */
function score(questions, answers) {
  let earned = 0; let total = 0; const detail = {};
  for (const q of questions) {
    const sel = (answers[q.id] || []).map(Number).sort((a, b) => a - b);
    const cor = (q.correct || []).map(Number).sort((a, b) => a - b);
    const ok = sel.length > 0 && sel.length === cor.length && sel.every((v, i) => v === cor[i]);
    const pts = ok ? Number(q.points) : 0;
    earned += pts; total += Number(q.points);
    detail[q.id] = { correct: ok, points: pts };
  }
  const pct = total > 0 ? Math.round((earned / total) * 10000) / 100 : 0;
  return { earned, total, pct, detail };
}
const passed = (pct, passPct) => pct + 1e-9 >= passPct;

function canAttempt(used, max, lastSubmittedAt, waitMinutes, now = null) {
  if (max > 0 && used >= max) return { ok: false, reason: 'attempt_limit' };
  if (waitMinutes > 0 && lastSubmittedAt) {
    const { utcSec } = require('../core/util');
    const ready = utcSec(lastSubmittedAt) + waitMinutes * 60;
    if ((now ?? Math.floor(Date.now() / 1000)) < ready) return { ok: false, reason: 'retake_wait' };
  }
  return { ok: true, reason: null };
}
function pick(ids, count, doShuffle) {
  const a = [...ids];
  if (doShuffle) shuffle(a);
  return count && count > 0 ? a.slice(0, count) : a;
}
const courseProgress = (total, done) => (total > 0 ? Math.round(Math.min(100, (done / total) * 100) * 100) / 100 : 0);
const lessonComplete = (watched, duration, ended) => !!ended || (duration > 0 && watched >= Math.floor(duration * 0.9));

module.exports = { score, passed, canAttempt, pick, courseProgress, lessonComplete };

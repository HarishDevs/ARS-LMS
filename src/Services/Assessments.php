<?php
declare(strict_types=1);

namespace ArsLms\Services;

use ArsLms\Core\Db;

final class Assessments
{
    /** @return array{ok:bool,error?:string,attempt?:array} */
    public static function start(int $userId, array $assessment): array
    {
        // Resume an unexpired in-progress attempt.
        $open = Db::one("SELECT * FROM assessment_attempts WHERE assessment_id = ? AND user_id = ? AND status = 'in_progress'", [$assessment['id'], $userId]);
        if ($open) {
            if ($open['deadline_at'] && strtotime($open['deadline_at'] . ' UTC') + 30 < time()) {
                self::expire($open);
            } else {
                return ['ok' => true, 'attempt' => $open];
            }
        }
        $used = (int)Db::val("SELECT COUNT(*) FROM assessment_attempts WHERE assessment_id = ? AND user_id = ?", [$assessment['id'], $userId]);
        $last = Db::val('SELECT MAX(submitted_at) FROM assessment_attempts WHERE assessment_id = ? AND user_id = ?', [$assessment['id'], $userId]);
        $can = Scoring::canAttempt($used, (int)$assessment['max_attempts'], $last, (int)$assessment['retake_wait_minutes']);
        if (!$can['ok']) {
            return ['ok' => false, 'error' => $can['reason'] === 'attempt_limit' ? 'You have used all attempts for this assessment.' : 'Please wait before retaking this assessment.'];
        }
        $ids = array_map('intval', array_column(Db::all('SELECT q.id FROM assessment_questions aq JOIN questions q ON q.id = aq.question_id
                                                         WHERE aq.assessment_id = ? AND q.is_active = 1', [$assessment['id']]), 'id'));
        if (!$ids) {
            return ['ok' => false, 'error' => 'This assessment has no questions yet.'];
        }
        $picked = Scoring::pick($ids, $assessment['question_count'] ? (int)$assessment['question_count'] : null, (bool)$assessment['shuffle']);
        $deadline = $assessment['time_limit_minutes'] ? gmdate('Y-m-d H:i:s', time() + 60 * (int)$assessment['time_limit_minutes']) : null;
        $id = Db::insert('assessment_attempts', [
            'assessment_id' => $assessment['id'], 'user_id' => $userId, 'attempt_no' => $used + 1,
            'question_ids' => json_encode($picked), 'started_at' => gmdate('Y-m-d H:i:s'), 'deadline_at' => $deadline,
        ]);
        return ['ok' => true, 'attempt' => Db::one('SELECT * FROM assessment_attempts WHERE id = ?', [$id])];
    }

    /** Questions for taking an attempt — correct answers are never sent. */
    public static function questionsFor(array $attempt, bool $shuffleOptions = true): array
    {
        $ids = json_decode($attempt['question_ids'], true) ?: [];
        if (!$ids) {
            return [];
        }
        $qs = [];
        foreach (Db::all('SELECT id, type, text, points FROM questions WHERE id IN (' . Db::in($ids) . ')', $ids) as $q) {
            $qs[$q['id']] = $q + ['options' => []];
        }
        foreach (Db::all('SELECT id, question_id, text FROM question_options WHERE question_id IN (' . Db::in($ids) . ') ORDER BY sort_order, id', $ids) as $o) {
            $qs[$o['question_id']]['options'][] = ['id' => $o['id'], 'text' => $o['text']];
        }
        $out = [];
        foreach ($ids as $id) {
            if (isset($qs[$id])) {
                $out[] = $qs[$id];
            }
        }
        return $out;
    }

    private static function expire(array $attempt): void
    {
        Db::exec("UPDATE assessment_attempts SET status = 'expired', submitted_at = UTC_TIMESTAMP(), score_pct = 0, passed = 0 WHERE id = ? AND status = 'in_progress'", [$attempt['id']]);
    }

    /** @param array<int,list<int>> $answers question_id => option ids */
    public static function submit(array $attempt, array $assessment, array $answers): array
    {
        if ($attempt['status'] !== 'in_progress') {
            return ['ok' => false, 'error' => 'This attempt is already closed.'];
        }
        if ($attempt['deadline_at'] && strtotime($attempt['deadline_at'] . ' UTC') + 30 < time()) {
            self::expire($attempt);
            return ['ok' => false, 'error' => 'Time is up — this attempt was submitted as expired.'];
        }
        $ids = json_decode($attempt['question_ids'], true) ?: [];
        $questions = [];
        $qrows = Db::all('SELECT id, points FROM questions WHERE id IN (' . Db::in($ids) . ')', $ids);
        $correct = [];
        foreach (Db::all('SELECT question_id, id FROM question_options WHERE is_correct = 1 AND question_id IN (' . Db::in($ids) . ')', $ids) as $o) {
            $correct[$o['question_id']][] = (int)$o['id'];
        }
        $valid = [];
        foreach (Db::all('SELECT question_id, id FROM question_options WHERE question_id IN (' . Db::in($ids) . ')', $ids) as $o) {
            $valid[$o['question_id']][(int)$o['id']] = true;
        }
        foreach ($qrows as $q) {
            $questions[] = ['id' => (int)$q['id'], 'points' => (float)$q['points'], 'correct' => $correct[$q['id']] ?? []];
        }
        // Only accept option ids that belong to the question (blocks forged ids).
        $clean = [];
        foreach ($ids as $qid) {
            $clean[$qid] = array_values(array_filter(array_map('intval', (array)($answers[$qid] ?? [])), fn($o) => isset($valid[$qid][$o])));
        }
        $res = Scoring::score($questions, $clean);
        $passed = Scoring::passed($res['pct'], (float)$assessment['pass_pct']);
        Db::transaction(function () use ($attempt, $clean, $res, $passed) {
            foreach ($clean as $qid => $sel) {
                Db::q('INSERT INTO assessment_answers (attempt_id, question_id, selected_option_ids, is_correct, points_awarded) VALUES (?,?,?,?,?)
                       ON DUPLICATE KEY UPDATE selected_option_ids = VALUES(selected_option_ids), is_correct = VALUES(is_correct), points_awarded = VALUES(points_awarded)',
                    [$attempt['id'], $qid, implode(',', $sel), $res['detail'][$qid]['correct'] ? 1 : 0, $res['detail'][$qid]['points']]);
            }
            Db::exec("UPDATE assessment_attempts SET status='submitted', submitted_at = UTC_TIMESTAMP(), score_pct = ?, passed = ? WHERE id = ?",
                [$res['pct'], $passed ? 1 : 0, $attempt['id']]);
        });
        Notifier::send((int)$attempt['user_id'], 'assessment_result', $passed ? 'Assessment passed' : 'Assessment not passed',
            "{$assessment['title']}: {$res['pct']}% (pass mark {$assessment['pass_pct']}%).", '/course/' . $assessment['course_id']);
        Progress::recalc((int)$attempt['user_id'], (int)$assessment['course_id']);
        return ['ok' => true, 'pct' => $res['pct'], 'passed' => $passed];
    }
}

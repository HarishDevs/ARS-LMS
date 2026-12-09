<?php
declare(strict_types=1);

namespace ArsLms\Services;

/** Pure assessment logic (unit-tested). */
final class Scoring
{
    /**
     * Exact-match scoring: a question earns full points only if the selected set equals the correct set.
     * @param array<int,array{id:int,points:float,correct:list<int>}> $questions
     * @param array<int,list<int>> $answers question_id => selected option ids
     * @return array{earned:float,total:float,pct:float,detail:array<int,array{correct:bool,points:float}>}
     */
    public static function score(array $questions, array $answers): array
    {
        $earned = 0.0;
        $total = 0.0;
        $detail = [];
        foreach ($questions as $q) {
            $sel = array_map('intval', $answers[$q['id']] ?? []);
            $cor = array_map('intval', $q['correct']);
            sort($sel);
            sort($cor);
            $ok = $sel !== [] && $sel === $cor;
            $pts = $ok ? (float)$q['points'] : 0.0;
            $earned += $pts;
            $total += (float)$q['points'];
            $detail[$q['id']] = ['correct' => $ok, 'points' => $pts];
        }
        $pct = $total > 0 ? round($earned / $total * 100, 2) : 0.0;
        return ['earned' => $earned, 'total' => $total, 'pct' => $pct, 'detail' => $detail];
    }

    public static function passed(float $pct, float $passPct): bool
    {
        return $pct + 1e-9 >= $passPct;
    }

    /**
     * Can the learner start another attempt?
     * @return array{ok:bool,reason:?string}
     */
    public static function canAttempt(int $used, int $max, ?string $lastSubmittedAt, int $waitMinutes, ?int $now = null): array
    {
        if ($max > 0 && $used >= $max) {
            return ['ok' => false, 'reason' => 'attempt_limit'];
        }
        if ($waitMinutes > 0 && $lastSubmittedAt) {
            $ready = strtotime($lastSubmittedAt . ' UTC') + $waitMinutes * 60;
            if (($now ?? time()) < $ready) {
                return ['ok' => false, 'reason' => 'retake_wait'];
            }
        }
        return ['ok' => true, 'reason' => null];
    }

    /** Pick (and optionally shuffle) question ids for an attempt. */
    public static function pick(array $ids, ?int $count, bool $shuffle): array
    {
        if ($shuffle) {
            shuffle($ids);
        }
        return $count && $count > 0 ? array_slice($ids, 0, $count) : $ids;
    }

    /** Course completion percentage from lesson counts. */
    public static function courseProgress(int $totalLessons, int $completedLessons): float
    {
        return $totalLessons > 0 ? round(min(100, $completedLessons / $totalLessons * 100), 2) : 0.0;
    }

    /** A lesson counts as complete at >= 90% watched or when the video ended. */
    public static function lessonComplete(int $watched, int $duration, bool $ended): bool
    {
        return $ended || ($duration > 0 && $watched >= (int)floor($duration * 0.9));
    }
}

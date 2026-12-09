<?php $title = $a['title']; ?>
<p class="small"><a href="<?= e(url('/course/' . $a['course_id'])) ?>">← <?= e($a['course_title']) ?></a></p>
<div class="card" style="max-width:720px">
  <div class="row" style="gap:16px"><?= brand_icon('assessments', 96) ?><div><h1 style="margin:0"><?= e($a['title']) ?></h1><p class="muted" style="margin:0">Assessment</p></div></div>
  <p style="margin-top:14px"><?= nl2br(e($a['instructions'] ?? '')) ?></p>
  <ul><li>Pass mark: <strong><?= (float)$a['pass_pct'] ?>%</strong></li><li>Attempts: <strong><?= (int)$a['max_attempts'] ?: 'unlimited' ?></strong></li>
    <?php if ($a['time_limit_minutes']): ?><li>Time limit: <strong><?= (int)$a['time_limit_minutes'] ?> minutes</strong> — the timer starts when you begin.</li><?php endif; ?></ul>
  <form method="post" action="<?= e(url('/assessment/' . $a['id'] . '/start')) ?>"><?= csrf_field() ?><button class="btn"><?= icon('play', 16) ?> Start / resume attempt</button></form>
</div>
<?php if ($attempts): ?><section class="section card"><h2>Your attempts</h2><div class="table-wrap"><table><thead><tr><th>#</th><th>Started</th><th>Status</th><th>Score</th><th>Result</th><th></th></tr></thead><tbody>
  <?php foreach ($attempts as $t): ?><tr><td><?= (int)$t['attempt_no'] ?></td><td><?= e(fdatetime($t['started_at'])) ?></td><td><?= status_badge($t['status']) ?></td><td><?= $t['score_pct'] !== null ? (float)$t['score_pct'] . '%' : '—' ?></td>
    <td><?= $t['passed'] === null ? '—' : ($t['passed'] ? badge('Passed', 'success') : badge('Not passed', 'danger')) ?></td><td><a class="btn btn-ghost btn-sm" href="<?= e(url('/attempt/' . $t['id'] . ($t['status'] === 'in_progress' ? '' : '/result'))) ?>">Open</a></td></tr><?php endforeach; ?></tbody></table></div></section><?php endif; ?>

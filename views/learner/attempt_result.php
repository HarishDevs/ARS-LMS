<?php $title = 'Result'; ?>
<div class="card center" style="max-width:640px;margin:0 auto">
  <?= brand_icon($t['passed'] ? 'certificates' : 'assessments', 130) ?>
  <h1><?= $t['passed'] ? 'Assessment passed' : ($t['status'] === 'expired' ? 'Attempt expired' : 'Not passed this time') ?></h1>
  <p style="font-size:2.4rem;font-weight:800;margin:0;color:var(--link)"><?= $t['score_pct'] !== null ? (float)$t['score_pct'] . '%' : '—' ?></p>
  <p class="muted"><?= e($a['title']) ?> · Pass mark <?= (float)$a['pass_pct'] ?>% · Attempt <?= (int)$t['attempt_no'] ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/course/' . $a['course_id'])) ?>">Back to course</a>
    <?php if (!$t['passed']): ?><a class="btn btn-ghost" href="<?= e(url('/assessment/' . $a['id'])) ?>">Retake options</a><?php endif; ?></div>
</div>
<?php if ($answers): ?><section class="section card"><h2>Review</h2>
  <?php foreach ($answers as $i => $an): ?><div class="question"><div class="row between"><strong><?= ($i + 1) ?>. <?= e($an['text']) ?></strong><?= $an['is_correct'] ? badge('Correct', 'success') : badge('Incorrect', 'danger') ?></div>
    <?php if (!empty($an['explanation'])): ?><p class="muted small"><?= e($an['explanation']) ?></p><?php endif; ?></div><?php endforeach; ?></section><?php endif; ?>

<p class="small"><a href="<?= e(url('/admin/courses/' . $c['id'])) ?>">← <?= e($c['title']) ?></a></p>
<div class="grid-2" style="align-items:flex-start">
  <div>
  <?php foreach ($assess as $a): $ln = $linked[$a['id']] ?? []; ?>
    <form class="card" method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/assessments/' . $a['id'])) ?>" style="margin-bottom:16px"><?= csrf_field() ?>
      <div class="row between"><h3 style="margin:0"><?= e($a['title']) ?></h3><?= status_badge($a['status']) ?></div>
      <p class="small muted">Pass <?= (float)$a['pass_pct'] ?>% · <?= (int)$a['max_attempts'] ?: 'unlimited' ?> attempts · <?= $a['time_limit_minutes'] ? (int)$a['time_limit_minutes'] . ' min' : 'untimed' ?> · <?= (int)$a['qcount'] ?> linked question(s)<?= $a['required_for_completion'] ? ' · required for completion' : '' ?></p>
      <div style="max-height:200px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:8px"><?php foreach ($qs as $q): ?><label class="check"><input type="checkbox" name="questions[]" value="<?= (int)$q['id'] ?>"<?= in_array((int)$q['id'], $ln, true) ? ' checked' : '' ?>> <?= e(mb_substr($q['text'], 0, 90)) ?></label><?php endforeach; if (!$qs): ?><span class="muted small">Add questions to the bank first.</span><?php endif; ?></div>
      <div class="row" style="margin-top:10px"><button class="btn btn-sm" name="action" value="link">Save linked questions</button>
        <?= $a['status'] === 'published' ? '<button class="btn btn-ghost btn-sm" name="action" value="unpublish">Unpublish</button>' : '<button class="btn btn-ghost btn-sm" name="action" value="publish">Publish</button>' ?>
        <button class="btn btn-ghost btn-sm" name="action" value="delete" data-confirm="Delete this assessment and its attempts?">Delete</button></div></form>
  <?php endforeach; ?>
    <form class="card" method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/assessments')) ?>"><?= csrf_field() ?><h3>New assessment</h3>
      <div class="field"><label for="a_title">Title</label><input id="a_title" name="title" required maxlength="255"></div>
      <div class="field"><label for="instructions">Instructions</label><textarea id="instructions" name="instructions" rows="2"></textarea></div>
      <div class="grid-2"><div class="field"><label for="pass_pct">Pass mark (%)</label><input id="pass_pct" name="pass_pct" type="number" min="1" max="100" value="70" required></div>
        <div class="field"><label for="max_attempts">Max attempts (0 = unlimited)</label><input id="max_attempts" name="max_attempts" type="number" min="0" value="3"></div>
        <div class="field"><label for="time_limit_minutes">Time limit (min)</label><input id="time_limit_minutes" name="time_limit_minutes" type="number" min="1"></div>
        <div class="field"><label for="question_count">Questions drawn (blank = all)</label><input id="question_count" name="question_count" type="number" min="1"></div>
        <div class="field"><label for="retake_wait_minutes">Wait between attempts (min)</label><input id="retake_wait_minutes" name="retake_wait_minutes" type="number" min="0" value="0"></div></div>
      <label class="check"><input type="checkbox" name="shuffle" value="1" checked> Shuffle questions and options</label>
      <label class="check"><input type="checkbox" name="required" value="1" checked> Required to complete the course</label>
      <button class="btn" style="margin-top:10px">Create assessment</button></form>
  </div>
  <div>
    <form class="card" method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/questions')) ?>"><?= csrf_field() ?><h3>Add question</h3>
      <div class="field"><label for="qtext">Question</label><textarea id="qtext" name="text" rows="2" required></textarea></div>
      <div class="grid-2"><div class="field"><label for="qtype">Type</label><select id="qtype" name="type"><option value="single">Single choice</option><option value="multiple">Multiple choice</option><option value="truefalse">True / False (options ignored; correct: tick 0 = True, 1 = False)</option></select></div>
        <div class="field"><label for="points">Points</label><input id="points" name="points" type="number" step="0.5" min="0.5" value="1"></div></div>
      <?php for ($i = 0; $i < 5; $i++): ?><div class="row" style="margin-bottom:6px"><label class="check" title="Correct answer"><input type="checkbox" name="correct[]" value="<?= $i ?>" aria-label="Option <?= $i + 1 ?> is correct"></label><input name="opt[]" placeholder="Option <?= $i + 1 ?>" aria-label="Option <?= $i + 1 ?>" style="flex:1"></div><?php endfor; ?>
      <div class="field"><label for="explanation">Explanation (shown after submission)</label><input id="explanation" name="explanation"></div><button class="btn">Add to question bank</button></form>
    <div class="card flush" style="margin-top:16px"><div class="module-title">Question bank (<?= count($qs) ?>)</div>
      <?php foreach ($qs as $q): ?><div class="row between" style="padding:10px 16px;border-top:1px solid var(--border)"><div><strong class="small"><?= e(mb_substr($q['text'], 0, 100)) ?></strong><div class="small muted"><?= e(mb_substr((string)$q['opts'], 0, 120)) ?></div></div>
        <form method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/questions/' . $q['id'] . '/delete')) ?>" data-confirm="Delete this question?"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Delete</button></form></div><?php endforeach; ?></div>
  </div>
</div>

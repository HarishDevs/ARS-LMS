<?php $title = $a['title']; $scripts = ['assets/js/assessment.js']; ?>
<div class="row between"><h1><?= e($a['title']) ?></h1>
  <?php if ($t['deadline_at']): ?><div class="badge badge-warn" id="timer" data-deadline="<?= (int)strtotime($t['deadline_at'] . ' UTC') ?>" role="timer" aria-live="off" style="font-size:1rem">--:--</div><?php endif; ?></div>
<form method="post" action="<?= e(url('/attempt/' . $t['id'] . '/submit')) ?>" id="attempt-form" class="card"><?= csrf_field() ?>
  <?php foreach ($questions as $i => $q): $multi = $q['type'] === 'multiple'; ?>
  <fieldset class="question" style="border:0;padding:16px 0;margin:0">
    <legend style="font-weight:700;padding:0"><?= ($i + 1) ?>. <?= e($q['text']) ?> <span class="small muted">(<?= $multi ? 'select all that apply' : 'select one' ?> · <?= (float)$q['points'] ?> pt)</span></legend>
    <?php foreach ($q['options'] as $o): ?><label class="check"><input type="<?= $multi ? 'checkbox' : 'radio' ?>" name="q[<?= (int)$q['id'] ?>][]" value="<?= (int)$o['id'] ?>"> <?= e($o['text']) ?></label><?php endforeach; ?>
  </fieldset><?php endforeach; ?>
  <button class="btn" data-confirm-submit><?= icon('check', 16) ?> Submit answers</button>
</form>

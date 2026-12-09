<?php $title = 'Too many requests'; ?>
<div class="card center">
  <?= brand_icon('notifications', 120) ?>
  <h1>Too many requests</h1>
  <p class="muted"><?= e($message ?? 'Please slow down and try again shortly.') ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/')) ?>">Go to dashboard</a><a class="btn btn-ghost" href="#" data-back>Go back</a></div>
</div>

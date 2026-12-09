<?php $title = 'Session expired'; ?>
<div class="card center">
  <?= brand_icon('settings', 120) ?>
  <h1>Session expired</h1>
  <p class="muted"><?= e($message ?? 'Your session expired. Reload the page and try again.') ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/')) ?>">Go to dashboard</a><a class="btn btn-ghost" href="#" data-back>Go back</a></div>
</div>

<?php $title = 'Something went wrong'; ?>
<div class="card center">
  <?= brand_icon('settings', 120) ?>
  <h1>Something went wrong</h1>
  <p class="muted"><?= e($message ?? 'An unexpected error occurred. Our team has been notified.') ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/')) ?>">Go to dashboard</a><a class="btn btn-ghost" href="#" data-back>Go back</a></div>
</div>

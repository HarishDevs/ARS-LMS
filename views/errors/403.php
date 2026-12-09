<?php $title = 'Access denied'; ?>
<div class="card center">
  <?= brand_icon('roles', 120) ?>
  <h1>Access denied</h1>
  <p class="muted"><?= e($message ?? 'You do not have access to this page.') ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/')) ?>">Go to dashboard</a><a class="btn btn-ghost" href="#" data-back>Go back</a></div>
</div>

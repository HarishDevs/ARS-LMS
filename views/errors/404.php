<?php $title = 'Page not found'; ?>
<div class="card center">
  <?= brand_icon('courses', 120) ?>
  <h1>Page not found</h1>
  <p class="muted"><?= e($message ?? 'The page you are looking for does not exist.') ?></p>
  <div class="row" style="justify-content:center"><a class="btn" href="<?= e(url('/')) ?>">Go to dashboard</a><a class="btn btn-ghost" href="#" data-back>Go back</a></div>
</div>

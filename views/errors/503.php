<?php $title = 'Maintenance'; ?>
<div class="card center">
  <picture><source media="(max-width:600px)" srcset="<?= e(\ArsLms\Brand::url('BANNER_MOBILE')) ?>"><img src="<?= e(\ArsLms\Brand::url('BANNER_DESKTOP')) ?>" width="1920" height="600" alt="" style="border-radius:12px;margin-bottom:12px" decoding="async"></picture>
  <h1>Back shortly</h1>
  <p class="muted"><?= e($message ?? 'ARS LMS is being updated. Please try again in a few minutes.') ?></p>
</div>

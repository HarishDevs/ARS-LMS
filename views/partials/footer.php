<?php use ArsLms\Brand; ?>
<footer class="footer">
  <div class="footer-in">
    <a class="brand-link" href="<?= e(url('/')) ?>"><?= \ArsLms\Core\View::partial('partials/logo', ['variant' => 'light']) ?></a>
    <div class="small muted">
      <strong><?= e(Brand::get('APP_FULL_NAME')) ?></strong> · <?= e(Brand::get('APP_TAGLINE')) ?><br>
      © <?= date('Y') ?> ARS. All rights reserved.
    </div>
  </div>
</footer>

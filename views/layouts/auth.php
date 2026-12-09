<?php use ArsLms\Brand; ?><!DOCTYPE html>
<html lang="en">
<head>
<?= \ArsLms\Core\View::partial('partials/head', ['title' => $title ?? null, 'desc' => null]) ?>
</head>
<body>
<?= \ArsLms\Core\View::partial('partials/boot') ?>
<a class="skip-link" href="#main">Skip to content</a>
<div class="auth-wrap">
  <section class="auth-art" aria-hidden="true">
    <div>
      <img src="<?= e(Brand::url('LOGO_PRIMARY')) ?>" width="<?= Brand::get('LOGO_PRIMARY_SIZE')[0] ?>" height="<?= Brand::get('LOGO_PRIMARY_SIZE')[1] ?>" alt="" fetchpriority="high" decoding="async">
      <p><?= e(Brand::get('APP_FULL_NAME')) ?><br><strong><?= e(Brand::get('APP_TAGLINE')) ?></strong></p>
    </div>
  </section>
  <section class="auth-panel">
    <main id="main" class="auth-card">
      <picture>
        <source media="(max-width: 900px)" srcset="<?= e(Brand::url('BANNER_MOBILE')) ?>">
        <img class="auth-mobile-banner" src="<?= e(Brand::url('BANNER_MOBILE')) ?>" width="1280" height="720" alt="" decoding="async">
      </picture>
      <a class="brand-link" href="<?= e(url('/')) ?>" aria-label="<?= e(app_name()) ?>"><?= \ArsLms\Core\View::partial('partials/logo', ['variant' => 'light', 'eager' => true]) ?></a>
      <?= \ArsLms\Core\View::partial('partials/flash', ['flash' => $flash ?? ($_SESSION['flash'] ?? [])]) ?>
      <?php unset($_SESSION['flash']); ?>
      <?= $content ?>
      <p class="small muted center" style="margin-top:20px">© <?= date('Y') ?> <?= e(Brand::get('APP_FULL_NAME')) ?></p>
    </main>
  </section>
</div>
<script src="<?= e(asset('assets/js/app.js')) ?>" defer></script>
</body>
</html>

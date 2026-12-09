<!DOCTYPE html>
<html lang="en" data-base="<?= e(base_path()) ?>">
<head>
<?= \ArsLms\Core\View::partial('partials/head', ['title' => $title ?? null, 'desc' => $desc ?? null]) ?>
</head>
<body>
<?= \ArsLms\Core\View::partial('partials/boot') ?>
<a class="skip-link" href="#main">Skip to content</a>
<header class="topbar">
  <div class="topbar-in">
    <a class="brand-link" href="<?= e(url('/')) ?>" aria-label="<?= e(app_name()) ?> home"><?= \ArsLms\Core\View::partial('partials/logo', ['variant' => 'light', 'eager' => true]) ?></a>
    <nav class="nav" aria-label="Main">
      <a href="<?= e(url('/')) ?>"<?= nav_current('/', true) ?>><?= icon('home') ?> Dashboard</a>
      <a href="<?= e(url('/courses')) ?>"<?= nav_current('/courses') . nav_current('/course') ?>><?= icon('book') ?> Courses</a>
      <a href="<?= e(url('/certificates')) ?>"<?= nav_current('/certificates') ?>><?= icon('award') ?> Certificates</a>
    </nav>
    <form class="search-form" action="<?= e(url('/courses')) ?>" method="get" role="search">
      <label class="sr-only" for="q">Search courses</label>
      <input id="q" type="search" name="q" placeholder="Search courses…" value="<?= e($_GET['q'] ?? '') ?>">
    </form>
    <div class="topbar-actions">
      <button class="icon-btn" type="button" data-theme-toggle aria-label="Toggle dark mode"><?= icon('moon', 20) ?></button>
      <a class="icon-btn" href="<?= e(url('/notifications')) ?>" aria-label="Notifications<?= $unread ? ', ' . (int)$unread . ' unread' : '' ?>"><?= icon('bell', 20) ?><?php if ($unread): ?><span class="dot"><?= (int)$unread > 99 ? '99+' : (int)$unread ?></span><?php endif; ?></a>
      <a class="icon-btn" href="<?= e(url('/account')) ?>" aria-label="My account"<?= nav_current('/account') ?>><?= icon('user', 20) ?></a>
      <?php if (can_any('courses.view_all', 'users.view', 'reports.view', 'settings.manage', 'audit.view')): ?>
        <a class="btn btn-ghost btn-sm" href="<?= e(url('/admin')) ?>"><?= icon('shield', 16) ?> Admin</a>
      <?php endif; ?>
      <form method="post" action="<?= e(url('/logout')) ?>"><?= csrf_field() ?><button class="icon-btn" aria-label="Sign out"><?= icon('logout', 20) ?></button></form>
    </div>
  </div>
</header>
<main id="main" class="container">
  <?= \ArsLms\Core\View::partial('partials/flash', ['flash' => $flash ?? []]) ?>
  <?= $content ?>
</main>
<?= \ArsLms\Core\View::partial('partials/footer') ?>
<nav class="tabbar" aria-label="Mobile">
  <a href="<?= e(url('/')) ?>"<?= nav_current('/', true) ?>><?= icon('home', 22) ?>Home</a>
  <a href="<?= e(url('/courses')) ?>"<?= nav_current('/courses') . nav_current('/course') ?>><?= icon('book', 22) ?>Courses</a>
  <a href="<?= e(url('/certificates')) ?>"<?= nav_current('/certificates') ?>><?= icon('award', 22) ?>Certificates</a>
  <a href="<?= e(url('/account')) ?>"<?= nav_current('/account') ?>><?= icon('user', 22) ?>Account</a>
</nav>
<div class="toasts" id="toasts" aria-live="polite"></div>
<script src="<?= e(asset('assets/js/app.js')) ?>" defer></script>
<?php foreach (($scripts ?? []) as $s): ?><script src="<?= e(asset($s)) ?>" defer></script><?php endforeach; ?>
</body>
</html>

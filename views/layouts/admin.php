<?php
$menu = [
  ['Overview', [['/admin', 'chart', 'Dashboard', 'reports.view', true]]],
  ['People', [['/admin/users', 'users', 'Users', 'users.view'], ['/admin/org', 'folder', 'Departments & Groups', 'org.manage'], ['/admin/roles', 'shield', 'Roles & Permissions', 'roles.manage']]],
  ['Learning', [['/admin/courses', 'book', 'Courses', 'courses.view_all'], ['/admin/categories', 'list', 'Categories', 'courses.edit'], ['/admin/media', 'play', 'Video Processing', 'media.upload']]],
  ['Insights', [['/admin/reports', 'chart', 'Analytics & Reports', 'reports.view'], ['/admin/audit', 'log', 'Audit & Logins', 'audit.view']]],
  ['System', [['/admin/announce', 'bell', 'Announcements', 'notifications.send'], ['/admin/settings', 'settings', 'Settings', 'settings.manage']]],
];
?><!DOCTYPE html>
<html lang="en" data-base="<?= e(base_path()) ?>">
<head>
<?= \ArsLms\Core\View::partial('partials/head', ['title' => ($title ?? 'Admin') . ' · Admin', 'desc' => null]) ?>
</head>
<body>
<?= \ArsLms\Core\View::partial('partials/boot') ?>
<a class="skip-link" href="#main">Skip to content</a>
<div class="admin">
  <aside class="sidebar" id="sidebar" aria-label="Administration">
    <div class="sidebar-head"><a class="brand-link" href="<?= e(url('/admin')) ?>" aria-label="<?= e(app_name()) ?> admin"><?= \ArsLms\Core\View::partial('partials/logo', ['variant' => 'dark', 'eager' => true]) ?></a></div>
    <?php foreach ($menu as [$label, $items]): $vis = array_filter($items, fn($i) => can($i[3])); if (!$vis) continue; ?>
      <div class="sidebar-label"><?= e($label) ?></div>
      <?php foreach ($vis as $i): ?>
        <a class="item" href="<?= e(url($i[0])) ?>"<?= nav_current($i[0], !empty($i[4])) ?>><?= icon($i[1]) ?> <?= e($i[2]) ?></a>
      <?php endforeach; ?>
    <?php endforeach; ?>
    <div class="sidebar-foot">
      <a class="item" style="padding-left:0" href="<?= e(url('/')) ?>"><?= icon('home') ?> Learner portal</a>
      <div class="muted" style="color:#9FB6D6"><?= e($me['name'] ?? '') ?></div>
    </div>
  </aside>
  <div class="admin-main">
    <header class="admin-top">
      <button class="icon-btn menu-btn" type="button" data-menu aria-label="Open menu" aria-controls="sidebar"><?= icon('menu', 22) ?></button>
      <div><h1><?= e($title ?? 'Admin') ?></h1><?php if (!empty($crumbs)): ?><div class="crumbs"><?= $crumbs ?></div><?php endif; ?></div>
      <div class="topbar-actions">
        <button class="icon-btn" type="button" data-theme-toggle aria-label="Toggle dark mode"><?= icon('moon', 20) ?></button>
        <a class="icon-btn" href="<?= e(url('/notifications')) ?>" aria-label="Notifications"><?= icon('bell', 20) ?><?php if ($unread): ?><span class="dot"><?= (int)$unread ?></span><?php endif; ?></a>
        <form method="post" action="<?= e(url('/logout')) ?>"><?= csrf_field() ?><button class="btn btn-ghost btn-sm"><?= icon('logout', 16) ?> Sign out</button></form>
      </div>
    </header>
    <main id="main" class="admin-content">
      <?= \ArsLms\Core\View::partial('partials/flash', ['flash' => $flash ?? []]) ?>
      <?= $content ?>
    </main>
    <?= \ArsLms\Core\View::partial('partials/footer') ?>
  </div>
</div>
<div class="toasts" id="toasts" aria-live="polite"></div>
<script src="<?= e(asset('assets/js/app.js')) ?>" defer></script>
<?php foreach (($scripts ?? []) as $s): ?><script src="<?= e(asset($s)) ?>" defer></script><?php endforeach; ?>
</body>
</html>

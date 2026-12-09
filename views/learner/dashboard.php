<?php use ArsLms\Brand; $title = 'Dashboard'; $first = explode(' ', trim($me['name']))[0]; ?>
<div class="hero">
  <picture>
    <source media="(max-width: 760px)" srcset="<?= e(Brand::url('BANNER_MOBILE')) ?>">
    <img src="<?= e(Brand::url('BANNER_DESKTOP')) ?>" width="1920" height="600" alt="<?= e(Brand::get('APP_FULL_NAME')) ?> — <?= e(Brand::get('APP_TAGLINE')) ?>" fetchpriority="high" decoding="async">
  </picture>
</div>
<div class="welcome">
  <div><h1>Welcome back, <?= e($first) ?></h1><p class="muted" style="margin:0">Here is your learning at a glance.</p></div>
  <a class="btn" href="<?= e(url('/courses')) ?>"><?= icon('book') ?> Browse my courses</a>
</div>

<div class="stats">
  <div class="stat"><b><?= (int)$stats['assigned'] ?></b><span class="muted">Courses assigned</span></div>
  <div class="stat"><b><?= (int)$stats['in_progress'] ?></b><span class="muted">In progress</span></div>
  <div class="stat"><b><?= (int)$stats['completed'] ?></b><span class="muted">Completed</span></div>
  <div class="stat"><b><?= e($stats['hours']) ?></b><span class="muted">Learning hours</span></div>
  <div class="stat accent"><b><?= (int)$stats['certificates'] ?></b><span class="muted">Certificates</span></div>
</div>

<?php if ($continue): ?>
<section class="section" aria-labelledby="h-continue"><h2 id="h-continue">Continue watching</h2>
  <div class="course-grid">
  <?php foreach ($continue as $r): $p = $r['duration_seconds'] ? min(100, round($r['position_seconds'] / $r['duration_seconds'] * 100)) : 0; ?>
    <a class="course-card" href="<?= e(url('/lesson/' . $r['lesson_id'])) ?>">
      <div class="course-thumb"><img class="fallback" src="<?= e(Brand::url('APP_ICON')) ?>" width="192" height="192" alt="" loading="lazy"></div>
      <div class="course-body"><h3><?= e($r['lesson_title']) ?></h3><div class="small muted"><?= e($r['course_title']) ?></div>
        <div class="progress" role="progressbar" aria-valuenow="<?= (int)$p ?>" aria-valuemin="0" aria-valuemax="100"><span style="width:<?= $p ?>%"></span></div>
        <div class="small muted">Resume at <?= e(fdur((int)$r['position_seconds'])) ?></div></div>
    </a>
  <?php endforeach; ?>
  </div></section>
<?php endif; ?>

<?php if ($mandatory): ?>
<section class="section" aria-labelledby="h-mand"><h2 id="h-mand">Mandatory training</h2>
  <div class="course-grid"><?php foreach ($mandatory as $c): ?><?= \ArsLms\Core\View::partial('partials/course_card', ['c' => $c]) ?><?php endforeach; ?></div></section>
<?php endif; ?>

<?php if ($deadlines): ?>
<section class="section card" aria-labelledby="h-due"><div class="card-title"><h2 id="h-due" style="margin:0"><?= icon('clock') ?> Upcoming deadlines</h2></div>
  <?php foreach ($deadlines as $c): $over = $c['due_at'] < $today; ?>
    <div class="row between" style="padding:8px 0;border-bottom:1px solid var(--border)">
      <a href="<?= e(url('/course/' . $c['id'])) ?>"><?= e($c['title']) ?></a>
      <span><?= $over ? badge('Overdue · ' . fdate($c['due_at']), 'danger') : badge('Due ' . fdate($c['due_at']), 'info') ?></span>
    </div>
  <?php endforeach; ?></section>
<?php endif; ?>

<section class="section" aria-labelledby="h-recent"><h2 id="h-recent">Recently added</h2>
<?php if (!$recent): ?>
  <div class="card empty"><?= brand_icon('courses', 132) ?><h3>No courses assigned yet</h3><p class="muted">When your administrator assigns a course it will appear here.</p></div>
<?php else: ?>
  <div class="course-grid"><?php foreach ($recent as $c): ?><?= \ArsLms\Core\View::partial('partials/course_card', ['c' => $c]) ?><?php endforeach; ?></div>
<?php endif; ?></section>

<?php if ($recommended): ?>
<section class="section" aria-labelledby="h-rec"><h2 id="h-rec">Recommended for you</h2>
  <div class="course-grid"><?php foreach ($recommended as $c): ?><?= \ArsLms\Core\View::partial('partials/course_card', ['c' => $c]) ?><?php endforeach; ?></div></section>
<?php endif; ?>

<section class="section" aria-labelledby="h-hist"><h2 id="h-hist">Learning history</h2>
<?php if (!$history): ?><p class="muted">Completed courses will be listed here.</p><?php else: ?>
  <div class="card flush"><?php foreach ($history as $h): ?><div class="row between" style="padding:12px 16px;border-bottom:1px solid var(--border)"><a href="<?= e(url('/course/' . $h['id'])) ?>"><?= e($h['title']) ?></a><span class="muted small">Completed <?= e(fdate($h['completed_at'])) ?></span></div><?php endforeach; ?></div>
<?php endif; ?></section>

<section class="section" aria-labelledby="h-quick"><h2 id="h-quick">Quick links</h2>
  <div class="tiles">
    <a class="tile" href="<?= e(url('/courses')) ?>" aria-label="My courses"><?= brand_icon('courses', 150) ?></a>
    <a class="tile" href="<?= e(url('/certificates')) ?>" aria-label="My certificates"><?= brand_icon('certificates', 150) ?></a>
    <a class="tile" href="<?= e(url('/notifications')) ?>" aria-label="Notifications"><?= brand_icon('notifications', 150) ?></a>
  </div></section>

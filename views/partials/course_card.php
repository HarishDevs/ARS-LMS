<?php /** @var array $c */ $pct = (float)($c['progress_pct'] ?? 0); ?>
<a class="course-card" href="<?= e(url('/course/' . $c['id'])) ?>">
  <div class="course-thumb">
    <?php if (!empty($c['thumbnail_path'])): ?>
      <img src="<?= e(url('/thumb/course/' . $c['id'])) ?>" width="640" height="360" alt="" loading="lazy" decoding="async">
    <?php else: ?>
      <img class="fallback" src="<?= e(\ArsLms\Brand::url('APP_ICON')) ?>" width="192" height="192" alt="" loading="lazy" decoding="async">
    <?php endif; ?>
  </div>
  <div class="course-body">
    <div class="row" style="gap:6px">
      <?php if (!empty($c['mandatory'])): ?><?= badge('Mandatory', 'danger') ?><?php endif; ?>
      <?php if (!empty($c['locked'])): ?><?= badge('Locked', 'muted') ?><?php endif; ?>
      <?= status_badge($c['enr_status'] ?? 'not_started') ?>
    </div>
    <h3><?= e($c['title']) ?></h3>
    <div class="small muted"><?= e($c['category'] ?? '') ?><?= !empty($c['duration_minutes']) ? ' · ' . (int)$c['duration_minutes'] . ' min' : '' ?><?= !empty($c['due_at']) ? ' · Due ' . e(fdate($c['due_at'])) : '' ?></div>
    <div class="progress" role="progressbar" aria-valuenow="<?= (int)$pct ?>" aria-valuemin="0" aria-valuemax="100" aria-label="Progress"><span style="width:<?= $pct ?>%"></span></div>
    <div class="small muted"><?= (int)$pct ?>% complete</div>
  </div>
</a>

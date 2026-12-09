<div class="stats">
  <div class="stat"><b><?= (int)$s['users'] ?></b><span class="muted">Active users</span></div>
  <div class="stat"><b><?= (int)$s['courses'] ?></b><span class="muted">Published courses</span></div>
  <div class="stat"><b><?= (int)$s['completions'] ?></b><span class="muted">Completions</span></div>
  <div class="stat"><b><?= e($s['hours']) ?></b><span class="muted">Learning hours</span></div>
  <div class="stat accent"><b><?= (int)$s['certificates'] ?></b><span class="muted">Certificates</span></div>
  <div class="stat"><b><?= e($s['pass_rate']) ?>%</b><span class="muted">Assessment pass rate</span></div>
</div>

<div class="tiles" style="margin:20px 0">
  <?php if (can('users.view')): ?><a class="tile" href="<?= e(url('/admin/users')) ?>" aria-label="Manage users"><?= brand_icon('users', 130) ?></a><?php endif; ?>
  <?php if (can('courses.view_all')): ?><a class="tile" href="<?= e(url('/admin/courses')) ?>" aria-label="Manage courses"><?= brand_icon('courses', 130) ?></a><?php endif; ?>
  <?php if (can('reports.view')): ?><a class="tile" href="<?= e(url('/admin/reports')) ?>" aria-label="Analytics and reports"><?= brand_icon('analytics', 130) ?></a><?php endif; ?>
  <?php if (can('roles.manage')): ?><a class="tile" href="<?= e(url('/admin/roles')) ?>" aria-label="Roles and permissions"><?= brand_icon('roles', 130) ?></a><?php endif; ?>
  <?php if (can('settings.manage')): ?><a class="tile" href="<?= e(url('/admin/settings')) ?>" aria-label="Settings"><?= brand_icon('settings', 130) ?></a><?php endif; ?>
</div>

<div class="grid-2">
  <div class="card"><h2>Course enrolment</h2>
    <?php if (!$top): ?><p class="muted">No published courses yet.</p><?php endif; ?>
    <?php foreach ($top as $t): $p = $t['enrolled'] ? round($t['done'] / $t['enrolled'] * 100) : 0; ?>
      <div style="margin:10px 0"><div class="row between"><span><?= e($t['title']) ?></span><span class="small muted"><?= (int)$t['done'] ?>/<?= (int)$t['enrolled'] ?></span></div>
      <div class="progress" role="progressbar" aria-valuenow="<?= $p ?>" aria-valuemin="0" aria-valuemax="100"><span style="width:<?= $p ?>%"></span></div></div>
    <?php endforeach; ?></div>
  <div class="card"><h2>Department completion</h2>
    <div class="table-wrap"><table><thead><tr><th>Department</th><th>Users</th><th>Completion</th></tr></thead><tbody>
    <?php foreach ($dept as $d): ?><tr><td><?= e($d['department']) ?></td><td><?= (int)$d['users'] ?></td><td><?= $d['completion_pct'] !== null ? e($d['completion_pct']) . '%' : '—' ?></td></tr><?php endforeach; ?></tbody></table></div></div>
</div>

<div class="grid-2" style="margin-top:20px">
  <div class="card"><h2>Overdue mandatory training</h2>
    <?php if (!$pending): ?><p class="muted">Nothing overdue.</p><?php else: ?>
    <div class="table-wrap"><table><tbody><?php foreach ($pending as $r): ?><tr><td><?= e($r['name']) ?></td><td><?= e($r['course']) ?></td><td><?= badge('Due ' . fdate($r['due_at']), 'danger') ?></td></tr><?php endforeach; ?></tbody></table></div><?php endif; ?></div>
  <div class="card"><h2>Recent activity</h2>
    <?php foreach ($recent as $a): ?><div class="small" style="padding:5px 0;border-bottom:1px solid var(--border)"><strong><?= e($a['action']) ?></strong> <span class="muted">by <?= e($a['name'] ?? 'system') ?> · <?= e(fdatetime($a['created_at'])) ?></span></div><?php endforeach; ?>
    <?php if ($media): ?><p class="small muted" style="margin-top:10px">Video pipeline: <?php foreach ($media as $m): ?><?= e($m['status']) ?> <?= (int)$m['c'] ?> · <?php endforeach; ?></p><?php endif; ?></div>
</div>

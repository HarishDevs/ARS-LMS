<div class="stats">
  <div class="stat"><b><?= (int)$summary['users'] ?></b><span class="muted">Active users</span></div><div class="stat"><b><?= (int)$summary['completions'] ?></b><span class="muted">Completions</span></div>
  <div class="stat"><b><?= e($summary['hours']) ?></b><span class="muted">Learning hours</span></div><div class="stat"><b><?= e($summary['pass_rate']) ?>%</b><span class="muted">Pass rate</span></div></div>
<div class="row" style="margin:18px 0"><?php foreach ($reports as $k => $l): ?><a class="btn btn-sm <?= $name === $k ? '' : 'btn-ghost' ?>" href="<?= e(url('/admin/reports/' . $k)) ?>"><?= e($l) ?></a><?php endforeach; ?></div>
<div class="row between"><h2 style="margin:0"><?= e($reports[$name]) ?></h2>
  <?php if ($canExport): ?><div class="row"><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/reports/' . $name . '/export/csv')) ?>"><?= icon('download', 16) ?> CSV</a><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/reports/' . $name . '/export/pdf')) ?>"><?= icon('download', 16) ?> PDF</a></div><?php endif; ?></div>
<?php if (!$rows): ?><div class="card empty" style="margin-top:14px"><?= brand_icon('analytics', 130) ?><p class="muted">No data for this report yet.</p></div>
<?php else: ?><div class="card flush table-wrap" style="margin-top:14px"><table><thead><tr><?php foreach (array_keys($rows[0]) as $h): ?><th><?= e(ucwords(str_replace('_', ' ', $h))) ?></th><?php endforeach; ?></tr></thead><tbody>
<?php foreach (array_slice($rows, 0, 500) as $r): ?><tr><?php foreach ($r as $v): ?><td><?= e(\ArsLms\Services\Reports::cell($v)) ?></td><?php endforeach; ?></tr><?php endforeach; ?></tbody></table></div>
<?php if (count($rows) > 500): ?><p class="small muted">Showing the first 500 rows; export for the full report.</p><?php endif; ?><?php endif; ?>

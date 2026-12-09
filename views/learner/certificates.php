<?php $title = 'My certificates'; ?>
<h1>My certificates</h1>
<?php if (!$certs): ?>
  <div class="card empty"><?= brand_icon('certificates', 140) ?><h3>No certificates yet</h3><p class="muted">Complete a course (and pass its assessment) to earn your certificate.</p></div>
<?php else: ?>
<div class="card flush table-wrap"><table><thead><tr><th>Course</th><th>Issued</th><th>Valid until</th><th>Status</th><th>ID</th><th></th></tr></thead><tbody>
<?php foreach ($certs as $c): $st = \ArsLms\Services\Certificates::status($c); ?>
  <tr><td><?= e($c['title']) ?></td><td><?= e(fdate($c['issued_at'])) ?></td><td><?= e(fdate($c['expires_at'])) ?></td><td><?= status_badge($st) ?></td><td class="small muted"><?= e($c['certificate_uid']) ?></td>
  <td><?php if ($st !== 'revoked'): ?><a class="btn btn-ghost btn-sm" href="<?= e(url('/certificate/' . $c['certificate_uid'] . '.pdf')) ?>" target="_blank" rel="noopener"><?= icon('download', 16) ?> PDF</a><?php endif; ?></td></tr>
<?php endforeach; ?></tbody></table></div>
<?php endif; ?>

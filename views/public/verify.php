<?php $title = 'Certificate verification'; ?>
<div class="card center">
<?php if (!$cert): ?>
  <?= brand_icon('certificates', 110) ?>
  <h1>Certificate not found</h1><p class="muted">No certificate matches that ID. Check the code and try again.</p>
<?php else: $s = json_decode($cert['snapshot'], true) ?: []; ?>
  <?= brand_icon('certificates', 110) ?>
  <h1>Certificate <?= $status === 'valid' ? 'verified' : e($status) ?></h1>
  <p><?= status_badge($status) ?></p>
  <p>Awarded to <strong><?= e($s['learner'] ?? '') ?></strong><br>for completing <strong><?= e($s['course'] ?? $cert['title']) ?></strong></p>
  <p class="muted small">Issued <?= e(fdate($cert['issued_at'])) ?><?= $cert['expires_at'] ? ' · Valid until ' . e(fdate($cert['expires_at'])) : '' ?><br>ID <?= e($cert['certificate_uid']) ?></p>
<?php endif; ?>
</div>

<?php foreach (($flash ?? []) as $f): ?>
  <div class="alert alert-<?= e($f['type'] === 'error' ? 'error' : ($f['type'] === 'success' ? 'success' : 'info')) ?>" role="<?= $f['type'] === 'error' ? 'alert' : 'status' ?>"><?= e($f['msg']) ?></div>
<?php endforeach; ?>

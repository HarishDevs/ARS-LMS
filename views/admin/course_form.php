<?php $id = $c['id'] ?? 0; $v = fn($k) => e($c[$k] ?? ''); $err = fn($k) => isset($errors[$k]) ? '<div class="field-error">' . e($errors[$k]) . '</div>' : ''; ?>
<form class="card" method="post" enctype="multipart/form-data" action="<?= e(url('/admin/courses' . ($id ? '/' . $id . '/edit' : ''))) ?>" style="max-width:900px"><?= csrf_field() ?>
  <div class="grid-2">
    <div class="field"><label for="code">Course code</label><input id="code" name="code" value="<?= $v('code') ?>" required maxlength="40"><?= $err('code') ?></div>
    <div class="field"><label for="title">Title</label><input id="title" name="title" value="<?= $v('title') ?>" required maxlength="255"><?= $err('title') ?></div>
  </div>
  <div class="field"><label for="description">Description</label><textarea id="description" name="description" rows="4" maxlength="5000"><?= $v('description') ?></textarea></div>
  <div class="grid-2">
    <div class="field"><label for="category_id">Category</label><select id="category_id" name="category_id"><option value="">—</option><?php foreach ($cats as $x): ?><option value="<?= (int)$x['id'] ?>"<?= (int)($c['category_id'] ?? 0) === (int)$x['id'] ? ' selected' : '' ?>><?= e($x['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="trainer_id">Trainer</label><select id="trainer_id" name="trainer_id"><option value="">—</option><?php foreach ($trainers as $x): ?><option value="<?= (int)$x['id'] ?>"<?= (int)($c['trainer_id'] ?? 0) === (int)$x['id'] ? ' selected' : '' ?>><?= e($x['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="difficulty">Difficulty</label><select id="difficulty" name="difficulty"><?php foreach (['beginner', 'intermediate', 'advanced'] as $d): ?><option<?= ($c['difficulty'] ?? 'beginner') === $d ? ' selected' : '' ?>><?= $d ?></option><?php endforeach; ?></select><?= $err('difficulty') ?></div>
    <div class="field"><label for="duration_minutes">Estimated duration (minutes)</label><input id="duration_minutes" name="duration_minutes" type="number" min="0" value="<?= $v('duration_minutes') ?>"></div>
    <div class="field"><label for="expires_at">Course expiry date (optional)</label><input id="expires_at" name="expires_at" type="date" value="<?= e(substr((string)($c['expires_at'] ?? ''), 0, 10)) ?>"><?= $err('expires_at') ?></div>
    <div class="field"><label for="certificate_validity_days">Certificate validity (days, optional)</label><input id="certificate_validity_days" name="certificate_validity_days" type="number" min="1" value="<?= $v('certificate_validity_days') ?>"></div>
  </div>
  <div class="field"><label for="thumbnail">Thumbnail (JPG/PNG/WebP, max 5 MB)</label><input id="thumbnail" type="file" name="thumbnail" accept="image/jpeg,image/png,image/webp"><?= $err('thumbnail') ?></div>
  <div class="field"><label for="prereq">Prerequisites (hold Ctrl/Cmd to select several)</label><select id="prereq" name="prereq[]" multiple size="5"><?php foreach ($others as $o): ?><option value="<?= (int)$o['id'] ?>"<?= in_array((int)$o['id'], $prereq, true) ? ' selected' : '' ?>><?= e($o['title']) ?></option><?php endforeach; ?></select></div>
  <div class="row"><button class="btn">Save course</button><a class="btn btn-ghost" href="<?= e(url($id ? '/admin/courses/' . $id : '/admin/courses')) ?>">Cancel</a></div>
</form>

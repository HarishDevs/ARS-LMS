<?php $id = $r['id'] ?? 0; $by = []; foreach ($perms as $p) { $by[$p['module']][] = $p; } ?>
<form method="post" action="<?= e(url('/admin/roles' . ($id ? '/' . $id : ''))) ?>" style="max-width:900px"><?= csrf_field() ?>
  <div class="card"><div class="grid-2">
    <div class="field"><label for="name">Role name</label><input id="name" name="name" value="<?= e($r['name'] ?? '') ?>" required maxlength="100"></div>
    <div class="field"><label for="description">Description</label><input id="description" name="description" value="<?= e($r['description'] ?? '') ?>" maxlength="255"></div></div></div>
  <?php foreach ($by as $module => $list): ?>
  <fieldset class="card" style="margin-top:14px"><legend style="font-weight:700;padding:0 6px;text-transform:capitalize"><?= e(str_replace('_', ' ', $module)) ?></legend>
    <div class="grid-2"><?php foreach ($list as $p): $ok = $mine['super'] || isset($mine['keys'][$p['perm_key']]); ?>
      <label class="check"><input type="checkbox" name="perms[]" value="<?= (int)$p['id'] ?>"<?= in_array((int)$p['id'], $has, true) ? ' checked' : '' ?><?= $ok ? '' : ' disabled' ?>> <span><strong><?= e($p['perm_key']) ?></strong><br><span class="small muted"><?= e($p['label'] ?? '') ?><?= $ok ? '' : ' (you do not hold this permission)' ?></span></span></label>
    <?php endforeach; ?></div></fieldset>
  <?php endforeach; ?>
  <div class="row" style="margin-top:16px"><button class="btn">Save role</button><a class="btn btn-ghost" href="<?= e(url('/admin/roles')) ?>">Cancel</a></div>
</form>

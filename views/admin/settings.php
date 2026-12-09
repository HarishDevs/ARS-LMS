<form method="post" action="<?= e(url('/admin/settings')) ?>" style="max-width:820px"><?= csrf_field() ?>
<?php foreach ($groups as $group => $keys): ?>
  <fieldset class="card" style="margin-bottom:16px"><legend style="font-weight:700;padding:0 6px"><?= e($group) ?></legend>
    <?php foreach ($keys as $k => $label): $f = str_replace('.', '_', $k); ?>
      <div class="field"><label for="<?= e($f) ?>"><?= e($label) ?></label><input id="<?= e($f) ?>" name="<?= e($f) ?>" value="<?= e($values[$k] ?? '') ?>"></div>
    <?php endforeach; ?></fieldset>
<?php endforeach; ?>
  <p class="small muted">Secrets (database, mail, encryption keys) are never shown here; they live in the server's <code>.env</code> file.</p>
  <button class="btn">Save settings</button>
</form>

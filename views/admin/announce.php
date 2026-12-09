<form class="card" method="post" action="<?= e(url('/admin/announce')) ?>" style="max-width:680px"><?= csrf_field() ?>
  <div class="row" style="gap:16px"><?= brand_icon('notifications', 80) ?><p class="muted" style="margin:0">Send an in-app announcement. Recipients see it in their notification centre.</p></div>
  <div class="field"><label for="title">Title</label><input id="title" name="title" required maxlength="255"></div>
  <div class="field"><label for="body">Message</label><textarea id="body" name="body" rows="4" maxlength="1000"></textarea></div>
  <div class="grid-2"><div class="field"><label for="target">Audience</label><select id="target" name="target"><option value="all">Everyone</option><option value="department">Department</option><option value="role">Role</option></select></div>
    <div class="field"><label for="target_id">Department / role</label><select id="target_id" name="target_id"><option value="">—</option>
      <optgroup label="Departments"><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>"><?= e($d['name']) ?></option><?php endforeach; ?></optgroup>
      <optgroup label="Roles (ID shown for role audience)"><?php foreach ($roles as $r): ?><option value="<?= (int)$r['id'] ?>"><?= e($r['name']) ?> (#<?= (int)$r['id'] ?>)</option><?php endforeach; ?></optgroup></select>
      <div class="hint">Department and role lists share one field; pick one that matches the audience.</div></div></div>
  <button class="btn" data-confirm-submit>Send announcement</button>
</form>

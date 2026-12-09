<p class="small"><a href="<?= e(url('/admin/users')) ?>">← Users</a></p>
<?php foreach ($errors as $er): ?><div class="alert alert-error" role="alert"><?= e($er) ?></div><?php endforeach; ?>
<?php if ($result): ?><div class="alert alert-success" role="status">Import complete: <?= (int)$result['created'] ?> created, <?= (int)$result['updated'] ?> updated.</div>
  <?php if (!empty($result['generated_passwords'])): ?><div class="card"><h3>Temporary passwords (shown once)</h3><div class="table-wrap"><table><thead><tr><th>Employee ID</th><th>Password</th></tr></thead><tbody><?php foreach ($result['generated_passwords'] as $emp => $pw): ?><tr><td><?= e($emp) ?></td><td><code><?= e($pw) ?></code></td></tr><?php endforeach; ?></tbody></table></div><p class="small muted">Users must change these at first sign-in. Copy them now; they are not stored in readable form.</p></div><?php endif; ?><?php endif; ?>
<form class="card" method="post" enctype="multipart/form-data" action="<?= e(url('/admin/users/import')) ?>" style="max-width:640px"><?= csrf_field() ?>
  <p>Upload a CSV (Excel → Save As CSV) with columns: <code>employee_id, name, email, mobile, department, designation, manager_employee_id, role, password</code>. Existing employee IDs are updated. The whole file is validated before anything is saved.</p>
  <div class="field"><label for="csv">CSV file (max 2 MB)</label><input id="csv" type="file" name="csv" accept=".csv" required></div>
  <div class="row"><button class="btn"><?= icon('upload', 16) ?> Validate &amp; import</button><a class="btn btn-ghost" href="<?= e(url('/admin/users/import/template')) ?>"><?= icon('download', 16) ?> Template</a></div>
</form>

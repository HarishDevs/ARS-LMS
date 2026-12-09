<?php $id = $u['id'] ?? 0; $v = fn($k) => e($u[$k] ?? ''); $err = fn($k) => isset($errors[$k]) ? '<div class="field-error">' . e($errors[$k]) . '</div>' : ''; ?>
<form class="card" method="post" action="<?= e(url('/admin/users' . ($id ? '/' . $id : ''))) ?>" style="max-width:860px"><?= csrf_field() ?>
  <div class="grid-2">
    <div class="field"><label for="employee_id">Employee ID</label><input id="employee_id" name="employee_id" value="<?= $v('employee_id') ?>" required><?= $err('employee_id') ?></div>
    <div class="field"><label for="name">Full name</label><input id="name" name="name" value="<?= $v('name') ?>" required><?= $err('name') ?></div>
    <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" value="<?= $v('email') ?>" required><?= $err('email') ?></div>
    <div class="field"><label for="mobile">Mobile</label><input id="mobile" name="mobile" value="<?= $v('mobile') ?>"></div>
    <div class="field"><label for="department_id">Department</label><select id="department_id" name="department_id"><option value="">—</option><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>"<?= (int)($u['department_id'] ?? 0) === (int)$d['id'] ? ' selected' : '' ?>><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="designation_id">Designation</label><select id="designation_id" name="designation_id"><option value="">—</option><?php foreach ($desigs as $d): ?><option value="<?= (int)$d['id'] ?>"<?= (int)($u['designation_id'] ?? 0) === (int)$d['id'] ? ' selected' : '' ?>><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="manager_id">Reporting manager</label><select id="manager_id" name="manager_id"><option value="">—</option><?php foreach ($managers as $m): if ((int)$m['id'] === (int)$id) continue; ?><option value="<?= (int)$m['id'] ?>"<?= (int)($u['manager_id'] ?? 0) === (int)$m['id'] ? ' selected' : '' ?>><?= e($m['name']) ?> (<?= e($m['employee_id']) ?>)</option><?php endforeach; ?></select></div>
    <div class="field"><label for="password"><?= $id ? 'New password (optional)' : 'Password (blank = generate)' ?></label><input id="password" name="password" type="password" autocomplete="new-password"><?= $err('password') ?><div class="hint">The user must change it at first sign-in.</div></div>
  </div>
  <fieldset class="field" style="border:0;padding:0"><legend style="font-weight:700">Roles</legend><?= $err('roles') ?>
    <div class="row"><?php foreach ($roles as $r): ?><label class="check"><input type="checkbox" name="roles[]" value="<?= (int)$r['id'] ?>"<?= in_array((int)$r['id'], $userRoles, true) ? ' checked' : '' ?>> <?= e($r['name']) ?></label><?php endforeach; ?></div></fieldset>
  <div class="row"><button class="btn">Save user</button><a class="btn btn-ghost" href="<?= e(url('/admin/users')) ?>">Cancel</a></div>
</form>

<p class="small"><a href="<?= e(url('/admin/courses/' . $c['id'])) ?>">← <?= e($c['title']) ?></a></p>
<div class="alert alert-info" role="note">Access is evaluated in this order: user deny → user allow → department/designation/role/group deny → allow → default deny. Revoked, not-yet-started and expired assignments are ignored.</div>
<div class="grid-2" style="align-items:flex-start">
  <form class="card" method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/assign')) ?>"><?= csrf_field() ?><h3>Assign or block access</h3>
    <div class="field"><label for="target_type">Who</label><select id="target_type" name="target_type"><option value="user">Specific users</option><option value="department">Department</option><option value="designation">Designation</option><option value="role">Role</option><option value="group">User group</option><option value="all">Everyone</option></select></div>
    <div class="field"><label for="employee_ids">Employee IDs or emails (for Specific users)</label><textarea id="employee_ids" name="employee_ids" rows="2"></textarea></div>
    <div class="field"><label for="target_id">Or pick a target</label><select id="target_id" name="target_id"><option value="">—</option>
      <optgroup label="Departments"><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>">Dept: <?= e($d['name']) ?> (#<?= (int)$d['id'] ?>)</option><?php endforeach; ?></optgroup>
      <optgroup label="Designations"><?php foreach ($desigs as $d): ?><option value="<?= (int)$d['id'] ?>">Desig: <?= e($d['name']) ?> (#<?= (int)$d['id'] ?>)</option><?php endforeach; ?></optgroup>
      <optgroup label="Roles"><?php foreach ($roles as $d): ?><option value="<?= (int)$d['id'] ?>">Role: <?= e($d['name']) ?> (#<?= (int)$d['id'] ?>)</option><?php endforeach; ?></optgroup>
      <optgroup label="Groups"><?php foreach ($groups as $d): ?><option value="<?= (int)$d['id'] ?>">Group: <?= e($d['name']) ?> (#<?= (int)$d['id'] ?>)</option><?php endforeach; ?></optgroup></select>
      <div class="hint">The picked ID is used with the "Who" type you chose; make sure they match.</div></div>
    <div class="grid-2"><div class="field"><label for="effect">Effect</label><select id="effect" name="effect"><option value="allow">Allow</option><option value="deny">Deny (block)</option></select></div>
      <div class="field"><label class="check" style="margin-top:28px"><input type="checkbox" name="mandatory" value="1"> Mandatory training</label></div>
      <div class="field"><label for="starts_at">Starts</label><input id="starts_at" type="date" name="starts_at"></div><div class="field"><label for="due_at">Due</label><input id="due_at" type="date" name="due_at"></div>
      <div class="field"><label for="expires_at">Access expires</label><input id="expires_at" type="date" name="expires_at"></div></div>
    <div class="field"><label for="note">Note</label><input id="note" name="note" maxlength="255"></div><button class="btn">Save assignment</button></form>
  <form class="card" method="post" action="<?= e(url('/admin/courses/' . $c['id'] . '/rules')) ?>"><?= csrf_field() ?><h3>Auto-assignment rule</h3><p class="muted small">New and existing users matching all selected conditions receive this course automatically.</p>
    <div class="field"><label for="r_dept">Department</label><select id="r_dept" name="department_id"><option value="">Any</option><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>"><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="r_des">Designation</label><select id="r_des" name="designation_id"><option value="">Any</option><?php foreach ($desigs as $d): ?><option value="<?= (int)$d['id'] ?>"><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <div class="field"><label for="r_role">Role</label><select id="r_role" name="role_id"><option value="">Any</option><?php foreach ($roles as $d): ?><option value="<?= (int)$d['id'] ?>"><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <div class="grid-2"><div class="field"><label for="due_days">Due after (days)</label><input id="due_days" type="number" min="1" name="due_days"></div><div class="field"><label class="check" style="margin-top:28px"><input type="checkbox" name="mandatory" value="1"> Mandatory</label></div></div>
    <button class="btn btn-ghost">Save rule</button>
    <?php foreach ($rules as $r): ?><div class="row between small" style="margin-top:10px"><span><?= e(implode(' + ', array_filter([$r['dept'], $r['desig'], $r['role']]))) ?><?= $r['is_mandatory'] ? ' · mandatory' : '' ?></span></div><?php endforeach; ?></form>
</div>
<section class="section"><h2>Current assignments</h2><div class="card flush table-wrap"><table><thead><tr><th>Target</th><th>Effect</th><th>Mandatory</th><th>Window</th><th>By</th><th>Status</th><th></th></tr></thead><tbody>
<?php foreach ($rows as $a): ?><tr><td><?= e(ucfirst($a['target_type'])) ?>: <?= e($a['target_name'] ?? '—') ?></td><td><?= status_badge($a['effect']) ?></td><td><?= $a['is_mandatory'] ? 'Yes' : '' ?></td>
  <td class="small"><?= e(fdate($a['starts_at'])) ?> → <?= $a['due_at'] ? 'due ' . e(fdate($a['due_at'])) : '' ?> <?= $a['expires_at'] ? '· ends ' . e(fdate($a['expires_at'])) : '' ?></td><td class="small"><?= e($a['by_name'] ?? '') ?></td>
  <td><?= $a['revoked_at'] ? badge('Revoked', 'danger') : badge('Active', 'success') ?></td>
  <td><?php if (!$a['revoked_at']): ?><form method="post" action="<?= e(url('/admin/assignments/' . $a['id'] . '/revoke')) ?>" data-confirm="Revoke this assignment?"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Revoke</button></form><?php endif; ?></td></tr>
<?php endforeach; if (!$rows): ?><tr><td colspan="7" class="center muted" style="padding:24px">No assignments yet — only staff can see this course.</td></tr><?php endif; ?></tbody></table></div></section>

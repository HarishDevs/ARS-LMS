<div class="row" style="margin-bottom:14px" role="tablist"><?php foreach (['departments' => 'Departments', 'designations' => 'Designations', 'groups' => 'User groups'] as $k => $l): ?><a class="btn <?= $tab === $k ? '' : 'btn-ghost' ?>" href="<?= e(url('/admin/org?tab=' . $k)) ?>"><?= e($l) ?></a><?php endforeach; ?></div>
<div class="grid-2">
  <div class="card flush table-wrap"><table><thead><tr><th>Name</th><?php if ($tab === 'departments'): ?><th>Code</th><th>Parent</th><?php elseif ($tab === 'designations'): ?><th>Level</th><?php else: ?><th>Description</th><?php endif; ?><th>Members</th><th></th></tr></thead><tbody>
  <?php foreach ($rows as $r): ?><tr><td><?= $tab === 'groups' ? '<a href="' . e(url('/admin/groups/' . $r['id'])) . '">' . e($r['name']) . '</a>' : e($r['name']) ?></td>
    <?php if ($tab === 'departments'): ?><td><?= e($r['code'] ?? '') ?></td><td><?= e($r['parent'] ?? '') ?></td><?php elseif ($tab === 'designations'): ?><td><?= (int)$r['level_no'] ?></td><?php else: ?><td class="small"><?= e($r['description'] ?? '') ?></td><?php endif; ?>
    <td><?= (int)$r['members'] ?></td>
    <td><form method="post" action="<?= e(url('/admin/org/' . $tab . '/' . $r['id'] . '/delete')) ?>" data-confirm="Delete <?= e($r['name']) ?>? Members are kept, but unassigned."><?= csrf_field() ?><button class="btn btn-ghost btn-sm"><?= icon('trash', 16) ?> Delete</button></form></td></tr>
  <?php endforeach; if (!$rows): ?><tr><td colspan="5" class="center muted" style="padding:24px">Nothing here yet.</td></tr><?php endif; ?></tbody></table></div>
  <form class="card" method="post" action="<?= e(url('/admin/org/' . $tab)) ?>"><?= csrf_field() ?><h3>Add new</h3>
    <div class="field"><label for="name">Name</label><input id="name" name="name" required maxlength="150"></div>
    <?php if ($tab === 'departments'): ?><div class="field"><label for="code">Code</label><input id="code" name="code" maxlength="30"></div>
      <div class="field"><label for="parent_id">Parent department</label><select id="parent_id" name="parent_id"><option value="">—</option><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>"><?= e($d['name']) ?></option><?php endforeach; ?></select></div>
    <?php elseif ($tab === 'designations'): ?><div class="field"><label for="level_no">Level (1 = most senior)</label><input id="level_no" name="level_no" type="number" min="0" value="0"></div>
    <?php else: ?><div class="field"><label for="description">Description</label><input id="description" name="description" maxlength="255"></div><?php endif; ?>
    <button class="btn">Add</button></form>
</div>

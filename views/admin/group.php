<p class="small"><a href="<?= e(url('/admin/org?tab=groups')) ?>">← Groups</a></p>
<h2><?= e($g['name']) ?></h2><p class="muted"><?= e($g['description'] ?? '') ?></p>
<div class="grid-2">
  <div class="card flush table-wrap"><table><thead><tr><th>Member</th><th>Employee ID</th><th></th></tr></thead><tbody>
  <?php foreach ($members as $m): ?><tr><td><?= e($m['name']) ?></td><td><?= e($m['employee_id']) ?></td><td><form method="post" action="<?= e(url('/admin/groups/' . $g['id'] . '/members')) ?>"><?= csrf_field() ?><input type="hidden" name="remove" value="<?= (int)$m['id'] ?>"><button class="btn btn-ghost btn-sm">Remove</button></form></td></tr>
  <?php endforeach; if (!$members): ?><tr><td colspan="3" class="center muted" style="padding:24px">No members.</td></tr><?php endif; ?></tbody></table></div>
  <form class="card" method="post" action="<?= e(url('/admin/groups/' . $g['id'] . '/members')) ?>"><?= csrf_field() ?><h3>Add members</h3>
    <div class="field"><label for="employee_ids">Employee IDs (comma, space or line separated)</label><textarea id="employee_ids" name="employee_ids" rows="5"></textarea></div><button class="btn">Add</button></form>
</div>

<div class="grid-2">
  <div class="card flush table-wrap"><table><thead><tr><th>Category</th><th>Parent</th><th>Courses</th><th></th></tr></thead><tbody>
  <?php foreach ($cats as $c): ?><tr><td><?= $c['parent'] ? '↳ ' : '' ?><strong><?= e($c['name']) ?></strong></td><td><?= e($c['parent'] ?? '') ?></td><td><?= (int)$c['courses'] ?></td>
    <td><form method="post" action="<?= e(url('/admin/categories/' . $c['id'] . '/delete')) ?>" data-confirm="Delete this category? Its courses are kept."><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Delete</button></form></td></tr>
  <?php endforeach; if (!$cats): ?><tr><td colspan="4" class="center muted" style="padding:24px">No categories yet.</td></tr><?php endif; ?></tbody></table></div>
  <form class="card" method="post" action="<?= e(url('/admin/categories')) ?>"><?= csrf_field() ?><h3>Add category</h3>
    <div class="field"><label for="name">Name</label><input id="name" name="name" required maxlength="150"></div>
    <div class="field"><label for="parent_id">Parent</label><select id="parent_id" name="parent_id"><option value="">— top level —</option><?php foreach ($tops as $t): ?><option value="<?= (int)$t['id'] ?>"><?= e($t['name']) ?></option><?php endforeach; ?></select></div>
    <button class="btn">Add</button></form>
</div>

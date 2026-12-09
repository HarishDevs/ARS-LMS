<div class="row between" style="margin-bottom:14px">
  <form class="row" method="get" action="<?= e(url('/admin/users')) ?>" role="search">
    <input type="search" name="q" value="<?= e($q) ?>" placeholder="Name, email or employee ID" aria-label="Search users" style="min-width:240px">
    <select name="department" aria-label="Department"><option value="0">All departments</option><?php foreach ($depts as $d): ?><option value="<?= (int)$d['id'] ?>"<?= $dept === (int)$d['id'] ? ' selected' : '' ?>><?= e($d['name']) ?></option><?php endforeach; ?></select>
    <select name="status" aria-label="Status"><option value="">Any status</option><?php foreach (['active', 'inactive', 'locked'] as $s): ?><option<?= $status === $s ? ' selected' : '' ?>><?= e($s) ?></option><?php endforeach; ?></select>
    <button class="btn btn-ghost"><?= icon('search', 16) ?> Filter</button></form>
  <div class="row"><?php if (can('users.import')): ?><a class="btn btn-ghost" href="<?= e(url('/admin/users/import')) ?>"><?= icon('upload', 16) ?> Import CSV</a><?php endif; ?>
    <?php if (can('users.manage')): ?><a class="btn" href="<?= e(url('/admin/users/new')) ?>"><?= icon('plus', 16) ?> New user</a><?php endif; ?></div>
</div>
<div class="card flush table-wrap"><table><thead><tr><th>Employee ID</th><th>Name</th><th>Department</th><th>Roles</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
<?php foreach ($rows as $u): ?>
  <tr><td><?= e($u['employee_id']) ?></td><td><strong><?= e($u['name']) ?></strong><div class="small muted"><?= e($u['email']) ?></div></td><td><?= e($u['department'] ?? '—') ?><div class="small muted"><?= e($u['designation'] ?? '') ?></div></td>
    <td class="small"><?= e($u['roles'] ?? '') ?></td><td><?= status_badge($u['status']) ?></td><td class="small"><?= e(fdatetime($u['last_login_at'])) ?></td>
    <td><div class="row" style="gap:4px;flex-wrap:nowrap">
      <a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/users/' . $u['id'] . '/activity')) ?>">Activity</a>
      <?php if (can('users.manage')): ?><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/users/' . $u['id'])) ?>">Edit</a>
      <form method="post" action="<?= e(url('/admin/users/' . $u['id'] . '/status')) ?>"><?= csrf_field() ?><input type="hidden" name="status" value="<?= $u['status'] === 'active' ? 'inactive' : 'active' ?>"><button class="btn btn-ghost btn-sm"><?= $u['status'] === 'active' ? 'Deactivate' : 'Activate' ?></button></form>
      <form method="post" action="<?= e(url('/admin/users/' . $u['id'] . '/reset-password')) ?>" data-confirm="Generate a new temporary password for <?= e($u['name']) ?>?"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Reset password</button></form><?php endif; ?></div></td></tr>
<?php endforeach; if (!$rows): ?><tr><td colspan="7" class="center muted" style="padding:30px">No users found.</td></tr><?php endif; ?></tbody></table></div>
<?= pager($page, $pages, url('/admin/users') . '?' . http_build_query(['q' => $q, 'department' => $dept, 'status' => $status])) ?>

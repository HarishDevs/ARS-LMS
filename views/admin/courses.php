<div class="row between" style="margin-bottom:14px">
  <form class="row" method="get" action="<?= e(url('/admin/courses')) ?>" role="search"><input type="search" name="q" value="<?= e($q) ?>" placeholder="Title or code" aria-label="Search courses">
    <select name="status" aria-label="Status"><option value="">Any status</option><?php foreach (['draft', 'published', 'archived'] as $s): ?><option<?= $status === $s ? ' selected' : '' ?>><?= e($s) ?></option><?php endforeach; ?></select><button class="btn btn-ghost">Filter</button></form>
  <?php if (can('courses.create')): ?><a class="btn" href="<?= e(url('/admin/courses/new')) ?>"><?= icon('plus', 16) ?> New course</a><?php endif; ?></div>
<div class="card flush table-wrap"><table><thead><tr><th>Course</th><th>Category</th><th>Trainer</th><th>Lessons</th><th>Enrolled</th><th>Status</th><th></th></tr></thead><tbody>
<?php foreach ($rows as $c): ?><tr><td><a href="<?= e(url('/admin/courses/' . $c['id'])) ?>"><strong><?= e($c['title']) ?></strong></a><div class="small muted"><?= e($c['code']) ?> · v<?= (int)$c['current_version'] ?></div></td>
  <td><?= e($c['category'] ?? '—') ?></td><td><?= e($c['trainer'] ?? '—') ?></td><td><?= (int)$c['lessons'] ?></td><td><?= (int)$c['enrolled'] ?></td><td><?= status_badge($c['status']) ?></td>
  <td><div class="row" style="gap:4px;flex-wrap:nowrap"><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/courses/' . $c['id'])) ?>">Content</a><?php if (can('assignments.manage')): ?><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/courses/' . $c['id'] . '/access')) ?>">Access</a><?php endif; ?></div></td></tr>
<?php endforeach; if (!$rows): ?><tr><td colspan="7" class="center muted" style="padding:30px"><?= brand_icon('courses', 110) ?><br>No courses found.</td></tr><?php endif; ?></tbody></table></div>
<?= pager($page, $pages, url('/admin/courses') . '?' . http_build_query(['q' => $q, 'status' => $status])) ?>

<?php $title = 'My courses'; ?>
<h1>My courses</h1>
<form class="card row" method="get" action="<?= e(url('/courses')) ?>" style="margin-bottom:20px" role="search">
  <div style="flex:2;min-width:200px"><label for="f-q">Search</label><input id="f-q" type="search" name="q" value="<?= e($q) ?>" placeholder="Title, code or keyword"></div>
  <div style="flex:1;min-width:150px"><label for="f-s">Status</label><select id="f-s" name="status">
    <?php foreach (['' => 'All', 'mandatory' => 'Mandatory', 'not_started' => 'Not started', 'in_progress' => 'In progress', 'completed' => 'Completed'] as $k => $v): ?><option value="<?= e($k) ?>"<?= $status === $k ? ' selected' : '' ?>><?= e($v) ?></option><?php endforeach; ?></select></div>
  <div style="flex:1;min-width:150px"><label for="f-c">Category</label><select id="f-c" name="category"><option value="0">All</option>
    <?php foreach ($cats as $c): ?><option value="<?= (int)$c['id'] ?>"<?= $cat === (int)$c['id'] ? ' selected' : '' ?>><?= e($c['name']) ?></option><?php endforeach; ?></select></div>
  <div style="align-self:flex-end"><button class="btn"><?= icon('search', 16) ?> Filter</button></div>
</form>
<?php if (!$courses): ?>
  <div class="card empty"><?= brand_icon('courses', 140) ?><h3>No courses found</h3><p class="muted">Try a different filter, or ask your administrator to assign courses to you.</p></div>
<?php else: ?>
  <div class="course-grid"><?php foreach ($courses as $c): ?><?= \ArsLms\Core\View::partial('partials/course_card', ['c' => $c]) ?><?php endforeach; ?></div>
<?php endif; ?>

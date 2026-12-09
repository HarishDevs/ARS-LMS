<?php $title = 'Notifications'; ?>
<div class="row between"><h1>Notifications</h1>
  <form method="post" action="<?= e(url('/notifications/read')) ?>"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Mark all as read</button></form></div>
<?php if (!$items): ?>
  <div class="card empty"><?= brand_icon('notifications', 140) ?><h3>You're all caught up</h3><p class="muted">Assignments, reminders and results will show up here.</p></div>
<?php else: ?>
  <div class="card flush"><?php foreach ($items as $n): ?>
    <div class="notice<?= $n['read_at'] ? '' : ' unread' ?>">
      <div style="flex:1"><strong><?= e($n['title']) ?></strong><div class="muted"><?= e($n['body']) ?></div><div class="small muted"><?= e(fdatetime($n['created_at'])) ?></div></div>
      <?php if ($n['url']): ?><form method="post" action="<?= e(url('/notifications/read')) ?>"><?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$n['id'] ?>"><input type="hidden" name="next" value="<?= e($n['url']) ?>"><button class="btn btn-ghost btn-sm">Open</button></form><?php endif; ?>
    </div><?php endforeach; ?></div>
<?php endif; ?>

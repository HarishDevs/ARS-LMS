<?php $id = (int)$c['id']; $act = fn($path, $label, $confirm = '', $cls = 'btn-ghost') => '<form method="post" action="' . e(url($path)) . '"' . ($confirm ? ' data-confirm="' . e($confirm) . '"' : '') . '>' . csrf_field() . '<button class="btn ' . $cls . ' btn-sm">' . $label . '</button></form>'; ?>
<p class="small"><a href="<?= e(url('/admin/courses')) ?>">← Courses</a></p>
<div class="row between" style="align-items:flex-start"><div><div class="row" style="gap:6px"><?= status_badge($c['status']) ?><?= badge('Version ' . (int)$c['current_version'], 'neutral') ?></div>
  <h2 style="margin:8px 0 2px"><?= e($c['title']) ?></h2><div class="muted"><?= e($c['code']) ?> · <?= (int)$stats['enrolled'] ?> enrolled · <?= (int)$stats['completed'] ?> completed</div></div>
  <div class="row"><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/courses/' . $id . '/edit')) ?>"><?= icon('edit', 16) ?> Details</a>
    <?php if (can('assignments.manage')): ?><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/courses/' . $id . '/access')) ?>">Access</a><?php endif; ?>
    <?php if (can('assessments.manage')): ?><a class="btn btn-ghost btn-sm" href="<?= e(url('/admin/courses/' . $id . '/assessments')) ?>">Assessments</a><?php endif; ?>
    <a class="btn btn-ghost btn-sm" href="<?= e(url('/course/' . $id)) ?>">Preview</a>
    <?php if (can('courses.publish')): ?><?= $c['status'] === 'published' ? $act("/admin/courses/$id/status?to=archived", 'Archive', 'Archive this course? Learners lose access.') . $act("/admin/courses/$id/status?to=draft", 'Unpublish') : $act("/admin/courses/$id/status?to=published", 'Publish', '', 'btn') ?><?php endif; ?></div></div>

<section class="section"><h2>Modules &amp; lessons</h2>
<?php foreach ($modules as $m): ?>
  <div class="card flush" style="margin-bottom:14px"><div class="module-title row between"><span><?= e($m['title']) ?></span>
    <span class="row" style="gap:4px"><?= $act("/admin/courses/$id/move/module/{$m['id']}/up", '↑') ?><?= $act("/admin/courses/$id/move/module/{$m['id']}/down", '↓') ?><?= $act("/admin/courses/$id/modules/{$m['id']}/delete", 'Delete', 'Delete this module and its lessons?') ?></span></div>
    <?php foreach ($by[$m['id']] ?? [] as $l): ?>
      <div class="row between" style="padding:10px 16px;border-top:1px solid var(--border)"><div><a href="<?= e(url('/admin/lessons/' . $l['id'])) ?>"><?= e($l['title']) ?></a> <?= status_badge($l['status']) ?> <?= $l['media_status'] ? status_badge($l['media_status']) : badge('No video', 'muted') ?></div>
        <div class="row" style="gap:4px"><?= $act("/admin/courses/$id/move/lesson/{$l['id']}/up", '↑') ?><?= $act("/admin/courses/$id/move/lesson/{$l['id']}/down", '↓') ?></div></div>
    <?php endforeach; ?>
    <form class="row" method="post" action="<?= e(url('/admin/courses/' . $id . '/lessons')) ?>" style="padding:12px 16px;border-top:1px solid var(--border)"><?= csrf_field() ?><input type="hidden" name="module_id" value="<?= (int)$m['id'] ?>">
      <input name="title" placeholder="New lesson title" aria-label="New lesson title" required maxlength="255" style="flex:1;min-width:200px"><button class="btn btn-sm"><?= icon('plus', 16) ?> Add lesson</button></form></div>
<?php endforeach; ?>
  <form class="card row" method="post" action="<?= e(url('/admin/courses/' . $id . '/modules')) ?>"><?= csrf_field() ?><input name="title" placeholder="New module title" aria-label="New module title" required maxlength="255" style="flex:1;min-width:200px"><button class="btn"><?= icon('plus', 16) ?> Add module</button></form></section>

<section class="section card"><h2>Versions</h2><p class="muted small">Creating a new version archives the current structure and increments the version number. Existing certificates and completion history are never altered.</p>
  <form class="row" method="post" action="<?= e(url('/admin/courses/' . $id . '/version')) ?>" data-confirm="Archive v<?= (int)$c['current_version'] ?> and start a new version?"><?= csrf_field() ?><input name="note" placeholder="What changed? (optional)" aria-label="Version note" style="flex:1"><button class="btn btn-ghost">New version</button></form>
  <?php foreach ($versions as $v): ?><div class="small" style="padding:4px 0">v<?= (int)$v['version_no'] ?> · <?= e(fdate($v['created_at'])) ?> <?= e($v['note'] ?? '') ?></div><?php endforeach; ?>
  <?php if (can('courses.delete')): ?><form method="post" action="<?= e(url('/admin/courses/' . $id . '/delete')) ?>" data-confirm="Permanently delete this course and all its lessons and progress?" style="margin-top:14px"><?= csrf_field() ?><button class="btn btn-danger btn-sm"><?= icon('trash', 16) ?> Delete course</button></form><?php endif; ?></section>

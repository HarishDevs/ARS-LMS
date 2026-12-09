<p class="small"><a href="<?= e(url('/admin/courses/' . $course['id'])) ?>">← <?= e($course['title']) ?></a></p>
<div class="grid-2" style="align-items:flex-start">
  <form class="card" method="post" action="<?= e(url('/admin/lessons/' . $l['id'])) ?>"><?= csrf_field() ?><h3>Lesson details</h3>
    <div class="field"><label for="title">Title</label><input id="title" name="title" value="<?= e($l['title']) ?>" required maxlength="255"></div>
    <div class="field"><label for="description">Description</label><textarea id="description" name="description" rows="4"><?= e($l['description'] ?? '') ?></textarea></div>
    <div class="field"><label for="module_id">Module</label><select id="module_id" name="module_id"><?php foreach ($modules as $m): ?><option value="<?= (int)$m['id'] ?>"<?= (int)$l['module_id'] === (int)$m['id'] ? ' selected' : '' ?>><?= e($m['title']) ?></option><?php endforeach; ?></select></div>
    <?php if ((int)$l['duration_seconds'] === 0): ?><div class="field"><label for="duration_minutes">Duration (minutes)</label><input id="duration_minutes" name="duration_minutes" type="number" min="0"><div class="hint">Auto-detected when the video worker processes the file; set manually until then.</div></div><?php else: ?><p class="small muted">Duration: <?= e(fdur((int)$l['duration_seconds'])) ?></p><?php endif; ?>
    <div class="field"><label for="status">Status</label><select id="status" name="status"><option value="draft"<?= $l['status'] === 'draft' ? ' selected' : '' ?>>Draft</option><option value="published"<?= $l['status'] === 'published' ? ' selected' : '' ?>>Published</option></select></div>
    <div class="row"><button class="btn">Save lesson</button></div>
    <p style="margin-top:12px"><button class="btn btn-danger btn-sm" form="lesson-del"><?= icon('trash', 16) ?> Delete lesson</button></p></form>
  <form id="lesson-del" method="post" action="<?= e(url('/admin/lessons/' . $l['id'] . '/delete')) ?>" data-confirm="Delete this lesson and learner progress on it?" hidden><?= csrf_field() ?></form>
  <div>
    <div class="card"><h3>Video</h3>
      <?php if ($l['media_asset_id']): ?><p><?= e($l['original_name']) ?> <?= status_badge($l['media_status']) ?></p><?php if ($l['error_message']): ?><p class="small muted"><?= e($l['error_message']) ?></p><?php endif; ?><?php else: ?><p class="muted">No video uploaded.</p><?php endif; ?>
      <?php if (can('media.upload')): ?><form method="post" enctype="multipart/form-data" action="<?= e(url('/admin/lessons/' . $l['id'] . '/video')) ?>"><?= csrf_field() ?>
        <div class="field"><label for="video">Upload / replace video (MP4, WebM, MOV, MKV · max <?= (int)$maxMb ?> MB)</label><input id="video" type="file" name="video" accept="video/*" required><div class="hint">Server PHP limit: <?= e($phpLimit) ?>. Videos are stored privately and never directly downloadable.</div></div><button class="btn"><?= icon('upload', 16) ?> Upload</button></form><?php endif; ?></div>
    <div class="card" style="margin-top:16px"><h3>Documents &amp; captions</h3>
      <?php foreach ($resources as $r): ?><div class="row between" style="padding:4px 0"><span><?= e($r['title']) ?> <span class="small muted"><?= e($r['kind']) ?><?= $r['language'] ? ' · ' . e($r['language']) : '' ?></span></span>
        <form method="post" action="<?= e(url('/admin/lessons/' . $l['id'] . '/resources/' . $r['id'] . '/delete')) ?>"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Remove</button></form></div><?php endforeach; ?>
      <?php if (can('media.upload')): ?><form method="post" enctype="multipart/form-data" action="<?= e(url('/admin/lessons/' . $l['id'] . '/resources')) ?>" style="margin-top:10px"><?= csrf_field() ?>
        <div class="grid-2"><div class="field"><label for="kind">Type</label><select id="kind" name="kind"><option value="document">Document (PDF, DOCX, PPTX, XLSX, TXT)</option><option value="caption">Caption (VTT / SRT)</option></select></div>
          <div class="field"><label for="language">Caption language</label><input id="language" name="language" placeholder="en" maxlength="10"></div></div>
        <div class="field"><label for="rtitle">Title</label><input id="rtitle" name="title" maxlength="255"></div>
        <div class="field"><label for="file">File</label><input id="file" type="file" name="file" required></div><button class="btn btn-ghost">Add</button></form><?php endif; ?></div>
  </div>
</div>

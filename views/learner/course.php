<?php $title = $course['title']; $pct = (float)($enr['progress_pct'] ?? 0); $locked = !$access['allowed']; ?>
<p class="small"><a href="<?= e(url('/courses')) ?>">← My courses</a></p>
<div class="row between" style="align-items:flex-start">
  <div style="flex:1;min-width:260px">
    <div class="row" style="gap:6px"><?= $access['mandatory'] ? badge('Mandatory', 'danger') : '' ?><?= status_badge($enr['status'] ?? 'not_started') ?><?= badge(ucfirst($course['difficulty']), 'neutral') ?></div>
    <h1 style="margin-top:8px"><?= e($course['title']) ?></h1>
    <p class="muted"><?= e($course['code']) ?><?= $course['category'] ? ' · ' . e($course['category']) : '' ?><?= $course['trainer'] ? ' · Trainer: ' . e($course['trainer']) : '' ?><?= $course['duration_minutes'] ? ' · ' . (int)$course['duration_minutes'] . ' min' : '' ?><?= $access['due_at'] ? ' · Due ' . e(fdate($access['due_at'])) : '' ?></p>
    <p><?= nl2br(e($course['description'] ?? '')) ?></p>
  </div>
  <div class="card" style="min-width:240px">
    <div class="small muted">Your progress</div>
    <div style="font-size:1.8rem;font-weight:800;color:var(--link)"><?= (int)$pct ?>%</div>
    <div class="progress" role="progressbar" aria-valuenow="<?= (int)$pct ?>" aria-valuemin="0" aria-valuemax="100"><span id="course-progress" style="width:<?= $pct ?>%"></span></div>
    <?php if (!$locked && $resume): ?><a class="btn btn-block" style="margin-top:14px" href="<?= e(url('/lesson/' . $resume['lesson_id'])) ?>"><?= icon('play', 16) ?> Resume</a><?php endif; ?>
    <?php if ($cert): ?><a class="btn btn-ghost btn-block" style="margin-top:10px" target="_blank" rel="noopener" href="<?= e(url('/certificate/' . $cert['certificate_uid'] . '.pdf')) ?>"><?= icon('award', 16) ?> Certificate</a><?php endif; ?>
  </div>
</div>

<?php if ($locked): ?>
  <div class="alert alert-info" role="status"><?= icon('lock', 16) ?> <strong>Locked.</strong> Complete the prerequisite course(s) first:
    <?php foreach ($prereq as $p): ?> <a href="<?= e(url('/course/' . $p['id'])) ?>"><?= e($p['title']) ?></a><?php endforeach; ?></div>
<?php endif; ?>

<section class="section"><h2>Course content</h2>
<?php if (!$modules): ?><div class="card empty"><?= brand_icon('video', 120) ?><p class="muted">No lessons have been published yet.</p></div><?php endif; ?>
<?php foreach ($modules as $m): $ls = $byModule[$m['id']] ?? []; if (!$ls && !$staff) continue; ?>
  <div class="card flush" style="margin-bottom:14px">
    <div class="module-title"><?= e($m['title']) ?></div>
    <?php foreach ($ls as $l): ?>
      <div class="row between" style="padding:12px 16px;border-bottom:1px solid var(--border)">
        <div><?php if ($locked): ?><?= icon('lock', 16) ?> <?= e($l['title']) ?><?php else: ?><a href="<?= e(url('/lesson/' . $l['id'])) ?>"><?= icon('play', 16) ?> <?= e($l['title']) ?></a><?php endif; ?>
          <?= $l['status'] !== 'published' ? badge('Draft', 'muted') : '' ?></div>
        <div class="small muted"><?= e(fdur((int)$l['duration_seconds'])) ?> <?= $l['done'] ? badge('Done', 'success') : '' ?></div>
      </div>
    <?php endforeach; ?>
  </div>
<?php endforeach; ?></section>

<?php if ($assessments): ?>
<section class="section"><h2>Assessments</h2>
  <?php foreach ($assessments as $a): ?>
  <div class="card row between" style="margin-bottom:12px">
    <div><strong><?= e($a['title']) ?></strong><div class="small muted">Pass mark <?= (float)$a['pass_pct'] ?>% · <?= (int)$a['used'] ?>/<?= (int)$a['max_attempts'] ?: '∞' ?> attempts<?= $a['best'] !== null ? ' · Best ' . (float)$a['best'] . '%' : '' ?><?= $a['time_limit_minutes'] ? ' · ' . (int)$a['time_limit_minutes'] . ' min' : '' ?></div></div>
    <div class="row"><?= $a['passed'] ? badge('Passed', 'success') : '' ?><a class="btn btn-sm" href="<?= e(url('/assessment/' . $a['id'])) ?>"><?= icon('check', 16) ?> Open</a></div>
  </div><?php endforeach; ?></section>
<?php endif; ?>

<?php if (($enr['status'] ?? '') === 'completed'): ?>
<section class="section card"><h2>Rate this course</h2>
  <form method="post" action="<?= e(url('/course/' . $course['id'] . '/feedback')) ?>"><?= csrf_field() ?>
    <div class="row"><div><label for="rating">Rating</label><select id="rating" name="rating" style="width:auto"><?php for ($i = 5; $i >= 1; $i--): ?><option value="<?= $i ?>"<?= ($feedback['rating'] ?? 5) == $i ? ' selected' : '' ?>><?= $i ?> / 5</option><?php endfor; ?></select></div>
    <div style="flex:1;min-width:220px"><label for="comment">Comments (optional)</label><input id="comment" name="comment" type="text" maxlength="1000" value="<?= e($feedback['comment'] ?? '') ?>"></div>
    <div style="align-self:flex-end"><button class="btn">Submit</button></div></div></form></section>
<?php endif; ?>

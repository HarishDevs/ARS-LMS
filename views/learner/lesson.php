<?php $title = $lesson['title']; $scripts = ['assets/vendor/hls.min.js', 'assets/js/player.js']; ?>
<p class="small"><a href="<?= e(url('/course/' . $lesson['course_id'])) ?>">← <?= e($lesson['course_title']) ?></a></p>
<div class="player-layout">
  <div>
    <div id="player-root" data-base="<?= e(base_path()) ?>" data-lesson="<?= (int)$lesson['id'] ?>" data-next="<?= $next ? e(url('/lesson/' . $next['id'])) : '' ?>" data-csrf="<?= e(\ArsLms\Core\Csrf::token()) ?>">
      <div class="player-box">
        <video id="player" controls playsinline preload="metadata" controlslist="nodownload noremoteplayback" disablepictureinpicture crossorigin="use-credentials"></video>
        <div class="watermark" id="watermark" aria-hidden="true"></div>
        <div class="player-msg show" id="player-msg" role="status"><div><img src="<?= e(\ArsLms\Brand::url('APP_ICON')) ?>" width="72" height="72" alt="" style="border-radius:16px;margin-bottom:10px"><p id="player-msg-text">Preparing secure playback…</p><button class="btn" id="player-msg-btn" type="button" hidden></button></div></div>
      </div>
    </div>
    <div class="row between" style="margin:14px 0">
      <h1 style="margin:0"><?= e($lesson['title']) ?></h1>
      <div class="row" role="group" aria-label="Playback speed"><span class="small muted">Speed</span>
        <?php foreach (['0.75', '1', '1.25', '1.5', '2'] as $sp): ?><button type="button" class="btn btn-ghost btn-sm" data-speed="<?= $sp ?>" aria-pressed="<?= $sp === '1' ? 'true' : 'false' ?>"><?= $sp ?>×</button><?php endforeach; ?></div>
    </div>
    <p class="muted"><?= nl2br(e($lesson['description'] ?? '')) ?></p>
    <div class="row"><?php if ($prev): ?><a class="btn btn-ghost" href="<?= e(url('/lesson/' . $prev['id'])) ?>">‹ Previous</a><?php endif; ?><?php if ($next): ?><a class="btn" href="<?= e(url('/lesson/' . $next['id'])) ?>">Next lesson ›</a><?php endif; ?></div>
    <?php if ($resources): ?><div class="card" style="margin-top:18px"><h3>Supporting documents</h3>
      <?php foreach ($resources as $r): ?><div class="row between" style="padding:6px 0"><span><?= icon('log', 16) ?> <?= e($r['title']) ?></span><a class="btn btn-ghost btn-sm" href="<?= e(url('/resource/' . $r['id'])) ?>"><?= icon('download', 16) ?> Download</a></div><?php endforeach; ?></div><?php endif; ?>
  </div>
  <aside class="card flush playlist" aria-label="Lesson playlist">
    <?php $lastMod = null; foreach ($playlist as $p): if ($lastMod !== $p['module_id']) { $lastMod = $p['module_id']; ?><div class="module-title"><?= e($p['module_title']) ?></div><?php } ?>
      <a href="<?= e(url('/lesson/' . $p['id'])) ?>" aria-current="<?= (int)$p['id'] === (int)$lesson['id'] ? 'true' : 'false' ?>">
        <span><?= icon('play', 16) ?></span><span style="flex:1"><?= e($p['title']) ?><br><span class="small muted"><?= e(fdur((int)$p['duration_seconds'])) ?></span></span>
        <span class="done-mark" <?= $p['done'] ? '' : 'hidden' ?>><?= icon('check', 18) ?></span></a>
    <?php endforeach; ?>
  </aside>
</div>

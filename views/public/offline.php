<?php $title = 'Offline'; ?>
<div class="card center">
  <img src="<?= e(\ArsLms\Brand::url('SPLASH_SCREEN')) ?>" width="270" height="480" alt="" style="max-height:340px;width:auto;border-radius:12px" decoding="async">
  <h1 style="margin-top:14px">You are offline</h1>
  <p class="muted">Reconnect to continue. Courses and videos need a connection and are never stored on your device.</p>
  <button class="btn" type="button" data-reload>Try again</button>
</div>

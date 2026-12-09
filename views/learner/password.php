<?php $title = 'Change password'; ?>
<div style="max-width:480px;margin:0 auto">
  <h1>Change password</h1>
  <?php if (!empty($forced)): ?><div class="alert alert-info" role="status">For your security you must choose a new password before continuing.</div><?php endif; ?>
  <?php foreach (($errors ?? []) as $er): ?><div class="alert alert-error" role="alert"><?= e($er) ?></div><?php endforeach; ?>
  <form class="card" method="post" action="<?= e(url('/account/password')) ?>"><?= csrf_field() ?>
    <div class="field"><label for="current">Current password</label><input id="current" name="current" type="password" autocomplete="current-password" required></div>
    <div class="field"><label for="password">New password</label><input id="password" name="password" type="password" autocomplete="new-password" required><div class="hint">At least 10 characters with upper-case, lower-case and a digit.</div></div>
    <div class="field"><label for="confirm">Confirm new password</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" required></div>
    <button class="btn">Update password</button>
  </form>
</div>

<?php $title = 'Choose a new password'; ?>
<div class="card">
  <h1>Choose a new password</h1>
  <?php foreach (($errors ?? []) as $er): ?><div class="alert alert-error" role="alert"><?= e($er) ?></div><?php endforeach; ?>
  <form method="post" action="<?= e(url('/reset/' . $token)) ?>"><?= csrf_field() ?>
    <div class="field"><label for="password">New password</label><input id="password" name="password" type="password" autocomplete="new-password" required>
      <div class="hint">At least 10 characters with upper-case, lower-case and a digit.</div></div>
    <div class="field"><label for="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" required></div>
    <button class="btn btn-block">Update password</button>
  </form>
</div>

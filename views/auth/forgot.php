<?php $title = 'Forgot password'; ?>
<div class="card">
  <h1>Reset your password</h1>
  <?php if (!empty($sent)): ?>
    <div class="alert alert-success" role="status">If an active account exists for that email, a reset link has been sent. It expires in 1 hour.</div>
    <a class="btn btn-ghost btn-block" href="<?= e(url('/login')) ?>">Back to sign in</a>
  <?php else: ?>
    <p class="muted">Enter your work email and we will send you a reset link.</p>
    <form method="post" action="<?= e(url('/forgot')) ?>"><?= csrf_field() ?>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required autofocus></div>
      <button class="btn btn-block">Send reset link</button>
    </form>
    <p class="center small" style="margin-top:14px"><a href="<?= e(url('/login')) ?>">Back to sign in</a></p>
  <?php endif; ?>
</div>

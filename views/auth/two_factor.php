<?php $title = 'Two-factor verification'; ?>
<div class="card">
  <h1>Verification code</h1>
  <p class="muted">Enter the 6-digit code from your authenticator app.</p>
  <?php if (!empty($error)): ?><div class="alert alert-error" role="alert"><?= e($error) ?></div><?php endif; ?>
  <form method="post" action="<?= e(url('/login/2fa')) ?>"><?= csrf_field() ?>
    <div class="field"><label for="code">Code</label><input id="code" name="code" type="text" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" autocomplete="one-time-code" required autofocus></div>
    <button class="btn btn-block">Verify</button>
  </form>
  <p class="center small" style="margin-top:14px"><a href="<?= e(url('/login')) ?>">Back to sign in</a></p>
</div>

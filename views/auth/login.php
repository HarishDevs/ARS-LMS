<?php $title = 'Sign in'; ?>
<div class="card">
  <h1>Sign in</h1>
  <p class="muted">Welcome to <?= e(\ArsLms\Brand::get('APP_FULL_NAME')) ?>. Use your work email or employee ID.</p>
  <?php if (!empty($error)): ?><div class="alert alert-error" role="alert"><?= e($error) ?></div><?php endif; ?>
  <form method="post" action="<?= e(url('/login')) ?>" autocomplete="on">
    <?= csrf_field() ?>
    <div class="field"><label for="identifier">Email or Employee ID</label>
      <input id="identifier" name="identifier" type="text" value="<?= e($identifier ?? '') ?>" autocomplete="username" required autofocus></div>
    <div class="field"><label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required></div>
    <button class="btn btn-block" type="submit"><?= icon('lock', 18) ?> Sign in</button>
  </form>
  <p class="center small" style="margin:16px 0 0"><a href="<?= e(url('/forgot')) ?>">Forgot password?</a></p>
</div>
<p class="center small" style="margin-top:14px"><button type="button" id="install-btn" class="btn btn-ghost btn-sm" hidden>Install <?= e(app_name()) ?> app</button></p>
<p class="center small muted" id="ios-install-hint" hidden>iPhone/iPad: tap <strong>Share</strong> then <strong>Add to Home Screen</strong> to install <?= e(app_name()) ?>.</p>

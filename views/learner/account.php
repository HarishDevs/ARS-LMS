<?php $title = 'My account'; ?>
<h1>My account</h1>
<div class="grid-2">
  <div class="card"><h2>Profile</h2>
    <dl class="stack" style="margin:0"><div><dt class="small muted">Name</dt><dd style="margin:0"><?= e($u['name']) ?></dd></div>
      <div><dt class="small muted">Employee ID</dt><dd style="margin:0"><?= e($u['employee_id']) ?></dd></div>
      <div><dt class="small muted">Email</dt><dd style="margin:0"><?= e($u['email']) ?></dd></div>
      <div><dt class="small muted">Mobile</dt><dd style="margin:0"><?= e($u['mobile'] ?: '—') ?></dd></div></dl>
    <p style="margin-top:16px"><a class="btn btn-ghost" href="<?= e(url('/account/password')) ?>"><?= icon('lock', 16) ?> Change password</a></p>
    <?php if (can_any('courses.view_all', 'users.view', 'reports.view', 'settings.manage', 'audit.view')): ?><p><a class="btn btn-ghost" href="<?= e(url('/admin')) ?>"><?= icon('shield', 16) ?> Admin area</a></p><?php endif; ?>
    <p class="row"><button type="button" id="install-btn" class="btn btn-ghost btn-sm" hidden>Install <?= e(app_name()) ?> app</button></p>
    <p class="small muted" id="ios-install-hint" hidden>iPhone/iPad: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.</p>
  </div>
  <div class="card" id="2fa"><h2>Two-factor authentication</h2>
    <?php if ($u['two_factor_enabled']): ?>
      <p><?= badge('Enabled', 'success') ?></p>
      <form method="post" action="<?= e(url('/account/2fa/disable')) ?>" data-confirm="Disable two-factor authentication?"><?= csrf_field() ?>
        <div class="field"><label for="pw2">Confirm password</label><input id="pw2" type="password" name="password" required autocomplete="current-password"></div>
        <button class="btn btn-danger">Disable</button></form>
    <?php elseif ($setup): ?>
      <p>Add this account to your authenticator app using the key below, then enter the 6-digit code.</p>
      <p><code style="word-break:break-all;font-size:1.05rem"><?= e($setup['secret']) ?></code></p>
      <p class="small muted">Account: <?= e($u['email']) ?> · Issuer: <?= e(app_name()) ?></p>
      <form method="post" action="<?= e(url('/account/2fa/enable')) ?>"><?= csrf_field() ?>
        <div class="field"><label for="code">Code</label><input id="code" name="code" inputmode="numeric" maxlength="7" required></div><button class="btn">Enable</button></form>
    <?php else: ?>
      <p class="muted">Protect your account with a time-based one-time code.</p>
      <form method="post" action="<?= e(url('/account/2fa/setup')) ?>"><?= csrf_field() ?><button class="btn btn-ghost">Set up</button></form>
    <?php endif; ?>
  </div>
</div>
<section class="section card"><h2>Active sessions</h2>
  <div class="table-wrap"><table><thead><tr><th>Device</th><th>IP</th><th>Last active</th><th></th></tr></thead><tbody>
  <?php foreach ($sessions as $s): $cur = $s['session_hash'] === $current; ?>
    <tr><td class="small"><?= e(mb_substr((string)$s['user_agent'], 0, 70)) ?></td><td><?= e($s['ip_address']) ?></td><td><?= e(fdatetime($s['last_seen_at'])) ?></td>
      <td><?php if ($cur): ?><?= badge('This device', 'success') ?><?php else: ?><form method="post" action="<?= e(url('/account/sessions/' . $s['id'] . '/revoke')) ?>"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Sign out</button></form><?php endif; ?></td></tr>
  <?php endforeach; ?></tbody></table></div></section>
<section class="section card"><h2>Recent sign-in activity</h2>
  <div class="table-wrap"><table><thead><tr><th>When</th><th>IP</th><th>Result</th></tr></thead><tbody>
  <?php foreach ($history as $h): ?><tr><td><?= e(fdatetime($h['created_at'])) ?></td><td><?= e($h['ip_address']) ?></td><td><?= $h['success'] ? badge('Success', 'success') : badge(ucwords(str_replace('_', ' ', (string)$h['reason'])), 'danger') ?></td></tr><?php endforeach; ?></tbody></table></div></section>

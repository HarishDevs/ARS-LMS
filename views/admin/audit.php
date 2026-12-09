<div class="row between" style="margin-bottom:14px">
  <div class="row"><a class="btn <?= $tab === 'audit' ? '' : 'btn-ghost' ?>" href="<?= e(url('/admin/audit')) ?>">Admin actions</a><a class="btn <?= $tab === 'logins' ? '' : 'btn-ghost' ?>" href="<?= e(url('/admin/audit?tab=logins')) ?>">Sign-ins</a></div>
  <form class="row" method="get" action="<?= e(url('/admin/audit')) ?>" role="search"><input type="hidden" name="tab" value="<?= e($tab) ?>"><input type="search" name="q" value="<?= e($q) ?>" placeholder="Search" aria-label="Search"><button class="btn btn-ghost">Search</button></form></div>
<div class="card flush table-wrap"><table>
<?php if ($tab === 'logins'): ?><thead><tr><th>When</th><th>Identifier</th><th>IP</th><th>Result</th><th>Device</th></tr></thead><tbody>
  <?php foreach ($rows as $r): ?><tr><td class="small"><?= e(fdatetime($r['created_at'])) ?></td><td><?= e($r['identifier']) ?></td><td><?= e($r['ip_address']) ?></td><td><?= $r['success'] ? badge('Success', 'success') : badge((string)$r['reason'], 'danger') ?></td><td class="small"><?= e(mb_substr((string)$r['user_agent'], 0, 60)) ?></td></tr><?php endforeach; ?>
<?php else: ?><thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th><th>IP</th></tr></thead><tbody>
  <?php foreach ($rows as $r): ?><tr><td class="small"><?= e(fdatetime($r['created_at'])) ?></td><td><?= e($r['name'] ?? 'system') ?></td><td><strong><?= e($r['action']) ?></strong></td><td class="small"><?= e(trim(($r['entity_type'] ?? '') . ' ' . ($r['entity_id'] ?? ''))) ?></td><td class="small"><?= e(mb_substr((string)$r['details'], 0, 90)) ?></td><td class="small"><?= e($r['ip_address']) ?></td></tr><?php endforeach; ?>
<?php endif; ?>
<?php if (!$rows): ?><tr><td colspan="6" class="center muted" style="padding:24px">No records.</td></tr><?php endif; ?></tbody></table></div>
<?= pager($page, $pages, url('/admin/audit') . '?' . http_build_query(['tab' => $tab, 'q' => $q])) ?>

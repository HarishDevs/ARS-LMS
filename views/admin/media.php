<div class="alert alert-info" role="note">Videos are playable as soon as they upload. A background worker (<code>php bin/worker.php</code>) converts them to encrypted HLS; until then the protected PHP stream is used.</div>
<div class="card flush table-wrap"><table><thead><tr><th>File</th><th>Lessons</th><th>Size</th><th>Status</th><th>Uploaded</th><th></th></tr></thead><tbody>
<?php foreach ($rows as $m): ?><tr><td><?= e($m['original_name']) ?></td><td class="small"><?= e($m['lessons'] ?? '—') ?></td><td><?= e(round($m['size_bytes'] / 1048576, 1)) ?> MB</td>
  <td><?= status_badge($m['status']) ?><?php if ($m['error_message']): ?><div class="small muted"><?= e(mb_substr($m['error_message'], 0, 100)) ?></div><?php endif; ?></td><td class="small"><?= e(fdatetime($m['created_at'])) ?></td>
  <td><?php if ($m['status'] === 'failed'): ?><form method="post" action="<?= e(url('/admin/media/' . $m['id'] . '/retry')) ?>"><?= csrf_field() ?><button class="btn btn-ghost btn-sm">Retry</button></form><?php endif; ?></td></tr>
<?php endforeach; if (!$rows): ?><tr><td colspan="6" class="center muted" style="padding:24px">No uploads yet.</td></tr><?php endif; ?></tbody></table></div>
<?= pager($page, $pages, url('/admin/media')) ?>

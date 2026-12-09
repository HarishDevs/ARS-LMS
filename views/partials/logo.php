<?php
use ArsLms\Brand;

/**
 * Brand logo for the current theme. Both variants are rendered; CSS shows the right one (.logo-on-light / .logo-on-dark).
 * $variant 'light' = surface is light/themed (header, auth card); 'dark' = always-dark surface (admin sidebar) -> dark artwork only.
 * Width/height attributes reserve space (no layout shift); CSS keeps aspect ratio (height:auto) so the artwork is never stretched.
 */
$variant = $variant ?? 'light';
$cls = $cls ?? '';
[$lw, $lh] = Brand::get('LOGO_HORIZONTAL_SIZE');
[$dw, $dh] = Brand::get('LOGO_DARK_SIZE');
$alt = Brand::get('APP_FULL_NAME');
$eager = !empty($eager);
?>
<?php if ($variant === 'dark'): ?>
<img class="logo <?= e($cls) ?>" src="<?= e(Brand::url('LOGO_DARK')) ?>" width="<?= $dw ?>" height="<?= $dh ?>" alt="<?= e($alt) ?>" decoding="async"<?= $eager ? ' fetchpriority="high"' : '' ?>>
<?php else: ?>
<img class="logo logo-on-light <?= e($cls) ?>" src="<?= e(Brand::url('LOGO_HORIZONTAL')) ?>" width="<?= $lw ?>" height="<?= $lh ?>" alt="<?= e($alt) ?>" decoding="async"<?= $eager ? ' fetchpriority="high"' : '' ?>>
<img class="logo logo-on-dark <?= e($cls) ?>" src="<?= e(Brand::url('LOGO_DARK')) ?>" width="<?= $dw ?>" height="<?= $dh ?>" alt="" aria-hidden="true" decoding="async">
<?php endif; ?>

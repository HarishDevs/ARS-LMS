<?php
use ArsLms\Brand;

/** @var string|null $title  @var string|null $desc */
$pageTitle = isset($title) && $title ? $title . ' · ' . app_name() : app_name() . ' — ' . Brand::get('APP_FULL_NAME');
$pageDesc = $desc ?? Brand::get('APP_DESCRIPTION');
$ogImage = rtrim((string)\ArsLms\Core\Env::get('APP_URL', ''), '/') . Brand::url('OG_IMAGE');
?>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?= e($pageTitle) ?></title>
<meta name="description" content="<?= e($pageDesc) ?>">
<meta name="application-name" content="<?= e(Brand::get('APP_NAME')) ?>">
<meta name="theme-color" content="<?= e(Brand::get('THEME_COLOR')) ?>" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="<?= e(Brand::get('BACKGROUND_COLOR')) ?>" media="(prefers-color-scheme: dark)">
<meta name="robots" content="noindex, nofollow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="<?= e(Brand::get('APP_FULL_NAME')) ?>">
<meta property="og:title" content="<?= e($pageTitle) ?>">
<meta property="og:description" content="<?= e($pageDesc) ?>">
<meta property="og:image" content="<?= e($ogImage) ?>">
<meta property="og:image:width" content="1536"><meta property="og:image:height" content="1024">
<meta name="twitter:card" content="summary_large_image">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="<?= e(Brand::get('APP_SHORT_NAME')) ?>">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="icon" href="<?= e(Brand::url('FAVICON')) ?>" sizes="any">
<link rel="icon" type="image/png" sizes="16x16" href="<?= e(Brand::url('FAVICON_16')) ?>">
<link rel="icon" type="image/png" sizes="32x32" href="<?= e(Brand::url('FAVICON_32')) ?>">
<link rel="icon" type="image/png" sizes="48x48" href="<?= e(Brand::url('FAVICON_48')) ?>">
<link rel="apple-touch-icon" sizes="180x180" href="<?= e(Brand::url('APPLE_TOUCH_ICON')) ?>">
<link rel="manifest" href="<?= e(url('/manifest.webmanifest')) ?>">
<script src="<?= e(asset('assets/js/theme.js')) ?>"></script>
<link rel="stylesheet" href="<?= e(asset('assets/css/app.css')) ?>">
<style>:root{--brand-primary:<?= e(Brand::get('BRAND_PRIMARY_COLOR')) ?>;--brand-deep:<?= e(Brand::get('BRAND_DEEP_COLOR')) ?>;--brand-secondary:<?= e(Brand::get('BRAND_SECONDARY_COLOR')) ?>;--brand-accent:<?= e(Brand::get('BRAND_ACCENT_COLOR')) ?>;--brand-silver:<?= e(Brand::get('BRAND_SILVER')) ?>;--brand-text:<?= e(Brand::get('BRAND_TEXT')) ?>;--brand-bg:<?= e(Brand::get('BRAND_BG')) ?>}</style>

<?php
declare(strict_types=1);

/**
 * CENTRAL BRAND CONFIGURATION — the only place names, asset paths and brand colours are defined.
 * Paths are relative to public/ (see docs/BRANDING.md for the asset map). Change here, everywhere updates.
 * `app.name` in the settings table (Admin > Settings) may override APP_NAME at runtime.
 */
$b = 'assets/branding';

return [
    'APP_NAME'       => 'ARS LMS',
    'APP_FULL_NAME'  => 'ARS Learning Management System',
    'APP_SHORT_NAME' => 'ARS LMS',
    'APP_TAGLINE'    => 'Learn · Develop · Excel',
    'APP_DESCRIPTION' => 'ARS LMS — the ARS Learning Management System for courses, protected video training, assessments and certificates.',

    // Logos (each has its own background baked in: *_LIGHT is a white card, *_DARK is a deep-blue card)
    'LOGO_HORIZONTAL' => "$b/logos/ars_lms_horizontal_light.png",   // 2000x475  - header on light surfaces
    'LOGO_LIGHT'      => "$b/logos/ars_lms_horizontal_light.png",   // alias: use on light backgrounds
    'LOGO_DARK'       => "$b/logos/ars_lms_horizontal_dark.png",    // 2000x495  - header/sidebar on dark surfaces
    'LOGO_PRIMARY'    => "$b/logos/ars_lms_primary_full.png",       // 1536x1024 - hero / login artwork (blue)
    'LOGO_STACKED'    => "$b/logos/ars_lms_stacked_light.png",      // 1024x1024 - light square
    'LOGO_CIRCULAR'   => "$b/logos/ars_lms_circular_profile.png",   // 1024x1024 - profile / social
    'LOGO_HORIZONTAL_SIZE' => [2000, 475],
    'LOGO_DARK_SIZE'       => [2000, 495],
    'LOGO_PRIMARY_SIZE'    => [1536, 1024],

    // App / PWA
    'APP_ICON'        => "$b/app/icon-192.png",
    'APP_ICON_MASTER' => "$b/app/ars_lms_app_icon_master.png",
    'APP_ICONS'       => [ // PWA manifest, src relative to public/, sizes
        [72, 'icon-72.png'], [96, 'icon-96.png'], [128, 'icon-128.png'], [144, 'icon-144.png'],
        [152, 'icon-152.png'], [192, 'icon-192.png'], [384, 'icon-384.png'], [512, 'icon-512.png'],
    ],
    'APP_ICON_DIR'    => "$b/app",
    'APPLE_TOUCH_ICON' => "$b/app/icon-180.png",
    'SPLASH_SCREEN'   => "$b/app/ars_lms_splash_mobile.png",        // 1080x1920 - loading / offline / maintenance
    'SPLASH_SIZE'     => [1080, 1920],

    // Favicons
    'FAVICON'     => "$b/favicons/favicon.ico",
    'FAVICON_16'  => "$b/favicons/favicon-16.png",
    'FAVICON_32'  => "$b/favicons/favicon-32.png",
    'FAVICON_48'  => "$b/favicons/favicon-48.png",
    'FAVICON_64'  => "$b/favicons/favicon-64.png",

    // Banners
    'BANNER_DESKTOP' => "$b/banners/ars_lms_website_hero_desktop.png", // 1920x600
    'BANNER_MOBILE'  => "$b/banners/ars_lms_website_banner_mobile.png", // 1280x720
    'OG_IMAGE'       => "$b/logos/ars_lms_primary_full.png",            // 1536x1024 (Open Graph / link previews)

    // Feature icons (512px tiles with a baked-in caption: use them LARGE — cards, empty states, error pages)
    'ICONS' => [
        'courses' => "$b/icons/courses.png", 'video' => "$b/icons/video_lessons.png", 'assessments' => "$b/icons/assessments.png",
        'certificates' => "$b/icons/certificates.png", 'users' => "$b/icons/users.png", 'departments' => "$b/icons/departments.png",
        'roles' => "$b/icons/roles_permissions.png", 'analytics' => "$b/icons/analytics_reports.png",
        'notifications' => "$b/icons/notifications.png", 'settings' => "$b/icons/system_settings.png",
    ],

    // Colour system (WCAG: primary on white = 9.1:1, deep on white = 14:1, accent red on white = 4.6:1 (use for large/graphic only))
    'BRAND_PRIMARY_COLOR'   => '#064A98',
    'BRAND_DEEP_COLOR'      => '#002D67',
    'BRAND_SECONDARY_COLOR' => '#0875D1',
    'BRAND_ACCENT_COLOR'    => '#E51B2A',
    'BRAND_SILVER'          => '#C7D0DA',
    'BRAND_TEXT'            => '#172B45',
    'BRAND_BG'              => '#F4F7FB',
    'THEME_COLOR'           => '#064A98',   // browser chrome / PWA theme_color
    'BACKGROUND_COLOR'      => '#002D67',   // PWA splash background
];

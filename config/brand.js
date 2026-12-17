'use strict';
/**
 * CENTRAL BRAND CONFIGURATION - the only place names, asset paths and brand colours are defined.
 * Paths are relative to public/. `app.name` in the settings table may override APP_NAME at runtime.
 */
const b = 'assets/branding';

module.exports = {
  APP_NAME: 'ARS LMS',
  APP_FULL_NAME: 'ARS Learning Management System',
  APP_SHORT_NAME: 'ARS LMS',
  APP_TAGLINE: 'Learn · Develop · Excel',
  APP_DESCRIPTION: 'ARS LMS — the ARS Learning Management System for courses, protected video training, assessments and certificates.',

  LOGO_HORIZONTAL: `${b}/logos/ars_lms_horizontal_light.png`,
  LOGO_LIGHT: `${b}/logos/ars_lms_horizontal_light.png`,
  LOGO_DARK: `${b}/logos/ars_lms_horizontal_dark.png`,
  LOGO_PRIMARY: `${b}/logos/ars_lms_primary_full.png`,
  LOGO_STACKED: `${b}/logos/ars_lms_stacked_light.png`,
  LOGO_CIRCULAR: `${b}/logos/ars_lms_circular_profile.png`,
  LOGO_HORIZONTAL_SIZE: [2000, 475],
  LOGO_DARK_SIZE: [2000, 495],
  LOGO_PRIMARY_SIZE: [1536, 1024],

  APP_ICON: `${b}/app/icon-192.png`,
  APP_ICON_MASTER: `${b}/app/ars_lms_app_icon_master.png`,
  APP_ICONS: [[72, 'icon-72.png'], [96, 'icon-96.png'], [128, 'icon-128.png'], [144, 'icon-144.png'],
    [152, 'icon-152.png'], [192, 'icon-192.png'], [384, 'icon-384.png'], [512, 'icon-512.png']],
  APP_ICON_DIR: `${b}/app`,
  APPLE_TOUCH_ICON: `${b}/app/icon-180.png`,
  SPLASH_SCREEN: `${b}/app/ars_lms_splash_mobile.png`,
  SPLASH_SIZE: [1080, 1920],

  FAVICON: `${b}/favicons/favicon.ico`,
  FAVICON_16: `${b}/favicons/favicon-16.png`,
  FAVICON_32: `${b}/favicons/favicon-32.png`,
  FAVICON_48: `${b}/favicons/favicon-48.png`,
  FAVICON_64: `${b}/favicons/favicon-64.png`,

  BANNER_DESKTOP: `${b}/banners/ars_lms_website_hero_desktop.png`,
  BANNER_MOBILE: `${b}/banners/ars_lms_website_banner_mobile.png`,
  OG_IMAGE: `${b}/logos/ars_lms_primary_full.png`,

  ICONS: {
    courses: `${b}/icons/courses.png`, video: `${b}/icons/video_lessons.png`, assessments: `${b}/icons/assessments.png`,
    certificates: `${b}/icons/certificates.png`, users: `${b}/icons/users.png`, departments: `${b}/icons/departments.png`,
    roles: `${b}/icons/roles_permissions.png`, analytics: `${b}/icons/analytics_reports.png`,
    notifications: `${b}/icons/notifications.png`, settings: `${b}/icons/system_settings.png`,
  },

  BRAND_PRIMARY_COLOR: '#064A98',
  BRAND_DEEP_COLOR: '#002D67',
  BRAND_SECONDARY_COLOR: '#0875D1',
  BRAND_ACCENT_COLOR: '#E51B2A',
  BRAND_SILVER: '#C7D0DA',
  BRAND_TEXT: '#172B45',
  BRAND_BG: '#F4F7FB',
  THEME_COLOR: '#064A98',
  BACKGROUND_COLOR: '#002D67',
};

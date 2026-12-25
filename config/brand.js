'use strict';
/**
 * CENTRAL BRAND CONFIGURATION - the only place names, asset paths and brand colours are defined.
 * Paths are relative to public/. `app.name` in the settings table may override APP_NAME at runtime.
 */
const b = 'assets/brand'; // drawn by tools/brand-assets.js

module.exports = {
  APP_NAME: 'ARS LMS',
  APP_FULL_NAME: 'ARS Learning Management System',
  APP_SHORT_NAME: 'ARS LMS',
  APP_TAGLINE: 'Learn · Develop · Excel',
  APP_DESCRIPTION: 'ARS LMS — the ARS Learning Management System for courses, protected video training, assessments and certificates.',

  LOGO_HORIZONTAL: `${b}/logo-print.png`, // opaque: embedded in PDFs
  LOGO_LIGHT: `${b}/svg/logo-light.svg`,
  LOGO_DARK: `${b}/svg/logo-dark.svg`,
  LOGO_PRIMARY: `${b}/logo-light.png`,
  LOGO_SIZE: [840, 200],
  HERO: `${b}/svg/hero.svg`,

  APP_ICON: `${b}/icon-192.png`,
  APP_ICONS: [[72, 'icon-72.png'], [96, 'icon-96.png'], [128, 'icon-128.png'], [144, 'icon-144.png'],
    [152, 'icon-152.png'], [192, 'icon-192.png'], [384, 'icon-384.png'], [512, 'icon-512.png']],
  APP_ICON_DIR: b,
  MASKABLE_ICON: `${b}/maskable-512.png`,
  APPLE_TOUCH_ICON: `${b}/apple-180.png`,
  SPLASH_SCREEN: `${b}/splash.png`,
  SPLASH_SIZE: [1080, 1920],

  FAVICON: `${b}/favicon.ico`,
  FAVICON_SVG: `${b}/svg/favicon.svg`,
  FAVICON_16: `${b}/favicon-16.png`,
  FAVICON_32: `${b}/favicon-32.png`,
  FAVICON_48: `${b}/favicon-48.png`,
  FAVICON_64: `${b}/favicon-64.png`,

  BANNER_DESKTOP: `${b}/banner-wide.png`,
  BANNER_MOBILE: `${b}/banner-mobile.png`,
  OG_IMAGE: `${b}/share.png`,

  EMPTY: { courses: `${b}/svg/empty-courses.svg`, page: `${b}/svg/empty-page.svg`, offline: `${b}/svg/empty-offline.svg` },
  COVERS: Object.fromEntries(['safety', 'quality', 'operations', 'technology', 'people', 'general'].map((k) => [k, `${b}/svg/cover-${k}.svg`])),
  ICONS: Object.fromEntries(Object.entries({
    courses: 'courses', video: 'video', assessments: 'assessments', certificates: 'certificates', users: 'users', departments: 'departments',
    roles: 'roles', analytics: 'analytics', notifications: 'notifications', settings: 'settings',
  }).map(([k, v]) => [k, `${b}/svg/icon-${v}.svg`])),

  BRAND_PRIMARY_COLOR: '#0B55B0',
  BRAND_DEEP_COLOR: '#0A2455',
  BRAND_SECONDARY_COLOR: '#2F86E0',
  BRAND_ACCENT_COLOR: '#D81F2A',
  BRAND_SILVER: '#C9D2DF',
  BRAND_TEXT: '#14213A',
  BRAND_BG: '#F3F5F8',
  THEME_COLOR: '#0A2455',
  BACKGROUND_COLOR: '#0A2455',
};

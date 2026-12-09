# ARS LMS — Branding implementation

Source: `ARS_LMS_Brand_Assets (1).zip` (never modified; 35 files copied unchanged into `public/assets/branding/`). Single source of truth in code: `config/brand.php` + `src/Brand.php`. Nothing in the app hard-codes a logo path.

## Identity
Name **ARS LMS** · full name *ARS Learning Management System* · tagline *Learn · Develop · Excel* · primary `#064A98` · deep `#002D67` · secondary `#0875D1` · accent red `#E51B2A` · silver `#C7D0DA` · text `#172B45` · surface `#F4F7FB`. PWA theme `#064A98`, background `#002D67`.

## Asset mapping (config key → file → where used)
| Key | File | Used in |
|---|---|---|
| LOGO_HORIZONTAL / LIGHT | `logos/ars_lms_horizontal_light.png` (2000×475) | Top bar, auth card (light theme), footer, PDFs (certificate/report header) |
| LOGO_DARK | `logos/ars_lms_horizontal_dark.png` (2000×495) | Admin sidebar, dark theme |
| LOGO_PRIMARY | `logos/ars_lms_primary_full.png` (1536×1024) | Login art panel (desktop) |
| APP_ICON + APP_ICONS | `app/icon-72…512.png` | Manifest, loading screen, empty-state fallbacks, player message |
| APPLE_TOUCH_ICON | `app/icon-180.png` | `<link rel=apple-touch-icon>`, `/apple-touch-icon.png` |
| SPLASH_SCREEN | `app/ars_lms_splash_mobile.png` (1080×1920) | Offline page |
| FAVICON, _16/_32/_48/_64 | `favicons/*` | `<head>`, `/favicon.ico` |
| BANNER_DESKTOP / MOBILE | `banners/*` | Learner dashboard hero, login (mobile), maintenance page |
| OG_IMAGE | banner | Open Graph / social preview |
| ICONS (10) | `icons/*.png` | Dashboard quick-link tiles, empty states, error pages, assessment/result/certificate pages |

## PWA configuration
Dynamic `/manifest.webmanifest` generated from `Brand`: name, short_name, `display: standalone`, `start_url /?source=pwa`, `scope /`, theme/background colours, icons 72–512 (**purpose "any" only**). Service worker `public/sw.js` caches only `/assets/**` and `/offline`; never HTML, API, stream, resource or certificate responses. Update toast + install button (`#install-btn`) + iOS "Add to Home Screen" hint. Base-path aware (`APP_BASE_PATH`).

## Theming
CSS custom properties from `config/brand.php` injected after `app.css`; light and dark themes (system preference + toggle); hover/focus/active/disabled states; reduced-motion respected.

## Screenshots (`docs/screenshots/`, rendered from the real views with fake data — no DB)
`01-login-desktop`, `02-learner-dashboard-desktop`, `03-admin-dashboard-desktop`, `04-login-mobile`, `05-learner-dashboard-mobile`. The mobile PWA frames are a 390×844 browser viewport, not an installed-app capture.

## Remaining branding issues (honest list)
1. **No maskable icon supplied.** The 1024 master has opaque white corners, so it is not claimed as `maskable`; Android will letterbox the icon. Supply a safe-zone maskable PNG to fix.
2. Horizontal logos have **baked-in card backgrounds** (white / deep blue), so they appear as a tile, not a transparent mark. A transparent SVG/PNG would look cleaner.
3. Feature icons (512 px) carry **baked-in captions and uneven margins** (some look cropped in tiles); used only at large sizes. Small nav glyphs are inline SVG, not brand art.
4. `favicon.ico` supplied as a single 64×64 image (no multi-size ICO); PNG favicons cover other sizes.
5. **iOS splash** needs per-device-size images; only one 1080×1920 splash supplied, used for offline page only.
6. ZIP logos read "ARS LMS" without "Green Steel"; used exactly as supplied.
7. Branded **HTML email** template not built yet (mail is plain text and disabled by default).
8. PDFs could not be rendered visually here; validated structurally (xref/stream checks) only. Open a sample certificate before go-live.
9. Not tested: real installed-PWA behaviour, Safari/iOS, Lighthouse, contrast audit tooling (tokens chosen for WCAG AA by calculation).

# ARS LMS — TASKS

Legend: [x] done & verified (how) · [~] done, not runtime-verified · [ ] todo · [D] deferred (see DECISIONS).
Last updated: 2026-12-09 (initial plan — statuses updated as work proceeds).

## Phase 1 — Audit & architecture
- [x] Audit legacy code (MEMORY §2)
- [x] Memory / Decisions / Tasks files created
- [ ] Rename to ARS LMS across the new app (D-01)

## Phase 2 — Foundation, DB, auth
- [ ] Core (Env, Db, Router, Request/Response, View, Session, Csrf, Validator, Logger)
- [ ] Migrations 001–004 up/down + runner + seed (permissions, roles, settings)
- [ ] Auth: login, throttle, sessions table, idle timeout, logout, password policy, reset, force-change, TOTP 2FA, login history
- [ ] bin/install.php (first Super Admin, no default password)
## Phase 3 — Users, roles, org
- [ ] Users CRUD + activate/deactivate + CSV import + department scoping
- [ ] Departments, designations, groups
- [ ] Role & permission matrix UI
## Phase 4 — Courses
- [ ] Categories, courses (draft/published/archived, expiry, prerequisites, versions), modules, lessons, ordering, resources/captions
## Phase 5 — Media & streaming
- [ ] Upload validation + private storage, media_assets, processing jobs, FFmpeg HLS worker
- [ ] Signed tokens, playback authorization, playlist/key/segment/range endpoints, concurrency, heartbeat
## Phase 6 — Access engine & learner portal
- [ ] AccessPolicy + assignments UI + auto-rules + access log
- [ ] Learner dashboard, catalog/search, course page, player (watermark, resume, speed, next, captions, playlist)
## Phase 7 — PWA
- [ ] manifest, SW, icons, offline page, install prompt, update toast
## Phase 8 — Assessments & certificates
- [ ] Question bank, assessments, attempts, scoring, retake rules, certificate issue/PDF/verify/expiry
## Phase 9 — Analytics & notifications
- [ ] Reports (+CSV export), notifications (in-app/email/reminders), settings UI, audit viewer
## Phase 10 — Hardening & verification
- [ ] Security headers, .htaccess, nginx sample, error pages
- [ ] Lint all PHP, run tests/run.php
- [ ] Legacy import script (bin/import_legacy.php)

## Deferred (D)
- [D] T-DEF-1 chunked/resumable upload
- [D] T-DEF-2 QR image on certificate
- [D] T-DEF-3 Web Push sending (VAPID)
- [D] T-DEF-4 DRM provider adapters (Bunny / VdoCipher) — D-11
- [D] T-DEF-5 native .xlsx import/export (CSV done)
- [D] T-DEF-6 Next.js / API-only frontend (rejected for v1)

## Verification gaps (must be closed before go-live)
- [ ] Run migrations + full app against MySQL 8 (not available on dev box)
- [ ] FFmpeg HLS worker run on a real video
- [ ] Browser E2E: login, assignment, playback, PWA install (Android Chrome, iOS Safari)
- [ ] Load test per MEMORY §10; backup/restore drill; security scan
- [ ] Explicit approval before any production deployment (D-20)

## Manual E2E checklist (expected results)
1. Wrong password ×5 → 6th attempt blocked 15 min, logged in login_history.
2. User without assignment opens `/course/ID` → 403 page; API playback → 403 JSON; access logged.
3. Explicit user deny + department allow → denied (D-07).
4. Expired/revoked assignment → access lost immediately.
5. Playback token reused after TTL or by another user → 403.
6. Second concurrent playback with limit 1 → 409 "playing elsewhere".
7. Upload `.php` renamed `.mp4` → rejected by MIME check.
8. POST without CSRF token → 419.
9. Complete all lessons + pass assessment → enrollment completed, certificate issued, `/verify/{uid}` valid.
10. Deactivate user → session revoked on next request.
11. Offline: app shell loads, video/API not cached.
12. Rename check: all UI/manifest/mail show "ARS LMS".

## Status update (2026-12-09)
- DONE: branding integration, all learner/auth/error/public views, all admin controllers + views, `config/routes.php`, `public/index.php`, `.htaccess`/nginx sample, `.env.example`, `bin/` (migrate, seed, install, worker, import_legacy), `tests/BrandTest.php`. `php -l` clean on every PHP file; **44/44 tests pass**; views render in a DB-less preview harness (screenshots in `docs/screenshots/`).
- NOT VERIFIED (needs MySQL 8 + FFmpeg + a browser session): migrations run, seed/install, every SQL query, uploads, HLS transcoding, real login/E2E flows, email, PWA install. Run the Manual E2E checklist below on a staging server first.
- TODO: branded HTML email template; maskable icon; QR code on certificate; Web Push; admin JSON API; xlsx import/export; chunked upload; DRM (not promised).
- DO NOT deploy to production without explicit approval.

## Verification run — 2026-12-09 (MySQL 8.0 in Docker, PHP built-in server, FFmpeg 9 on the dev machine)
**Verified end to end:** migrations up/down/up + seed; installer; first-login forced password change; login throttling (5 fails then blocked); CSRF (419 on missing token);
RBAC (learner gets 403 on /admin); no direct access to /.env, /src, storage; department/category/user/role CRUD; CSV import (whole-file validation, one-time passwords);
course → module → lesson → video upload → HLS AES-128 encryption (worker) → playback via hls.js; heartbeat progress → completion; required assessment gating
(fail 0%, retake, pass 100%); certificate auto-issue, PDF download, public verification page; announcements; settings save; reports + CSV/PDF export; 44 admin routes without errors.
**Defects found and fixed in this run:** (1) `src/helpers.php` was never loaded by the real app (only by the preview harness) → every page 500'd; (2) HLS segment template
broken by `escapeshellarg` on Windows → ffmpeg now run via `proc_open` argument array; (3) `$title`/`$scripts` set in views never reached layouts → player and quiz JS were not loaded
and page titles were generic; (4) CSP `worker-src` now allows `blob:` for hls.js. Regression tests in `tests/ViewTest.php` (47/47 pass).
**Still NOT verified:** Linux/Apache (.htaccess) behaviour, HTTPS/HSTS headers, real SMTP mail, 2FA enrolment flow with an authenticator app, legacy import (`bin/import_legacy.php`),
large uploads (php.ini limits), Safari/iOS HLS and installed-PWA behaviour, load/concurrency.

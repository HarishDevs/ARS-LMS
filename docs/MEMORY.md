# ARS LMS — MEMORY (single source of context)

> Rule: this file, `DECISIONS.md` and `TASKS.md` are the build context. Anything built must agree with them.
> When something changes, update the relevant file in the same piece of work. Last updated: 2026-12-09.

## 1. Product
- **Name: ARS LMS** (renamed from "SF Courses" / "ARS Salesforce Course" on 2026-12-09). The name is a setting (`app.name`) and defaults to "ARS LMS" everywhere (UI, PWA manifest, emails, certificates).
- Goal: central organizational learning platform — unlimited courses/modules/lessons, protected in-platform video, users + org hierarchy, configurable RBAC, course access/assignment engine, progress, assessments, certificates, analytics, notifications, installable PWA.
- Future-proofing: `organizations` table + `organization_id` on tenant data (multi-org / external learners later without redesign).

## 2. Legacy application (audited 2026-12-09, untouched, lives in repo root)
Plain PHP + MySQL + vanilla JS, no framework. Files: `index.php`, `script.js`, `style.css`, `config.php`, `database.sql`, `db_update.php`, `admin/*`, `api/*`.
Tables: categories (self-parent), videos, video_views, admins, audit_logs. Videos in `uploads/videos`, thumbnails `uploads/thumbnails` (folder did not exist in the checkout).

### Implementation status of legacy features
| Feature | Status |
|---|---|
| Public category tree, carousel, video grid, player | Implemented (anonymous, no login) |
| Admin login / logout / password change | Implemented |
| Admin dashboard, reports (Chart.js), audit logs | Implemented |
| Video upload/edit/delete, category CRUD | Implemented |
| View tracking (1 per IP per 5 min) | Implemented |
| Users, roles, departments, assignments, progress, assessments, certificates, notifications, PWA, protected streaming | **Not present** |

### Legacy security findings (file:line)
| Sev | Finding | Where |
|---|---|---|
| Critical | Default admin `admin/password123` auto-created on every request | `config.php:33`, `db_update.php:125` |
| Critical | Hardcoded DB credentials (user = password) in web root | `config.php:5-8` |
| Critical | Schema + admin seed executed on every request | `config.php:12-37` |
| Critical | Public migration script | `db_update.php` |
| Critical | Videos public by direct URL; `file_path` returned by API; `nodownload` is cosmetic | `api/get_video.php`, `api/get_videos.php`, `index.php:220` |
| High | SQL built by string concat + `real_escape_string` | `admin/upload.php:509,526-562`, `admin/edit_video.php:25-86`, `admin/categories.php:13-40`, `admin/audit_log_helper.php:381-386` |
| High | No CSRF; deletes are GET links | `admin/upload.php:507`, `admin/categories.php:38` |
| High | Stored XSS on public site (`innerHTML` with names/titles) | `script.js` renderLibraryCards / renderCategoryView |
| High | No login throttling; no session regeneration; no cookie flags/timeouts | `admin/login.php` |
| High | Upload checked by extension only; no MIME check, no exec-block in uploads | `admin/upload.php:536-557` |
| Medium | View count double-escaped, IP from REMOTE_ADDR only, no video existence check | `api/track_view.php` |
| Medium | `die()` leaks DB errors; no security headers; no `.htaccess` | `config.php:13` |
| Medium | Play listener re-added per play (stale closures) | `script.js` playVideo |
| Low | No indexes on FK/hot columns; O(n²) tree build; placeholder.com fallback | `api/get_categories.php`, `script.js` |

Legacy rules: **never delete legacy files/data**. New app lives in `ars-lms/`. Legacy stays online until cutover is approved.

## 3. Environment facts (dev machine, 2026-12-09)
PHP 8.3.33 CLI (mysqli, pdo_mysql, openssl, mbstring, curl, fileinfo; **no** sqlite, zip, gd). Node 24. FFmpeg 9 installed. **No Composer, no MySQL client/server** on this machine. Production target in comments: GoDaddy-style hosting (cPanel/Apache) → ship must work on Apache + PHP 8.1+, with Nginx config also provided.
Consequences: no framework install is verifiable here; DB-backed code is lint-checked and logic-tested through pure classes; integration run needs a MySQL 8 instance (see TASKS "Verification gaps").

## 4. Architecture (as built)
Modular monolith, framework-less but Laravel-shaped (PSR-4 `ArsLms\`, controllers/services/views, SQL migrations, env config) so a later Laravel port is mechanical.
```
ars-lms/
  public/            only web-exposed dir (index.php, sw.js, manifest, assets)
  src/Core           Env, Db, Router, Request, Response, View, Session, Csrf, Validator, Logger, App
  src/Services       Auth, Permissions, AccessPolicy, VideoTokens, MediaService, Progress, Assessments, Certificates, Notifier, Audit, Settings, Totp, Importer, Assignments, Reports
  src/Controllers    Auth, Learner*, Admin/*, Api/*
  views/             layouts (learner, admin, auth), pages, partials
  database/migrations  NNN_name.up.sql / .down.sql, runner in bin/migrate.php
  bin/               migrate, install (first super admin), worker (media + notifications), import_legacy
  storage/           private (videos, hls, resources) logs cache  — NEVER web-served
  tests/             run.php (dependency-free runner)
```
Portals: Learner portal `/` ; Admin portal `/admin`; JSON API `/api/v1`; public certificate verification `/verify/{uid}`.

## 5. Access policy (authoritative precedence)
Evaluated by `AccessPolicy::evaluate()` (pure, unit-tested) on every course/lesson/playback request:
1. Account not `active` → DENY (`account_inactive`).
2. Staff with `courses.manage_all` bypass assignment checks (preview), still logged.
3. Course not `published` or past `expires_at` → DENY.
4. Consider only *active* assignments: not revoked, `starts_at <= today`, `expires_at` null or `>= today`. Inactive ones never grant and never deny (reason `assignment_expired` / `not_started` / `revoked` reported if nothing else matches).
5. Explicit **user deny** → DENY. 6. Explicit **user allow** → ALLOW.
7. Org-level **deny** (department/designation/role/group/all) → DENY. 8. Org-level **allow** → ALLOW.
9. No match → DENY (`not_assigned`).
10. After ALLOW: prerequisites not completed → DENY lesson/playback (`prerequisite_unmet`) but course page remains visible as "locked".
Mandatory/due date = from the winning (earliest-due, mandatory-wins) allow assignment. Frontend visibility is never trusted.

## 6. Permissions (configurable; keys in `permissions` table)
users.view, users.manage, users.manage_all, users.import, roles.manage, org.manage, courses.view_all, courses.create, courses.edit, courses.delete, courses.publish, courses.manage_all, lessons.manage, media.upload, assignments.manage, assessments.manage, reports.view, reports.export, certificates.manage, settings.manage, audit.view, notifications.send.
Roles seeded (editable, not hardcoded in code except the `is_super` flag which bypasses): Super Admin(super), LMS Administrator, Department Administrator (scoped to own department users), Trainer, Employee/Learner, Auditor (read-only reports+audit).

## 7. Video protection design
- Original files stored under `storage/private/` (outside web root). DB never returns paths to clients.
- Playback: `POST /api/v1/lessons/{id}/playback` → server runs AccessPolicy, concurrency check, creates `video_sessions` row, returns a **short-lived signed token** (HMAC, default 5 min TTL, bound to user+lesson+session) + URLs.
- Delivery modes: (a) **HLS AES-128** (FFmpeg worker) — playlist rewritten per request with signed segment URLs; key endpoint authorizes each fetch; (b) fallback **range-streamed original through PHP** with token — used until HLS is ready or when FFmpeg is unavailable.
- Dynamic watermark: user name/email/employee ID drifting overlay in player (DOM, plus optional burned-in watermark is NOT done in v1).
- Concurrency: max concurrent playback sessions per user (setting `video.max_concurrent`, default 1); heartbeat every 15 s; stale after 60 s.
- Honest limits: nothing stops screen recording or a determined user capturing decrypted segments. AES-128 HLS + auth is *deterrence*, not DRM. Real DRM (Widevine/FairPlay) needs a provider (VdoCipher / Bunny Stream / Cloudflare Stream) — see DECISIONS D-11. iOS Safari plays HLS natively (token URLs work); installed iOS PWA has no DRM guarantees.

## 8. Security baseline (non-negotiable)
Prepared statements only • `.env` outside `public/` • no default accounts (installer generates/prompts password) • CSRF on every state change, POST-only mutations • session: HttpOnly, SameSite=Lax, Secure on HTTPS, regenerate on login, idle timeout setting, server-side session table with revocation • login throttle (5 fails/15 min per identifier+IP) • password policy ≥10 chars with upper/lower/digit • output escaping via `e()` • upload: extension + `finfo` MIME + size + random names + stored outside web root • security headers (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS on HTTPS) • generic error pages, errors to `storage/logs` • audit log on every admin mutation.

## 9. Data model (summary — see migrations for truth)
Users/org: organizations, departments, designations, roles, permissions, role_permissions, users, user_roles, user_groups, user_group_members, login_history, user_sessions, password_resets.
Courses: course_categories, courses, course_versions, course_modules, lessons, lesson_resources, course_prerequisites, media_assets, media_processing_jobs.
Access: **one** `course_assignments` table (target_type user|department|designation|role|group|all, effect allow|deny, mandatory, starts_at/due_at/expires_at, revoked_at) replaces the five course_*_access tables in the master prompt (no duplication — D-06); `assignment_rules` for auto-assignment; `course_access_logs`.
Learning: enrollments (unique user+course), lesson_progress, video_sessions, video_view_events, assessments, questions, question_options, assessment_questions, assessment_attempts, assessment_answers, certificates (snapshot JSON preserves history), course_feedback.
System: notifications, push_subscriptions, audit_logs, settings, system_backups.

## 10. Hosting / capacity notes (planning numbers, to be validated by load test)
Registered ≠ concurrent. Assume 10–15 % peak concurrent. 720p ≈ 1.5–2.5 Mbps/stream.
| Learners | Peak concurrent | Egress at peak | Suggested infra |
|---|---|---|---|
| 100 | 10–15 | ~30 Mbps | 2 vCPU/4 GB VPS, direct delivery OK |
| 500 | 50–75 | ~150 Mbps | 4 vCPU/8 GB, Nginx X-Accel for segments, FFmpeg on queue, CDN recommended |
| 2,000 | 200–300 | ~600 Mbps | App VPS + separate media worker + CDN/Bunny/Cloudflare, Redis, MySQL tuned |
| 5,000 | 500–750 | ~1.5 Gbps | CDN mandatory, 2 app nodes, managed MySQL, Redis, dedicated transcoder |

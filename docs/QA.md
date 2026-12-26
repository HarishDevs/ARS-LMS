# ARS LMS QA and remediation log

The later, deeper round (2.2.0) is in [qa/](qa/QA_PROGRESS.md) and supersedes the results and readiness below.

Persistent record of testing. Update it when something is tested, fixed or found. Last run: 25 Dec 2026, version 2.1.0.

## Architecture

- Node 22, Express 4, EJS server-rendered pages, MySQL 8 (`mysql2`), no build step, no frontend framework.
- `app.js` → `src/server.js` (static files, security headers, session, maintenance) → `src/routes.js` → `src/controllers` → `src/services` → `src/core`.
- Sessions: signed cookie plus a `user_sessions` row (revocable, idle timeout). CSRF token on every POST.
- Uploads go to `STORAGE_DIR/private` and are served only through permission-checked routes.
- `src/worker.js` runs in-process (`INLINE_WORKER`): video conversion, email, due reminders, clean-up.
- Hosting: GoDaddy Node.js Hosting, branch `nodejs`, managed MySQL, email through the loopback gateway.

## Roles

Defined in `config/permissions.js`, editable in the UI. Only Super Admin is special-cased.
Super Admin, LMS Administrator, Department Administrator (own department), Trainer (own courses), Auditor (read only), Employee / Learner.

## Module inventory

| Module | Pages / routes | Main tables | Who | Depends on |
|---|---|---|---|---|
| Sign-in, account, 2FA | `/login`, `/forgot`, `/reset`, `/account` | users, user_sessions, login_history, password_resets | everyone | settings, email |
| Dashboards | `/`, `/admin` | enrollments, lesson_progress, certificates | learner, `reports.view` | courses, reports |
| Users and import | `/admin/users` | users, user_roles | `users.*` | org, roles |
| Organisation | `/admin/org`, `/admin/groups` | departments, designations, user_groups | `org.manage` | users |
| Roles | `/admin/roles` | roles, permissions, role_permissions | `roles.manage` | |
| Courses and lessons | `/admin/courses`, `/admin/lessons`, `/courses`, `/course` | courses, course_modules, lessons, course_versions, lesson_resources | `courses.*`, assigned learners | access, media |
| Video | `/admin/media`, `/lesson`, `/stream` | media_assets, media_processing_jobs, video_sessions, video_view_events | `media.upload`, entitled learners | courses |
| Access and assignment | `/admin/courses/{id}/access` | course_assignments, assignment_rules, course_access_logs | `assignments.manage` | users, org |
| Progress | playback heartbeat | enrollments, lesson_progress | learner | video, assessments |
| Assessments | `/admin/courses/{id}/assessments`, `/assessment`, `/attempt` | assessments, questions, question_options, assessment_attempts, assessment_answers | `assessments.manage`, learner | courses |
| Certificates | `/certificates`, `/certificate/*.pdf`, `/verify` | certificates | learner; verify is public | progress |
| Notifications | `/notifications`, `/admin/announce` | notifications | `notifications.send` | email |
| Reports | `/admin/reports` (CSV, PDF) | read-only | `reports.*` | |
| Settings and audit | `/admin/settings`, `/admin/audit` | settings, audit_logs | `settings.manage`, `audit.view` | |
| Installable app | manifest, `sw.js`, `/offline` | push_subscriptions | everyone | |

## Test suites

Use a disposable database. Never run these against live data.

| Suite | Command | Result on 25 Dec 2026 |
|---|---|---|
| Unit | `npm test` | 34 passed |
| HTTP smoke | `node tests/e2e_smoke.js` | all passed |
| Access control | `node tests/e2e_security.js` (after smoke) | 21 passed |
| Browser, all features, links and layout | `node tests/e2e_browser.js` (after smoke, fresh database) | 49 passed; 56 admin and 10 learner pages at 1366, 820 and 390 px, no broken links or layout faults |

Load check with 3,000 users on a local machine: admin and learner pages 17 to 48 ms, employee PDF export 334 ms (1.5 MB), 200 concurrent page requests 1.4 s. This is not a measurement of GoDaddy.

## Fixed in 2.1.0

| ID | Priority | Problem | Fix |
|---|---|---|---|
| 1 | P1 | An LMS or Department Administrator could reset the password of, edit or deactivate a Super Admin, directly or by CSV import | An account with more access than yours cannot be changed |
| 2 | P1 | All-digit text was treated as a number: a 10-digit mobile or employee ID such as 1001 was rejected, with no message | Length rules apply to text; forms list every error |
| 3 | P2 | Department Administrators could assign courses to anyone and saw every department's reports | Limited to their own department |
| 4 | P2 | Two-factor codes could be guessed without limit | Counted and locked like passwords |
| 5 | P2 | Files were accepted to disk before sign-in and CSRF were checked | Checked first; temporary files removed |
| 6 | P2 | A temporary password blocked page views only, not changes | Blocks every request until changed |
| 7 | P2 | Two submits at once could score an attempt twice or issue two certificates | Only the first counts |
| 8 | P2 | Watch time could be inflated by sending many heartbeats | Limited by elapsed time |
| 9 | P2 | Trainers could not preview their own courses | Owner or trainer can preview |
| 10 | P2 | A failed email was marked as sent | Retried for up to a day |
| 11 | P2 | Email library had high-severity advisories | nodemailer 11 |
| 12 | P2 | Sideways scrolling on tablet for administrators; dates, emails and badges broke across lines | Fixed |
| 13 | P3 | Open redirect with a backslash; files of draft lessons downloadable; unlimited reset emails; rule delete not tied to course; client address could be forged; file stream left open | Fixed |

## Open items

Decided 26 Dec 2026:
- Video completion stays as it is; no 90% watched requirement. A learner can skip to the end of a video, or send "ended", and be marked complete.

Decisions needed:
- No screen revokes a certificate, although the permission and the revoked state exist.
- The "Backups enabled" setting does nothing. Backups depend on the host. Confirm what GoDaddy keeps and test a restore.
- Trainers can read reports about all employees.
- Deleting a question, assessment or lesson removes the related history (after a confirmation).

Not verified (needs the live host):
- Whether uploaded files survive publishing.
- Email delivery, including forgotten-password mail.
- Video conversion with FFmpeg (tests ran without it, using the MP4 fallback).
- Signed-in behaviour on the live site, phones other than emulated widths, load on GoDaddy.

No error monitoring is configured; problems appear only in GoDaddy's runtime logs.

## Readiness

**Not ready** for certified training until uploads are shown to survive publishing, email is confirmed and a backup restore is tried. No known unfixed security defect in the tested scope.

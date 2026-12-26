# Test cases

All automated; use a disposable database. Order: fresh database, `e2e_smoke.js`, then one of the others.

| Suite | Command |
|---|---|
| Unit | `npm test` |
| HTTP smoke | `node tests/e2e_smoke.js` |
| Access control | `node tests/e2e_security.js` |
| Business rules, boundaries, concurrency | `node tests/e2e_rules.js` (needs the app's DB_* variables) |
| Browser features, links, layout | `node tests/e2e_browser.js` (needs Chrome, Playwright, a small mp4) |

### tests/e2e_rules.js

- blank option keeps the ticked answer
- timer is told the seconds left by the server
- submit works after a question was deleted
- published assessment keeps its questions
- six simultaneous starts: no server error
- six simultaneous starts: one attempt
- six simultaneous players: only one allowed
- no completion once access is gone
- rule assigns the matching person
- a revoked automatic assignment does not come back
- a group used to block access cannot be deleted
- hours are not multiplied by the number of courses
- impossible certificate validity is refused
- out-of-range course numbers and ids are refused
- impossible dates are refused
- huge marks and attempt counts do not crash
- two courses cannot require each other
- CSV update keeps the department
- over-long CSV value is reported with its line
- publishing notifies the people already assigned
- broken cookie is not a server error
- broken JSON is a 400
- broken address is a 400 or 404
- a list where text is expected is refused
- impossible rule due days are not saved
- a rule can be removed from the screen
- the only Super Admin keeps the role
- notification poll does not extend the session
- reset link is dead after a password change
- no overdue reminder when access is blocked
- blocked person is not listed as pending
- simultaneous duplicate users: one row, no server error
- simultaneous identical assignments are stored once
- simultaneous new modules get their own positions
- simultaneous new versions: no server error

### tests/e2e_security.js

- temporary password: POST is refused
- LMS admin cannot … a Super Admin
- LMS admin cannot edit a Super Admin
- CSV import cannot change a Super Admin
- Super Admin still signs in
- department admin cannot assign outside the department
- department admin can assign inside the department
- department report lists own people only
- trainer can preview own draft course
- learner: admin page is 403
- anonymous: API is 401
- POST without CSRF token is refused
- no open redirect
- anonymous upload is turned away before it is stored
- two-factor guessing is locked out

## Endpoint inventory (116 routes)

Every POST requires a CSRF token. Unsigned stream URLs are rejected.

| Method | Path | Who | Upload |
|---|---|---|---|
| GET | `/manifest.webmanifest` | public |  |
| GET | `/favicon.ico` | public |  |
| GET | `/apple-touch-icon.png` | public |  |
| GET | `/offline` | public |  |
| GET | `/verify/{uid}` | public |  |
| GET | `/login` | signed out |  |
| POST | `/login` | signed out |  |
| GET | `/login/2fa` | signed out |  |
| POST | `/login/2fa` | signed out |  |
| POST | `/logout` | public |  |
| GET | `/forgot` | signed out |  |
| POST | `/forgot` | signed out |  |
| GET | `/reset/{token}` | signed out |  |
| POST | `/reset/{token}` | signed out |  |
| GET | `/account` | signed in |  |
| GET | `/account/password` | signed in |  |
| POST | `/account/password` | signed in |  |
| POST | `/account/sessions/{id}/revoke` | signed in |  |
| POST | `/account/2fa/setup` | signed in |  |
| POST | `/account/2fa/enable` | signed in |  |
| POST | `/account/2fa/disable` | signed in |  |
| GET | `/` | signed in |  |
| GET | `/courses` | signed in |  |
| GET | `/course/{id}` | signed in |  |
| POST | `/course/{id}/feedback` | signed in |  |
| GET | `/lesson/{id}` | signed in |  |
| GET | `/resource/{id}` | signed in |  |
| GET | `/thumb/{kind}/{id}` | signed in |  |
| GET | `/certificates` | signed in |  |
| GET | `/certificate/{uid}.pdf` | signed in |  |
| GET | `/notifications` | signed in |  |
| POST | `/notifications/read` | signed in |  |
| GET | `/assessment/{id}` | signed in |  |
| POST | `/assessment/{id}/start` | signed in |  |
| GET | `/attempt/{id}` | signed in |  |
| POST | `/attempt/{id}/submit` | signed in |  |
| GET | `/attempt/{id}/result` | signed in |  |
| GET | `/stream/{token}/index.m3u8` | public |  |
| GET | `/stream/{token}/key` | public |  |
| GET | `/stream/{token}/seg/{file}` | public |  |
| GET | `/stream/{token}/file` | public |  |
| GET | `/api/v1/me` | signed in |  |
| GET | `/api/v1/courses` | signed in |  |
| POST | `/api/v1/lessons/{id}/playback` | signed in |  |
| POST | `/api/v1/playback/{sid}/heartbeat` | signed in |  |
| POST | `/api/v1/playback/{sid}/end` | signed in |  |
| GET | `/api/v1/lessons/{id}/captions/{rid}` | signed in |  |
| GET | `/api/v1/notifications` | signed in |  |
| POST | `/api/v1/notifications/read` | signed in |  |
| POST | `/api/v1/push/subscribe` | signed in |  |
| GET | `/admin` | reports.view |  |
| GET | `/admin/users` | users.view |  |
| GET | `/admin/users/new` | users.manage |  |
| GET | `/admin/users/import` | users.import |  |
| POST | `/admin/users/import` | users.import | file: csv |
| GET | `/admin/users/import/template` | users.import |  |
| POST | `/admin/users` | users.manage |  |
| GET | `/admin/users/{id}` | users.manage |  |
| POST | `/admin/users/{id}` | users.manage |  |
| POST | `/admin/users/{id}/status` | users.manage |  |
| POST | `/admin/users/{id}/reset-password` | users.manage |  |
| POST | `/admin/users/{id}/revoke-sessions` | users.manage |  |
| GET | `/admin/users/{id}/activity` | users.view |  |
| GET | `/admin/org` | org.manage |  |
| POST | `/admin/org/{type}` | org.manage |  |
| POST | `/admin/org/{type}/{id}/delete` | org.manage |  |
| GET | `/admin/groups/{id}` | org.manage |  |
| POST | `/admin/groups/{id}/members` | org.manage |  |
| GET | `/admin/roles` | roles.manage |  |
| GET | `/admin/roles/new` | roles.manage |  |
| POST | `/admin/roles` | roles.manage |  |
| GET | `/admin/roles/{id}` | roles.manage |  |
| POST | `/admin/roles/{id}` | roles.manage |  |
| POST | `/admin/roles/{id}/delete` | roles.manage |  |
| GET | `/admin/categories` | courses.edit |  |
| POST | `/admin/categories` | courses.edit |  |
| POST | `/admin/categories/{id}/delete` | courses.edit |  |
| GET | `/admin/settings` | settings.manage |  |
| POST | `/admin/settings` | settings.manage |  |
| GET | `/admin/audit` | audit.view |  |
| GET | `/admin/announce` | notifications.send |  |
| POST | `/admin/announce` | notifications.send |  |
| GET | `/admin/reports` | reports.view |  |
| GET | `/admin/reports/{name}` | reports.view |  |
| GET | `/admin/reports/{name}/export/{format}` | reports.export |  |
| GET | `/admin/media` | media.upload |  |
| POST | `/admin/media/{id}/retry` | media.upload |  |
| GET | `/admin/courses` | courses.view_all |  |
| GET | `/admin/courses/new` | courses.create |  |
| POST | `/admin/courses` | courses.create | file: thumbnail |
| GET | `/admin/courses/{id}` | courses.edit |  |
| GET | `/admin/courses/{id}/edit` | courses.edit |  |
| POST | `/admin/courses/{id}/edit` | courses.edit | file: thumbnail |
| POST | `/admin/courses/{id}/status` | courses.edit |  |
| POST | `/admin/courses/{id}/version` | courses.edit |  |
| POST | `/admin/courses/{id}/delete` | courses.delete |  |
| POST | `/admin/courses/{id}/modules` | courses.edit |  |
| POST | `/admin/courses/{id}/modules/{mid}/delete` | courses.edit |  |
| POST | `/admin/courses/{id}/move/{type}/{item}/{dir}` | courses.edit |  |
| POST | `/admin/courses/{id}/lessons` | courses.edit |  |
| GET | `/admin/lessons/{id}` | courses.edit |  |
| POST | `/admin/lessons/{id}` | courses.edit |  |
| POST | `/admin/lessons/{id}/video` | media.upload | file: video |
| POST | `/admin/lessons/{id}/resources` | media.upload | file: file |
| POST | `/admin/lessons/{id}/resources/{rid}/delete` | courses.edit |  |
| POST | `/admin/lessons/{id}/delete` | courses.edit |  |
| GET | `/admin/courses/{id}/access` | assignments.manage |  |
| POST | `/admin/courses/{id}/assign` | assignments.manage |  |
| POST | `/admin/assignments/{aid}/revoke` | assignments.manage |  |
| POST | `/admin/courses/{id}/rules` | assignments.manage |  |
| POST | `/admin/courses/{id}/rules/{rid}/delete` | assignments.manage |  |
| GET | `/admin/courses/{id}/assessments` | assessments.manage |  |
| POST | `/admin/courses/{id}/assessments` | assessments.manage |  |
| POST | `/admin/courses/{id}/assessments/{aid}` | assessments.manage |  |
| POST | `/admin/courses/{id}/questions` | assessments.manage |  |
| POST | `/admin/courses/{id}/questions/{qid}/delete` | assessments.manage |  |

## Default role-permission matrix

Roles can be edited in the application; this is what a new installation gets.

| Permission | Super Admin | LMS Administrator | Department Administrator | Trainer | Employee / Learner | Auditor |
|---|---|---|---|---|---|---|
| users.view | yes | yes | yes | - | - | yes |
| users.manage | yes | yes | yes | - | - | - |
| users.manage_all | yes | yes | - | - | - | - |
| users.import | yes | yes | - | - | - | - |
| roles.manage | yes | - | - | - | - | - |
| org.manage | yes | yes | - | - | - | - |
| courses.view_all | yes | yes | - | yes | - | yes |
| courses.create | yes | yes | - | yes | - | - |
| courses.edit | yes | yes | - | yes | - | - |
| courses.delete | yes | yes | - | - | - | - |
| courses.publish | yes | yes | - | - | - | - |
| courses.manage_all | yes | yes | - | - | - | - |
| media.upload | yes | yes | - | yes | - | - |
| assignments.manage | yes | yes | yes | - | - | - |
| assessments.manage | yes | yes | - | yes | - | - |
| reports.view | yes | yes | yes | yes | - | yes |
| reports.export | yes | yes | yes | - | - | yes |
| certificates.manage | yes | yes | - | - | - | - |
| settings.manage | yes | - | - | - | - | - |
| audit.view | yes | yes | - | - | - | yes |
| notifications.send | yes | yes | - | - | - | - |

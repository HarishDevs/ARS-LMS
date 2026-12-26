# Production readiness

**Status: NOT READY FOR PRODUCTION** for certified training (26 Dec 2026).

No known open P0. One open P1 is a business rule (D01, recertification). The hosting platform has not been verified.

## Before going live
1. Decide D01.
2. On the GoDaddy preview: upload a video, publish, confirm it survives; receive a password-reset email; check whether FFmpeg is present; check the memory limit.
3. Back up the database and restore it once. The local drill (mysqldump, restore, row counts) passed. Uploaded files need their own backup; the app does not back up anything.
4. Decide who watches the runtime logs.

## Test totals

| Suite | Passed | Failed |
|---|---:|---:|
| Unit | 35 | 0 |
| HTTP smoke | all | 0 |
| Access control | 20 | 0 |
| Business rules and concurrency | 35 | 0 |
| Browser features | 49 | 0 |

Accessibility: 32 pages in light and dark, 0 automated violations. Widths 320 to 1920 px: no sideways scrolling.

## Module coverage

| Module | Automated | Gaps |
|---|---|---|
| Sign-in, account, 2FA | yes | real email |
| Users, import, organisation, roles | yes | very large import files |
| Courses, lessons, access | yes | |
| Video | MP4 playback in Chrome | FFmpeg conversion, streaming under load, other browsers |
| Assessments | yes | network loss during a test |
| Certificates | yes | recertification, revocation (no screen) |
| Notifications | in-app | email delivery and retry |
| Reports | yes | totals not reconciled for every report |
| Settings, audit, installable app | partly | maintenance checked by hand on 25 Dec; offline use |

## Browsers
Chrome: full suite. Edge and WebKit: 29 pages load (video not testable there with this tooling). Firefox: not run, it would not start. Real Safari and phones: not run.

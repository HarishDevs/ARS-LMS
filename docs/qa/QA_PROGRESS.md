# QA progress

Last session: 26 Dec 2026, version 2.2.0 (local only; see QA_PRODUCTION_READINESS.md).

## Done
- Repository investigation, module inventory (docs/QA.md), endpoint inventory and role matrix (QA_TEST_CASES.md).
- Code review of business logic and web layer by two independent reviewers.
- Bad-input run over all routes, boundary and concurrency tests, database integrity, backup/restore drill, database outage.
- Accessibility scan, eight screen widths, Chrome, Edge and WebKit page loads.
- Load test to 10,000 employees.
- Fixes and regression.

## Not done
Firefox, real Safari, real phones, manual keyboard and screen-reader testing, landscape orientation, slow or broken network in the browser, interrupted upload, ZAP, Semgrep, Lighthouse, load on writes, anything on GoDaddy.

## Next step
Get the owner's decisions in QA_MASTER_TRACKER.md (recertification first), then publish 2.2.0 to the preview and check uploads, email, FFmpeg and a restore there.

## How to rerun
Disposable MySQL database, start the app, `node tests/e2e_smoke.js`, then the other suites (QA_TEST_CASES.md). The rules suite reads DB_* and writes to the database directly.

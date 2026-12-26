# Security assessment

26 Dec 2026. Local, non-destructive testing and code review. Not a certified ASVS audit; ZAP and Semgrep were not run.

## Verified by test
- Role limits, department scope, protection of higher accounts, CSRF, anonymous API and uploads, open redirect, two-factor lockout (`e2e_security.js`).
- Session idle timeout, reset-link expiry, last Super Admin, access removal during playback (`e2e_rules.js`).
- 10,724 bad-input requests over 116 routes: no server errors. This ran before the last locking changes.
- `npm audit`: 0 known vulnerabilities. No .env, key or source-map files in git; no passwords or session cookies found in test logs.
- Live headers checked 25 Dec: CSP, HSTS, frame denial, nosniff, Secure and HttpOnly cookie.

## Reviewed in code only
Cross-site scripting (no unescaped user data found), SQL parameters, file type checks and storage outside the web root, service-worker caching, ownership checks on course, module and lesson ids.

## Fixed this round
B04, B05, B14, B15, B16 (QA_MASTER_TRACKER.md). Earlier in 2.1.0: account takeover by a lower administrator, unlimited two-factor guesses, uploads accepted before sign-in (docs/QA.md).

## Remaining risks
- A learner can skip to the end of a video (accepted by the owner).
- Video protection deters copying; it cannot prevent it. Without FFmpeg, files are served unencrypted to signed-in, entitled users.
- Sign-in is limited per account and address; other requests are limited only on the playback API.
- No error monitoring or alerting.
- Health page shows a database error code (not credentials) when the database is down, on purpose.

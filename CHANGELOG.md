# Changelog

Versions follow MAJOR.MINOR.PATCH: PATCH for fixes, MINOR for new features, MAJOR for breaking changes.
`/healthz` shows the running version.

## 3.1.0 - 2026-12-26

- Uploaded videos can be kept in Cloudflare R2 or any S3-compatible bucket, so publishing no longer deletes them. See `docs/CLOUD_STORAGE.md`.

## 3.0.0 - 2026-12-26

Three learning channels with one record per employee. See `docs/LEARNING_AND_DEVELOPMENT.md`.

- Course requests: employee, then HOD (department head), then HR; certificate upload and HR verification; full history.
- HR training: programmes, sessions, nominations, session attendance with an audit trail, completion confirmed by HR, certificates, feedback, calendar.
- Learning library: objectives, YouTube/Vimeo links, text lessons, images, drag-and-drop lesson order.
- My learning, My team (HOD), L&D overview (HR) and four new reports.
- New HR role. Uploaded documents and certificates are now also kept in the database, so publishing no longer loses them. Uploaded videos are still lost on publish.
- Database migration `005_learning_channels` (additive).

## 2.2.0

- Fixed: wrong answer key with a blank option; tests failing after a question was deleted; CSV import erasing department and mobile; completion after access was removed; blocks lifted by deleting a group.
- Fixed: simultaneous saves, dates judged in UTC, server errors on bad input, reminders to blocked people, video replay message, accessibility and narrow-screen faults.
- Details: docs/qa/.

## 2.1.0
- Loading animations: page changes, form buttons, start-up screen, video preparing and buffering, uploads, course pictures.
- A form can no longer be sent twice by clicking again.
- Fixed: numeric mobile numbers and employee IDs were rejected.
- Security: lower administrators cannot change higher accounts; department scope enforced; two-factor attempts limited; uploads checked before being accepted.
- Layout fixes on tablet and phone; email retried on failure; nodemailer updated.
- Tests and results: docs/QA.md.

## 2.0.0
- New design: redrawn logo, favicons, app icons, course covers, illustrations and page layouts (`tools/brand-assets.js`).

## 1.2.2
- MP4/WebM videos whose conversion failed earlier now play without pressing Retry.
- A missing video file is reported as such.

## 1.2.1
- A failed video conversion no longer blocks MP4/WebM playback; the original is streamed (protected, not HLS-encrypted).
- A preview or published copy only converts videos whose file it actually has.
- Video length is read from MP4/MOV files, so it shows without FFmpeg.
- No false "moved to another device" message when a video ends.
- Text boxes without a type are styled like the others.

## 1.2.0
- Lesson uploads show progress and errors; large uploads are no longer cut off after 5 minutes.
- The upload form shows the real size limit.

## 1.1.3
- `ADMIN_RESET` no longer forces a password change: `ADMIN_PASSWORD` is the password you sign in with.

## 1.1.2
- Admin recovery: `ADMIN_RESET=true` sets the `ADMIN_EMAIL` password to `ADMIN_PASSWORD` at startup, once per password.

## 1.1.1
- Fixes the database login on GoDaddy (`PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`): encryption is negotiated automatically.

## 1.1.0
- Creates and updates database tables at startup; optional first admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
- Reads GoDaddy's `DB_PASSWORD`; optional `DB_SSL`.
- Email through GoDaddy's gateway when `SMTP_HOST` is not set.
- A missing setting or failed database setup is reported instead of stopping the app.
- Errors are written to the console (GoDaddy Runtime Logs).

## 1.0.0
- First Node.js edition, ported from the PHP app.

## Releasing
1. Raise `version` in `package.json` and add an entry here.
2. Commit, then `git tag -a vX.Y.Z -m "vX.Y.Z"` and `git push origin HEAD:nodejs vX.Y.Z`.

## Going back to an earlier version
Run `git revert` on the bad commit and push, then Update Preview. This reverts code only, never database changes.

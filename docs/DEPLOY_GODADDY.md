# Deploying ARS LMS on GoDaddy (cPanel hosting)

> **ARS LMS is a PHP 8.1+ / MySQL application. It is not a Node.js app.** Use GoDaddy's *cPanel* hosting (Web Hosting / Business Hosting),
> not the "Node.js" application type. A GoDaddy Node.js slot cannot run this code.
> Nothing here deploys automatically. Production cut-over needs written approval (MASTER PROMPT rule).

## 0. Decide first: shared cPanel or VPS?

| Need | Shared cPanel | VPS (GoDaddy or any) |
|---|---|---|
| Pages, users, courses, assessments, certificates, reports | Yes | Yes |
| Video upload + playback (plain MP4, token-protected) | Yes | Yes |
| **HLS AES-128 encryption** (needs FFmpeg + a background worker) | **Usually not** (FFmpeg is rarely installed; long processes are killed) | Yes |
| Many large videos | Limited by disk quota / upload limits | Yes |

The app degrades gracefully: when the worker finds no FFmpeg, the video is marked ready and the lesson plays through the protected PHP range stream
(short-lived signed token, server-side authorisation on every request, dynamic watermark). **That mode is not HLS-encrypted**, so a determined user with
browser developer tools could still capture the stream; it is deterrence, not DRM. Verified locally with FFmpeg removed. **Ask GoDaddy support** (or run
`which ffmpeg` in cPanel Terminal) whether FFmpeg is available. If you need encrypted HLS, use a VPS (see "VPS notes" at the end).

## 1. Prerequisites in cPanel

1. **PHP 8.1 or newer** → *MultiPHP Manager* → choose 8.2/8.3 for the domain.
2. **PHP extensions** (*Select PHP Version → Extensions*): `pdo_mysql`, `mbstring`, `openssl`, `curl`, `json`, `fileinfo`. All are normally on by default.
3. **MySQL 8 / MariaDB 10.5+** → *MySQL Databases*: create a database, a user, and add the user to the database with ALL PRIVILEGES.
   Use a long random password. cPanel prefixes names (e.g. `cpuser_arslms`, `cpuser_arsuser`); use the full prefixed names in `.env`.
4. **PHP limits** (*MultiPHP INI Editor*): `upload_max_filesize = 512M`, `post_max_size = 520M`, `max_execution_time = 300`, `memory_limit = 256M`.
   Also set the same maximums in Admin → Settings (`upload_max_video_mb`). Shared hosts may cap these lower; the lowest limit wins.
5. **HTTPS**: enable *SSL/TLS Status → AutoSSL* (or a purchased certificate) for the domain **before** go-live. The app sends HSTS only over HTTPS.

## 2. Choose where the site lives (do this carefully)

The web server must serve **only the `public/` folder**. `src/`, `config/`, `storage/`, `database/`, `.env` must never be web-reachable.

**Recommended: a subdomain** such as `lms.arssteels.net`.
1. *Domains → Create A New Domain* (untick "share document root"), set **Document Root** to `ars-lms/public` (relative to the home directory).
   The code then lives at `/home/CPUSER/ars-lms/` and only `/home/CPUSER/ars-lms/public` is public.
2. If your plan will not let you set a custom document root, ask GoDaddy support to do it, or use a VPS. **Do not** upload the whole project into `public_html`
   without the root pointing at `public/` (that would expose source and `.env`).

## 3. Get the code onto the server (pull from GitHub)

Repository: `https://github.com/HarishDevs/ARS-LMS` (branch `main`).

**Option A: cPanel Git Version Control** (if shown in your cPanel)
1. *Git™ Version Control → Create*. Turn on **Clone a Repository**.
2. Clone URL: `https://github.com/HarishDevs/ARS-LMS.git` (public repo: no credentials needed).
   Repository Path: `/home/CPUSER/ars-lms`.
3. To update later: *Manage → Pull or Deploy → Update from Remote*.

**Option B: SSH / Terminal** (if enabled)
```bash
cd ~
git clone https://github.com/HarishDevs/ARS-LMS.git ars-lms
# later updates:
cd ~/ars-lms && git pull origin main
```

**Option C: no Git on the plan**: download the repo ZIP from GitHub, upload via File Manager, extract to `/home/CPUSER/ars-lms/`.

## 4. Configure `.env` (never commit it)

```bash
cd ~/ars-lms
cp .env.example .env
php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"   # use the output as APP_KEY
```
Edit `.env` (File Manager editor or `nano`):
```
APP_ENV=production
APP_DEBUG=false
APP_URL=https://lms.arssteels.net
APP_BASE_PATH=
APP_TIMEZONE=Asia/Kolkata
APP_KEY=<the 64 hex characters you just generated>
TRUST_PROXY=false
DB_HOST=localhost
DB_PORT=3306
DB_NAME=cpuser_arslms
DB_USER=cpuser_arsuser
DB_PASS=<the database password>
MAIL_DISABLED=true          # set false after step 7
```
Rules: `APP_DEBUG` must be `false` in production. Back up `APP_KEY` somewhere safe: **if it changes, existing video keys and tokens become unreadable.**
Set permissions: `chmod 600 .env`. Never email or paste `.env` anywhere.

## 5. Create the database tables and the first admin

In cPanel Terminal / SSH, from `~/ars-lms`:
```bash
php bin/migrate.php up
php bin/seed.php
php bin/install.php --email=admin@arssteels.co.in --name="Your Name" --employee-id=ADMIN001
```
The installer prints a **one-time temporary password**. Sign in, then change it immediately (the app forces this).
No terminal on your plan? Ask support to enable SSH, or run the same commands once from a local machine with the DB's remote access enabled
(cPanel → *Remote MySQL*, add your IP, then remove it afterwards).

Make sure the storage folders are writable by PHP:
```bash
chmod -R 750 storage
```

## 6. Background worker (cron)

Required for: video processing, queued emails, deadline reminders, housekeeping.
cPanel → *Cron Jobs* → add **every minute**:
```
* * * * * /usr/local/bin/php /home/CPUSER/ars-lms/bin/worker.php >> /home/CPUSER/ars-lms/storage/logs/worker.log 2>&1
```
(Use the PHP path shown in cPanel *Cron Jobs* help, e.g. `/usr/local/bin/php` or `/opt/cpanel/ea-php83/root/usr/bin/php`.)
A lock file stops overlapping runs. If you have FFmpeg, set `FFMPEG_BIN` / `FFPROBE_BIN` in `.env` to its absolute paths.

## 7. Email

Set `MAIL_DISABLED=false` only after the server can send mail. The app uses PHP `mail()`.
Create a mailbox such as `no-reply@arssteels.net` and set it in Admin → Settings (mail from). Add SPF/DKIM records in cPanel → *Email Deliverability*.
Test: use *Forgot password* with your own address and confirm it arrives (check spam). Until then keep `MAIL_DISABLED=true`; in-app notifications still work.

## 8. Go-live checklist (all must be ticked)

- [ ] `https://lms.arssteels.net/login` loads with a valid certificate and the **padlock**; HTTP redirects to HTTPS.
- [ ] `https://…/.env`, `…/src/Core/Db.php`, `…/storage/` return **404/403**, never content. (If any shows content, **stop**: the document root is wrong.)
- [ ] Admin password changed; temporary password discarded. Create a second admin account for recovery.
- [ ] `APP_DEBUG=false` and the error page shows no stack traces (visit a missing URL).
- [ ] Admin → Settings reviewed (session timeout, password length, lockout, video limits).
- [ ] Cron running: `storage/logs/worker.log` updates each minute.
- [ ] Upload a short test video, play it as a learner account, check the watermark and that the lesson completes.
- [ ] Complete a course with an assessment; confirm the certificate PDF and `/verify/<id>` page.
- [ ] Forgot-password email delivered (if email enabled).
- [ ] Backups configured (below) and one **restore test** performed on a copy.
- [ ] Written approval from the owner for production cut-over.

## 9. Backups

Back up **both**:
1. Database: cPanel *Backup* (or `mysqldump`) daily; keep 14 days off the server.
2. Files: `storage/private/` (uploaded videos, resources, HLS) and `.env`. Weekly full-home backup.
Test a restore before relying on it.

## 10. Updating later (safe routine)

```bash
cd ~/ars-lms
cp -a .env ~/env.backup.$(date +%F)          # safety copy
git pull origin main
php bin/migrate.php up                        # applies only new migrations
```
Take a database backup first. To undo a migration: `php bin/migrate.php down` rolls back the latest one. Hard-refresh the browser afterwards
(the service worker caches static assets; bump `VERSION` in `public/sw.js` when you change CSS/JS).

## 11. Moving the legacy SF Courses data (optional)

`bin/import_legacy.php` reads the old database read-only and writes into ARS LMS. It has **not been run against real legacy data yet**.
Do it first on a copy: restore the legacy dump into a scratch database, point the script at it, review the counts and spot-check users/courses, then repeat in production.
Never modify or delete the legacy files or data.

## 12. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Blank page / 500 | `APP_DEBUG=false` hides details: read `storage/logs/php-error.log` and `app-*.log`. Check PHP version (≥ 8.1) and extensions. |
| "Access denied for user" | Wrong `DB_USER`/`DB_PASS` or the user was not added to the database. Use the **prefixed** names. |
| CSS/JS 404 or HTML served as CSS | Document root is not `ars-lms/public`. |
| Every URL except `/` gives 404 | `.htaccess` not honoured: ask GoDaddy that `AllowOverride` and `mod_rewrite` are enabled (normal on cPanel Apache). |
| Upload fails | PHP limits in step 1.4, or disk quota full. |
| Video stays "queued" | Cron is not running (step 6). Without FFmpeg the video becomes playable via the protected PHP stream once the worker runs. |
| Video "processing failed" | FFmpeg exists but could not encode that file (corrupt/unsupported). See the job log in `media_processing_jobs.log`; re-upload a standard MP4 (H.264/AAC). |
| Users lose their session / keep being logged out | Server clock/timezone, or `session.save_path` not writable. Check Admin → Settings session timeout. |
| Behind a proxy/CDN: HTTPS not detected | Set `TRUST_PROXY=true` **only** if the proxy is yours and sets `X-Forwarded-Proto`. |
| Locked out after failed logins | Wait the lock window (default 15 min) or an admin clears it; an admin can also reset the password. |

## VPS notes (if you need encrypted HLS)

Ubuntu 22.04+ with Nginx + PHP-FPM 8.3 + MySQL 8 + FFmpeg. A ready Nginx example is in `docs/nginx.sample.conf` (root = `ars-lms/public`).
Use Certbot for HTTPS, run the worker as a systemd service or the same cron line, and keep `storage/` outside the web root (it already is).
Everything else in this guide applies unchanged.

## What this guide cannot confirm

GoDaddy plans differ (custom document roots, SSH, Git Version Control, FFmpeg and PHP limits vary by plan). Verify each item on your actual plan
with GoDaddy support **before** the cut-over date, and run the go-live checklist on a staging subdomain first.

# Deploying ARS LMS (Node.js) on GoDaddy cPanel

This is the Node.js edition of ARS LMS. It runs on **GoDaddy Linux hosting with cPanel** through the **Setup Node.js App** tool
(Phusion Passenger). It needs Node.js 18 or newer and one MySQL/MariaDB database (the schema is the same as the PHP edition).

> Nothing here deploys automatically. Production cut-over needs your written approval (see section 12).

## 0. Check your plan first (5 minutes, saves hours)

| Need | Where to look | If missing |
|---|---|---|
| **Setup Node.js App** icon in cPanel (Software section) | cPanel home | Plan has no Node support. Use a GoDaddy **VPS**, or the PHP edition on this plan. |
| Node.js **18+** in the version dropdown | Setup Node.js App > Create | Ask GoDaddy support to enable a newer version. |
| **Terminal** in cPanel, or SSH access | cPanel home / GoDaddy hosting settings | You cannot run `migrate`/`seed`/`install`. Ask support to enable SSH. |
| **MySQL Databases** + user creation | cPanel home | Required. |
| **Git Version Control** (optional) | cPanel home | Use a ZIP upload instead (section 2b). |
| **Cron Jobs** | cPanel home | Needed for background jobs when the app sleeps (section 7). |
| **FFmpeg** | Not installed on shared hosting | Videos still play (protected file stream, **not** encrypted HLS). For encrypted HLS use a VPS with FFmpeg. |

GoDaddy plans differ; confirm these with GoDaddy support before you promise a date.
Windows/Plesk hosting and "Managed WordPress" are **not** supported.

## 1. Create the database

cPanel > **MySQL Databases**
1. Create a database, e.g. `cpuser_arslms`.
2. Create a user with a strong password, e.g. `cpuser_arslms`.
3. Add the user to the database with **ALL PRIVILEGES**.
4. Note the three names and the password (cPanel prefixes them with your account name). Host is `localhost`.

## 2a. Get the code (Git, recommended)

cPanel > **Git Version Control** > Create
- Clone URL: `https://github.com/HarishDevs/ARS-LMS.git`
- Repository path: `/home/<cpanel-user>/ars-lms` (**outside** `public_html`)
- After cloning, open the repository's **Manage** page and check out branch **`nodejs`**.

## 2b. Get the code (ZIP, if Git is not available)

Download the `nodejs` branch ZIP from GitHub, upload it with **File Manager** to `/home/<cpanel-user>/` and extract it to `ars-lms`.
Do not upload `node_modules` or `.env`.

## 3. Create the Node.js app

cPanel > **Setup Node.js App** > **Create Application**

| Field | Value |
|---|---|
| Node.js version | 18 or newer (20 recommended) |
| Application mode | **Production** |
| Application root | `ars-lms` |
| Application URL | the (sub)domain, e.g. `lms.arssteels.net` (a sub-domain is simplest; a sub-folder needs `APP_BASE_PATH`) |
| Application startup file | `app.js` |

Click **Create**. Then on the same page:

**Environment variables** > Add (all are required unless marked optional):

| Name | Value |
|---|---|
| `APP_ENV` | `production` |
| `APP_URL` | `https://lms.arssteels.net` (no trailing slash) |
| `APP_KEY` | 64 random hex characters. Generate in the cPanel terminal: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Keep a copy.** Changing it later signs everyone out, breaks video tokens and encrypted video keys. |
| `DB_HOST` | `localhost` |
| `DB_NAME` / `DB_USER` / `DB_PASS` | from section 1 |
| `TRUST_PROXY` | `true` |
| `APP_TIMEZONE` | `Asia/Kolkata` |
| `MAIL_DISABLED` | `true` until SMTP is configured (section 6) |
| `INLINE_WORKER` | `true` |
| `CRON_KEY` | 32+ random characters (used by the cron job in section 7) |
| `APP_BASE_PATH` | *(optional)* only for sub-folder installs, e.g. `/lms` |

(You can instead copy `.env.example` to `.env` in the app folder with File Manager and fill it in. Real environment variables win over `.env`.)

Click **Run NPM Install** (installs the 5 dependencies; none need compiling).

## 4. Create the tables and the first admin

On the Setup Node.js App page copy the command shown under **Enter to the virtual environment** and run it in the cPanel **Terminal** (or SSH), then:

```bash
cd ~/ars-lms
node bin/migrate.js up          # creates the tables
node bin/seed.js                # permissions, roles, default settings
node bin/install.js --email=you@arssteels.co.in --name="Your Name"
```

`install.js` prints a one-time temporary password. You must change it at first sign-in. There are no default accounts.

Click **Restart** on the Setup Node.js App page. Open `https://lms.arssteels.net/healthz` (should say `ok`) and then the site.

## 5. HTTPS

cPanel > **SSL/TLS Status** > run **AutoSSL** for the domain. Then force HTTPS (cPanel > Domains > *Force HTTPS Redirect*).
With `TRUST_PROXY=true` the app marks cookies `Secure` and sends HSTS only over HTTPS.

## 6. Email

On GoDaddy **Node.js Hosting** (the Git-deploy product) outbound SMTP is blocked: set `MAIL_DISABLED=false`, leave `SMTP_HOST` unset, and the app uses the platform's email gateway. The "from" address is chosen by GoDaddy; Admin > Settings "from email" is used as Reply-To.

On cPanel or other hosts, set these variables and restart (use your mailbox from cPanel > Email Accounts, or any SMTP provider):

```
MAIL_DISABLED=false
SMTP_HOST=mail.arssteels.net   SMTP_PORT=465   SMTP_SECURE=true
SMTP_USER=no-reply@arssteels.net   SMTP_PASS=...
```
Then set *Admin > Settings > mail from address* and trigger a password reset for a test user to confirm delivery.

## 7. Background jobs (video processing, email queue, due-date reminders)

`INLINE_WORKER=true` runs them inside the web process, but shared hosting puts idle Node apps to sleep.
Add a cPanel **Cron Job** (every minute) so the jobs always run and the app is kept warm:

```
* * * * * curl -fsS "https://lms.arssteels.net/internal/cron?key=YOUR_CRON_KEY" >/dev/null 2>&1
```
(The endpoint returns 404 without the right key.) Alternative if you have the virtual-environment path: `* * * * * cd ~/ars-lms && /path/to/nodevenv/bin/node bin/worker.js`.

## 8. Video on shared hosting (read this)

* FFmpeg is normally **not** available. Uploaded videos are then marked ready automatically and play through the protected stream
  (signed token, access re-checked on every request, one live session per account, dynamic watermark). This **deters** casual copying; it is **not** DRM
  and the file is **not encrypted**.
* With FFmpeg (VPS or a host that provides it) the worker produces AES-128 encrypted HLS. Set `FFMPEG_BIN` / `FFPROBE_BIN` if they are not on `PATH`.
* Large uploads: shared-hosting proxies often cap request size/time. Test a real video of your typical size on the staging URL. If uploads over roughly 100-200 MB fail,
  lower `UPLOAD_MAX_MB`, ask GoDaddy to raise the limit, or move to a VPS.

## 9. Updating later

1. Git Version Control > **Update from Remote** (or upload the new ZIP).
2. Setup Node.js App > **Run NPM Install** (only when `package.json` changed).
3. Terminal: `cd ~/ars-lms && node bin/migrate.js up`
4. **Restart** the app. Smoke test: sign in, open a course, play a video.

Roll back a migration with `node bin/migrate.js down` (one file at a time). Always take a database backup first.

## 10. Backups

Back up **both**: the database (cPanel > Backup, or `mysqldump`) **and** `~/ars-lms/storage/private` (uploaded videos, resources) **and** the value of `APP_KEY`.
Test one restore before go-live.

## 11. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| "Incomplete response received" / 503 | App failed to start. Check `~/ars-lms/storage/logs/app-*.log` and the Passenger log (cPanel > Errors). Usual causes: missing `APP_KEY` (>= 32 chars), wrong DB credentials, `npm install` not run. |
| `Cannot find module ...` | Run **NPM Install**, restart. |
| `ER_ACCESS_DENIED_ERROR` | DB user not added to the database, or wrong prefix in `DB_USER`/`DB_NAME`. |
| Redirect loop to `/login` | `TRUST_PROXY` not `true` over HTTPS, or `APP_URL` wrong. |
| Pages work but CSS/JS 404 in a sub-folder | Set `APP_BASE_PATH` (e.g. `/lms`) and restart. |
| Everyone logged out after an update | `APP_KEY` changed. Restore the old key. |
| Upload fails with 413/timeout | Proxy limit, see section 8. |
| Emails not arriving | `MAIL_DISABLED` still `true`, wrong SMTP port/SSL, or SPF/DKIM missing for your domain. |

## 12. Go-live checklist (needs your written approval)

- [ ] Plan checks in section 0 confirmed with GoDaddy (Node 18+, terminal/SSH, upload limits, FFmpeg decision).
- [ ] Staging sub-domain tested on desktop and mobile: sign-in, 2FA, course, video, assessment, certificate PDF, admin screens.
- [ ] `APP_KEY` generated, stored safely; seeded admin password changed; `.env` not web-accessible (it lives outside `public/`).
- [ ] HTTPS forced; SMTP verified with a real password-reset mail.
- [ ] Cron job running (`/internal/cron`), backups scheduled and one restore tested.
- [ ] Written approval from the business owner for the production cut-over.

## What was and was not verified (honest status)

Verified locally against MySQL 8 (Docker): migrations, seed, installer, login/lockout/2FA, admin screens, course/lesson/video flow, assessments, certificates,
reports, CSRF and permission checks (see `docs/TASKS.md`).
**Not verified on a real GoDaddy account:** Passenger start-up, the Node version GoDaddy offers, upload limits, outbound SMTP, cron reachability, FFmpeg availability.
Do the staging run (section 12) before any production switch.

# Porting contract: PHP (ars-lms) -> Node.js (ars-lms-node)

The PHP app at `D:\sfcourses.arssteels.net\ars-lms` is the **specification**. The Node app here must behave identically:
same URLs, same form field names, same HTML structure and CSS classes (the CSS/JS in `public/assets` are shared and unchanged),
same permissions, same validation messages, same audit-log actions, same flash messages. Do **not** add features, restyle, or "improve" anything.

## Stack
Express 4, mysql2 (pure JS), EJS 3, bcryptjs, multer, nodemailer. CommonJS (`'use strict'`). No other dependencies without asking.

## Layout
```
app.js                      Passenger startup file
config/{brand,permissions}.js
src/core/{env,db,session,validator,logger,util}.js
src/services/*.js           ported services (DONE - read them, do not rewrite)
src/http.js, router.js, routes.js, server.js, helpers.js
src/controllers/{auth,learner,stream,api}.js, src/controllers/admin/{admin,course}.js   <- being ported
views/**/*.ejs              <- being ported (layouts, partials, errors, offline are DONE)
bin/{migrate,seed,install,worker}.js
```

## Controllers
A controller file is `module.exports = { actionName: async (req, res) => {...}, ... }`. Action names are fixed by `src/routes.js`
(they are the PHP method names). Errors thrown inside an action are caught by the router wrapper (500 page / JSON error).

### What `req` gives you
| PHP | Node |
|---|---|
| `$this->user()` | `req.user` (row without password_hash / two_factor_secret). `req.user.id` is a Number. |
| `$this->uid()` / `orgId()` | `Number(req.user.id)` / `Number(req.user.organization_id \|\| 1)` |
| `$this->can('x')` | `Permissions.has(req.perms, 'x')` (sync; `req.perms` preloaded) or `await Permissions.can(id, 'x')` |
| `$req->params['id']` | `req.params.id` (strings) |
| `$req->str('k')` / `int('k')` / `input('k')` | `req.str('k')` / `req.int('k')` / `req.input('k')` (body first, then query). Arrays posted as `a[]`/`a[b]` arrive via `req.body.a` (qs parsing) |
| `$req->post['k']` / `$req->query['k']` | `req.body.k` / `req.query.k` |
| `$req->files['x']` | `req.file` (multer, only on routes declared with `upload:x`): `{originalname, path, size}` or `undefined` |
| `$req->ip()` / `ua()` | `req.ip` / `req.ua` (properties, not functions) |
| `$req->json()` | `req.body` (JSON body already parsed) |
| `$_SESSION['k']` | `req.session.k` (signed cookie; keep values small; delete with `delete req.session.k`) |
| `$req->isJson()` | `req.isJson` |

### What `res` gives you
| PHP | Node |
|---|---|
| `$this->view('learner/x', $data)` | `await res.view('learner/x', data)` (layout `layouts/learner`) |
| `$this->admin('admin/x', $data)` | `await res.admin('admin/x', data)` (layout `layouts/admin`) |
| `View::render('..', [], 'layouts/auth')` | `await res.view('auth/login', data, 'layouts/auth')` |
| `$this->redirect('/x')` | `res.go('/x')` (adds APP_BASE_PATH; absolute http(s) URLs pass through) |
| `$this->flash('success','..')` | `res.flash('success', '..')` |
| `Response::ok($d, $meta)` | `res.ok(d, meta)` |
| `Response::error(code,msg,status)` | `res.fail(code, msg, status)` (JSON for /api/* or Accept: json, otherwise the HTML error page) |
| `forbidden()` / `notFound()` | `res.forbidden(msg?)` / `res.notFound()` |
| `Response::text/ json / file download` | `res.type('text/csv; charset=utf-8').set('Content-Disposition', ...).send(body)`; `res.json(...)`; Buffers via `.send(buffer)` |
| `Response::file(path, mime, range)` | `res.sendRange(absPath, mime, extraHeaders)` |

Always `return` after sending a response. `paginate()` from PHP Controller: re-implement as a small local helper in your controller
(`total = Number(await Db.val(countSql, params))`, `pages = Math.max(1, Math.ceil(total/per))`, `page = clamp(req.int('page',1),1,pages)`,
`rows = await Db.all(sql + ' LIMIT n OFFSET m', params)`), returning `{rows, page, pages, total}`.
`audit()` from PHP Controller: `await Audit.log(Number(req.user.id), action, type, id, details)`.

### Services (all `async` unless noted; names are the PHP method names in camelCase)
`require('../services/<name>')` (from `src/controllers`) or `require('../../services/<name>')` (from `src/controllers/admin`):
`auth` (hashPassword, verifyPassword, attempt, verifyTwoFactor, login(user, req), logout(req), revokeAllSessions, setPassword, createResetToken, consumeResetToken),
`permissions` (has, can, canAny, flush, forUser), `accesspolicy` (checkCourse, entitledCourses, evaluate, userContext), `settings` (get/int/bool/set/all/defaults/appName),
`audit` (log), `notifier` (send, unreadCount, recent, markRead, mail), `assignments` (create, revoke, targetUserIds, applyRulesToUser),
`progress` (heartbeat, recalc, continueWatching), `assessments` (start, questionsFor, submit), `certificates` (issue, status, pdf -> Buffer),
`media` (storeVideo, storeFile, resolve, root, validate, VIDEO_MIMES/DOC_MIMES/IMAGE_MIMES, decryptKey, processNext), `playback` (authorize, verifyStream, longToken, beat, end),
`reports` (summary, ..., pdf -> Buffer, csv -> string), `csvimport` (parse, commit, randomPassword, COLUMNS), `totp`, `scoring`, `videotokens`, `csv`, `simplepdf`.
Core: `core/db` (`all, one, val, exec, insert, update, transaction, in`), `core/validator` (`check(input, rules) -> [clean, errors]`, `passwordErrors`), `core/util`, `core/logger`, `core/env` (`Env.get/bool/int/basePath`), `brand`.
Read the service files for exact signatures - they are small.

### Database notes
`Db.*` returns plain objects. DATETIME/DATE columns are **strings** ("YYYY-MM-DD HH:MM:SS", UTC) - exactly like PDO. COUNT()/SUM of ints may come back as numbers or
decimal strings: wrap with `Number()` before arithmetic/comparison. `tinyint` flags come back as numbers 0/1. Use `?` placeholders only (never interpolate user input).
Inside `Db.transaction(async () => { ... })` all `Db.*` calls automatically use the transaction connection.
Use `Db.insert(table, obj)` -> insertId (Number).

## Views (EJS)
- File `views/<dir>/<name>.ejs` for every PHP `views/<dir>/<name>.php`. Print text with `<%= %>` (auto-escaped, = PHP `e()`), print trusted HTML with `<%- %>`.
- Helpers available in every template (same names as PHP): `e, url, asset, base_path, fdate, fdatetime, fdur, badge, status_badge, icon, pager, old, brand_icon, nl2br, qs, csrf_field, csrf_token, can, can_any, app_name, nav_current`, plus `brand` (`brand.url('KEY')`, `brand.get('KEY')`, `brand.icon('name')`), `me` (current user), `flash`, `unread`, `query` (req.query).
  HTML-returning helpers (`badge, status_badge, icon, pager, csrf_field, brand_icon, nav_current, nl2br`) must be printed with `<%- %>`.
- A view sets page metadata for its layout through the `head` object: PHP `$title = 'X'` -> `<% head.title = 'X'; %>`; `$scripts = ['assets/js/player.js']` -> `<% head.scripts = ['assets/js/player.js']; %>`; `$desc` -> `head.desc`.
  Admin pages also may pass `crumbs` (trusted HTML string) as data.
- Partials: PHP `View::partial('partials/course_card', [...])` -> `<%- include('/partials/course_card', {...}) %>` (absolute path from `views/`; parent locals are inherited).
- **EJS throws on undefined variables.** PHP's `$x ?? 'd'` must become `(typeof x !== 'undefined' && x !== null ? x : 'd')`, or have the controller always pass every variable the view uses (preferred: pass defaults from the controller).
- Do not use the name `page` for the layout object (pagination data uses `page`); the layout object is `head`.
- `date('Y')` -> `new Date().getFullYear()`. PHP `(int)`, `round`, `number_format`, `ucfirst`, `count`, `implode` -> plain JS.
- No inline `<script>`/`onclick` (CSP forbids them) - the PHP views already comply; keep `data-*` hooks identical.

## Testing without the login controller
`tests/support.js` -> `const { cookieFor } = require('../tests/support'); const { cookie, csrf } = await cookieFor('user@email')` gives a valid session cookie + CSRF token
for an existing user (set env DB_* first). Use `curl -H "Cookie: ..." -d "_csrf=..."`. Create users with `node bin/install.js --email=a@b.co --name=Admin` (prints a one-time password; user has role super_admin)
and learners by inserting with `Auth.hashPassword`.
Each worker has its **own database** (already migrated+seeded) and port; set them via environment variables (they override `.env`):
`DB_HOST=127.0.0.1 DB_PORT=3317 DB_USER=ars DB_PASS=ars_local_test DB_NAME=<yours> PORT=<yours> node app.js` (run in background; stop only the process you started).
Never touch databases `ars_lms`, or other workers' databases, or MySQL containers on ports 3306/3307.

## Rules
- Port every action and every view in your scope completely; compare against the PHP file line by line (validation, permissions, audit actions, flash texts, redirects, edge cases).
- You may only create/overwrite files in your scope. Shared files (`src/core/*`, `src/http.js`, `src/helpers.js`, `src/services/*`, layouts/partials) are owned by the lead: if you find a bug there, make the smallest possible `Edit` and list it in your final report; do not rewrite them.
- Verify by actually running the app against your database and requesting every page/action in your scope (status codes, rendered HTML sanity, DB side effects). Check `storage/logs/app-*.log` for errors. Report honestly what you verified and what you could not.
- Do not commit with git. Do not read or print secrets from `.env` beyond what is needed.

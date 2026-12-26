# Bug register

Environment for all: local Windows, Node 22, MySQL 8 (Docker), version 2.1.0. "Test" names a check in `tests/e2e_rules.js` unless stated; those checks failed on 2.1.0 and pass now unless marked otherwise.

## Fixed in 2.2.0

| ID | Pri | Module | Role | Reproduce → actual (expected is the opposite) | Root cause | Fix (files) | Test |
|---|---|---|---|---|---|---|---|
| B01 | P1 | Assessments | Trainer | Leave an option blank, tick a later one → the next option is marked correct | Blank rows removed before ticks were matched | admin/course.js | blank option keeps the ticked answer |
| B02 | P1 | Assessments | Learner | Delete a question during an attempt → every submit fails | No score entry for the missing question | assessments.js | submit works after a question was deleted |
| B03 | P1 | Import | Admin | Re-import a user with only id, name, email → department, designation, mobile erased | Missing columns saved as empty | csvimport.js | CSV update keeps the department |
| B04 | P1 | Progress | Learner | Remove access while a video is open, send "ended" → lesson completes | Heartbeat did not check access | api.js | no completion once access is gone |
| B05 | P1 | Organisation | Admin | Delete a group used to block a course → blocked people get in | Targets deletable while referenced | admin/admin.js | a group used to block access cannot be deleted |
| B06 | P1 | Courses | Admin | Certificate validity 5,000,000 → completion saved, certificate lost; huge rule days break user saving | No upper limits; two writes not atomic | admin/course.js, progress.js | impossible certificate validity / rule due days |
| B07 | P2 | Video | Learner | Six simultaneous players → all allowed | Check then insert | playback.js | only one allowed |
| B08 | P2 | Assignment | Admin | Revoke an automatic assignment → returns on next save; no button to remove a rule | Revoked rows ignored | assignments.js, course_access.ejs | does not come back; rule can be removed |
| B09 | P2 | Reports | Admin | Employee hours multiplied by number of courses | SUM over joined rows | reports.js | hours are not multiplied |
| B10 | P2 | Forms | Any | Unknown ids, huge numbers, lists as text → server error | Missing validation | validator.js, admin controllers | out-of-range…; a list where text is expected |
| B11 | P2 | Web | Anyone | Damaged cookie, broken JSON or address, oversized body → server error | Client errors treated as ours | session.js, server.js | broken cookie / JSON / address |
| B12 | P2 | Assignment | Admin | Due date 2026-13-45 → server error; expiry before start accepted | Weak date check | admin/course.js | impossible dates are refused |
| B13 | P2 | Courses | Admin | Two courses require each other → both locked for ever | Only self-reference refused | admin/course.js | cannot require each other |
| B14 | P2 | Users | Super Admin | Only Super Admin saves themselves without the role → no administrator left | No guard | admin/admin.js | keeps the role |
| B15 | P2 | Sessions | Any | Open tab never times out | Notification poll counted as activity | auth.js | poll does not extend the session |
| B16 | P2 | Sign-in | Any | Old reset link works after a password change | Other tokens not expired | auth.js, admin.js | reset link is dead |
| B17 | P2 | Assessments | Trainer | Unlink every question of a published test → course cannot be completed | No guard | admin/course.js | keeps its questions |
| B18 | P2 | Assessments | Learner | Device clock ahead → test submits itself blank | Browser computed time left from its own clock | learner.js, assessment.js | timer is told the seconds left (clock skew itself not simulated) |
| B19 | P2 | Dates | Any | Between 00:00 and 05:30 IST, due and expiry dates use yesterday | UTC date used | util.js, reports.js, certificates.js | unit: business dates follow the local calendar |
| B20 | P2 | Notifications | Learner | Overdue reminder sent although access is blocked | Reminders ignored access rules | worker.js, reports.js | no overdue reminder; not listed as pending |
| B21 | P2 | Notifications | Learner | Assigned while draft → never told | Only sent at assignment time | admin/course.js | publishing notifies |
| B22 | P2 | Concurrency | Admin | Simultaneous duplicate create or new version → server error; 8 identical assignments stored; modules share a position | No locking | server.js, assignments.js, admin/course.js | simultaneous … (4 checks) |
| B23 | P2 | Video | Learner | 15 s after finishing: "Playback was moved to another device" | Player kept reporting on a closed session | player.js | browser check by script: message stays, replay plays (not in a saved suite) |
| B24 | P3 | Accessibility | Any | Unnamed progress bars and footer link, mismatched button name, wrong tab role | Markup | views | axe scan: 4 rules → 0 |
| B25 | P3 | Layout | Learner | Sideways scrolling at 320 and 768 px | Top bar too wide | app.css | width scan: 18 faults → 0 |
| B26 | P3 | Import | Admin | Over-long value or another person's email → server error | Not validated per line | csvimport.js, admin.js | reported with its line (email clash: no dedicated test) |
| B27 | P3 | Video | Admin | Restart during conversion leaves "processing" for ever | Running jobs never requeued | media.js | not tested |
| B28 | P3 | Assessments | Trainer | Label promised option shuffling that does not happen | Wrong label | assessments.ejs | by reading |

Also added a lock so two clicks on "Start" cannot create the same attempt; a reviewer predicted an error there that the test could not reproduce.

## Open: needs an owner decision

| ID | Pri | Question |
|---|---|---|
| D01 | P1 | An expired certificate is never renewed, and a new course version does not require retraining. What should count as recertification? |
| D02 | P2 | Unpublishing or adding a lesson does not recalculate people already enrolled. Should it? |
| D03 | P2 | Trainers read reports on all employees; Auditors see an empty course list. Intended? |
| D04 | P2 | No screen revokes a certificate, although the permission exists. |
| D05 | P2 | Two people editing the same record: the last save wins silently. |
| D06 | P3 | CSV import can no longer clear a field by leaving it blank (this prevents accidental erasure). |
| D07 | P3 | Settings "Backups enabled", "Tagline", "Support email" do nothing; a push-subscription API has no sender. Remove or build? |
| D08 | P3 | Deleting a question, assessment or lesson removes its history. |
| D09 | -- | Video completion stays as is (decided 26 Dec 2026). |

## Not in the product
Descriptive questions, manual marking, negative or partial marks, answer-order shuffling, scheduled publishing, a review state, course import, Excel export, more than one organisation in the UI, refresh tokens.

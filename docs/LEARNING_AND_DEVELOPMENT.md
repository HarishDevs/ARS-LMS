# Learning and development: three channels, one record (v3.0.0)

## Before first use (on the live site)
1. **Admin → Users:** give the HR staff the role **HR (Learning & Development)**.
2. **Admin → Departments:** set the **Head (HOD)** of every department. An employee whose department, parent department and manager are all missing cannot submit a request.
3. **Admin → Users:** check each employee has a department (and designation, if you nominate by it).

## Who does what
| Role | Can |
|---|---|
| Employee | Library, own requests, own training, My learning, certificates |
| HOD (set on the department; not a separate role) | My team: approve, return or reject; team record; upcoming training |
| HR | HR approval, certificate verification, HR training, attendance, completion, L&D overview, reports, library courses |
| LMS Administrator | Configuration, users, courses, HR training, L&D overview. Does **not** give HR approval |

Nobody can approve their own request, verify their own certificate, mark their own attendance or confirm their own completion.

## Existing versus required
| Requirement | Before 3.0 | Now |
|---|---|---|
| Library: courses, categories, publish/archive, assignment, progress, quizzes, certificates | Present | Kept |
| Objectives, video links, text lessons, images, drag-and-drop order | Missing | Added |
| Suggested categories | Missing | Added once |
| Course request with HOD then HR approval, certificate verification | Missing | Added |
| HR scheduled training, nomination, attendance, completion, calendar | Missing | Added |
| Consolidated learning record with filters | Partial (library only) | All three channels |
| HOD and HR dashboards, request/training/attendance reports | Partial | Added |
| HR role, department head | Missing | Added |
| Notifications for requests and training | Missing | Added (in-app; email when mail is configured) |

## Rules worth knowing
- Request statuses: draft, pending HOD, returned or rejected by HOD, pending HR, returned or rejected by HR, approved, in progress, certificate awaiting verification, certificate rejected, completed, cancelled. The brief's "Certificate pending" is "approved/in progress past its end date" and shows as overdue; "Submitted" and "Certificate submitted" are history entries.
- Attendance % = (present + late) / sessions, leaving out excused ones. An unmarked session counts as not attended.
- Completion needs every session to be past, the minimum attendance, a passed assessment if required, and HR's confirmation. There is no override.
- A lesson without an uploaded video is completed with a button after a minimum time on the page. That is time on the page, not proof the video was watched.

## Not covered
- **Uploaded videos are still lost when the site is published again**  (GoDaddy replaces the disk) unless cloud storage is set up: see `CLOUD_STORAGE.md`. YouTube/Vimeo links are not affected.
- Recurring sessions repeat weekly only. Attendance has individual and "mark the rest present" entry, no file import.
- Trainer names are free text; trainers do not mark attendance themselves.
- The HR training assessment result is recorded by HR; it is not an online quiz.
- Not built (the brief's optional extras): training needs analysis, annual plan, budgets, skill matrix, certificate expiry for external/HR certificates, training ROI.

## Tests
`tests/e2e_learning.js` drives all three workflows with separate accounts (test database only).

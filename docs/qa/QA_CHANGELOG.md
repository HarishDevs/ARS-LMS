# QA change log

## 2.2.0 (26 Dec 2026)
28 defects fixed (B01 to B28). Behaviour changes to tell administrators:
- Departments, designations and groups that still assign or block a course cannot be deleted.
- CSV import keeps existing values where a column is blank.
- Due and expiry dates follow Indian time (`APP_TIMEZONE`).
- A published assessment cannot be left without questions; one that loses its last question returns to draft.
- Upper limits on certificate validity (36,500 days), due days (3,650), marks per question (100), attempts (1,000).
No database migration; rolling back is redeploying 2.1.0.

## 2.1.0 (25 Dec 2026)
See docs/QA.md.

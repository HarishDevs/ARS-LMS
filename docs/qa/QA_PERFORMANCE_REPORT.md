# Performance

26 Dec 2026, one developer laptop running the app (production mode) and MySQL 8 in Docker. 60 courses, 8 enrolments per employee. **Not a measurement of GoDaddy.**

## One request at a time, p95 milliseconds (20 requests; 3 for the pending report at 5,000 and above)

| Page | 100 | 500 | 1,000 | 5,000 | 10,000 employees |
|---|---:|---:|---:|---:|---:|
| Learner dashboard | 34 | 37 | 29 | 33 | 29 |
| Course catalogue | 30 | 28 | 40 | 26 | 46 |
| Admin dashboard | 47 | 47 | 66 | 174 | 294 |
| Users list | 16 | 17 | 21 | 19 | 22 |
| Employee report | 22 | 27 | 33 | 94 | 174 |
| Pending report | 47 | 49 | 58 | 100 | 171 |

Employee PDF at 10,000: 305 ms, 5 MB. CSV: 141 ms. Dashboard timings are for the administrator account.

## Concurrent requests at 10,000 employees (300 per level)

| Concurrency | Dashboard p95 / p99, req/s | Catalogue p95 / p99, req/s | Users p95 / p99, req/s |
|---|---|---|---|
| 10 | 110 / 135, 112 | 119 / 324, 95 | 48 / 60, 243 |
| 25 | 438 / 443, 105 | 258 / 285, 105 | 135 / 143, 230 |
| 50 | 579 / 605, 111 | 580 / 624, 95 | 243 / 268, 234 |
| 100 | 1022 / 1037, 107 | 1001 / 1010, 106 | 472 / 481, 238 |

No errors. One CPU core is the limit for dashboard and catalogue (about 100 pages a second). Node memory ranged 330 to 910 MB and fell back between runs; **check the memory limit of the hosting plan.**

## Not measured
Median per level (in the raw run), database query times, writes under load (sign-in, submit, video heartbeat), video streaming, many separate signed-in users (one session was used).

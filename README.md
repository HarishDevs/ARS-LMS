# ARS LMS (Node.js edition)

Learning Management System for ARS: courses, protected video, assessments, certificates, RBAC, audit, reports, PWA.
Express + EJS + MySQL. Runs on GoDaddy cPanel **Setup Node.js App** (Passenger).

* Deploy: [docs/DEPLOY_GODADDY_NODE.md](docs/DEPLOY_GODADDY_NODE.md)
* Env template: [.env.example](.env.example)
* Port notes / architecture contract: [docs/PORTING.md](docs/PORTING.md)

```bash
npm install
cp .env.example .env            # fill APP_KEY and DB_*
node bin/migrate.js up && node bin/seed.js
node bin/install.js --email=you@company.com --name="Your Name"   # prints a one-time password
node app.js                      # http://localhost:3000
npm test                         # unit tests (no database needed)
```

The database schema is identical to the PHP edition (same migrations), so an existing PHP database can be used as-is.
The PHP edition lives on the `main` branch of this repository.

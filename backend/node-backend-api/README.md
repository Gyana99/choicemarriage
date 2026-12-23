# Patrabibaha / ChoiceMarriage API (Node.js)

An Express.js + MySQL port of the Lumen backend in `../backed-api`. All of these stay the same:
- paths and HTTP methods
- request fields and response JSON
- status codes
- JWT headers and cookies
- the CryptoJS envelopes
- upload field names

The Angular website and admin panel only need their `baseApiURL` changed.

## Quick start (Windows / XAMPP)

```powershell
cd E:\Xampp\htdocs\patrabibaha\node-backend-api
copy .env.example .env      # edit DB_*, JWT_SECRET, CRYPTO_PASSPHRASE, UPLOAD_PATH
npm install
npm run dev                 # http://localhost:3000 (auto-restart)
```

| Command | What it does |
|---|---|
| `npm start` | Run the API (`node src/server.js`) |
| `npm run dev` | Run with nodemon |
| `npm test` | Jest unit + Supertest integration tests. They need the local test DB `choicemarriage_node_test` and refuse to run against any database not named `*test*`. |
| `npm run test:unit` / `npm run test:integration` | Run one suite |
| `npm run parity` | Compare Lumen (`LUMEN_URL`, default :8099) with Node (`NODE_URL`, default :3099); see `docs/API_TEST_REPORT.md` |
| `npm run docs:openapi` | Regenerate `docs/openapi.json` from the route table |
| `npm run db:backup` | Timestamped `mysqldump` into `DB_BACKUP_DIR`. Never overwrites a file. |

Useful URLs:
- `GET /`: version string, as Lumen returned it
- `GET /health`: liveness and DB check
- `/api-docs`: Swagger UI, when `ENABLE_API_DOCS` is true
- `/storage/*`: uploaded files. The ID-proof, horoscope and payment-slip folders need a login.

## Frontend change

In `patrabibaha/src/environments/environment*.ts` and `Patarabibaha-Admin/src/environments/environment*.ts`, set:

```ts
baseApiURL: 'http://localhost:3000/',   // or the production Node URL
```

If Node is deployed at the old path (`/backend-api/public/`, see the deployment guide), production needs no frontend change at all.

## Project layout

```
src/
  app.js, server.js      Express app and process entry point
  config/                environment + MySQL pool
  middleware/            CORS, JWT, body parsing, uploads, rate limits, errors
  routes/index.js        route table mirroring backed-api/routes/web.php
  controllers/           request handlers by area
  services/              match engine, mail, PDF, file storage, access policy
  helpers/, utils/       Laravel/PHP-compatible helpers, crypto, logger
  views/mail/            e-mail templates (converted from Blade)
  jobs/                  optional cron scheduler
tests/                   unit + integration tests
scripts/                 parity, OpenAPI, inventory, progress, backup, Blade converter
docs/                    analysis, inventory, mapping, progress, tests, security, deployment
```

## Documentation

- [Project analysis](docs/PROJECT_ANALYSIS.md)
- [API inventory](docs/API_INVENTORY.md): every route, Lumen vs Express
- [API mapping](docs/API_MAPPING.md): where the logic moved, and **every behaviour difference**
- [Database analysis](docs/DATABASE_ANALYSIS.md)
- [Migration progress](docs/MIGRATION_PROGRESS.md): per-endpoint migration, testing and compatibility status
- [API test report](docs/API_TEST_REPORT.md)
- [Security report](docs/SECURITY_REPORT.md): fixed issues, required deployment actions, remaining risks
- [Deployment guide](docs/DEPLOYMENT_GUIDE.md): Windows/XAMPP and cPanel

## Safety notes

- `.env`, `logs/`, `uploads/` and `backups/` are git-ignored. Never commit real credentials.
- With `MAIL_MAILER=log` no e-mail is sent. Use it for every non-production environment.
- The original Lumen project and the production database are not modified by anything in this folder.

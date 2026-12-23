# Project analysis

## Repository layout

| Folder | What it is | Touched by this migration |
|---|---|---|
| `backed-api/` | Lumen 10.0.4 backend (PHP 8, `laravel/lumen-framework ^10`) | **No.** Read only. A scratch copy was used for parity testing. |
| `patrabibaha/` | Angular public website | No |
| `Patarabibaha-Admin/` | Angular admin panel | No. Only `baseApiURL` needs to change (see DEPLOYMENT_GUIDE). |
| `storage/` | Uploaded files used by Lumen (`FILE_UPLOAD_PATH=../../storage`) | No. Node can point `UPLOAD_PATH` at the same folder. |
| `node-backend-api/` | **New** Express.js port | Yes |

## The Lumen backend

- **Framework:** Lumen 10.0.4 with Facades and Eloquent enabled. No models are used, though: every query goes through `DB::table()` or raw SQL.
- **Routing:** one file, `routes/web.php`. It has 117 registrations plus the `GET /` closure, which gives 112 distinct method+path pairs.
  - 83 registrations sit inside the `JwtMiddleware` group.
  - Five paths are registered twice. Lumen keeps the last registration, so `/addUserDataFirstApi`, `/addUserDataSecondApi` and `/getAllData` are effectively **public**.
- **Middleware:**
  - `CorsMiddleware` echoes the origin back from an allow-list, sends `*` otherwise, and answers OPTIONS with 200 `{"method":"OPTIONS"}`.
  - `JwtMiddleware` uses firebase/php-jwt with HS256. It reads the `Bearer` header or the `authToken` cookie.
- **Controllers:** 18 controller files, with about 6,000 lines of business logic. The largest are `filterController` (the match engine, 14 query variants), `userController`, `memberController`, `planCalculationController` and `dynamic_Crud_controller`.
- **Encryption:** `CryptoHelper` implements the CryptoJS-compatible AES-256-CBC "OpenSSL salted" envelope `{ct, iv, s}` with an EVP_BytesToKey MD5 key derivation. The passphrase is hard-coded in `constant.php`.
- **Mail:** 10 Blade templates in `resources/views/mail/*`, sent through SMTP and dispatched synchronously (`QUEUE_CONNECTION=sync`).
- **PDF:** Dompdf builds the profile PDF and the "merge" PDF.
- **Cron:** two GET endpoints (`/sendExpireMesagewhenpakageexpire?match=cm` and `/SendMatchaes?match=mc`) meant to be called by an external scheduler.
- **Passwords:**
  - Users are stored as unsalted MD5.
  - Admins are stored as plaintext.
  - Passwords set by an admin are also copied in plaintext to `password_created_by_admin`.

### Security problems found in the original

These are fixed or mitigated in Node; see SECURITY_REPORT.md.

1. **Generic CRUD through `/fetch`, `/save`, `/update` and `/delete`.** Any logged-in user could read or write any table, including `admin` and the `auth_user` password columns. Table and column names were inserted into SQL from the request.
2. **`/getDataFormQuery` and `/dynaquayunsequary` run raw SQL sent by the browser.** The second one needs no token at all. The only defence was a keyword blacklist.
3. **Unauthenticated writes:**
   - `/save10` and `/update10` allowed generic inserts and updates.
   - `/memberpaln` let anyone change plan prices.
   - `/sendCustmMail` was an open mail relay that sends arbitrary HTML.
   - `/eventImageUplode` and `/feedbackAdminEntry` were also unprotected.
4. **Account takeover and data loss:**
   - `/passwordresetbyadmin` let any user reset any other user's password.
   - `/deleteRequest` let any user delete any profile.
5. **`/dataBaseBackup` wrote a full dump to `C:/backup.sql`.** The DB password was on the command line.
6. **Uploads:**
   - The extension came from the data-URI MIME type with no content check, so `data:image/php;base64,…` was possible.
   - The file name came from `user_Id`, which allowed path traversal.
7. **Error pages leaked data.** With `APP_DEBUG=true`, error pages exposed file paths, SQL and stack traces, and some JSON messages included `$e` text with server paths.
8. **Tokens and passwords:**
   - The JWT secret is `test`.
   - User tokens embedded the MD5 password hash.
9. **Identity proofs and payment slips sat in a publicly served `storage/` folder.**

## Node.js target

```
node-backend-api/
  src/
    app.js              Express app: helmet, compression, CORS, cookies, /health, /storage, /api-docs, rate limits, routes, errors
    server.js           config check, DB ping, listen, cron jobs, graceful shutdown
    config/             environment.js (all settings from .env), database.js (mysql2 pool, safe params, BIT/date casting)
    middleware/         cors, jwtAuth (+ optionalAuth / isAdmin), requestBody (raw body + Laravel-style input), upload (multer), rateLimiters, errorHandler
    routes/index.js     the route table (same paths / methods / public vs JWT as web.php)
    controllers/        one file per functional area (auth, crud, user, lookup, member, plan, match, upload, app, account, mail, pdf, successStory)
    services/           matchService (match engine), mailService (EJS + nodemailer), pdfService (pdfkit), fileStorageService, accessPolicy
    helpers/            queryBuilder (Laravel where-array semantics, identifier whitelist), input (PHP array-access semantics)
    utils/              cryptoJsAes, php (md5, loose comparisons, date(), uniqid …), logger (winston, secret redaction), httpError, response
    views/mail/*.ejs    the 10 mail templates converted from Blade (scripts/convert-blade-templates.js)
    jobs/scheduler.js   optional node-cron replacement for the external cron calls
  tests/                Jest unit + Supertest integration suites (test DB only)
  scripts/              parity-compare, generate-openapi, generate-inventory, generate-progress, backup-database, convert-blade-templates
  docs/                 this documentation, openapi.json, parity-results.json
```

### Design decisions

- **The routes form a table, not a framework abstraction.** `src/routes/index.js` mirrors `web.php` line for line, so the two can be compared mechanically (`scripts/generate-inventory.js`).
- **PHP semantics are reproduced only where the response depends on them:**
  - loose `==`;
  - `empty()`;
  - "undefined array key" → HTTP 500;
  - Laravel's `where([...])` array forms, `whereIn([])` → `0 = 1`, and `update()` returning changed rows;
  - Carbon's truncating `diffInDays`;
  - PHP `date('h')` with the 12-hour clock in plan dates.

  Each helper is in `src/utils/php.js` or `src/helpers/queryBuilder.js`, with unit tests.
- **SQL is always parameterized.** Identifiers coming from requests (table, column, order by) are checked against `information_schema` and a strict pattern before they are quoted.
- **No repository or model layer.** The Lumen code had none. The SQL lives next to the logic it serves, which keeps each controller comparable with its PHP original.
- **No express-validator.** Lumen validated nothing: a missing key gives a PHP 500, and invalid values reach the DB. Adding validation would change status codes and messages the Angular apps depend on. Input safety comes from parameterized SQL, identifier whitelisting, the access policy and upload content checks.
- **Security fixes keep the Angular apps working.** Endpoints that were dangerously open were closed only where both Angular apps already send an admin token, or never call the endpoint. Each one is listed in API_MAPPING.md.

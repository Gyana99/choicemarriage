# API test report

Date: 2026-12-10. Environment:
- Windows 10, Node 20, local XAMPP MariaDB 10.4.32.
- Database `choicemarriage_node_test`, a copy of `choicemarriage_migrated`.
- Mail in log mode.
- No production systems were contacted, and no real e-mail, SMS or payment was triggered.

## Summary

| Suite | What it does | Result |
|---|---|---|
| Unit (`tests/unit`) | CryptoJS envelope, PHP semantics helpers, query builder (Laravel where arrays, injection), raw-SQL policy, match engine helpers, PDF formatting, plan date maths, upload path and type safety | **27 / 27 passed** |
| Integration (`tests/integration/api.test.js`) | Supertest against the real app and test DB: platform behaviour, register, login, profile, uploads, private storage, password change, encrypted CRUD round trip, injection attempts, access policy, admin-only hardening, PDF, account deletion | **26 / 26 passed** |
| Integration (`tests/integration/extra.test.js`) | Password-reset flow, document and site uploads (file replacement), bulk update and delete, admin gates, admin-only endpoints, cron trigger behaviour | **18 / 18 passed** |
| **`npm test` total** | | **71 / 71 passed**; also stable across 4 repeated full runs |
| Read parity (`scripts/parity-compare.js`) | The same 267 requests sent to Lumen (scratch copy, `php -S :8099`) and Node (`:3099`), both on the test DB; responses compared exactly, as sets, or by shape | **266 / 267 identical**. The 1 difference is intentional (below). |
| Write-flow parity (scratch script) | Register → second step → login → activate ×2 → plan → 5 counters → profile view → profile → counts → checkpass → plan upgrade ×2 → plan, run on each backend with a fresh user; 19 responses and the 5 affected tables compared | **19 / 19 responses and 5 / 5 tables identical**, apart from the format of one 500 body (below) |
| Frontend SQL check | All 389 SQL strings built by the two Angular apps were extracted and run through the new raw-SQL policy | 388 accepted. 1 refused, which is dead code (`findmatches.component.ts` `apply()`). |

Raw parity output: `docs/parity-results.json`. Per-endpoint status: `docs/MIGRATION_PROGRESS.md`.

## Coverage by endpoint

- **98 of the 113 routes** were exercised by at least one of the suites above.
- **15 routes were ported but are not covered by an automated test.** They are not claimed as verified:
  - Writes in admin and CMS that would change shared reference data in the test DB: `/socialMediaLink`, `/state`, `/homeLogoUplode`, `/bannerAdv`, `/bannerUplode`, `/waterMark`, `/barCode`, `/uplodeimageadmin`, `/update10`.
  - `/addUserDataFirstApi10`, `/feedback`, `/profileValidation`, `/successStory`.
  - `/sendData` and `/generatemergepdf`.

  Their code paths share helpers with tested endpoints: `siteImageUpload`, the registration transaction, the mail service and the PDF service.

## Differences found and how they were resolved

| # | Difference (Lumen vs Node) | Resolution |
|---|---|---|
| 1 | `/fetch` with `projection: []` gives a Lumen SQL error (`select  from …`) and `{count:0, erroe}`; Node returned the data | Node now reproduces the error response. Both apps always send `["*"]`. |
| 2 | `/insertData`: Lumen 404 (the controller method is missing), Node 500 | Node now answers 404 |
| 3 | 5 caste match variants returned matches in Lumen and "No Match Found" in Node for 2 users | Root cause: Laravel `where(col, array)` binds only the **first** array element (`user_mangalik = 'No'`). Node bound the whole array. Fixed in `matchService`. |
| 4 | `/getprofile` for a missing user: Lumen's message contains the server path and stack trace | **Intentional.** Node returns `ErrorErrorException: <message>` without the path. This is the 1 remaining parity difference. |
| 5 | Unhandled errors: Lumen returns an HTML debug page, Node returns JSON `{"message":"Server Error"}` (status 500 in both) | **Intentional** (no internals leaked). The status code is the same. |
| 6 | Mail templates: the Blade variable `$in` (Instagram link) broke EJS compilation (`in` is a JS keyword) | The converter now reads every variable through `locals.`. All 10 templates render; verified. |
| 7 | Profile ids can contain `@` (`chr(64)` in the id generator); the upload name check rejected them | The allowed characters are now `[A-Za-z0-9_@-]` |
| 8 | `pdfkit` 0.17 is ESM-only and failed under Jest | Pinned to `pdfkit@0.15.2` (CommonJS) |
| 9 | The admin "Database backup" page reads `information_schema.tables`, which the new SQL policy blocked | Admin tokens may read `information_schema.tables` and `.columns` only. Unit-tested and checked live. |

## How to reproduce

```powershell
cd node-backend-api
npm test                                  # unit + integration (needs local MySQL with choicemarriage_node_test)
```

Parity needs a **copy** of the Lumen app pointed at the test DB, with mail set to the `log` driver. Never use the original folder or the production database. Then:

```powershell
php -S 127.0.0.1:8099 -t <lumen-copy>\public
$env:PORT=3099; node src/server.js
node scripts/parity-compare.js --write
node scripts/generate-progress.js
```

## Not tested

- **Real SMTP delivery.** Mail ran in `log` mode on purpose.
- **Production-only data.** The `advertisement` table and the uploaded images that exist only on the live server.
- **PDF visual fidelity.** The Dompdf output was not compared with the pdfkit output.
- **Load and performance.** No benchmark was run.
- **The Angular apps themselves.** They were not run against the Node API in a browser. Compatibility is inferred from the request formats they send, which the parity cases reproduce.

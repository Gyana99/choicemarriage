# ChoiceMarriage integration API

Child matrimonial websites send their members to ChoiceMarriage.com. One way only: 21 activities (registration, updates, approvals, photos, verification status, change and delete requests, success stories, activation, deletion) and 6 calls for bulk sending, lookup, sync status and a health check.

**Closed by default:** the raw ID proof, salary slip and horoscope files, and password hashes. ChoiceMarriage then gets only the verification status of the documents, and a member sets a password there with **Forgot password**. `INTEGRATION_ACCEPT_DOCUMENTS` and `INTEGRATION_ACCEPT_PASSWORDS` open them.

| File | For |
|---|---|
| [API_REFERENCE.md](API_REFERENCE.md) | All 27 calls: URL, headers, fields, samples, errors, cURL, Axios |
| [openapi.json](openapi.json) | Swagger / OpenAPI 3 |
| [postman_collection.json](postman_collection.json) | Postman |
| [CHILD_WEBSITE_GUIDE.md](CHILD_WEBSITE_GUIDE.md) | How a child website connects; the Patarabibaha code base has it built in |
| [examples/choicemarriage-client.js](examples/choicemarriage-client.js) | Sender for a Node.js child website |
| [DATABASE_MAPPING.md](DATABASE_MAPPING.md) | Tables, columns, status values, conflict rules |
| [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) | cPanel, database, SSL, backup, going back |
| [RELEASE_STEPS.md](RELEASE_STEPS.md) | Both websites together: architecture, local start, the 12 release steps |
| [TESTING_REPORT.md](TESTING_REPORT.md) | What was tested and what was not |

Database: `database/migrations/20261226_integration_api.sql` (MariaDB), `..._mysql8.sql` (MySQL 8), `..._rollback.sql`, then `20261228_integration_verification.sql` with the same variants.

Code: `src/routes/integration.js`, `src/controllers/integrationController.js`, `src/services/integration/`, and `src/controllers/integrationAdminController.js` for maintenance calls of a Super Admin.

**Nothing about the synchronization is shown in the admin panel or on the website.** Websites, keys and failed events are handled on the server with `node scripts/central-sync-site.js` (the commands are at the top of the file).

`API_REFERENCE.md`, `openapi.json` and `postman_collection.json` are generated: change `scripts/integration-api-spec.js` and run `npm run docs:integration`.

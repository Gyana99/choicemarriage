# ChoiceMarriage integration API

Child matrimonial websites send their members to ChoiceMarriage.com. One way only: 16 activities (registration, updates, approvals, photos, documents, activation, deletion) and 5 calls for bulk sending, lookup and sync status.

| File | For |
|---|---|
| [API_REFERENCE.md](API_REFERENCE.md) | All 21 calls: URL, headers, fields, samples, errors, cURL, Axios |
| [openapi.json](openapi.json) | Swagger / OpenAPI 3 |
| [postman_collection.json](postman_collection.json) | Postman |
| [CHILD_WEBSITE_GUIDE.md](CHILD_WEBSITE_GUIDE.md) | How a child website connects; the Patarabibaha code base has it built in |
| [examples/choicemarriage-client.js](examples/choicemarriage-client.js) | Sender for a Node.js child website |
| [DATABASE_MAPPING.md](DATABASE_MAPPING.md) | Tables, columns, status values, conflict rules |
| [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) | cPanel, database, SSL, backup, going back |
| [TESTING_REPORT.md](TESTING_REPORT.md) | What was tested and what was not |

Database: `database/migrations/20261226_integration_api.sql` (MariaDB), `..._mysql8.sql` (MySQL 8), `..._rollback.sql`.

Code: `src/routes/integration.js`, `src/controllers/integrationController.js`, `src/services/integration/`, and `src/controllers/integrationAdminController.js` for the admin panel.

`API_REFERENCE.md`, `openapi.json` and `postman_collection.json` are generated: change `scripts/integration-api-spec.js` and run `npm run docs:integration`.

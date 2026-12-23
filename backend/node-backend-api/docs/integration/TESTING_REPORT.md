# Testing report

Date: 23 December 2026. Local computer, Node.js 20.20, MariaDB 10.4.32. Nothing was tested on the live server. The child website was the real `patrabibaha` backend with its own test database, running as a separate process.

## Results

| Test | Result |
|---|---|
| `tests/integration/integration-api.test.js`: the 16 activities, bulk and status calls, security and admin API over HTTP | 59 of 59 passed |
| `tests/integration/integration-docs.test.js`: every documented sample, the error codes and the example client | 23 of 23 passed
| `tests/integration/central-integration.test.js` in the `patrabibaha` repository: child website and ChoiceMarriage end to end | 17 of 17 passed |
| `tests/unit` | 50 of 50 passed |
| The cURL samples of the first 13 activities against a running server | 13 of 13 applied |
| Admin pages in a browser: Child Websites (three tabs, add form), User Approval, member page | Shown correctly, no console errors |
| Existing integration tests, before and after this change | No regression, see below |

## What the tests cover

- **Access:** missing or wrong key, unknown website, another website's key, disabled website, new key, http, browser requests, rate limits, switched-off API.
- **Ownership:** a second website cannot reach a member of the first through any member endpoint. Members registered on ChoiceMarriage cannot be reached.
- **Registration:** all sections and photos, pending status, no plan, missing consent, missing fields, plaintext password, unknown hash, the same ID on two websites, e-mail or mobile already in use, two registrations at the same moment.
- **Duplicates and order:** the same event ten times at once is applied once; a reused event ID, an older version and a corrected event.
- **Approvals:** member, photo and each document on its own; rejection; replaced files; decisions of the ChoiceMarriage admin stay.
- **Files:** type by content, size, one file, path characters in ids, private files closed to visitors and other members.
- **Login:** user ID, e-mail and mobile; changed password; password set on ChoiceMarriage stays; rejected members cannot sign in.
- **Membership:** plan tables are the same before and after an account update and refused profile updates; the free plan is given once, without contact views.
- **Lifecycle:** photo deletion, deactivation and activation, deletion, no return after deletion.
- **Bulk and status:** up to 50 events with a result for each, pages of members and events, only the own website's.
- **Search:** pending and rejected members are in none of seven search calls.

## Existing tests

The older integration tests were run on the committed code and on the changed code, each with its own copy of the test database and all migrations. All suites passed on both sides, with one exception: `plans-admin.test.js` sometimes fails. It creates two plans at the same time and expects one particular plan to win. It passed in 9 of 10 repeated runs, and this work did not change that code.

On `choicemarriage_node_test` as it is now, many older tests fail because tables from earlier migrations are missing there.

## Not tested

- cPanel, Passenger, the real SSL certificate and the real mail server.
- The Axios samples were checked for syntax only.
- The MySQL 8 migration was run on MariaDB only, where it gives the same tables.
- Load with many child websites at the same time.

## Run the tests again

The integration tests need the database `choicemarriage_integration_test`: the structure of the working database with all migrations, the rows of `membership_plan`, `prefix_id`, `annual_income`, `zodiacs`, `nakshatra`, `occupation`, `designation` and `employer_in`, and no members.

```powershell
npx jest --runInBand tests/integration/integration-api.test.js tests/integration/integration-docs.test.js
```

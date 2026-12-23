# Testing report

Date: 23 December 2026. Local computer, Node.js 20.20, MariaDB 10.4.32. Nothing was tested on the live server. The child website was the real `patrabibaha` backend with its own test database, running as a separate process.

## Results

| Test | Result |
|---|---|
| ChoiceMarriage backend: all unit and integration tests, with the 21 activities and every documented sample | 524 of 524 passed |
| PataraBibaha backend: all unit and integration tests | 450 of 450 passed |
| of these, `central-integration.test.js`: both backends as separate processes with two databases | 22 of 22 passed |
| Live scripts against two running servers, see below | 79 of 79 checks passed |
| Production builds of all four Angular apps | Succeeded; no key, integration address or synchronization text in the admin bundles |
| All eleven approval pages of both admin panels in a browser | Nothing about the synchronization shown |
| Rollback and repeat of `20261228`, `20261226` and `20261227` (earlier version) | Worked on test databases |

## Both websites running

Separate instances with test databases, on ports 3100 and 3101 (backends), 52602 and 52603 (admins). All data was made up.

| Script | Checks | Covers |
|---|---|---|
| Members | 27 | Registration, approval, profile sections, photos, deactivation, deletion, privacy |
| Approval modules | 25 | Every approval page, approve and reject separately, in both databases; ChoiceMarriage stopped and started, automatic retry after 58 seconds; every event repeated without a duplicate |
| Safety | 19 | Lists, independent membership, wrong key, another website's member, old event after a newer one, no secret in the logs |
| Search | 8 | Quick, caste and advanced search, photo from the ChoiceMarriage address, hidden and shown again |

In the browser, a salary slip was verified and a gender change was rejected with a reason on the PataraBibaha admin; both appeared on the ChoiceMarriage admin without any action there. An empty reason was refused.

The search script first gave 6 of 8, because the test member had not chosen a main picture yet. After choosing it, 8 of 8 passed.

## What the tests cover

- **Access:** missing or wrong key, unknown website, another website's key, disabled website, new key, http, browser requests, rate limits, switched-off API.
- **Ownership:** a second website cannot reach a member of the first through any member endpoint. Members registered on ChoiceMarriage cannot be reached.
- **Registration:** all sections and photos, pending status, no plan, missing consent, missing fields, plaintext password, unknown hash, the same ID on two websites, e-mail or mobile already in use, two registrations at the same moment.
- **Duplicates and order:** the same event ten times at once is applied once; a reused event ID, an older version and a corrected event.
- **Approvals:** member, photo and each document on its own; rejection; replaced files; decisions of the ChoiceMarriage admin stay.
- **Files:** type by content, size, one file, path characters in ids, private files closed to visitors and other members.
- **Login:** user ID, e-mail and mobile; changed password; password set on ChoiceMarriage stays; rejected members cannot sign in.
- **Membership:** plan tables are the same before and after an account update and refused profile updates; the free plan is given once, without contact views.
- **Requests and stories:** change and delete requests with approval and rejection, success stories submitted, edited, published, hidden, rejected and deleted, with their photo.
- **Lifecycle:** photo deletion, deactivation and activation, deletion, no return after deletion.
- **Bulk and status:** up to 50 events with a result for each, pages of members and events, only the own website's.
- **Search:** pending and rejected members are in none of seven search calls.

## Existing tests

The older integration tests were run on the committed code and on the changed code, each with its own copy of the test database and all migrations. All suites passed on both sides, with one exception: `plans-admin.test.js` sometimes fails. It creates two plans at the same time and expects one particular plan to win. It passed in 9 of 10 repeated runs, and this work did not change that code.

On `choicemarriage_node_test` as it is now, many older tests fail because tables from earlier migrations are missing there.

## Not tested

- The signed-in pages of the member websites in a browser: the sign-in form has a captcha, which an automated test must not solve. Their API calls were tested instead.
- **Forgot password** with a real mailbox.
- cPanel, Passenger, the real SSL certificate and the real mail server.
- The Axios samples were checked for syntax only.
- The MySQL 8 migration was run on MariaDB only, where it gives the same tables.
- Load with many child websites at the same time.

## Run the tests again

The integration tests need the database `choicemarriage_integration_test`: the structure of the working database with all migrations, the rows of `membership_plan`, `prefix_id`, `annual_income`, `zodiacs`, `nakshatra`, `occupation`, `designation` and `employer_in`, and no members.

```powershell
npx jest --runInBand tests/integration/integration-api.test.js tests/integration/integration-docs.test.js
```

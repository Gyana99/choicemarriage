# Education & Occupation – Not Working, optional Additional Degree, Annual Income order

Status: built and tested on the test database only. **The master-data script has not been applied to `choicemarriage_migrated` or production. Nothing is deployed.**

## What was found

| Item | Finding |
|---|---|
| Storage | `user_education_occupations` stores the option **text** (`user_occupation`, `user_employed_In`, `user_deg`, `user_additional_education`); no foreign keys to master IDs. `user_anual_income` is a number: the amount in **lakhs** (`annual_income.annualincome`; 10 thousand = 0.1, 2 lakh = 2). |
| Masters (dev) | `occupation` has 22 rows and no "Not Working". `employer_in` and `designation` have no "NA" (only "Not Yet" / "Not Employee"). `annual_income` has 47 active rows: 0, 10–90 Thousand, and 1–95 Lakh. There is no crore row and no "Not disclosed" row. |
| Income order | The generic `/fetch` returned rows by ID, so the Thousand rows (IDs 41–49) came after the lakhs. The setup page sorted the labels **alphabetically** ("10 Lakh" before "2 Lakh"). |
| Existing bug (setup page) | The setup page saved `annual_income.amount` instead of `annualincome`. "10 Thousand" was saved as 10, which the rest of the site reads as 10 Lakh. Fixed: every page now saves `annualincome`. Earlier saves can't be told apart from real lakh values and are left as they are. |
| Backend validation | None for this section: it is saved through the generic `/save` and `/update`. A member could also write another member's section. |
| Central sync | Education and occupation were not part of the synced profile data. |

## Changes

### Master data (separate SQL script)
`node-backend-api/database/migrations/20261224_not_working_occupation.sql` (rollback: `…_rollback.sql`)
* Adds `occupation` "Not Working", `employer_in` "NA" and `designation` "NA", each only if no row with that name exists (case and spaces ignored), and switches an existing inactive row on.
* No existing row, ID or member value changes. Safe to run twice (checked).
* Annual income master: **no changes**. The order comes from the numeric `annualincome` column.

### Backend (`node-backend-api`)
* `src/controllers/crudController.js`: the generic `/fetch` returns `annual_income` ordered by `annualincome` ascending when the caller asks for no order. Rows without an amount go last; the ID breaks ties. Every page and both apps get the same order. Also syncs a section saved for the first time (`/save`).
* `src/controllers/lookupController.js`: the old `/annual_income` list (status 23) uses the same order.
* NEW `src/services/educationRules.js`: the section rules.
  * Highest education and occupation are required.
  * Additional degree is always optional.
  * **Not Working:** employed in / designation default to "NA"; details, location and income are optional.
  * **Other occupations:** those five fields are required.
  * A blank income is stored as NULL. **0 is a valid income**; there are no truthy/falsy checks.
  * Partial updates (e.g. `completed` only) are not checked.
* `src/services/memberWriteGuard.js`: new rule for `user_education_occupations`.
  * Members may insert or update **their own row only**, with the rules above; a refusal returns the field's message.
  * Admins are not restricted, but get the same clean-up (blank income → NULL instead of a database error).
* Central sync (`src/services/centralSync/events.js`, `payload.js`, `hooks.js`, `receiver.js`):
  * Registration and profile events now carry the education section. Saves through `/save` and `/update` of this table create a profile event.
  * The central side writes the section (0 stays 0, blank → NULL).
  * A value missing from the central `occupation` / `employer_in` / `designation` list (e.g. "Not Working", "NA") is added **once**, matched by name, so there are no duplicates.
  * Member mapping is unchanged; nothing website-specific.

### Website (`Patarabibaha`)
* NEW `src/app/shared/occupation-rules.ts`: the one shared implementation.
  * `bindOccupationRules(form)` subscribes to `user_occupation.valueChanges` and adds/removes only `Validators.required`, so other validators stay. It sets NA via `patchValue` and calls `updateValueAndValidity`.
    * Choosing Not Working from another occupation puts NA in Employed In / Designation and remembers the earlier values.
    * Loading a saved Not Working profile fills only empty fields, so saved values are never overwritten.
    * Switching back to an occupation restores the earlier values (or empties an automatic NA) and makes the fields required again.
  * `reapplyOccupationRules(form)`: runs the rules again after saved data is patched in.
  * `isRequired(form, field)`: drives the "*".
  * `incomeOptions(rows)`: low-to-high income options (₹0 first, labelled "₹0 (No income)").
  * `incomeValue(v)`: a saved 0 shows as selected.
* `component/setup-account/*` (`/v1/setup/profile`):
  * Additional Degree is optional (no validator, no message; marked "(optional)").
  * Rules bound; dynamic "*" on the education step.
  * Income options from the helper, and the saved income shown correctly.
* `component/my-profile/*`: the same: Additional Degree optional, rules bound, "*" follows the rule, income list from the helper, and a saved 0 shown as "₹0 (No income)".
* `component/partner-preference/partner-preference.component.ts` and `shared/pb-search/advanced-search.service.ts`: income options from the helper (same order and labels).
* `component/member-profile/member-profile.component.ts`: a 0 income shows "₹0 (No income)" instead of "0".

### Admin
No code change needed:
* The member Edit tab and Partner Preference already sort income by amount.
* The member filter page gets the backend order (verified on dev).
* Admin saves of this section get the NA / NULL clean-up on the server.
* Not done: the admin Edit tab doesn't fill NA automatically when an admin picks Not Working (the server fills empty Employed In / Designation with NA anyway).

## Test results
* `tests/integration/education-occupation.test.js`: **10/10**.
  * Income order (0 first, thousands before lakhs, numeric).
  * Master rows exist once.
  * Rules: Not Working, the five fields required otherwise, 0 valid, additional degree optional, partial updates.
  * Member save of a Not Working section (NA, NULL income).
  * A blank income refused for Private while 0 is accepted and stored as 0.
  * A member can't write another member's section.
  * An admin blank income stored as NULL.
* `tests/integration/central-sync.test.js`: **25/25**, including the new case: Not Working + NA + ₹0 reaches the central profile, a later change syncs, and the central masters get "Not Working" / "NA" once (no duplicates).
* Form rules with real Angular forms (`@angular/forms`, run in Node): **17/17**.
  * Switching to Not Working → NA, the five fields optional, form valid at once.
  * maxLength kept.
  * Switching back → earlier values restored and required again.
  * ₹0 accepted.
  * A loaded Not Working profile: blank → NA, saved designation kept.
  * Income order: ₹0, 10 Thousand, 1 Lakh, 2 Lakh, 10 Lakh, 1 Crore, then a no-amount row; inactive rows left out.
* Full backend suite: **22 suites, 425/425 passing**.
* Website production build: passes.
* Live dev API (read only): the admin filter page lists income 0, 0.1 … 0.9, 1 … 95 (previously the thousands came after the lakhs).
* Not checked in the browser: the setup page and My Profile. They need a signed-in member, and the "Not Working" option only appears on dev after the SQL script is applied there.

## Database changes by database

| Database | Change |
|---|---|
| `choicemarriage_node_test` | `20261224_not_working_occupation.sql` applied (3 rows: occupation 29, employer_in 42, designation 76) |
| `choicemarriage_central_test` | empty copies of `user_education_occupations`, `occupation`, `employer_in`, `designation` for the sync test; left empty |
| `choicemarriage_migrated` (dev) | **nothing** |
| production | **nothing** |

## Deployment (after approval)
1. Back up the database first.
2. Apply `20261224_not_working_occupation.sql` on each website database. On the central database, the sync adds the values itself, or apply the same script.
3. Deploy the API and the website build. The admin panel needs no rebuild for this change.

---

## Update: Preparing for job, Study continue, Not Working (hidden work fields)

**Status:** built and tested on the test database only. Nothing is deployed.

These three occupations now behave the same way. "Not Working" changes from the version above: its fields used to stay visible and optional.

### What happens
* **Occupation:** stays visible and required.
* **The five work fields** (Employed In, Designation, Details of Occupation, Job / Business Location, Annual Income):
  * The whole container is hidden: label, field, "*" and message. The fields below move up.
  * They are not required.
  * Their values: Employed In and Designation become "NA"; details, location and income are empty and stored as NULL. Income is never set to 0.
* **Switching to another occupation:**
  * The fields come back and are required again.
  * Details the member had before are restored, and an automatic "NA" is cleared.
* **Saved profiles:** a saved profile with one of these occupations loads with the fields hidden. Its old job details are not sent when the member saves. They come back if the member switches to a job.
* **The server enforces the same rule:** for these occupations it always stores NA / NA / NULL / NULL / NULL, even if job details are sent. So an occupation change never keeps outdated job details. Other occupations keep the rule that the five fields are required.
* **No IDs on profiles:** profiles store the occupation *name*, not a master ID (the column is text and there is no foreign key). The names are matched without case or extra spaces against the master's own names ("Preparing for job" = ID 15 and "Study continue" = ID 16 on the migrated data). The list of names is kept in one place on each side.
* **Existing profiles are not bulk-changed.** Dev has 134 "Preparing for job" and 14 "Study continue" profiles, some with old job details. Those values change only when the member, or an admin, saves the section.

### Master data
* `database/migrations/20261225_no_job_occupations.sql` adds "Preparing for job" / "Study continue" only where missing, and switches an inactive row on. There is no rollback: the rows existed before on most databases.
* On `choicemarriage_migrated` and `choicemarriage_node_test` all three already exist (IDs 15, 16, 29), so the script changes nothing there.
* Verified: run twice on the test DB → no change. On an empty table → each row added once.

### Files
* Website:
  * `shared/occupation-rules.ts`: `NO_JOB_OCCUPATIONS`, `isNoJobOccupation`, `hidesWorkFields`; the rules clear and restore the five fields.
  * `setup-account.component.{ts,html,scss}`: the containers are hidden with a class, so the job-location country / state lists keep their choices.
  * `my-profile.component.{ts,html}`: the five fields are removed with `*ngIf`.
* API:
  * `src/services/educationRules.js`
  * `src/services/memberWriteGuard.js` (comment only)
  * `tests/integration/education-occupation.test.js`
* SQL: `database/migrations/20261225_no_job_occupations.sql`

### Admin
* The admin Edit tab shows the five fields as before.
* When an admin saves one of these occupations, the server stores NA / NULL in the same way.

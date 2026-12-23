# Database analysis

## Databases used

| Database | Role | Touched by the migration |
|---|---|---|
| Production MySQL (choicemarriage.com) | Live data | **No.** Never connected. |
| `choicemarriage_migrated` (local XAMPP MariaDB 10.4.32) | Local copy named in the Lumen `.env` | **Read only.** Used for schema inspection. A timestamped backup was taken before any work: `backed-api-backup/database/choicemarriage_migrated_20261210_191502.sql`. |
| `choicemarriage_node_test` (local) | Separate copy, restored from that backup | Development, Jest and parity runs. Tests refuse to run against any database whose name does not contain `test`. Every test row is deleted again. |

## Schema facts relevant to the port

- **76 tables**, all InnoDB. There are no foreign keys, views, triggers or stored routines, so all integrity rules live in application code, and Node reproduces them in the same order.
- **Large tables:**
  - `city` (~149k rows)
  - `user_activities_for_view_profile` (~18k)
  - `state` (~5k)
  - `login_activity` (~2.8k)
  - `notification` (~1.9k)
  - the `user_*` profile tables (~1.2k each)
- **Profile data is split one-to-one across 13 tables keyed by the profile id:**
  - `user_info`, `auth_user`, `user_religion`, `user_about`, `user_family`, `user_locations`
  - `user_horoscope`, `user_physical_details`, `user_education_occupations`, `user_diet_hobbies`
  - `user_partnerpreference`: JSON in `json_data`
  - `user_profile_images`, `user_activities`

  The column is spelled inconsistently: `user_id`, `user_ID` or `auth_ID`. Node keeps each spelling exactly.
- **Plans:** `membership_plan` holds the catalogue.
  - `user_plan_deatils` and `plan_details` hold the purchased plan.
  - `edited_plan_details` holds the remaining counters.
  - `left_plan` holds counters carried over from an earlier plan.
- **94 `BIT(1)` columns**, for example `status` and `deleted`. mysql2 returns these as Buffers, so the pool's `typeCast` turns them into `0`/`1`. That is what PHP PDO returned.
- **Dates are mostly `VARCHAR`**, for example `plan_ending_date`, `created_At` and `user_dob`, holding mixed formats. They are returned exactly as stored (`dateStrings: true`), and parsed with PHP `strtotime`-like rules (`utils/php.js parseDateTime`) only where PHP compared them.
- **`annual_income.annualincome` is `DOUBLE`.** Strict SQL mode rejects text there, as Lumen does.
- **`advertisement` does not exist** in the local copies. The website's advertisement `UNION` queries therefore fail on both backends locally; production presumably has the table.
- **`states`** is queried by `/state` but does not exist (the table is `state`). Both backends answer 500. The legacy behaviour is unchanged.
- **Passwords:**
  - `auth_user.auth_password` holds unsalted MD5.
  - `admin.password` holds plaintext.
  - `auth_user.password_created_by_admin` holds plaintext.

  See SECURITY_REPORT for the recommended migration.

## Changes made

| Change | Where | Permanent? |
|---|---|---|
| **None to the schema or data of `choicemarriage_migrated`** | — | — |
| `choicemarriage_node_test` created from the backup | local only | yes (a dev copy) |
| `SET GLOBAL max_allowed_packet = 256M` on the local MariaDB server, needed to restore the 32 MB dump | local XAMPP server, runtime only | No. It resets when MariaDB restarts. Add `max_allowed_packet=256M` under `[mysqld]` in `my.ini` to keep it. |

No migrations are required to run the Node backend against the existing database.

## Connection handling

- `mysql2/promise` pool (`DB_POOL_LIMIT`, default 10), with keep-alive and `dateStrings`.
- The session time zone is set from `DB_TIMEZONE`.
- Every value is bound as a parameter. `undefined` becomes `NULL`, objects and arrays become JSON text, and booleans become `1`/`0`, which matches PDO's binding.
- Three multi-step writes run in transactions:
  - registration (`auth_user` + `user_info` + `user_religion`)
  - `updateEditedPlanDetails`
  - `deleteRequest`

  Lumen ran them without transactions, so a failure half-way left partial rows. Node rolls back instead.
- `userActivation` is deliberately **not** transactional. A second call inserts the counters and then fails on the duplicate key, which leaves the same rows as in Lumen; the write-flow parity run confirmed this.

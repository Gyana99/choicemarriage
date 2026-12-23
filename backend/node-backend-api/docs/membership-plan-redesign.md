# Membership Plan Management — redesign report (2026-12-20)

Pages: View Plan `/viweplan-page`, Add / Edit Plan `/addplan-page` and `/addplan-page/:id`, Plan Type `/type-page`.
Routes, component classes and every plan field are kept. **No database schema change.**

## 1. Issues found (before)

| Page | Issue |
|---|---|
| All three | Data read with raw SQL sent from the browser (`fetchDataFormQuery`) and written with the generic `updatedata` / `saveUnique` helpers; no server-side checks. |
| View Plan | Search was an exact match only; no summary, filters, sorting or subscriber counts; status toggled with no warning about members on the plan; a hard-coded type list and a dead block in the template. |
| Add / Edit Plan | "Unlimited" (−1) was rejected by the form although the membership rules support it; the edit form sent every field back; the type list for a new plan used the `used` flag, which is wrong for "Select" (used = 0 while plan 9 uses it); no preview. |
| `/memberpaln` (API) | No validation, no transaction, inserted the raw object sent by the browser. (Kept as is for any other caller; the pages no longer use it.) |
| Plan Type | Showed raw bits ("Deleted 0 = DELETED"); renaming a type that plans and subscriptions store would have broken them; no delete, no duplicate check apart from the UNIQUE key, no status toggle, an unrelated member query. |

## 2. What was built

### API (all JWT + admin only, `routes/index.js` ADMIN_ONLY)
`src/controllers/planAdminController.js`

| Route | Does |
|---|---|
| `POST /admin/plans` | List with search (name, type, plan ID), type, status, price range (price after discount), sorting, paging; summary (total, active, inactive, types, members with a current plan and how many are paid); types; the website's plan list (for colours). |
| `POST /admin/plans/detail` | One plan with active subscribers and all-time activations. |
| `POST /admin/plans/save` | Create (all fields required) or update (**only the fields sent are written**). Checks: name 1–45 and unique, price 0–1,00,00,000, discount 0–99 (none on a free plan), validity 1–3650 days, each benefit −1 / 0 / 1–10,00,000, currency letters; type must exist, be active and not already have a plan (UNIQUE). In a transaction with row locks; sets `type.used = 1`. The type is not changed on edit. |
| `POST /admin/plans/status` | Activate / deactivate. The default plan (given to every newly approved member) cannot be deactivated. |
| `POST /admin/plans/delete` | Only a plan nobody ever bought and not the default; frees its type (`used = 0`). Otherwise refused with "deactivate instead". |
| `POST /admin/planTypes` | List with search, status, paging, the plan using each type; summary. |
| `POST /admin/planTypes/save` | Add / edit; duplicate names refused (any case); a type a plan or subscription uses cannot be renamed. |
| `POST /admin/planTypes/status` | Activate / deactivate (`deleted` bit, 1 = active). An inactive type is not offered for new plans; existing plans are unchanged. |
| `POST /admin/planTypes/delete` | Only a type no plan and no subscription uses. |

Every change is written to `admin_activity_log`.

### Existing subscribers
Benefits are copied into `plan_details` / `edited_plan_details` when a plan is activated (`/updateEditedPlanDetails`, `userActivation`), so editing a plan changes only later purchases. The edit page and its confirmation say so and show how many members have the plan. Deactivating hides a plan from the website (`/getAllData`) only; members keep it until it expires. Nothing here touches `user_plan_deatils`, `plan_details` or `edited_plan_details`.

### Admin pages (same `ap-` look as the approval pages, brand colours)
- **View Plan**: summary cards, status tabs, search, type filter, price range, sortable columns (plan, price, validity, subscribers, status), paging and page size, refresh, clear filters; columns: plan (theme icon, name, type, ID, default badge), price after discount with the original price and % off, validity, benefits and limits (7 benefits: number / Unlimited / No), active subscribers and total bought, status; actions: preview, edit, activate / deactivate, delete (disabled look with a reason when not allowed). Preview window shows the website card plus the plan's facts.
- **Add / Edit Plan**: A basic information, B pricing and validity with "members pay" worked out as you type, C benefits with *Not included / Limit / Unlimited* per benefit, E live preview beside the form (below it under 992 px, plus a Preview button), F Save / Update, Undo changes / Reset, Cancel (asks before losing changes), Preview. Inline errors, focus on the first error, double-submit blocked, server message shown. Edit shows the number of changes and confirms with the list of changed fields and the effect on members.
- **Plan Type**: summary cards, status tabs, search, sort, paging, Sl., name, stored-as value, the plan using it, status, edit / activate-deactivate / delete; add / edit window with live "stored as" and lock notice.
- Live preview: `pages/plan-kit/plan-preview.component.*` reproduces the website card (`Patarabibaha/src/app/shared/pb-membership/pb-plan-card`) using a copy of the website's `membership-theme.ts`, so colours, title, price after discount and benefit wording are the same as on the website.

### Not supported (no column, so not added — needs a schema change and your approval)
Plan description, display order, featured flag, plan colour (the website picks colours from the type name), discount type (only %), tax, plan-type description / order / created date, and duplicate plan (one plan per type is enforced by a UNIQUE key; a copy would need a new type first).

## 3. Files

Backend
- `src/controllers/planAdminController.js` (new)
- `src/routes/index.js` (9 routes, admin only)
- `tests/integration/plans-admin.test.js` (new, 33 tests)
- `tests/integration/membership.test.js` (1 end-to-end test added)
- `docs/membership-plan-redesign.md` (this report)

Admin
- `src/app/pages/viweplan/viweplan.component.{ts,html,scss}`
- `src/app/pages/addplan/addplan.component.{ts,html,scss}`
- `src/app/pages/addtype/addtype.component.{ts,html,scss}`
- `src/app/pages/plan-kit/` (new): `plan-preview.component.{ts,html,scss}`, `membership-theme.ts` (copy of the website's), `_plan-pages.scss`
- `src/app/pages/pages.module.ts` (declares the preview)
- `src/app/services/api.service.ts` (9 methods), `src/app/services/admin-alert.service.ts` (`ask()` yes / no prompt)

Old versions of the three pages are kept outside the project at
`C:\Users\gyana\AppData\Local\Temp\claude\s\247415973904\scratchpad\old-plan-pages`.

## 4. Tests (test database `choicemarriage_node_test` only)
- `plans-admin.test.js` 33 / 33: admin-only access on all 9 routes; type add / duplicate / rename / list; plan validation (9 refusals); two simultaneous creates with one type → exactly one; used type and duplicate name refused; list maths (price after discount, filters, summary); used type cannot be renamed or deleted; update leaves an existing member's balance unchanged; partial update writes only sent fields, blank refused, nothing-changed answer; website list hides / shows on deactivate / activate; default plan protected; plan with activations not deletable, without → deleted and type freed; inactive type refused; audit log.
- `membership.test.js` new test: plan made through `/admin/plans/save` → activated for a test member → limits enforced (2 profile views then "limit reached", photos unlimited, chat not included); raising the limit afterwards does not change that member.
- Membership enforcement suites (`membership`, `member-access`) plus admin security: 95 / 95.
- All test rows are removed afterwards (test DB back to 6 plans and 6 types).

## 5. Browser check (dev site, real migrated data — view only)
- 1366 px: plan list fits without sideways scrolling (after narrowing the action buttons); Gold preview matches the website card.
- Deactivate on Silver opened the popup ("1 member … keeps it until it expires") and was cancelled.
- Edit Gold: every field bound correctly; typing 10 % showed ₹450 and "10% off" live and "1 change"; left without saving.
- 390 px Add Plan: no sideways scrolling, preview below the form, Limit / Unlimited switches work, Save on an empty form shows inline errors and sends no request; every type already has a plan, so the form points to Plan Types.
- 1024 px and 360 px Plan Type: fits; edit window for "Free" shows the rename lock; cancelled.
- Website `/subscription/plan` (port 4310, same dev DB): plans and themes match the admin preview.
- Not checked: `/v1/my-plan` and `/v1/search_match` need a member sign-in; their rules are covered by the membership tests above. Nothing was saved, activated or deleted on the dev database.

## 6. Build
`ng build` (production): passes; only the existing quill and file-saver warnings.

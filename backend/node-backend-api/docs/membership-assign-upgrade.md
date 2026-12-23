# Membership Assignment and Upgrade – redesign report

Pages: **Add to Paid** `/addtopaid` (MakepaidComponent) and **Upgrade** `/upgrade` (UpgradeuserplanComponent). The routes are unchanged.

## 1. Problems found
- **Add to Paid:** the page listed every free member in a raw table with "Approve As Paid".
  - No search by mobile number or email.
  - No profile card, no plan cards and no validity preview.
- **Upgrade:** listed paid members only, with no comparison of the current and new plan, and no view of the balances.
- **Payment details:** only the mode was saved (`user_plan_deatils.planactiveted_mode`). There was no amount, reference, date, receipt or remarks, and no payment history.
- **Duplicates:** nothing stopped a double click or a reused bank reference. The only guard was the existing 120-second "same plan" window.
- **Price:** the amount was sent by the browser and never checked against the plan.

## 2. Redesign
Both pages are now one shared component, `app-plan-assign` (`mode="assign"` or `mode="upgrade"`):
- **A. Member:**
  - Debounced search by ID, name, mobile number or email.
  - Profile card: photo, ID, name, gender/age, mobile, email, registration date, current plan, status, purchase date, expiry and days left.
  - Balances table showing used and left for each activity.
  - A profile that is not Approved is blocked.
  - Warnings for an active paid plan on Add to Paid, and for a free or expired member on Upgrade.
- **B. Plans:**
  - Active plan cards from the server: name, type, original and discounted price, validity, and every limit (Unlimited or Not included).
  - The selected card is highlighted in the brand colour. Tags show "Current plan" and "Lower price".
  - Upgrade also shows a current-vs-new comparison table, marking More or Less for each benefit.
- **C. Payment:**
  - Plan amount, discount, final payable, and (on Upgrade) "Current plan adjustment: None".
  - Fields: received, mode (the existing online/offline/direct/other), date, reference, receipt (JPG/PNG/WEBP/PDF up to 5 MB), an option to link the member's own uploaded slip, and remarks. Status is "paid".
  - Part payments are not supported, so received must equal payable.
- **D. Validity and limits:** a server dry run of the existing activation rule shows start, duration, expiry, which rule applies (fresh / balances added with the end date kept / balances added with a new date), and each balance before → after.
- **E/F. Summary:** a sticky summary card with the "Assign Paid Membership" / "Upgrade Membership" button.
  - A SweetAlert2 confirmation lists member, plans, amount, payment and validity.
  - After success, the member card refreshes in place.
- **History:** every activation, with plan, previous plan, dates, amount, mode, reference, receipt link, who made it and remarks.
- **States:** loading skeletons, spinners, and empty and error states. Buttons are disabled while a request is running.

The old list pages are backed up in the scratchpad. The old payment modals in `shared/` are unchanged; Expired and Suspended members still use them.

## 3. Files
**Admin:**
- New: `component/plan-assign/plan-assign.component.{ts,html,scss}` and `pages/plan-kit/plan-kit.module.ts`.
- Changed: `component/makepaid/*` and `component/upgradeuserplan/*` (now thin wrappers), `component/component.module.ts`, `pages/pages.module.ts`, `services/api.service.ts`.

**Backend:**
- New: `src/controllers/planAssignController.js` and `tests/integration/plan-assign.test.js`.
- Changed:
  - `src/controllers/memberController.js`: the activation code moved unchanged into an exported `activatePlan(tx, input)`.
  - `src/routes/index.js`: 5 `/admin/membership/*` routes, admin-only.

**SQL:** `database/migrations/20261222_membership_payment.sql` (new table `membership_payment`) and `_rollback.sql`. No existing table is changed.

## 4. API (all POST, admin JWT, admin role only)
| Endpoint | Purpose |
|---|---|
| `/admin/membership/search` | members by ID / name / phone / email |
| `/admin/membership/member` | profile, membership, balances, history, current plan |
| `/admin/membership/plans` | active non-default plans, payment modes |
| `/admin/membership/preview` | dry run of the existing activation rule (rolled back) |
| `/admin/membership/activate` | checks price, payment and duplicates; activates and records the payment in one transaction |

## 5. Rules kept unchanged
- **Price:** `ceil(amount × (100 − discount) / 100)`. There is no proration and no credit for the current plan.
- **Activation:** the existing `updateEditedPlanDetails` logic.
  - A free or expired member starts fresh.
  - A running plan gets the new balances added, with unlimited staying unlimited.
  - The end date is kept when the current plan has more days left than the new plan; otherwise validity counts from today.
  - Old `user_plan_deatils` rows are kept (set to inactive).
  - The same plan within 120 seconds is refused.
- **Allowed with a warning on screen:** buying the same plan again, or a cheaper plan (existing behaviour).

## 6. Server checks added
- Admin role is required.
- The member must exist and be Approved. The plan must exist, be active and not be the default plan.
- The payable amount is recalculated on the server. A price that changed since the page loaded is refused.
- Received must equal payable, and the mode must be one of the existing ones.
- The date cannot be in the future or more than a year old.
- The reference is required when the amount is above 0 and the mode is not direct; it has a character set limit and is unique.
- A per-click `request_key` (unique) blocks double submits and two simultaneous clicks.
- If the payment table is missing, the plan is still activated and the page says so.
- Every activation is written to the admin audit log.

## 7. Tests
- `plan-assign.test.js`: **22/22 pass** on `choicemarriage_node_test`. It covers:
  - access, search, the member card and plans;
  - the preview changes nothing;
  - 6 payment refusals; a changed price; a pending profile; the default plan;
  - assign to a free member (payment and receipt stored, history kept, a repeated key and a reused reference refused);
  - two simultaneous clicks giving exactly one activation;
  - an expired member gets fresh balances;
  - an upgrade with balances added, where the preview equals the result;
  - website `/membership/status` shows the new plan;
  - the same plan within 2 minutes is refused.
  - The test data is cleaned up afterwards.
- Full backend suite: **19 suites, 360 tests pass**.
- Admin production build: **passes** (4.90 MB initial). Only the old quill/file-saver warnings and the existing global CSS selector notes appear.

## 8. Browser check (dev DB, view only)
- On `/addtopaid` and `/upgrade`, the demo member CMI7E5M7510 (Silver) showed:
  - the correct card, 29 days left and balances (48 of 50 views left, and so on);
  - the active-plan warning on Add to Paid;
  - with Gold chosen: Silver → Gold comparison, validity 20 Dec 2026 → 20 Mar 2027, balances 48 → 148.
- Afterwards the DB was checked: no change.
- Checked at 1366 px and 390 px with no horizontal scroll. Nothing was submitted.

## 9. Database
- `membership_payment` is applied **only on the test DB** `choicemarriage_node_test`.
- It is **not** applied on `choicemarriage_migrated` (dev), where the page shows a notice and stores the mode only. It needs approval first.

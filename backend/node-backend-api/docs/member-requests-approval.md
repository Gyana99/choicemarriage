# Member requests and admin approval – integration report

Date: 2026-12-20. Nothing deployed. **No database schema change in this task.**

This builds on the approval-module redesign (`approval-module-redesign.md`). The admin queues, approve/reject with a reason, and dashboard counts were already in place, so this task covers the member side and the gaps between the website, the API and the data.

## 1. Data check (choicemarriage_migrated, SELECT only)

| Check | Result |
|---|---|
| Profiles | 1,213 (`user_info`), 1,213 distinct IDs: 661 Approved, 552 Pending |
| Profile ↔ login | every `auth_user` row has a profile, and every profile has a login |
| Duplicate logins | 0 duplicate e-mails, 0 duplicate phone numbers |
| ID proof | 26 rows: 5 verified, 21 pending, 0 rejected, 0 orphaned; every file name starts with its owner's profile ID |
| Horoscope | 79 rows, all verified |
| Income proof (SAL) | 1 pending |
| Photos | 948: 945 approved, 3 pending, 0 rejected, 0 orphaned |
| Profile photo not approved | 0 members show a photo that is not approved |
| Change requests | email 1 pending; mobile 2 (1 pending); WhatsApp 1 pending; gender 4 (all closed) |
| Delete requests | 3, all open |
| Success stories | 3, all published |

**Files.** The `storage` folder (`D:\xampp\htdocs\ptrabibaha\storage`, `UPLOAD_PATH=../storage`) is not in this local copy: the last commit was "Update project without storage zip". So file existence could not be checked here, and the admin shows "File not found" for each document. The file paths in the database follow one pattern (`<folder>/<file>`, ID proof files start with the profile ID). No file was moved, renamed or deleted.

Nothing was approved, rejected, created or deleted on the dev database.

## 2. Problems found, and what was done

| # | Problem | Fix |
|---|---|---|
| 1 | **Change requests were written straight to the database by the browser.** The email, mobile, WhatsApp and gender request popup first ran `UPDATE <table> SET change_states = 1 WHERE user_id = me`. That marks every earlier request as "approved" (`change_states = 1`) without an admin, then inserts the new one. It had no duplicate checks and no ownership check: `user_id` came from the browser. | New `POST /member/changeRequest`. It checks the format, refuses a value another profile already uses, and refuses a value that is already current. It allows one open request per detail and is safe against two clicks at once (row lock). It never touches earlier requests. The popup was rewritten to use it, with a SweetAlert2 confirmation and a "pending" warning. |
| 2 | **Members could approve themselves.** The generic `/update` and `/save` accepted any table, so a member token could: set its own ID proof `status = 1` (verified); insert or close change requests; set `user_gender`, `user_email`, `user_whatsapp_no`, `user_status` or `user_membership_plan_type` on `user_info` directly; edit **another** member's profile; delete another member's photos; and change `auth_user` (login e-mail or phone). | `accessPolicy.MEMBER_READ_ONLY_TABLES` now includes the 3 document tables and the 4 change-request tables. A new `services/memberWriteGuard.js` sets row rules for member tokens (admins are not affected): <br>• `user_info`: update only your own row; verified details may not change, but sending them unchanged is fine, as the profile form does; <br>• `user_profile_images`: delete only your own photos; <br>• `user_delete_request`: only for yourself, with only a reason, and one open request at a time; <br>• `auth_user`: no generic writes. |
| 3 | **A pending or rejected photo could become the profile photo** (the website hid the button, but the server allowed it). | The server accepts as profile photo only an **approved** photo of the member, or the default picture. |
| 4 | **Document uploads had no ownership check**: any member could replace another member's ID proof, horoscope or income proof. | `/idProofUplode`, `/horoscopeUplode` and `/paymentSlipUplode` accept a member token only for its own profile. Admins can still upload for any member. |
| 5 | **Private files only needed *a* sign-in**: any member could open any ID proof by its URL. | `/storage/idproof`, `/storage/paymentslip` and `/storage/horoscope` are now limited to the admin and the owner. A **verified** horoscope stays readable by signed-in members, because View Kundali shows it and charges the viewer's plan through `/membership/*`. Admin payment receipts (`paymentslip/receipt_*`) are admin only. |
| 6 | **The website showed a rejected document as "Under review"**, with no reason. | ID proof, horoscope and income-proof pages now show "Not approved" with the admin's reason and a prompt to upload again. A new upload makes it pending again (existing server rule). |
| 7 | **Documents were images only** on the website, although the server and the admin accept PDF. | PDF up to 3 MB is accepted. A PDF skips the image crop step, and the server checks the PDF signature. |
| 8 | **Members could not see the state of their requests.** | New `POST /member/requests`. My Profile → Verified details shows under each field: "Pending approval – requested value, date", "Rejected – resubmission required – reason", or "Approved – date". The Delete Profile page shows the reason for an earlier rejection. |
| 9 | **Local admin opened files straight from Apache** (`filePath: http://localhost/ptrabibaha/`), bypassing the Node checks. Production already goes through the Node API. | The local admin `filePath` is now `http://localhost:3000/`, the same folder served through the Node API, as in production. It was checked in the browser: the admin's sign-in cookie is accepted. |

## 3. Request states (from the database, the same rules the admin queues use)

| Kind | Pending | Approved | Rejected (member may send again) |
|---|---|---|---|
| ID proof / horoscope / income proof | `status = 0`, no review | `status = 1` | `review_status = 'rejected'` + `review_note` |
| Photo | `status` not approved/reject | `status = 'approved'` | `status = 'reject'` |
| Gender / email / mobile / WhatsApp | `change_states = 0` | `change_states = 1` | `change_states = 1` + `review_status = 'rejected'` |
| Delete request | `states = 0` | `states = 1` | `review_status = 'rejected'`* |
| Success story | `status = 0`, no review | approved / published | `review_status = 'rejected'`* |

On the website the states show as Not submitted / Pending approval / Approved / Rejected – resubmission required.

\* Needs `20261220_delete_request_review.sql` and `20261220_success_story_review.sql`. Both are applied on the test database but **not on `choicemarriage_migrated`**. Without them the admin cannot reject those two kinds with a reason, and the member sees them as pending.

## 4. What stays the same

- Approving changes is unchanged (`/admin/reviewChangeRequest`). Email and mobile update both `user_info` and `auth_user`; WhatsApp changes only `user_info.user_whatsapp_no`, never the login mobile. The change e-mail after approval is still sent by the admin page.
- Deleting a profile is unchanged (`/admin/deleteRequests/approve`: contact details archived, profile rows removed, login removed). Nothing is deleted without the admin's approval.
- Kundali requests (`/requestKundali`) are unchanged and covered by the existing member-access tests: plan check, remaining count, one request per pair, "Requested" state.
- All routes are unchanged. The only new routes are `/member/requests` and `/member/changeRequest`.

## 5. Files

**Backend**
- New:
  - `src/controllers/memberRequestsController.js`
  - `src/services/memberWriteGuard.js`
  - `src/helpers/memberIdentity.js`
  - `tests/integration/member-requests.test.js`
- Changed:
  - `src/app.js`: private file owner check
  - `src/controllers/crudController.js`: calls the write guard
  - `src/services/accessPolicy.js`: the review tables are read-only for members
  - `src/controllers/uploadController.js`: upload ownership
  - `src/routes/index.js`: 2 member routes

**Website**
- New: `services/member-requests.service.ts`.
- Changed:
  - `shared/approve/*`: the change-request popup, rewritten
  - `component/my-profile/*`: request state under the verified details
  - `shared/pb-upload/pb-doc-upload.component.*`: rejected state with reason, PDF upload
  - `component/upload-id-proof`, `upload-horoscope`, `upload-payment-slip` (`.ts`): tip text
  - `component/deleteprofile/*`: rejection reason; server messages shown

**Admin:** `src/environments/environment.ts` (local `filePath` only).

Old copies of the change-request popup are in the session scratchpad (`old-website-approve`); git history also has them.

## 6. Tests

`tests/integration/member-requests.test.js`: **30/30 pass** on `choicemarriage_node_test`. It covers:
- **Generic endpoints:**
  - editing another member's profile is refused;
  - your own edit works, and verified details sent unchanged are accepted;
  - changing each locked column is refused (5 cases);
  - self-verifying a document, inserting or closing change requests, and writing login records are refused;
  - photos: deleting your own works, another member's is refused, and updating status is refused;
  - delete request: refused for another member, without a reason, or with extra columns; one open request at a time; the admin's rejection reason is shown; resubmission works; the profile is untouched.
- **Documents:**
  - uploading for another member gives 403;
  - member and admin uploads work;
  - private file access: no sign-in 401, another member 403, the owner 200, the admin 200, an unknown file 403;
  - rejected, then reason shown, then re-upload makes it pending, then verified makes it approved;
  - horoscope: unverified is owner only, verified is readable by members.
- **Change requests:**
  - 8 refusal cases (unknown kind, bad e-mail, same e-mail, e-mail of another profile, short number, number of another profile, no country code, script text);
  - e-mail: pending, a second request refused, nothing applied before approval, approval updates `user_info` and `auth_user`, and the old e-mail login no longer resolves;
  - gender: rejected with a reason, value kept, asked again;
  - WhatsApp: approval leaves the login mobile unchanged;
  - two mobile requests at the same time give one open request.
- **Profile photo:** a pending photo or another member's photo is refused; an approved photo or the default works.

Full backend suite: **20 suites, 390 tests pass**. In tests, mail runs in log mode and nothing is sent.

Production builds:
- Website: **passes** (2.69 MB initial).
- Admin: **passes** (4.90 MB initial; only the old quill and file-saver warnings).

Browser check (dev, view only):
- Admin ID Proof Approval: 26 total, 21 pending, 5 verified. In the details window, the document request reaches the Node API with the admin cookie and gets 404 (the file is missing locally), shown as "File not found". The window was closed; nothing was approved.
- The Approval Center shows live counts for all 11 queues, matching the database.
- The member website could not be checked signed in (this browser is not signed in as a member, and I do not enter passwords). The member flows are covered by the API tests above.

## 7. Not done / needs a decision

1. **Dev database:** `20261220_delete_request_review.sql` and `20261220_success_story_review.sql` are not applied on `choicemarriage_migrated` (see §3). Take a backup first.
2. **OTP for e-mail or mobile changes:** the existing flow has none. The admin approval is the verification step. Adding OTP would be a new rule.
3. **Sessions after an e-mail or mobile change:** tokens are stateless JWTs (no session store), so other devices are not signed out. A token issued for the old e-mail or phone login no longer resolves to the profile on the new member endpoints.
4. **Notifications:** an e-mail is sent after a change is approved (existing). There is no submission or rejection e-mail template; adding one is new content.
5. **Shared cookie:** a member and an admin signed in on the same browser share the API's single `authToken` cookie (same API host). Private files then follow whichever signed in last.
6. **Migrated files:** check them on the server that has the `storage` folder.

## 8. Deployment

1. Back up the live database and the `storage` folder.
2. Deploy `node-backend-api` (no new packages) and restart it. There is no schema change for this task.
3. If approved, apply `20261220_delete_request_review.sql` and `20261220_success_story_review.sql` (each has a `_rollback.sql`).
4. Build and deploy the website (`ng build`) and the admin (`ng build`). The production environment files are unchanged.
5. Smoke test:
   - a member opens their own ID proof (200), and another member's gives 403;
   - My Profile → Request change → popup, then cancel;
   - the admin dashboard counts load.

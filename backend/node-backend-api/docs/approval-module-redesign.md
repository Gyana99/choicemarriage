# Approval module redesign (Admin → Approve, and the admin home page)

Date: 2026-12-20. Nothing deployed. Database changes: **test database only** (see the end).

## 1. Problems found, page by page

| Page | Problems before |
|---|---|
| All 9 queue pages | SQL was built in the browser and sent through `fetchDataFormQuery`. Whole tables were loaded and paged in the browser. Each page had its own old table markup. There were no summary cards, status/date filters, sorting, skeleton, or empty/error states. The pages were not usable on phones. |
| User approval | Only a "View" button; the member page had to be opened to approve. It showed no profile completion and no registration date. |
| Profile image | Showed only the first pending photo of each member. There was no comparison with the current profile photo, no full-screen preview, and rejection had no reason. |
| ID proof / Horoscope / SAL | "Reject" only un-verified a document; there was no real rejected state and no reason. There was no upload date (the column did not exist). There was no preview of PDF files. Bulk Publish/Unpublish changed `status` directly, without the server's checks or audit. |
| Gender / Email / Mobile / WhatsApp | Approve only, no reject. There was no side-by-side view of the current and requested value. |
| Home page | The only approval information was one alert list; there were no per-queue counts. |

**SAL.** I worked out what it is from the code rather than guessing. The page lists `use_payment_slip_upload` (the API kind is `paymentSlip`). The member website labels this upload "Income Proof: Salary slip / ITR / Form 16". The landing page shortcut calls it "Payments". The page keeps the name "SAL Approval" and describes only what is stored. No new meaning or business rule was added.

## 2. What was built

* **One shared queue page**, `approve/approval-queue/`, set up per queue in `approval-kinds.ts`. All 9 route components keep their class, selector and route; each one now only renders `<app-approval-queue kind="…">`.
  * Header: breadcrumb, title, description, Refresh.
  * Summary cards: Total / Pending / Approved / Rejected. Clicking a card filters the list. Members have no rejected state, so that card is disabled on the user page.
  * Filters: search (debounced 350 ms), status tabs, from/to date, Clear filters.
  * Table: sorting by member, ID, date or status; 10/25/50/100 rows per page with server-side pagination; `trackBy`; loading skeleton; empty and error states. Below 992 px the table becomes cards.
  * Details window, by queue:
    * Change requests: current and requested value side by side, plus the value the member had when they asked, if it has changed since.
    * Photos: current photo next to the new one.
    * Documents: image or PDF preview, a full-screen view and an "open in new tab" link.
    * Every queue: review history and the admin actions taken on the member.
  * Actions: all go through `AdminAlertService.confirmAction` (SweetAlert2). Cancel does nothing. The request runs once inside the popup, and all action buttons are disabled while it runs. Reject needs a reason of 5–500 characters.
  * Features of the old pages that are kept:
    * Document queues: bulk verify, bulk un-verify (now one audited call per document), bulk delete (same call as before), and "Upload for a member". The member is picked from a dropdown of every `user_info.user_id` (ID and name, type to filter, scrolls the full list of about 1,213). The file can be JPG, PNG, GIF, WEBP or PDF up to 3 MB, sent to the same upload endpoints.
    * Photos: "All photos" opens the existing photo manager; "Set as profile photo".
    * Change requests: the change e-mail to the member is still sent after an approval.
    * Members: "Open profile" link.
* **Home page (`/` → landing page)**: a new `pb-approval-center` section.
  * Cards grouped as Member Approvals / Content & Other / Profile Change Requests. Each shows real pending, approved and rejected counts and a "View requests" link, which appears only if the admin's role can open that page.
  * A ring chart of pending requests by queue.
  * "Recent Approval Activity" from `admin_activity_log`.
  * It has its own loading and error states, so it still works if the business summary fails.

### ID proof and sensitive data
* The tables store only an image or PDF, never an ID number, so there is no number to mask.
* The ID proof preview carries a "verification only, do not share" note.
* All `/admin/approvals*` routes are ADMIN_ONLY on the server: a member token is refused, and the tests check this.
* Nothing is logged to the browser console.

## 3. Files

**Backend**

* new: `src/controllers/approvalsController.js` — list, summary, detail, reject, members.
* new: `src/helpers/adminReview.js` — the shared audit, refusal and review-column helpers.
* changed:
  * `src/controllers/memberReviewController.js` — records who approved, and when.
  * `src/controllers/uploadController.js` — a re-upload clears an earlier rejection.
  * `src/routes/index.js` — 5 routes, all ADMIN_ONLY.
  * `src/controllers/deleteRequestController.js` and `src/controllers/storyAdminController.js` — export their counts.
* new: `database/migrations/20261221_approval_review.sql` and its `_rollback.sql`.
* new: `tests/integration/approvals.test.js`.

**Admin**

* new: `approve/approval-queue/` (component `.ts/.html/.scss` and `approval-kinds.ts`) and `shared/dashboard-kit/approval-center/`.
* changed:
  * the 9 page components under `approve/`;
  * `approve/approve.module.ts`, `shared/dashboard-kit/dashboard-kit.module.ts`;
  * `pages/landing-page/landing-page.component.html`;
  * `services/api.service.ts` (5 methods).

## 4. API endpoints (all POST, JWT + admin)

| Endpoint | Body | Notes |
|---|---|---|
| `/admin/approvals` | kind, status, search, from, to, sort, dir, page, pageSize | Returns rows, total, summary, features |
| `/admin/approvals/summary` | — | Counts for 11 queues (including delete requests and stories), plus the 10 latest review actions |
| `/admin/approvals/detail` | kind, id | Row, earlier requests, admin actions |
| `/admin/approvals/reject` | kind, id, reason | One transaction with `FOR UPDATE`. Refused if the item is no longer pending. Audited. |
| `/admin/approvals/members` | `all: true`, or q | `all`: every member (ID, name, gender, status) for the upload dropdown; `q`: at most 10 matches |

Approving keeps using the existing endpoints: `/userActivation`, `/admin/reviewPhoto`, `/admin/reviewDocument` and `/admin/reviewChangeRequest`.

**What "rejected" means**
* Change request: closed with `review_status = 'rejected'`. The value is not applied and the member keeps the current value.
* Document: `status = 0` plus `review_status = 'rejected'`. It stays hidden on the website, and a new upload makes it pending again.
* Photo: the existing `status = 'reject'`, with the reason added.
* Member profile: no rejected state exists, so there is no Reject button.

**Without the migration** (as on `choicemarriage_migrated` today):
* Lists, counts, approve and photo reject all work.
* Reject-with-reason for documents and change requests is switched off, and the page says why.
* The date filter is off for documents, which have no upload date.

## 5. Test results

* `tests/integration/approvals.test.js`: **29/29 passed** on `choicemarriage_node_test`. It covers:
  * admin-only access on all 5 routes;
  * every list, including search on the requested value, date filter, paging and sorting;
  * summary and member lookup;
  * reject: reason required, member refused, a change request closed without changing the value, a second reject or a later approve refused;
  * a rejected document becomes pending again when the member uploads, through the real `/idProofUplode`;
  * photo reject;
  * verify records `review_status`;
  * an email already used by another member is refused;
  * two admins approving the same request at the same time: exactly one succeeds;
  * a WhatsApp change does not touch the login mobile;
  * detail history.
* Related suites (member-review, delete-requests, success-stories, admin-security, api, member-edit, unit): all pass, 99/99 and 162/162 across the runs.
* Read-only check on `choicemarriage_migrated` (SELECT only, no migration): all 9 lists and the summary work, and the counts match the data (members 552 pending / 661 approved; photos 3 pending; ID proof 21/5; horoscope 0/79; SAL 1 pending; email 1, mobile 1, WhatsApp 1 pending; gender 4 closed). This check found and fixed one bug: sorting documents by a date column that does not exist before the migration.
* Admin production build: **passed** (initial 4.68 MB; only the old quill and file-saver warnings).
* Browser check (2026-12-20, dev site, signed in): the home Approval Center and the user, photo, ID proof, SAL, mobile and email pages were checked. Approve and Reject popups were only opened, then cancelled; no record was changed. Widths checked: 1366 px (desktop, sidebar open), about 630 px (tablet), 502 px and 375 px (phone; nothing spills past the screen edge).
  Fixed during the check:
  * all Approval Center cards had the same coral colour;
  * long card titles were cut off;
  * a class-name clash (`aq-change`) squeezed the change-request pages and cut off their text;
  * the change table needed horizontal scrolling at 1366 px;
  * a missing photo or document file showed a default avatar, which looked like a real upload; it now shows "File not found";
  * an unapproved member's status badge was green.
* Local data note: the uploaded photo and document files are not in this local copy (no storage folder), so the previews show "File not found" here. That is the expected behaviour where a file is missing.

## 6. Database changes

| Database | Change |
|---|---|
| `choicemarriage_node_test` | `20261221_approval_review.sql` applied (twice, to check that it is idempotent) |
| `choicemarriage_migrated` (dev, real members) | `20261221_approval_review.sql` applied on 2026-12-20 with the user's approval. A backup of the 8 tables was taken first: `node-backend-api/backups/before_20261221_approval_review_20261220_131536.sql`. Row counts and statuses were checked before and after and are unchanged. Already-verified documents (5 ID proofs, 79 horoscopes) and 945 approved photos were marked `review_status = 'approved'`. The 26 existing ID proofs have no upload date (`created_At` NULL). |

Running the migration on the **live** database still needs your approval. It only adds columns (`review_status`, `review_note`, `reviewed_by`, `reviewed_at` on 8 tables, and `created_At` on the 3 document tables). It marks already-verified documents and approved or rejected photos with `review_status`. It changes no existing value.

## 7. Not done / follow-ups

* The member website still shows a rejected document as "pending" and does not show the rejection reason (`pb-doc-upload` reads `status` only).
* Old documents keep `created_At = NULL`, shown as "Not recorded", because their real upload date is unknown.
* The old page code is backed up outside the repo (in the session scratchpad); git history also has it.

# View Contact and Request for Kundali (member profile)

Code: `src/controllers/memberAccessController.js` · Tests: `tests/integration/member-access.test.js`
Migration: `database/migrations/20261219_kundali_request.sql` (adds `kundali_request`, changes nothing else)

## Where the rules come from

| Rule | Old source |
| --- | --- |
| Viewer needs `edited_plan_details.contact_view > 0` | old `member-profile.component.ts` `showContactDetails()` + Lumen `contactViewCalculation` |
| Member needs `edited_plan_details.contact_view_other > 0`, otherwise "contact admin" | same + Lumen `contactViewOtherCalculation` |
| Paid viewer + member on the Free plan: number not shared, "contact admin" | same (see note 1) |
| Both counters − 1 on a successful view | same |
| View recorded in `user_activities_for_contact_details` (`viewed_contact` 1 / 0, `contact_view_reason`) | `CommonService.createLogHistoryForContact` |
| Unlocked contact shown again for free | old page load (`viewed_contact = 1` → contact shown, nothing deducted) |
| `CONTACT_VIEW_NOTIFICATION_OPERATION` notification on a view | `CommonService.createNotification` |
| Kundali: "View Kundali" when `use_horoscope_upload` has an approved row, else "Request for Kundali" | old page load |
| Kundali view takes `edited_plan_details.horscope` − 1 | Lumen `horscopeCalculation` (unchanged) |
| "Send Request" for a Kundali | was an empty method (`ShowkundaliComponent.requestKundali`) — no table existed |

Added on the server (the old page never checked them): active plan row not past `plan_ending_date`
(same test as `emailNotificationService.hasActivePlan`), package permission
(`membership_plan.membership_plan_no_of_contact` / `..._no_of_horscope` > 0, or a counter an admin set),
blocked members, private profiles without an accepted request.

Notes
1. The old check was `plantype.user_plan_type != 'Free'`, but `plantype` was an array, so the test was always
   true and **every** Free member's number went to "contact admin" (and both counters were still taken).
   The server follows what the code meant: only a paid viewer looking at a Free member is sent to support.
   To restore the old effective behaviour, drop `!isFree(plan) &&` in `viewMemberContact`.
2. Nothing is deducted when no contact is shown (support route, member without phone / WhatsApp / e-mail).
   The old page took both counters for the Free-member case.

## Endpoints (JWT, member token; admin tokens get 403)

All take `{ "viewid": "<profile id>" }`. The caller is the token's member, never an id from the body.

### POST /memberProfileAccess
```json
{ "status": true, "success": true,
  "contact": { "state": "locked | unlocked | admin", "details": null },
  "kundali": { "available": false, "requested": true, "requestStatus": "pending", "requestedAt": "2026-12-19T10:00:00.000Z" } }
```
`details` is filled only when `state` is `unlocked`.

### POST /viewMemberContact
```json
{ "status": true, "success": true, "code": "UNLOCKED", "message": "Contact details unlocked.", "remaining": 4,
  "details": { "name": "", "mobile": "", "whatsapp": "", "email": "", "address": "", "permanentAddress": "" } }
```
| code | success | deducted | extra |
| --- | --- | --- | --- |
| UNLOCKED | ✓ | viewer `contact_view` −1, member `contact_view_other` −1 | `details`, `remaining` |
| ALREADY_UNLOCKED | ✓ | – | `details` |
| NO_ACTIVE_PLAN / PLAN_EXPIRED / NO_PERMISSION / LIMIT_EXHAUSTED | ✗ | – | `upgrade: true` |
| MEMBER_LIMIT_REACHED / CONTACT_NOT_SHARED | ✗ | – | `contactAdmin: true` (activity row with `viewed_contact = 0`) |
| CONTACT_UNAVAILABLE | ✗ | – | |
| NOT_FOUND / PRIVATE_PROFILE / INVALID | ✗ | – | |
| UNAUTHORIZED (403) / ERROR (500) | ✗ | – | |

Runs in one transaction: both `edited_plan_details` rows are locked (`FOR UPDATE`, fixed order) and the
earlier view is read again under the lock, so parallel clicks deduct once.

### POST /requestKundali
`KUNDALI_REQUESTED` (success, `requestStatus: "pending"`), `ALREADY_REQUESTED` (success), `KUNDALI_AVAILABLE`,
`NO_ACTIVE_PLAN` / `PLAN_EXPIRED` / `KUNDALI_NO_PERMISSION` (`upgrade: true`), `NOT_FOUND`, `PRIVATE_PROFILE`, `ERROR`.
Nothing is deducted. `UNIQUE (requested_by, requested_to)` stops duplicates; one
`KUNDALI_REQUEST_NOTIFICATION_OPERATION` notification goes to the member (action: Upload Kundali).

## Closed direct calls
- `/contactViewCalculation`, `/contactViewOtherCalculation`: admin only (they took any member's counters by id;
  no page calls them any more).
- `/horscopeCalculation`: a member may only pass their own profile id.

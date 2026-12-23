# Account settings — Change Password, Delete Profile

Routes and guards unchanged (`/v1/change-password`, `/v1/delete-profile`: `CheckProfileStatusGuard`, `SuspendGuard`,
inside the authenticated `/v1` area). Request bodies unchanged. No backend, admin or DB changes.

## Change Password — `/v1/change-password`
**Existing flow (kept):** `ApiService.checkpass({ auth_ID, newPassword, oldPassword })` → backend compares the current
password, refuses an unchanged password, counts failures in `auth_user.change_pass_count`; the page shows the admin's
contact details when the count is over 5. No logout after a change (none existed; not added).

**UI:** shield header, compact centred glass card, three password fields (lock icon, independent Show/Hide toggle —
`aria-pressed`, labelled, hidden by default, keeps the value, never submits), `current-password` / `new-password`
autocomplete for password managers. Strength meter (same 4-step score as registration) in red / orange / amber / green
with a label, live checklist, field-level errors only after interaction or submit, Update Password (busy state, one
request) and Reset. Success panel "Password Updated Successfully" (fields cleared). Locked panel with tap-to-call /
WhatsApp / e-mail.

**Rules shown** — only what the app actually depends on: at least 4 characters (registration's rule), different from the
current password (backend rule), both fields match, and **no `& < > " '`** (see below). "8+ characters", "upper and
lower case", "number and symbol" are marked *recommended* and are not enforced.

**Errors:** "Your current password is not correct" under that field (attempt count re-checked → locked panel if over
the limit), same-password, network failure; no raw API text.

**Bugs / security found (backend, reported — not changed)**
1. **Passwords with `& < > " '` become unusable.** `checkpass` stores `md5(htmlspecialchars(new))` but login checks
   `md5(password)`, so such a new password could never log in. The form refuses these characters to protect members.
   Members whose *current* password contains them cannot change it until this is fixed.
2. **MD5** password hashing (unsalted) — should be `password_hash()` / bcrypt.
3. `checkpass` trusts `auth_ID` from the request body (not the token), and the "more than 5 attempts" lock is only
   enforced in the browser — the backend keeps accepting attempts (and anyone can raise another user's counter).

## Delete Profile — `/v1/delete-profile`
**Existing flow (kept):** a **request to the admin** — one row in `user_delete_request` `{ user_id, user_cause }`; the
page shows a pending message if a request already exists. When the admin approves (`registerController`), the backend
**hard-deletes** the member's rows in user_info, auth_user, likes, preferences, photos list, locations, family, etc., and
first copies name, e-mail, phone and WhatsApp onto the deletion record. Messages, activity/notification history, plan
history and uploaded files are not removed. No password/OTP step exists.

**UI:** soft-red header icon; profile summary (photo with gender fallback, name, ID, profile status, current plan chip in
its membership colour + days left); **accurate warning** in `#FFF1F2 / #FECDD3 / #9F1239`: request reviewed by the team
(nothing removed until approved), what is removed, that the paid plan can no longer be used (no refund claim — "contact
us"), and **what is kept**; alternative: make the profile private from My Profile (existing feature); the existing
free-text reason (required, 500-char counter, message under the field); "Keep My Profile" and deep-red "Delete My
Profile".
**Confirmation:** a real dialog (`role="alertdialog"`, focus starts on Cancel, Tab trapped, Escape/backdrop/Cancel close
it, above header and bottom nav). The old SweetAlert had no Cancel button. The request is sent only on "Confirm Delete
Profile", once; success text is "Profile Deletion Request Submitted" (it is a request, not a deletion); failures keep the
reason and show a retry message.

**Security notes (reported)**
- No re-authentication (password/OTP) before a deletion request; the request uses the `user_id` from the browser with the
  generic save API — a crafted call could file a request for another member. The admin approval step is the only check.
- Contact details are retained after deletion (should be covered by the privacy policy / retention rules).

## Testing (mock API — no real password or profile touched)
- Password: autocomplete attributes; no errors before interaction; empty submit → 3 messages; independent toggles keep the
  value and don't submit; Weak → Fair → Strong; min length, `&` blocked, same-as-current, mismatch; wrong current password
  (message under field, cleared on edit, 1 request despite double click, same 3 keys); success (fields wiped, nothing in
  local/session storage); >5 attempts → locked panel; network failure keeps input.
- Delete: summary + Gold theme + avatar fallback; accurate warning items; empty reason blocked (focus to field); dialog
  focus on Cancel; Escape and Cancel send nothing; Confirm (double click) → exactly one request with `{user_id,
  user_cause}`; "Request Submitted"; existing request → pending panel; failure keeps the reason.
- Widths 320–2560 (dialog open on Delete): no horizontal overflow, toggles not clipped, errors wrap, dialog fully on screen.
- `ngc` and production build pass.

## Not verified
- Real pages (not signed in inside the browser panel); mobile bottom navigation over these pages.

# Success Stories, Add Success Story, Notifications

Routes and guards unchanged: `/success_story`, `/success_story/:id` (public), `/add_success_story`
(`AuthGuard`, `CheckProfileStatusGuard`, `SuspendGuard`), `/notification` (same guards). No backend, admin or DB changes.

## Success Stories — `/success_story`, `/success_story/:id`
**Data:** public endpoint, `success_story_by_user` where `status = 1` (published by the admin). Fields: names
(`login_name`, `partner_name`), ring exchange / wedding dates, `how_we_met`, `the_proposal`, `our_wedding_day`,
`life_after_marriage`, `wedding_photo`. No pagination exists (all loaded).

- Romantic hero ("Beautiful Beginnings, Lifetime Together"), water-drop ring icon, soft rose / pearl / champagne
  accents, real story count.
- Cards: couple photo (4:3, framed towards the upper third so faces stay in view), names, "Married <month year>",
  4-line preview, "Read their story" → existing detail route. Newest first. 1 → 2 → 3 per row.
- Detail: large photo (contained, never cropped), names, ring-exchange / wedding chips, each story part in its own
  section, back link.
- CTA "Found Your Life Partner?" → `/add_success_story`. Skeletons, empty ("No Success Stories Available Yet" + share
  action), not-found and error + Try again states. Missing photos → wedding-rings placeholder.
- Privacy: the public request now asks only for public columns (no `login_id` / member ID). Story text is shown with
  Angular interpolation only — `<script>` in a story is displayed as text (tested).

## Add Success Story — `/add_success_story`
**Existing request kept exactly:** `ApiService.successStory` with keys `id, login_name, partner_name,
ring_exchange_date, how_we_met, marriage_date, the_proposal, our_edding_day (backend spelling), life_after_marriage,
wedding_photo (data URL), dta (partner ID)`. The backend saves with `status 0` → the admin publishes.

**Issues fixed**
- `ngOnInit` recreated the form **without validators** — every "required" was ignored. Validation now works.
- The partner picker loaded **every opposite-gender member's full `user_info` row** (emails, phones…) into the browser.
  Now: type the partner's profile ID → one lookup of `user_id, user_full_name, user_profile_image, user_gender`. Own ID
  and same-gender IDs are rejected (the old list only offered opposite-gender members).
- It showed "Your work has been saved" even when the request failed. Success is now shown only on `success: true`;
  failures keep everything entered and offer a retry.
- Dates used Material datepickers sending "Invalid date" when empty; now native date fields (registration style) with
  checks: not in the future, ring exchange on/before the wedding.

**UI:** sections Couple details (you ♥ partner cards, profile-ID lookup, partner name) / Wedding information / Your
beautiful story (large textarea, character count) / Wedding photograph (shared drop zone from the upload pages: drag
& drop, preview, change/remove; any image as before). Field-level messages only after interaction or submit.
Submit (busy state, one request), Reset, Cancel, Back. Thank-you panel says **submitted for review** (never
"published"), with links back.

**Consent (reported, not changed):** there is no explicit publication-consent step in the app or API. The form now
states clearly that names, story and photo appear publicly **after the team reviews and approves**, and contact details
are never shown — but a real consent flag would need a backend field.

## Notifications — `/notification`
**Data:** `notification` table joined to the sender in `user_info`, newest first, 10 per page (infinite scroll).
Read = `notify_status_view`. Types created by the app (CommonService): profile view, like, private-profile view
request, request answer, interest accepted, message, contact view.

**Theme per type** (`notification-theme.ts`, keyed by `notify_type`; unknown types → neutral slate bell):
Profile viewed – blue eye · Profile liked – rose heart · Profile view request – crimson user-lock · Request update –
emerald user-check · Interest accepted – emerald handshake · New message – indigo comment · Contact viewed – teal phone.

- Header: bell in a water-drop disc with the **real unread count**; All / Unread filter (server-side), Mark all as read,
  Refresh. Grouped Today / Yesterday / This week / Earlier.
- Item: sender photo (gender fallback) with a type badge, category, relative time (absolute on hover), sender ID +
  message. Unread = tinted background + coloured left border + "NEW" tag + dot (not colour alone).
- Actions — the same as before per type: View profile; Accept / Decline (same update + reply notification; decline
  asks first; hidden once answered); Like back; Open chat; Send message; "Who viewed my contact"; plus Mark as read
  and Remove (now asks first). Acting marks the item read, as before.
- Unread count kept in step with the header / bottom-nav badge (`AppService.notificationCount`).
- Load more button + infinite scroll, no duplicates; end-of-list message.

**Issues fixed**
- Refresh appended the same page again (duplicates) — it now reloads the list.
- "Like" passed a bare ID to `likeDislikeProfile`, which reads `data.user_id` → it saved `undefined`. Now passes the ID properly.
- "Send Message" did `window.location.href = notify_url` — an absolute URL built from the sender's app URL
  (`localhost:64590` in env), i.e. broken on other hosts and an open-redirect pattern. Now only the path is used and
  only if it is an allow-listed internal route (`/chat/<room>`); otherwise it opens the chat the normal way. Contact-view
  notifications stored a non-existent route; they now link to `/v1/contact/viewed_my_contact`.
- Remove deleted without confirmation; the "eye" status icon was wired to Remove.
- New: "Mark all as read" (updates only this member's unread rows via the existing update API).

## Testing (mock API)
- Stories: list (count, newest first, fallbacks, `<script>` shown as text, public projection), detail with all parts,
  not-found, empty, error.
- Add story: no errors before interaction; empty submit → 6 field messages, nothing sent; partner lookup own / unknown /
  same-gender / found (4 columns only); future date and ring-after-wedding errors; photo; double-click → 1 request;
  payload keys identical to before; thank-you panel; failure keeps all input.
- Notifications: 7 types + unknown themed correctly; unread styling; count 9 → mark read → 8 (badge + shared count);
  Open chat from a foreign-host URL → `/chat/room_abc5`; Like back payload; Accept → same update + notification,
  buttons hidden; Remove with confirm; Load more 13 unique; Unread filter (server query); Mark all → 0 + unread empty
  state; error state.
- Widths 320–2560 on all three pages: no horizontal overflow, no clipped buttons, no time/remove overlap, errors wrap;
  stories 1 → 2 → 3 columns, form 1 → 2 columns.
- `ngc` and production build pass.

## Not verified / notes
- Real data (not signed in inside the browser panel); mobile bottom navigation over these pages.
- Backend (reported): `successStory` writes the photo with an extension taken from the client's data URL (same risk as
  the other upload endpoints); stories have no consent field; notifications store absolute URLs.

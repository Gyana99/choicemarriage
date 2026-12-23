# Activity, contact and interaction pages

Routes, guards (`CheckProfileStatusGuard`, `SuspendGuard`), tables and write requests are unchanged.
No backend, admin or database changes. Search Match is untouched.

## Shared building blocks (new, `src/app/shared/pb-activity/`)

| Piece | Purpose |
|---|---|
| `<pb-activity-page>` | Page frame: water-drop header icon, title, description, live count (never hard-coded), card skeletons while loading (no full-page block UI), empty state with "Explore matches", error state with "Try again". |
| `<pb-member-card>` | The Search Match card (global `.pb-profile-card` styles) as a component: photo with gender-aware fallback, ID, admin-approved tick, Premium badge, age · height · marital status, profession/education, community · location, activity line ("Viewed today"), optional status chip. Pages project their own buttons; all API calls stay in the pages. Long values truncate with a tooltip; buttons and chips wrap in narrow cards. |
| `MemberSummaryService` | One read-only query per page for the card details of all listed members (explicit columns — no login, phone or e-mail columns; IDs are validated before use). |
| `activity-date.ts` | "Viewed today / yesterday / on 14 Oct 2026"; invalid dates are hidden. Lists are shown newest first and de-duplicated. |

## Per page

| Page | Was | Now |
|---|---|---|
| **Profiles I Viewed** `/v1/activity/my_view_profile_list` | Plain list: ID + 50px photo, duplicate "Send Message"/"Chart Now" buttons, full-page loader. | Cards with details + "Viewed …", Message and View profile, empty state → Explore matches. |
| **Who Viewed My Profile** `/v1/activity/who_view_my_profile_list` | Same list. **Bug:** Message used the wrong ID (your own) for visitors. | Cards with "Visited your profile …"; Message opens a chat with the visitor. |
| **Contacts I Viewed** `/v1/contact/i_viewed` | PrimeNG table. The query returned every member's phone number to the browser, hidden only in the template. | Cards with "Contact shared" / "Via admin" status. **The phone number is now returned by the database only when `viewed_contact = 1`**; others get "Contact admin" (existing admin-details popup, WhatsApp field fixed — it showed "undefined"). Nothing triggers a contact view or uses credits. |
| **Who Viewed My Contact** `/v1/contact/viewed_my_contact` | **Bug:** the query joined on *your* ID, so every row showed your own photo and phone number. | Shows the members who viewed your contact (photo, details, date); no phone numbers are loaded. Message + View. |
| **Shortlisted Profiles** `/v1/shortlisted_profile_list` | Table with View / Remove; no confirmation; whole list reloaded. | Cards with "Shortlisted …"; Remove asks first, shows a spinner, blocks double requests, removes the card and updates the count; success/error toast. Same delete request. |
| **Ignored Profiles** `/v1/ignore_profile_list` | Table of bare IDs ("Block User List"). | This list is the member's **block list** (`user_block_list`; the route title already says "Blocked Profiles"), so that wording is kept. Cards with "Blocked" chip; Unblock asks first, spinner, same update. No dates or photos exist in this table, so the card gets them from the summary. |
| **Acceptance** `/v1/acceptance` | Table titled "Acceptance Request". It is the list of **requests to view your private profile** (`pending` / `Allow` / `Not Allow`). | "Profile View Requests": Pending (amber) / Allowed (green) / Declined (grey) chips, requester name kept, "N requests waiting" banner. Allow / Decline use the same update; Decline asks first. **Fixed:** the "accepted your request" notification was also sent when declining — now only on Allow. |
| **Liked Profiles** `/v1/like-profile` | Table showing liked *and* un-liked rows (thumbs down) with a button that did nothing. | Only current likes (`isLiked = 1`) with "Liked …". Working **Unlike** (filled heart → spinner) using the same `user_like` row update as the existing like toggle (`isLiked = 0`), without sending a "liked your profile" notification; card removed, count updated. |

## Not available in the data (so not shown)
No search, filters or pagination existed on these pages (all records are loaded at once), so none were invented. No "new visitor" flag, no ignore/block dates, no "interest sent/received" statuses exist.

## Testing (mock API — no production data touched)
A temporary route rendered the real components with mock services (removed afterwards).
- All 8 pages: skeletons → cards (no empty-state flash), one summary query per page, newest first, correct titles/counts.
- Fallbacks: broken photo → male avatar, `null`/`no_profile_picture_found.jpg`/unknown gender → female/neutral avatar; no broken-image icons.
- Actions: shortlist remove (confirm → spinner → card removed, 4 → 3), unblock (list rewritten without the ID), Allow/Decline (1 notification, for Allow only), Unlike (double-click sent 1 request, no notification), Message payload uses the other member's ID, admin popup shows phone/WhatsApp/email, failed write → error toast and nothing removed.
- Empty state (with Explore matches link) and error state (Try again re-fetches).
- Responsive: 320 / 375 / 425 / 768 / 1024 / 1440 / 1920 / 2560 — no horizontal overflow, no clipped buttons or chips; 1 → 2 → 3 → 4 cards per row (same grid as Search Match).
- `ngc` type-check and `ng build --configuration production` pass.

## Not verified
- Real data (not signed in inside the browser panel); mobile bottom navigation over these pages (the test route had no dashboard shell; the pages use the existing global spacing).

## Security notes (frontend can't fully fix)
- These lists use the generic `fetchdata` / raw-SQL endpoints, so any logged-in browser can still query other members' activity or phone numbers directly. Contact numbers should come from an authorised endpoint that checks `viewed_contact` and the member's plan server-side.

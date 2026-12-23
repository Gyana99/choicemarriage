# Matches page enhancement + global compact candidate card

No backend, admin or DB changes. Routes, `FindmatchesComponent`, `MatchesComponent`, the `search_type` param,
`CheckProfileStatusGuard` and `SuspendGuard` are unchanged; every list still makes the same API call.

## What changed
**One shared card, `pb-member-card`** (shared/pb-activity) is now a compact horizontal card:
photo on the left (116px wide on desktop, 96px ≤480px, 84px ≤340px; it fills the card height, `object-fit: cover`, faces
framed from the top), details on the right in short rows with icons:
- ID (links to the profile) + green verified tick (admin-approved) + gold crown chip (Premium / plan name), all beside
  the ID, never over the photo
- age · height · marital status
- religion · caste · mother tongue
- profession · education
- city, state
- activity line (where the list has one), then compact actions (34px pills; 40px on touch screens)

Long values wrap to at most 2 lines. Private profiles get a small lock badge in the photo corner and screen-reader
text. Missing/broken photos use the existing gender fallback. Card inputs are unchanged, so every page that already
used the card updates automatically: Recommended, Premium, all match lists, viewed profiles, shortlist, blocked,
likes, contact views, privacy requests.

**Match dashboard rails** (`/v1/search_match`, Your Caste / Other Caste tabs, 15 sections) now use the same card
(`recommended-matches-profile`); "View Profile" kept as the only action. It previously linked with `auth_ID` (and the
photo link had an operator-precedence bug); it now uses `user_id || auth_ID` everywhere.

**All match lists** (`/v1/search_match/:search_type`) use the redesigned page; the old classic template is gone.
Titles come from the real route names:
| search_type | Title |
|---|---|
| `byCastmatchesforindivisual` | **Caste-Based Matches** — "Discover potential matches from the castes in your partner preferences." |
| `byOtherCastmatchesforindivisual` | Other Caste Matches |
| `byCast…Spotlight / Online / premimus / RecentlyJoined / Free` | e.g. "Online Matches · Your Caste" |
| `byOtherCast…` | e.g. "Spotlight · Other Castes" |
| `spotlight`, `getOnlinedata`, `RecentlyJoinedMatches`, `matches` | Spotlight, Online Matches, Recently Joined, Matches |
| `recommend_matches`, `premium_matches` | unchanged (approved earlier) |
| anything else | "Matches" (still loads) |

Wording follows the backend: "Caste-Based" lists filter on the castes in the member's partner preferences
(`whereIn user_caste`), "Other Caste" on castes outside them. The online lists add offline members when fewer than 5
are online, so "Online now" is shown per card only when that row's `online_status` is 1. Premium lists show the plan
name; shuffled lists (caste-based / recommended) keep the Refresh button. Empty state: **"No Matching Profiles Found —
Explore other matches or adjust your preferences."** with "Adjust preferences" and "Explore all matches".

Grid: 1 column on phones, 2 on tablets/laptops, 3 only when the content area is ≥ ~1130px (never more).
Skeletons are compact horizontal shapes (160px).

## Measurements — before vs after (same mock data, same viewport, same harness, no sidebar)
Measured with `getBoundingClientRect` in the browser; nothing estimated.

| Card / viewport | Before height | After height | Change | Photo before → after (w×h) | Columns | Cards fully visible |
|---|---|---|---|---|---|---|
| Match list, 1440×900 | 584px | 194–226px (avg 214) | **−63%** | ~322×402 → 116×172 | 4 → 3 | 4 → 6 |
| Shared card (activity pages), 1440×900 | 611px | 194–226px (avg 214) | **−65%** | 322×402 → 116×172 | 4 → 3 | 4 → 9 |
| Shared card, 375×740 | 400px | 138–234px (avg 194) | **−52%** | 168×209 → 96×(118–210) | 2 → 1 | 2 → 2 |
| Match list, 375×740 | 375px | avg 194px | **−48%** | ~168×210 → 96×(118–210) | 2 → 1 | 2 → 1* |
| Dashboard rail, 1440 | 422px (210 wide) | 220px (360 wide) | **−48%** | 210×240 → 116×198 | rail | ~4 → ~3.9 per row |
| Dashboard rail, 375 | 361px (170 wide) | 245px (327 wide) | **−32%** | 170×195 → 96×210 | rail | ~2 → ~1.1 per row |

Padding: 8px (desktop) / 6px (mobile) → 10px / 9px.
\* On phones the old grid had 2 narrow columns; the new card is one full-width row, so fewer cards fit side by side but
each card is about half as tall and shows more (religion, caste, mother tongue, education, city were cut or missing
before). Card density per screen on phones is about the same; on desktop it is roughly 50–125% higher.

Other widths (match list): 320 → 1 col, 138–252px, photo 84px · 425 → 1 col · 768 → 2 cols, 194–244px · 1024 → 2 cols,
194–209px · 1920 → 3 cols · 2560 → 3 cols, 192–194px. No horizontal overflow and no clipped buttons at any width.

## Tested (mock API in a temporary harness, now deleted — no real interests, messages or likes sent)
Card layout on matches, viewed profiles, privacy requests, contact views and rails; message button calls the chat
helper with the right ID; View / ID / photo links go to `/v1/member-profile/<id>`; private lock; broken and missing
photos; long caste/profession wrap; Premium chip; Online-now marker; loading skeletons; empty; error + Try again;
unknown search type; 8 widths. `ngc` type-check and production build pass (only the existing ChatComponent warning).

## Notes / not verified
- Not checked on the real signed-in site (the app's sidebar narrows the content, which moves the 3-column point).
- At 2560 without a page container, 3 cards are each ~840px wide; inside the site's normal container they are narrower.
- Backend (reported, not changed): match responses still include `auth_user` columns such as the password hash; the
  "online" list mixes offline members in without saying so.

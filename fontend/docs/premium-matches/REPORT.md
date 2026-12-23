# Premium Matches — `/v1/search_match/premium_matches`

Same component as Recommended Matches (`MatchesComponent`). The redesigned layout is now driven by a small
per-type config (`VIEWS` in `matches.component.ts`) and used for `recommend_matches` and `premium_matches`
only; every other `search_type` (recently joined, spotlight, online, by-caste variants…) keeps its original
template (verified). No backend, admin or database changes.

## How premium matches are selected (backend, unchanged)
`POST /premium_matches` → `filterController@premimusMatches`: same partner-preference filters as
Recommended, plus `user_membership_plan_type <> <default plan>` (the default plan is "Free"). Returned in
database order (not shuffled). Plan names in the data: Silver, Gold, Diamond, Select, Give_2_Get_20.
Note: it does **not** check `user_membership_plan_active`, so expired plans can be included.

## Changes
- **Header:** crimson water-drop disc with a champagne-gold crown, "Premium Matches", description, live
  count. Toolbar: Update partner preferences + sort ("Default order" = API order, age sorts unchanged).
  No refresh button (the list is not shuffled), no upgrade banners or offers.
- **Plan badge (new, opt-in `planBadge` on the shared card):** the member's actual plan name —
  "Gold Member", "Silver Member", "Give 2 Get 20 Member" — in a light-gold (`#FFF5D9`) pill with deep-gold
  text (`#8A651F`) and a gold crown (`#D4AF37`), plus a thin champagne ring around the card. Shown only while
  `user_membership_plan_active` is set; **expired plans get no premium badge or ring**. The badge tooltip says it
  is a membership plan, not identity verification (the separate green tick is the admin-approval mark).
- **Cards, states, order/scroll memory:** as on Recommended Matches (shared `pb-member-card` /
  `pb-activity-page`), including skeletons, error + Try again, and returning from a profile at the same place.
- **Empty state:** "No premium matches available" with **Recommended matches** and **Explore all matches**
  (second empty-state link added to the shared page frame — optional, other pages unaffected).
- Other pages using the shared card keep the generic "Premium" badge (verified on Recommended).

## Search Match tabs
`/v1/search_match/:search_type` pages have no tab bar of their own (they are opened from the Search Match
page's sections), so there was no active tab to highlight; none was added.

## Testing (mock API)
- Six premium members with different plans / active flags: Gold (1), Silver (`"\u0001"` bit string),
  Diamond (**0 → no badge, no ring**), Give_2_Get_20 ("1"), Select (field missing → shown), Gold (true).
- Gold crown icon, count, "Default order", no Refresh; Recommended still has its activity line, Refresh
  and generic badges; Recently Joined still renders the original template.
- Empty (two links), error + Try again, remount restores scroll (600px) without a new request.
- Images: broken/missing → avatars, 0 broken.
- Widths 320–2560: no overflow, no clipped buttons, badges inside the photo; 1 → 2 → 3 → 4 cards per row.
- `ngc` and production build pass.

## Not verified / notes
- Real data (not signed in inside the browser panel); mobile bottom navigation over this page.
- Backend (reported, not changed): same `SELECT *` incl. `auth_user` as Recommended (login data in the
  response); expired plans are still returned; crashes for members without saved preferences.

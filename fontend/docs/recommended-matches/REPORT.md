# Recommended Matches — `/v1/search_match/recommend_matches`

`MatchesComponent` serves every `/v1/search_match/:search_type` list. The new layout is used **only when
`search_type === 'recommend_matches'`**; premium, recently joined, spotlight and online lists keep their
original markup (verified). No backend, admin or database changes.

## How recommendations actually work (backend, unchanged)
`POST /recommend_matches` → `filterController@matchesforindivisual`: takes the member's saved partner
preferences and returns opposite-gender, approved, unmarried profiles that match **all** of them (marital
status, religion, caste, employment, occupation, mother tongue, country/state/city, zodiac, nakshatra,
gotra, height range, age range), excluding the member's block list — then **shuffles** them. There is no
score or per-criterion match data and no pagination.

So the page says "based on your partner preferences" and each card says **"Matches your preferences"** —
both true for every result. No percentages or invented labels.

## Changes
- **Header** (shared `pb-activity-page`): water-drop heart icon, title, description, live profile count.
- **Toolbar:** "Update partner preferences" (existing `/v1/my-preference`), **Refresh** (asks for a new
  selection), sort. The default sort option said "Best match", which was misleading for a shuffled list;
  it is now "Recommended order" (= the API's order). Age sorts are unchanged.
- **Cards:** the shared Search Match card (`pb-member-card`, same `.pb-profile-card` styles): photo with
  gender-aware fallback, ID + approved tick, Premium badge, age · height · marital status, profession,
  community · location, "Matches your preferences" line, Message + View. No extra requests: the API
  response already has these fields.
- **Order + scroll kept when coming back:** because the API reshuffles on every call, going to a member
  profile and back used to show a different list from the top. The list, sort and scroll position are now
  remembered in memory for 10 minutes (current user only); Refresh gets a new selection.
- **States:** card skeletons while loading (no block UI), empty state ("No recommended matches yet" →
  Update preferences / Explore all matches), error state with Try again (this also covers members who
  have not saved preferences yet — the backend errors for them).
- Duplicate profiles from the API are shown once. Message now opens a chat with the right member (the
  chat helper needs the member ID in both fields).
- View navigates to `/v1/member-profile/:user_id` with the real ID; that route's guards/permissions are
  untouched.

## Testing (mock API — nothing sent to production)
- Skeletons → 12 cards, no empty-state flash, duplicate removed, count "12 profiles", sort options.
- Remount (leave and return): same order, scroll restored (1000px) after the router's scroll-to-top,
  no new request; Refresh → new request.
- Fallbacks: broken photo and missing photo → avatars, 0 broken images.
- Empty and error states with their actions; Try again re-requests.
- Premium Matches still renders the original template.
- Widths 320 / 375 / 425 / 768 / 1024 / 1440 / 1920 / 2560: no overflow, no clipped buttons; 1 → 2 → 3 → 4
  cards per row (Search Match grid). Shorter labels on very small screens.
- `ngc` type-check and production build pass.

## Not verified / notes
- Real data (not signed in inside the browser panel); mobile bottom navigation over this page.
- **Backend (reported, not changed):** the recommendation query selects `*` across `auth_user`, so each
  recommended profile in the response includes login data (e.g. password hash, phone, e-mail). It should
  return only card fields. It also crashes (500) for members without saved preferences.
- Like / Shortlist / Interest buttons are not on Search Match cards either, so none were added.

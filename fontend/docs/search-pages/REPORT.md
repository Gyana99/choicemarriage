# Search pages — Quick, Advanced, Keyword, ID

Scope agreed with the owner: **UI only for Quick / Advanced / Keyword** (they keep posting to the old
site's endpoint `https://www.patarabibaha.com/search/search_now` with the same field names and values);
**ID Search works in the app**. Routes and guards (`CheckProfileStatusGuard`) unchanged. No backend changes.

## What I found
| Page | Before |
|---|---|
| Quick Search | Static HTML from the old site; `<form action=…/search_now>`; options hard-coded with the old site's IDs (religion `1` = Hindu, country `95` = India…). Caste / State / City had **no options** (the old site filled them by AJAX from its own server). **Search did nothing**: `FormsModule`'s `NgForm` attaches to every `<form>` and cancels the native submit. "Save and Search" was a second submit button (nothing saved). |
| Advanced Search | Same form plus accordion sections whose 11 extra selects were **all named `state[]`** with placeholder options ("India", diet options all `non-veg`, "yes/no"), so they would have posted junk into the state filter. No gender field. |
| Keyword Search | The keyword input was **not inside any form** — Search did nothing. |
| ID Search | The main Search button was **not bound** — did nothing. The only working ID lookup was a sidebar box on Quick/Advanced that loaded the member's **whole `user_info` row** into the browser. |
There is no search API in `backed-api` for these forms (match endpoints only use saved partner preferences).

## Shared pieces (`src/app/shared/pb-search/`)
- `<pb-search-page>`: water-drop header + **Quick / Advanced / Keyword / ID** tabs (glass segmented control, `routerLinkActive`, `aria-current`; icon-over-label on phones, never overflows).
- `<pb-match-search-form variant="quick|advanced">`: one form for both pages (no duplicated markup). Plain `ngNoForm` POST to the old endpoint.
- `<pb-multi-check>`: multi-select as real checkboxes named `x[]`, so the POST is identical to the old `<select multiple>`; chips for short lists, filterable scrolling list for Education (110 options); "N selected" + Clear.
- `search-options.ts`: every option value/label copied unchanged from the old templates (age 18–65, height codes 48–85, marital, religion, mother tongue, country, education); defaults age 18–30 as before.
- `src/styles/_search.scss`: Keyword / ID search card.

## Per page
- **Quick Search:** Gender (Male/Female, wording as before), Age and Height ranges (From … to …, stacked only below 340px), Marital status, Religion, Mother tongue, Country chips, Education list, "Only profiles with a photo". **Validation:** From age ≤ To age, From height ≤ To height — message under the field, submit blocked, focus moved; errors clear as you fix them. Reset restores the old defaults (also the themed dropdown labels). Search button shows "Searching…" and cannot double-submit. Link to Advanced Search.
- **Advanced Search:** the same real fields grouped into Basic preferences / Religion / Location / Education / Additional preferences cards; "Reset all filters". The broken placeholder sections (duplicate `state[]` selects) and the do-nothing "Save and Search" were removed — they could not be submitted meaningfully.
- **Keyword Search:** real form (posts `keyword` + `photo_search`), search icon, clear button, keyword trimmed and inner spaces collapsed before posting, empty/whitespace blocked with a field message, Enter submits.
- **ID Search (in-app):** trimmed, validated (letters/numbers, 4–40 chars), own ID rejected, lookup reads **only `user_id`**, then opens `/v1/member-profile/:user_id` with the ID as stored (lower-case input works). That route keeps its guards / photo-details permissions / upgrade redirect. Not found and network errors shown under the field; button busy state.

## Not possible under the agreed scope (reported)
- Caste / State / City and dependent dropdowns: the old endpoint needs the old site's IDs, which this app does not have; this app's master tables use different IDs. Showing empty dropdowns would be fake, so they are not shown.
- Search results, result counts, filter chips, pagination: results are produced by the old site after the POST, not in this app.
- Whether `https://www.patarabibaha.com/search/search_now` still works was not checked (tests never posted to it).

## Testing
Temporary mock harness (removed). A window-level listener recorded what each form *would* post and cancelled it, so nothing was sent to the external site.
- Quick: invalid ranges blocked with both messages; fixed values + chips + filtered education + gender + photo posted as `from_age=40, to_age=45, from_height=70, to_height=72, gender=Female, looking_for[]=Unmarried,Divorcee, religion[]=1, mothertongue[]=14, education[]=12, photo_search` to the old URL; Reset back to 18–30 / empty.
- Advanced: five sections, no gender, posts only real fields (no junk `state[]`).
- Keyword: whitespace blocked; "  Software   Engineer  " posted as "Software Engineer".
- ID: empty / invalid chars / own ID / not found / found (lower-case → navigates with stored ID) / network error.
- Widths 320–2560: no horizontal overflow, tabs never clipped, error text wraps, buttons full-width on phones.
- `ngc` type-check and production build pass.

## Not verified
- Real pages behind the guard (not signed in inside the browser panel) and the active-tab highlight on the real routes; mobile bottom navigation over these pages.

## Note on the repository
Commit `6dd90ba` (pushed) was made while testing was in progress and contains the temporary
`src/app/__act-harness/` module and its `/__act-test` route in `app-routing.module.ts`. The working copy
removes both; that removal still needs to be committed and pushed.

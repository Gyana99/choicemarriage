# My Profile (`/v1/my-profile`) – redesign report

Scope: My Profile page only. Reference: Profile Setup (`/v1/setup/profile`). No backend, admin, database, header/footer or other pages were changed.

## Screenshots
| Before | After – header (375px) | After – editing Family (375px) | After – desktop |
|---|---|---|---|
| ![](before-mobile.jpg) | ![](after-mobile-header.jpg) | ![](after-mobile-edit-family.jpg) | ![](after-desktop.jpg) |

## Issues found in the old page
1. **Current address, permanent address and About Me textareas were not bound to their form controls** – edits were never saved; "Auto Generate" had no visible effect.
2. **About Me could never be updated once saved** – the update call had `whereConditions` commented out; the API rejects it ("You Provid Empty data").
3. Saved **state/city lists were never loaded**, so Location dropdowns couldn't show saved values.
4. Horoscope = "No" left the hidden horoscope fields **required**, so that section could never be saved.
5. Every save re-ran `ngOnInit()`, **duplicating photos** in the gallery each time; saves had **no error handling**.
6. All 9 sections were always-editable Material/PrimeNG forms – inconsistent with registration/setup; fixed-size photo; broken-image icon when no photo; a "Profile Privacy" button that linked to the payment-slip page; upload code that was never wired to the template.

## What was built
- **Glass header**: circular glass avatar with camera button, name, profile ID, age, location, verification status, public/private, real **completion %** (same formula as the header drawer, via `shared/profile-completion.util.ts`) with "Complete next" links, quick actions.
- **Avatar fallback**: local SVGs `assets/img/avatars/avatar-{male,female,neutral}.svg` chosen by gender; used when the photo is missing or fails to load; flag-based so it can't loop.
- **Photo upload**: camera/"Upload Photo" opens the site's existing `ImageCroperComponent` (choose → crop → preview → existing upload API). "Manage Photos" keeps the existing `/v1/upload_photo` approval/profile-picture flow.
- **Sticky section navigation** with active highlight (IntersectionObserver) and incomplete markers; swipeable on phones, wraps on ≥1024px.
- **11 sections**, each with a read-only view and **Edit → Save Changes / Cancel**:
  Basic, Religion & Community, Education & Career, Location, Family, Physical, Lifestyle, Horoscope, About Me (editable); Partner Preferences (links to existing `/v1/my-preference`); Profile Photos (gallery + upload).
- **Forms match Profile Setup**: `form-label` + `form-control` + `pb-error`, `pb-subgroup` for address groups, Material radios (`small-radio`), native `<select>` auto-upgraded to the shared themed `pb-select` (search, keyboard, overlay positioning), `pb-time-picker` for time of birth.
- **Behaviour**: values pre-filled; Cancel restores the snapshot (and reloads dependent lists); validation shows errors under fields with red borders and scrolls/focuses the first invalid field; Save shows a spinner and blocks duplicates; success refreshes the profile and completion; failures keep the editor open.
- Gender / mobile / WhatsApp / email remain **read-only** with "Request change" (existing admin-approval modal).

## Unchanged
All API calls, payloads and business rules in the original `update*()` methods; authentication, guards, permissions.

## Testing (actually run, test account on your :4200 dev server → production API, with your permission)
| Check | Result |
|---|---|
| Profile loads (name, age, location, status, 82% completion, 54 fields) | Pass |
| Missing photo / broken URL / unknown gender → male / male / neutral avatar; female → female avatar; broken URL fires exactly 1 error (no loop) | Pass |
| Religion: pre-filled; caste change clears sub-caste and loads 8 options; Cancel restores | Pass |
| Location: all 6 dependent dropdowns pre-filled; state change clears city and loads cities; Cancel restores every field | Pass |
| Validation: empty first name → inline error, red border, focus, **no API call**; error clears when valid | Pass |
| Real save (About Me): spinner, double-click → 1 request, success message, profile refreshed with new text; original text then restored | Pass (after fixing issue 2) |
| Horizontal overflow at 320 / 375 / 425 / 768 / 1024 / 1440 / 1920 / 2560 px, view mode and with Location open | None; touch targets 53px |
| Console errors on the page | None |
| `ngc` full template type-check | Pass |
| `ng build --configuration production` | Pass (initial 3.62 MB raw / 701 KB transfer) |

A **change-detection loop** found during testing (template helper returning new arrays → shared dropdown directive re-syncing endlessly, freezing the page) was fixed by iterating the stable option arrays.

## Not tested / remaining
- Real photo upload through the crop modal (would add a photo to the account) – the modal is the existing, unchanged component.
- Saves for sections other than About Me were exercised up to validation, not submitted.
- Photos don't display on your dev server because `environment.filePath` is `http://localhost/storage/` (Apache not running) while the API is production – this is what triggered the avatar fallback.
- The dev `environment.ts` points at the **production** API; consider a separate local configuration for development.
- Real Indian-wedding/couple photography and Odia copy were out of scope for this page.

## Files
New: `src/assets/img/avatars/avatar-{male,female,neutral}.svg`, `src/app/shared/profile-completion.util.ts`, `docs/my-profile/*`.
Rewritten: `component/my-profile/my-profile.component.html`, `.scss`.
Modified: `component/my-profile/my-profile.component.ts` (new view/edit members; load extracted to `loadProfile()`; save methods report via `onSaved()`/`onSaveFailed()`; About Me `whereConditions` restored).

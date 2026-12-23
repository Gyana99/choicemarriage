# Upload pages — Photo, Horoscope, ID Proof, Payment Slip

Routes, guards (`CheckProfileStatusGuard`, `SuspendGuard`), endpoints, request bodies, table names and
file rules are unchanged. No backend, admin or database changes.

## Shared building blocks (new)

| Piece | What it does |
|---|---|
| `shared/pb-upload/pb-file-drop` | Single-file picker: drag & drop + Browse (a real, focusable `<input type=file>`, so keyboard and the native mobile picker/camera both work), per-page `accept` / `maxBytes`, empty / wrong-type / too-large / multi-drop messages under the field, image preview (object URL, revoked on change/destroy), name + size, Change / Remove, real progress bar (indeterminate when not measurable — never fake %), optional blurred preview for sensitive docs. Never uploads by itself. |
| `shared/pb-upload/pb-doc-upload` | Shared body for the three document pages, configured per page (table, endpoint, folder, copy, icon). Sends exactly what the old pages sent: `{ data: <data URL>, user_Id }`. |
| `ApiService.documentUploadWithProgress()` | Same 3 endpoints/body/headers as before, with `reportProgress` so the bar shows real progress. |
| `src/styles/_upload.scss` | One page shell (water-drop header icon, glass cards, tips, alerts, status chips, lightbox) used by all four pages; columns follow the content width (container query) because the page sits beside the sidebar. |
| `shared/image-croper` (enhanced, backward compatible) | Optional `initialFile` (skips the in-modal picker) and `closeOnSuccess` (closes instead of `location.reload()`); real upload progress; no double submits; brand button instead of the purple one. My Profile / Setup Account keep their old behaviour. |

## Per page

### Upload Photo — `/v1/upload_photo`
- **Issues found:** plain Bootstrap layout; "Not Approved" looked like a button; delete/set-profile had no busy state; whole page reloaded after upload; old cropper styling.
- **Now:** profile picture in a glass 3:4 frame with gender-aware fallback, counts (photos / approved / awaiting), drop zone → the dropped photo opens straight in the existing 3:4 cropper → upload → gallery refreshes (no page reload). Gallery cards: "Profile picture" + "Approved / Awaiting approval" badges, "Set as profile" only for approved photos (as before), delete with confirmation (extra warning if it's the current profile picture), lightbox view.
- **Rules kept:** any image type the cropper accepted before; no new size or count limit. Same `user_profile_images` delete and `user_info.user_profile_image` update bodies.

### Upload Horoscope — `/v1/upload-horoscope`
### Upload ID Proof — `/v1/upload_id_proof`
### Upload Payment Slip — `/v1/upload_payment_slip`
- **Issues found:** errors only in pop-ups; `accept` allowed PDF but validation rejected it (now `accept` matches the real rule); no status shown; no progress; double submits possible; success said "Uplode photo".
- **Now:** header with water-drop icon; upload card (drop zone, field-level errors, "replaces your current file and it will be verified again" note, Upload / Try again button); current-file card with status chip, image view/lightbox; inline success / failure (file kept for retry).
- **Statuses shown:** only what the backend has — `status = 1` → **Verified**, otherwise **Pending verification**, no record → **Not uploaded**. There is no rejected state or reason in the data, so none is shown.
- **ID proof privacy:** preview and current document are blurred until the owner clicks **Show**; tips suggest masking all but the last 4 digits.
- **Payment slip:** the table only stores the image + status — no plan, amount, date or reference fields exist, so none were added. Note: My Profile / profile-completion call this page "Income proof".
- **Rules kept:** JPG / PNG / GIF, smaller than 3 MB (same `>= 3 MB` rejection as before).

## Testing (mocked API — nothing uploaded to production)
A temporary route rendered the real page components with mock services (since removed).

- Validation: required file, PDF, 3 MB file, 0-byte file, two files dropped → each shows the right message under the field; a valid file then clears it.
- Upload: progress 25→100 %, button disabled, double-click sent **one** request; body = `data:image/png;base64,…` + `user_Id`; success message, selection cleared, record re-fetched.
- Failure: error message + **Try again**, file kept.
- Photo: set as profile (same update body), delete (same delete body), dropped file opens in the cropper; cropper upload error path tested against a dead local URL (no request left localhost).
- Fallbacks: missing profile picture and missing gallery photo → gender avatar; missing document → placeholder; no broken-image icons.
- Responsive: 320 / 375 / 425 / 768 / 1024 / 1440 / 1920 / 2560 — no horizontal overflow on any page; 1 column ≤ 768, 2 columns from 1024; gallery 2 → 5 columns; long file names truncate, errors wrap.
- Build: `ngc` type-check and `ng build --configuration production` both pass.

## Not verified
- Real data / real uploads (not signed in inside the browser panel; real ID or payment uploads were out of scope).
- Bottom navigation over these pages: the test route had no dashboard shell; the pages use the existing global bottom-nav spacing.

## Backend security issues (reported, not changed)
1. **`idProofUplode` / `horoscopeUplode` / `paymentSlipUplode` accept any content.** The file extension is taken from the client's data-URL MIME type (`data:application/x-php;base64,…` → `.php`) and written into the public storage folder — a likely remote-code-execution path. They need server-side type/size checks and a fixed extension whitelist.
2. **They trust `user_Id` from the request body**, so one user can replace (and `unlink`) another user's ID proof, horoscope or payment slip. The user should come from the auth token.
3. **ID proofs and payment slips are served from public storage URLs** (`storage/idproof/…`). Anyone with the link can open them; they should be served through an authorised endpoint.
4. Generic `fetchdata` / `updatedata` / `deletedata` CRUD lets the browser read/modify these tables directly (e.g. set `status = 1`) — same issue noted in earlier reports.

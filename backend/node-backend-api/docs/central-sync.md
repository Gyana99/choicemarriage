# Central ChoiceMarriage synchronization (website-independent)

Status: built and tested on test databases only. **Nothing is deployed, and no migration has been applied to `choicemarriage_migrated` or any live database.**

## 1. Analysis (what existed)

| Item | Finding |
|---|---|
| Registration copy | `memberSyncService.js` (MEMBER_SYNC_*) posts new registrations to `choicemarriage.com/backend-api/public/addUserDataFirstApi10`. That endpoint is **public (no auth)**, sends the plaintext admin-set password, and labels the source with a URL string (`weside` → `data_come_from`). |
| Central platform | The legacy Lumen app (`backed-api`). It has no site/tenant table, no API keys, and no endpoint for approvals, photos, documents, stories, deletions or approved changes. |
| Approvals | All admin approvals now go through the Node controllers: `userActivation`, `/admin/reviewPhoto`, `/admin/reviewDocument`, `/admin/reviewChangeRequest`, `/admin/updateMemberContact`, `/admin/deleteRequests/approve`, `/admin/successStories/review`. Each runs in one DB transaction, which makes a transactional outbox possible. |
| Member identity | Each website backend has its own database. A local profile ID is unique only inside its website. |

The old registration copy is kept as it is (switched by MEMBER_SYNC_ENABLED). The new sync is separate and is the one to use going forward.

## 2. Architecture

```
 website backend (any site, same code)                       central platform (same code, receiver on)
 ─────────────────────────────────────                       ────────────────────────────────────────
 approval / registration / approved change
   └─ same DB transaction ─► central_sync_outbox (pending)
                                   │  worker (in the API process, every CENTRAL_SYNC_POLL_SECONDS)
                                   │  builds payload from the current APPROVED data (+ files, base64 + SHA-256)
                                   ▼
          POST {CENTRAL_API_BASE_URL}central/sync/events  ───────────►  authenticate: X-Sync-Site + Bearer key
          X-Sync-Site: <site id>   Authorization: Bearer <key>            (sync_site, SHA-256 of key, timing-safe)
                                                                         idempotency: sync_inbox (site, event id)
                                                                         mapping: sync_member_map (site, source id) → central id
                                                                         version check: sync_member_state (site, member, data group)
                                                                         apply in one transaction; files → storage folders
          ◄─── { result: applied | duplicate | stale | unmapped | conflict | refused, central_member_id }
   outbox: sent / retried with back-off / failed / refused / conflict  →  admin sees state + Retry
```

* **One codebase.** Sender and receiver are in `src/services/centralSync/`. Each deployment only differs by its `.env`. No website names, domains or per-site branches in code.
* **Website identity** comes from the backend's configuration (`CENTRAL_SYNC_SITE_ID`) and is proven by its API key. Domains, `Origin` headers and IDs in the request body are never used (covered by tests).
* **Member mapping.** `(site_id, source_member_id)` maps to `central_member_id`, unique in both directions. The same local ID on two websites gives two central profiles. Profiles are **never merged** on name, e-mail or phone. A new profile whose e-mail or phone is already used centrally comes back as `conflict` and waits for an admin; nothing is created. A profile copied earlier by the old registration sync is *adopted* only when all three match: same ID, `data_come_from` is one of that site's configured `legacy_sources`, and same e-mail or phone.
* **Ordering.** The outbox ID is the event version. The receiver keeps the last applied version per member and data group (profile, status, gender, e-mail, mobile, WhatsApp, ID proof, horoscope, each photo, each story), so an older event returns `stale` and changes nothing. The worker also sends one member's events in order; a member whose event is waiting for a retry holds back that member's later events.
* **Delivery.** The event is written in the same transaction as the approval: if the approval commits, the event exists. The sync can never undo the approval. Back-off is 1, 5, 15, 60, 180, 720 min, up to CENTRAL_SYNC_MAX_RETRIES, then `failed`, with a manual retry. If an approval arrives for a member the central platform doesn't know, the worker queues that member's registration first.
* **Files.** Approved photos, verified ID proofs and horoscopes, and story photos are read from the website's own storage and sent inside the event: type-checked, size-limited (CENTRAL_SYNC_MAX_FILE_MB) and SHA-256 verified. Nothing has to be made public. ID proofs and horoscopes are stored in the central private folders (`idproof`, `horoscope`), which stay behind owner/admin auth. A file missing on the website gives `refused` ("file missing"), never an empty record. A repeated photo event updates the same central photo (`sync_record_map`) instead of adding a copy.
* **Not shared:** the payment/SAL slip; anything pending or rejected; the plaintext password (only the stored login hash travels).

### Events

| Event | Recorded by | Central effect |
|---|---|---|
| MEMBER_REGISTERED | registration (`register()`), or automatically when an approval needs it | creates profile + mapping (or adopts a legacy copy) |
| MEMBER_APPROVED | `/userActivation` | creates if needed; `user_status = Approved` |
| PROFILE_UPDATED | `/addUserDataSecondApi`; member's own edit through `/update` / `/update10` on shared profile columns | profile + religion columns |
| ACCOUNT_INFORMATION_UPDATED | admin edit through `/update` / `/update10` on shared profile columns | same |
| PHOTO_APPROVED | `/admin/reviewPhoto` approve and setProfile | photo copied; profile photo set |
| ID_PROOF_APPROVED / HOROSCOPE_APPROVED | `/admin/reviewDocument` approve | document copied to the private folder, verified |
| SUCCESS_STORY_APPROVED | `/admin/successStories/review` approve / publish / unpublish | story (and photo) created or updated |
| DELETE_REQUEST_ACCEPTED | `/admin/deleteRequests/approve` | profile **deactivated** (`Deleted` / `deleted`), not removed |
| GENDER / EMAIL / MOBILE / WHATSAPP_UPDATED | `/admin/reviewChangeRequest`; `/admin/updateMemberContact` (email, phone) | that field; an e-mail or phone used by another central profile gives `conflict` |

## 3. Files

**Backend (`node-backend-api`)**
* NEW `src/services/centralSync/events.js`: event catalogue, shared field lists, site-ID rule.
* NEW `src/services/centralSync/outbox.js`: `record(tx, event)` (never throws), `statusOf`.
* NEW `src/services/centralSync/payload.js`: builds approved data and files at send time.
* NEW `src/services/centralSync/worker.js`: sender, back-off, ordering, `configProblems()`.
* NEW `src/services/centralSync/receiver.js`: authentication, idempotency, mapping, versioning, handlers, `registerSite` / `rotateKey`.
* NEW `src/services/centralSync/hooks.js`: profile edits through the generic update route.
* NEW `src/controllers/centralSyncController.js`: `/central/sync/events` and `/admin/centralSync/{summary,events,status,retry}`.
* NEW `scripts/central-sync-site.js`: website registry CLI (list / add / rotate / domain / enable / disable / sync-on / sync-off).
* NEW `tests/integration/central-sync.test.js` (24 tests).
* NEW migrations: `20261223_central_sync_outbox.sql` (+ rollback) and `20261223_central_sync_receiver.sql` (+ rollback).
* Changed: `config/environment.js` (centralSync block), `config/database.js` (`createHandle` for a second database), `routes/index.js` (5 routes; the 4 admin routes are ADMIN_ONLY), `server.js` (worker start/stop), `.env.example`.
* Hooks, one `centralOutbox.record(tx, …)` line each inside the existing transaction: `userController` (register, addUserDataSecondApi, userActivation), `memberReviewController` (photo, document, change request, updateMemberContact), `deleteRequestController.approve`, `storyAdminController.reviewStory` (also selects `login_id`), `crudController.update`.

**Admin (`Patarabibaha-Admin`)**
* `approve/approval-queue/*`: under the status of each **approved** row, a sync badge (Synchronized / Sync pending / Sync failed, with the reason in the tooltip) and a **Retry** button on failed rows. Shown only when the sync is enabled, so the page looks unchanged while it is off. Rejected rows keep their own "Rejected" badge. Applies to the user, photo, ID proof, horoscope, gender, e-mail, mobile and WhatsApp queues.
* `approval-kinds.ts`: `syncTable` per queue. `services/api.service.ts`: `centralSyncStatus`, `centralSyncRetry`.
* Not added: badges on the Delete Request and Success Story pages (their events are synced and visible through `/admin/centralSync/events`; no UI there yet).

## 4. Configuration (`.env`)

| Variable | Website | Central | Meaning |
|---|---|---|---|
| CENTRAL_SYNC_ENABLED | true | false (unless it is also a source) | record and send events |
| CENTRAL_SYNC_SITE_ID | e.g. `gopalabibaha` | – | permanent ID: lower-case letters, digits, `-`, `_`. **Not the domain**, so a domain change needs no change here |
| CENTRAL_API_BASE_URL | central API, e.g. `https://choicemarriage.com/node-api/` | – | server-to-server; never put in Angular |
| CENTRAL_API_KEY | key issued for this site | – | secret; the central side stores only its SHA-256 |
| CENTRAL_SYNC_TIMEOUT_MS | 30000 | – | per request |
| CENTRAL_SYNC_MAX_RETRIES | 5 | – | then `failed` (manual retry) |
| CENTRAL_SYNC_POLL_SECONDS | 30 | – | worker interval |
| CENTRAL_SYNC_MAX_FILE_MB | 5 | – | larger files are reported, not sent |
| CENTRAL_RECEIVER_ENABLED | false | **true** | accept `/central/sync/events` (404 otherwise) |

When the sync is enabled but misconfigured (bad site ID, no URL or key), the worker doesn't start, logs why, and `/admin/centralSync/summary` reports it. Approvals keep working either way.

## 5. Central platform changes

The central platform must run this Node API with `CENTRAL_RECEIVER_ENABLED=true` on the central database, after `20261223_central_sync_receiver.sql` is applied there. The legacy Lumen app needs no change. The receiver writes the same tables Lumen uses (`auth_user`, `user_info`, `user_religion`, `user_profile_images`, `use_id_upload`, `use_horoscope_upload`, `success_story_by_user`) and only the columns that exist there.

## 6. Database changes

* Every website DB: `central_sync_outbox`.
* Central DB: `sync_site`, `sync_member_map`, `sync_record_map`, `sync_inbox`, `sync_member_state`.
* Both are additive (CREATE TABLE IF NOT EXISTS); existing tables and migrated data are untouched. Rollback scripts drop only these tables.

| Database | Applied |
|---|---|
| `choicemarriage_node_test` (test) | `20261223_central_sync_outbox.sql` |
| `choicemarriage_central_test` (NEW, test only) | schema copy of the 7 member tables (no data) + `20261223_central_sync_receiver.sql` |
| `choicemarriage_migrated` (dev) | **nothing** |
| production | **nothing** |

## 7. Onboarding a new website (configuration only)

1. Central server: `node scripts/central-sync-site.js add <site-id> "<Name>" --domain=<domain>`. Add `--legacy=<old data_come_from value>` if the old registration copy already sent members from this site. The API key is printed once.
2. New website's `.env`: `CENTRAL_SYNC_ENABLED=true`, `CENTRAL_SYNC_SITE_ID=<site-id>`, `CENTRAL_API_BASE_URL=…`, `CENTRAL_API_KEY=<key>`.
3. Apply `20261223_central_sync_outbox.sql` to the website's database and restart its API.
4. Check: Admin → any approval page shows sync badges, or `POST /admin/centralSync/summary` returns `ready: true`.

Other changes, all config only:
* Domain change: `node scripts/central-sync-site.js domain <site-id> <new-domain>` (informational; nothing else changes).
* Key leak: `rotate <site-id>`.
* Stop one website: `sync-off` or `disable`.

## 8. Test results

`tests/integration/central-sync.test.js`: **24/24 passing**. It uses two real test databases with real HTTP between the sender and the receiver.

| Scenario from the spec | Test |
|---|---|
| sync disabled | approval works, nothing recorded |
| misconfigured / unauthorized website | bad config reported; unknown site, wrong key, another site's key, no credentials → 401; disabled site → 403; sync switched off or event not allowed → refused |
| existing subdomain, another subdomain, custom domain, new test website | sites A, B and a site registered during the test, all the same code; a new site's key works at once; a rotated key replaces the old one |
| changed domain | domain changed centrally, the next event syncs unchanged |
| local | the whole suite runs on localhost |
| identical local IDs across websites | same profile ID on A and B → two central profiles |
| duplicates | same event twice → applied once; matching e-mail from another site → conflict, nothing created; a legacy copy is adopted (one profile) and can't be adopted by another site |
| order | an older event → stale, newer data kept |
| failure / retry | central down → approval kept, back-off, then failed; admin Retry sends it |
| file sync | photo copied once with its checksum and set as profile photo; ID proof copied into the private folder (served only with auth); a missing file is reported |
| approval types | registration, user approval, gender/mobile/WhatsApp/e-mail approvals, member and admin profile edits, delete request (central profile deactivated) |
| reconciliation | `/admin/centralSync/status` and `/events` match the outbox; the registration is queued automatically for an approval of an unknown member |
| admin-only | a member token can't call retry |

Other checks:
* Full backend suite: **21 suites, 414/414 passing** (an earlier run had 4 order-dependent failures in `plans-admin.test.js` while the leftover test members described below were still in the test DB; after the cleanup fix, the full run is green).
* Test cleanup: the first runs left their members in the test DBs (an `IN (?)` with an array matched nothing). The cleanup is fixed and the leftovers were removed from `choicemarriage_node_test`; `choicemarriage_central_test` was emptied. `tests/integration/member-sync.test.js` uses the same `IN (?)` pattern and probably leaves its test members too (not changed here).
* Admin production build passes.
* Admin dev page: the ID Proof → Verified list calls `/admin/centralSync/status` (200), and with sync off it shows no badges (design unchanged).
* Live dev API: `/central/sync/events` returns 404 (receiver off); admin sync routes need an admin token (401 without).

## 9. Deployment (after approval only)

1. Back up each database first (`npm run db:backup`).
2. Central DB: `20261223_central_sync_receiver.sql`.
3. Central API: deploy, then set `CENTRAL_RECEIVER_ENABLED=true` and restart.
4. Register each website (section 7, step 1) and keep the keys secret.
5. Each website DB: `20261223_central_sync_outbox.sql`.
6. Each website API: deploy, set the `CENTRAL_*` variables, restart. Check `/admin/centralSync/summary`.
7. Rebuild and deploy the admin panel.
8. Optional: switch off the old copy (`MEMBER_SYNC_ENABLED=false`). It posts the plaintext admin-set password to a public endpoint, and the new sync covers registration.

Rollback: set `CENTRAL_SYNC_ENABLED=false` (approvals are unaffected), then run the rollback SQL files if needed.

## 10. Known limits / open points

* Members registered before the sync is switched on are sent only when their next event happens; there is no bulk backfill command yet.
* Approvals made outside the Node controllers (e.g. direct SQL or old generic `/update` calls changing approval columns) aren't recorded.
* Files are written to central storage inside the receiver's transaction. If that transaction fails afterwards, an unused file can stay (no data points to it).
* `/central/sync/events` shares the general API rate limit. Heavy first syncs are retried on 429 automatically.
* Correction to the Task 8 report: the local `storage` folder is missing, but `storage2`, `storage.zip` and `storage2.zip` exist next to the project and probably hold the migrated files.

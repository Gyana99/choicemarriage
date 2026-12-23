# PataraBibaha and ChoiceMarriage together

How the two websites are connected, how to start them on one computer, and the order for going online. Details are in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for ChoiceMarriage and in the `patrabibaha` repository, `node-backend-api/docs/central-integration/README.md`, for the child website.

## Architecture

```mermaid
flowchart LR
  subgraph P[PataraBibaha]
    PW[Website] --> PB[Node backend]
    PA[Admin panel] --> PB
    PB -->|same transaction| PD[(Database + central_sync_outbox)]
    PD --> WK[Sync worker]
  end
  subgraph C[ChoiceMarriage]
    API["/v1/integration"] --> CD[(Database + sync tables)]
    CB[Node backend] --> CD
    CW[Website] --> CB
    CA[Admin panel] --> CB
  end
  WK -->|HTTPS, website key, event ID, version| API
  API -->|result, central ID| WK
```

- PataraBibaha never opens the ChoiceMarriage database. Browsers never see the key.
- ChoiceMarriage finds the website from the verified key. A member is always website + original ID (`sync_member_map`).
- The original ID is kept as the ChoiceMarriage ID if it is free there. Otherwise the member gets a new one.
- Nothing goes back from ChoiceMarriage, so there is no circle.

## Start on one computer

| Part | Folder | Port |
|---|---|---|
| ChoiceMarriage backend | `choicemarriage/backend/node-backend-api` | 3000 |
| ChoiceMarriage admin | `choicemarriage/backend/Patarabibaha-Admin` | 52502 |
| ChoiceMarriage website | `choicemarriage/fontend` | 4200 |
| PataraBibaha backend | `ptrabibaha/node-backend-api` | 3001 |
| PataraBibaha admin | `ptrabibaha/Patarabibaha-Admin` | 62634 |
| PataraBibaha website | `ptrabibaha/Patarabibaha` | 50218 |

1. Back up both databases, then run the migrations. The names are those of the local working databases:

   | Database | Files |
   |---|---|
   | ChoiceMarriage, `choicemarriage_migrated_test_c` | `20261220_success_story_review.sql`, `20261220_delete_request_review.sql`, `20261226_integration_api.sql`, `20261228_integration_verification.sql` |
   | PataraBibaha, `choicemarriage_migrated` | `20261220_success_story_review.sql`, `20261220_delete_request_review.sql`, `20261223_central_sync_outbox.sql`, `20261227_central_sync_members.sql` |

2. In the `.env` of ChoiceMarriage, and restart:

   ```ini
   INTEGRATION_API_ENABLED=true
   INTEGRATION_REQUIRE_HTTPS=false   # only on a local computer
   ```

3. In the ChoiceMarriage API folder, run `node scripts/central-sync-site.js add patarabibaha "PataraBibaha"`. Copy the key.
4. In the `.env` of PataraBibaha, and restart:

   ```ini
   FRONTEND_URL=http://localhost:50218
   CENTRAL_SYNC_ENABLED=true
   CENTRAL_SYNC_PROTOCOL=integration
   CENTRAL_SYNC_SITE_ID=patarabibaha
   CENTRAL_API_BASE_URL=http://localhost:3000/
   CENTRAL_API_KEY=          # the key from step 3
   ```

   Add `http://localhost:62634` to `CORS_ORIGINS` if `CORS_ALLOW_LOCALHOST` is not `true`.
5. Start each part with `npm run dev` (backends), `npm start` (ChoiceMarriage website and both admins) or `npx ng serve --port 50218` (PataraBibaha website, which has no fixed port). Then run `node scripts/central-sync.js test` in the PataraBibaha API folder.

**Existing members:** the two local databases are copies of each other. If an existing member agrees to share, ChoiceMarriage reports that the e-mail address already belongs to an account. That is intended, because accounts are never merged by e-mail alone. Test with a new registration.

## Go online, in this order

Nothing here has been run on the live server.

1. **Back up** both databases, both storage folders and both API folders. Check that each SQL file ends with `-- Dump completed`.
2. **ChoiceMarriage backend:** upload it and add `INTEGRATION_API_ENABLED=true`, `INTEGRATION_REQUIRE_HTTPS=true`, `INTEGRATION_ACCEPT_DOCUMENTS=false` and `INTEGRATION_ACCEPT_PASSWORDS=false` to its `.env`. Do not restart yet.
3. **Migrations** in phpMyAdmin, each database its own files:

   | Server | MariaDB | MySQL 8 |
   |---|---|---|
   | ChoiceMarriage | `20261220_success_story_review.sql`, `20261220_delete_request_review.sql`, `20261221_approval_review.sql`, `20261226_integration_api.sql`, `20261228_integration_verification.sql` | the `_mysql8` files of the last two; the first three without the words `IF NOT EXISTS`, once |
   | PataraBibaha | `20261220_success_story_review.sql`, `20261220_delete_request_review.sql`, `20261221_approval_review.sql`, `20261223_central_sync_outbox.sql`, `20261227_central_sync_members.sql` | the `_mysql8` file of the last one; the first three without the words `IF NOT EXISTS`, once |

   Leave out what was run before. Then restart ChoiceMarriage: **cPanel → Setup Node.js App → Restart**.
4. **Key:** in **cPanel → Terminal**, enter the Node.js environment (the command is shown in **Setup Node.js App**) and run `node scripts/central-sync-site.js add patarabibaha "PataraBibaha" --domain=patarabibaha.com` in the ChoiceMarriage API folder. The key is shown once; ChoiceMarriage keeps only a checksum. Put it only in the `.env` of the PataraBibaha API, with permissions 600.
5. **Test the receiving API** before PataraBibaha uses it:

   ```bash
   API=https://www.choicemarriage.com/node-api/v1/integration
   curl -s -i $API/health                                   # 401
   curl -s $API/health -H 'X-Sync-Site: patarabibaha' -H "Authorization: Bearer $KEY"   # "status":"ok"
   ```
6. **PataraBibaha backend:** upload it. Leave `CENTRAL_SYNC_ENABLED=false` for now.
7. **Address and switch** in its `.env`:

   ```ini
   CENTRAL_SYNC_ENABLED=true
   CENTRAL_SYNC_PROTOCOL=integration
   CENTRAL_SYNC_SITE_ID=patarabibaha
   CENTRAL_API_BASE_URL=https://www.choicemarriage.com/node-api/
   CENTRAL_RECEIVER_ENABLED=false
   MEMBER_SYNC_ENABLED=false     # the older copy sends plain passwords; it must be off
   ```
8. **Restart both** Node.js apps in cPanel.
9. **Angular:** check `src/environments/environment.prod.ts` in all four projects, because each website needs its own addresses. Build with `npx ng build --configuration production` and upload the content of `dist`, with the hidden `.htaccess`.
10. **Smoke test** with one authorized test profile: register, approve it, find it on ChoiceMarriage, change one field, approve a photo, unpublish and publish it, approve and reject a document, a success story and an e-mail change, then delete it with a delete request.
11. **Check the logs:** in the PataraBibaha API folder `node scripts/central-sync.js status` and `failed`, in the ChoiceMarriage API folder `node scripts/central-sync-site.js failed patarabibaha`. No failed event is listed. The admin panels show nothing about the synchronization.
12. **Going back:** set `CENTRAL_SYNC_ENABLED=false` on PataraBibaha and restart; nothing more is sent and the website works on. Set `INTEGRATION_API_ENABLED=false` on ChoiceMarriage to close the API. The earlier code also runs with the updated databases. Remove the tables with the `_rollback.sql` files, newest first, only if the integration is given up.

Before step 7, check the Privacy Policy page of PataraBibaha. It shows a section about the sharing when the synchronization is on, because accepting the policy at the registration is the consent.

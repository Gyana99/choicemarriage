# Putting ChoiceMarriage.com with the integration API online (cPanel)

This is the ChoiceMarriage half. The order for both websites together is in [RELEASE_STEPS.md](RELEASE_STEPS.md).

Nothing in this guide has been run on the live server. Take the backup in step 2 before anything else.

| Part | Source folder | Address |
|---|---|---|
| Member website | `fontend` | `https://www.choicemarriage.com/` |
| Backend (Node.js) | `backend/node-backend-api` | `https://www.choicemarriage.com/node-api/` |
| Admin panel | `backend/Patarabibaha-Admin` | `https://admin.choicemarriage.com/` |

The admin address is an assumption. If it is different, change `src/environments/environment.prod.ts` in both Angular projects, build again, and use the right address in `CORS_ORIGINS`.

## 1. Build

**First check `src/environments/environment.prod.ts` in `fontend`.** Git does not track this file, and on the development computer it still had the addresses of a child website (`gopalabibaha.choicemarriage.com`). Built like that, ChoiceMarriage would show the members of that child website and no synchronized profile. It must say:

```ts
baseApiURL: 'https://www.choicemarriage.com/node-api/',
filePath: 'https://www.choicemarriage.com/node-api/storage/',
application_url: 'https://www.choicemarriage.com/'
```

On the development computer, in PowerShell:

```powershell
cd D:\choicemarriage\backend\node-backend-api
npm run build
cd D:\choicemarriage\fontend
npx ng build --configuration production
cd D:\choicemarriage\backend\Patarabibaha-Admin
npx ng build --configuration production
```

| Result | Upload to |
|---|---|
| `backend/node-backend-api/dist/patrabibaha-api-<version>-<time>.zip` | `/home/ACCOUNT/`, extracted to `/home/ACCOUNT/patrabibaha-api` |
| Content of `fontend/dist/patarabibaha/` | `public_html/` |
| Content of `backend/Patarabibaha-Admin/dist/patarabibaha-admin/` | Document root of the admin subdomain |

Upload the hidden `.htaccess` files too. The child website projects need their own API address, so do not use these two builds for them. How to put a child website online is in the `patrabibaha` repository, `node-backend-api/docs/central-integration/README.md`. ChoiceMarriage goes online first.

## 2. Back up

Over SSH (or use **Backup** in cPanel for the database and the storage folder):

```bash
mkdir -p ~/backups && cd ~/backups
mysqldump --single-transaction --routines --default-character-set=utf8mb4 -u DB_USER -p DB_NAME > choicemarriage_$(date +%Y%m%d_%H%M).sql
tar -czf storage_$(date +%Y%m%d_%H%M).tar.gz -C /home/ACCOUNT storage
tar -czf public_html_$(date +%Y%m%d_%H%M).tar.gz -C /home/ACCOUNT public_html
ls -lh
```

Check that the SQL file is not empty and ends with `-- Dump completed`. Keep backups outside `public_html`.

## 3. Update the database

Run the files from `database/migrations/` in phpMyAdmin (**Import**), in this order, and leave out the ones that were run before:

1. `email_notifications_upgrade.sql`
2. `20261219_admin_activity_log.sql`
3. `20261219_kundali_request.sql`
4. `20261219_membership_activity.sql`
5. `20261219_website_branding.sql`
6. `20261220_delete_request_review.sql`
7. `20261220_success_story_review.sql`
8. `20261221_approval_review.sql` (the integration API needs it)
9. `20261222_membership_payment.sql`
10. `20261224_not_working_occupation.sql`
11. `20261226_integration_api.sql`
12. `20261228_integration_verification.sql`

Do not run `20261220_member_sync_queue.sql` or `20261223_central_sync_outbox.sql` here. They are for websites that send data.

These files use `ADD COLUMN IF NOT EXISTS`, which MariaDB has and MySQL does not. Check the server first with `SELECT VERSION();`. On MySQL 8, use `20261226_integration_api_mysql8.sql` and `20261228_integration_verification_mysql8.sql` instead of files 11 and 12, once each; the older files need the words `IF NOT EXISTS` removed from their `ADD COLUMN` and `ADD INDEX` lines.

The database user of the website needs only `SELECT`, `INSERT`, `UPDATE` and `DELETE`.

## 4. Start the backend

In cPanel, open **Setup Node.js App → Create Application**:

| Setting | Value |
|---|---|
| Node.js version | 20 |
| Application mode | Production |
| Application root | `patrabibaha-api` |
| Application URL | `www.choicemarriage.com/node-api` |
| Startup file | `app.js` |

Create `/home/ACCOUNT/patrabibaha-api/.env` from `.env.example` and set its permissions to 600:

```ini
NODE_ENV=production
APP_URL=https://www.choicemarriage.com/node-api
FRONTEND_URL=https://www.choicemarriage.com
BASE_PATH=/node-api
TRUST_PROXY=loopback

DB_HOST=localhost
DB_PORT=3306
DB_DATABASE=
DB_USERNAME=
DB_PASSWORD=

JWT_SECRET=
CRYPTO_PASSPHRASE=
AUTH_COOKIE_SECURE=true

UPLOAD_PATH=/home/ACCOUNT/storage
UPLOAD_MAX_FILE_SIZE_MB=5
SERVE_UPLOADS=true
PRIVATE_UPLOAD_FOLDERS=idproof,paymentslip,horoscope

CORS_ALLOW_LOCALHOST=false
CORS_ORIGINS=https://www.choicemarriage.com,https://choicemarriage.com,https://admin.choicemarriage.com

INTEGRATION_API_ENABLED=true
INTEGRATION_REQUIRE_HTTPS=true
INTEGRATION_RATE_PER_MINUTE=300
INTEGRATION_ACCEPT_DOCUMENTS=true
INTEGRATION_ACCEPT_PASSWORDS=false

MEMBER_SYNC_ENABLED=false
CENTRAL_SYNC_ENABLED=false
CENTRAL_RECEIVER_ENABLED=false
```

- `JWT_SECRET`: a new random value, for example from `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- `CRYPTO_PASSPHRASE`: the value both Angular apps use.
- The three `SYNC` settings stay `false`, so ChoiceMarriage sends nothing to any other website.
- `INTEGRATION_ACCEPT_DOCUMENTS=true` receives the verified ID proof, salary slip and horoscope files. The child website needs `CENTRAL_SYNC_SEND_DOCUMENTS=true`, and the member must allow it. Before you switch it on, make sure `/storage/idproof/`, `/storage/paymentslip/` and `/storage/horoscope/` do not open without a login ([Files](#5-files)). With `false` only the status arrives.
- Add the `MAIL_*` settings of your mail server. **Forgot password** needs them, and every synchronized member depends on it: passwords are not sent, so they set one here.

Then click **Run NPM Install** and **Restart**. Over SSH, a restart is:

```bash
mkdir -p ~/patrabibaha-api/tmp && touch ~/patrabibaha-api/tmp/restart.txt
```

## 5. Files

Keep the storage folder outside `public_html`, for example `/home/ACCOUNT/storage`. The backend serves the photos from there, and serves ID proofs, salary slips and horoscopes only to signed-in users who may see them.

```bash
mkdir -p /home/ACCOUNT/storage/{idproof,paymentslip,horoscope}
chmod 750 /home/ACCOUNT/storage /home/ACCOUNT/storage/{idproof,paymentslip,horoscope}
```

If an old `public_html/storage` folder with member files stays online, block its three private subfolders with an `.htaccess` file that contains `Require all denied`.

## 6. Address and SSL

1. Run **SSL/TLS Status → AutoSSL** for `choicemarriage.com`, `www.choicemarriage.com` and `admin.choicemarriage.com`.
2. Switch on **Domains → Force HTTPS Redirect**.
3. The `.htaccess` of the member website leaves `/node-api` to the backend. Keep this line above the other rules, also if cPanel changes the file:

```apache
RewriteRule ^node-api(/|$) - [L]
```

Child websites must use exactly `https://www.choicemarriage.com/...`. A redirect from another address loses the request.

## 7. Test

```bash
API=https://www.choicemarriage.com/node-api

# backend and database: {"status":"ok",...}
curl -s $API/health

# the integration API is on: HTTP 401 and INVALID_CREDENTIALS
curl -s -i -X PUT $API/v1/integration/users/TEST/profile -H 'Content-Type: application/json' -d '{}'

# private files are closed: HTTP 401
curl -s -o /dev/null -w '%{http_code}\n' $API/storage/idproof/test.pdf
```

If the second command answers `HTTPS_REQUIRED` although you used https, the web server does not tell the backend about HTTPS. Check that Force HTTPS Redirect is on, then set `INTEGRATION_REQUIRE_HTTPS=false`.

Then create a website with `node scripts/central-sync-site.js add test-site "Test"` in the API folder and test with its key. This changes nothing, because the user does not exist (HTTP 404, `USER_NOT_REGISTERED`):

```bash
curl -s -X PUT $API/v1/integration/users/NOBODY1/profile \
  -H 'X-Sync-Site: WEBSITE_CODE' -H "Authorization: Bearer $KEY" \
  -H "X-Event-Id: $(cat /proc/sys/kernel/random/uuid)" -H "X-Record-Version: $(date +%s)" \
  -H 'Content-Type: application/json' -d '{"user_about":{"user_about":"test"}}'
```

For a complete test, run the Postman collection with a test website and a test member. Check that the member is pending, approve it, sign in, and find it in the search.

## 8. Going back

**Only the integration API:** set `INTEGRATION_API_ENABLED=false` and restart. The rest of the website is not affected, and received members stay.

**One child website:** run `node scripts/central-sync-site.js disable <website code>`.

**The whole release:** put the earlier `patrabibaha-api` folder and `public_html` back and restart. The earlier code works with the updated database.

**The database update:** run `20261228_integration_verification_rollback.sql`, then `20261226_integration_api_rollback.sql`. On MySQL 8, remove the words `IF EXISTS` from its `DROP COLUMN` and `DROP INDEX` lines first. ChoiceMarriage then no longer knows which website a member came from, so do this only if the integration is given up.

**The full database backup** replaces everything, including members and payments added since. Use it only as the last step:

```bash
mysql -u DB_USER -p DB_NAME < ~/backups/choicemarriage_YYYYMMDD_HHMM.sql
```

## Before opening to the public

- `NODE_ENV=production`, new `JWT_SECRET`, `ADMIN_GATE_*` set, real mail settings with `MAIL_TEST_MODE=false`.
- Run `node scripts/central-sync-site.js failed <website code>` during the first days. The history (`sync_inbox`) is never deleted automatically.
- Passwords are stored as MD5 without a salt, as in the Lumen system. That is weak protection if the database leaks, and the reason password hashes are not synchronized by default. Plan a change to bcrypt for all websites together.

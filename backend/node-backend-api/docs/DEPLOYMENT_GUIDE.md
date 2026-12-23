# Deployment guide

## Requirements

- Node.js **18.18 or newer** (developed and tested on Node 20)
- MySQL 5.7+ or MariaDB 10.4+ with the existing ChoiceMarriage schema. Run the scripts in `database/migrations/` (`*_upgrade.sql`).
- Optional: `mysqldump`, for `npm run db:backup`
- An SMTP account for real mail

## 1. Configure

```powershell
cd node-backend-api
copy .env.example .env      # then edit .env
npm ci --omit=dev           # production; use npm install for development
```

Key settings. The full list, with comments, is in `.env.example`.

| Setting | Development (XAMPP) | Production |
|---|---|---|
| `NODE_ENV` | `development` | `production` |
| `PORT` | `3000` | provided by host or proxy |
| `BASE_PATH` | empty | e.g. `/backend-api/public` to keep the old URL |
| `DB_*` | local test copy | production DB user with only the privileges it needs (SELECT, INSERT, UPDATE, DELETE) |
| `JWT_SECRET` | `test` (to share tokens with a local Lumen) | **a new long random value** |
| `CRYPTO_PASSPHRASE` | the value from `constant.php` | same. It must match the Angular apps. |
| `UPLOAD_PATH` | `../storage` (the folder Lumen used) | absolute path to the existing `storage` folder |
| `CORS_ORIGINS` | `http://localhost:4200,…` | `https://choicemarriage.com,https://admin.choicemarriage.com` |
| `AUTH_COOKIE_SECURE` | `false` | `true` |
| `MAIL_*` | Mailtrap with `MAIL_TEST_MODE=true` | see `EMAIL_NOTIFICATIONS.md` |
| `APP_DEBUG` | `false` (or `true` locally) | `false` |
| `ENABLE_SCHEDULED_JOBS` | `false` | `true` if Node should replace the external cron calls |
| `ENABLE_API_DOCS` | `true` | `false` |

## 2. Windows / XAMPP (local)

1. Start MySQL from the XAMPP control panel.
2. Create a **separate** development copy of the database. Never point development at production:
   ```powershell
   C:\xampp\mysql\bin\mysql.exe -uroot -e "CREATE DATABASE choicemarriage_node_test CHARACTER SET utf8mb4"
   C:\xampp\mysql\bin\mysql.exe -uroot --max_allowed_packet=512M choicemarriage_node_test -e "source E:/Xampp/htdocs/patrabibaha/backed-api-backup/database/choicemarriage_migrated_20261210_191502.sql"
   ```
   If the import fails with "packet too large", add `max_allowed_packet=256M` under `[mysqld]` in `C:\xampp\mysql\bin\my.ini` and restart MySQL.
3. Run the API:
   ```powershell
   cd E:\Xampp\htdocs\patrabibaha\node-backend-api
   npm install
   npm run dev        # nodemon, restarts on change
   npm start          # plain node
   npm test           # unit + integration (uses choicemarriage_node_test only)
   ```
4. Open `http://localhost:3000/health`, which should return `{"status":"ok","database":"up"}`. The API docs are at `http://localhost:3000/api-docs`.
5. Point the Angular apps at Node. In `src/environments/environment.ts` of **both** apps, set:
   ```ts
   baseApiURL: 'http://localhost:3000/',
   ```
   Nothing else in the frontends needs to change. Keep `filePath` pointing wherever the `storage` folder is served. Node also serves it at `http://localhost:3000/storage/`.

To keep it running as a Windows service, use a process manager such as `pm2` (`pm2 start src/server.js --name patrabibaha-api`, then `pm2-installer` or NSSM for start-up at boot).

## 3. cPanel ("Setup Node.js App", Phusion Passenger)

1. Upload `node-backend-api/`, **without** `node_modules`, `.env`, `logs` or `uploads`, to e.g. `~/node-backend-api`.
2. In cPanel, open **Setup Node.js App** → **Create Application**:
   - Node.js version: 20.x
   - Application mode: Production
   - Application root: `node-backend-api`
   - Application URL: `choicemarriage.com/backend-api/public` keeps the old URL, so the apps need no change in production. Alternatively use a new path or subdomain.
   - Application startup file: `src/server.js`
3. Add the environment variables in the same screen, or create `~/node-backend-api/.env`. Set `NODE_ENV=production`, the production `DB_*`, a new `JWT_SECRET`, and `UPLOAD_PATH=/home/<user>/public_html/storage`. If the app is mounted below a path that Passenger does not strip, also set `BASE_PATH=/backend-api/public`. Passenger provides `PORT` itself.
4. Click **Run NPM Install**, then **Restart**.
5. Check `https://choicemarriage.com/backend-api/public/health`.
6. Cron: either set `ENABLE_SCHEDULED_JOBS=true`, or keep the existing cPanel cron jobs. If `JOB_TRIGGER_KEY` is set, add `&key=<value>` to their URLs.
7. **Protect private uploads in Apache.** Create `public_html/storage/idproof/.htaccess`, and the same file in `horoscope/` and `paymentslip/`:
   ```apache
   Require all denied
   ```
   Then set the admin panel's `filePath` to the Node URL (for example `https://choicemarriage.com/backend-api/public/`). Those files are then served by Node, and only to logged-in users.

### Cut-over and rollback

- Node and Lumen can run side by side on the same database as long as they share `JWT_SECRET` and `CRYPTO_PASSPHRASE`. Node writes the same formats: MD5 passwords and the same date strings.
- Cut-over: change the Application URL (or `baseApiURL`) to Node.
- Rollback: point it back at Lumen. No data migration needs undoing.
- Take a timestamped backup first: `npm run db:backup` with `DB_BACKUP_DIR` outside the web root. It never overwrites an existing file.

## Logs and monitoring

- Winston writes to the console. With `LOG_TO_FILE=true` it also writes to `LOG_DIR/app.log` and `error.log`. Secrets are redacted.
- `GET /health` returns 200 or 503 for uptime checks.
- The process handles `SIGTERM` and `SIGINT` gracefully: it stops accepting requests, finishes open ones and closes the DB pool.

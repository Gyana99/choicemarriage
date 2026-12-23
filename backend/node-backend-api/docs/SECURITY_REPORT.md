# Security report

## Fixed in the Node backend

| # | Issue in the Lumen backend | Severity | Fix in Express | Test |
|---|---|---|---|---|
| 1 | SQL injection through table, column and order-by names in the generic CRUD endpoints | Critical | Identifiers are checked against `information_schema` and the pattern `^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)?$`; operators are whitelisted; all values are bound parameters | unit + `api.test.js` |
| 2 | Any logged-in user could read or write any table, including `admin`, and read password columns | Critical | `accessPolicy`: admin-only tables and sensitive columns are refused or stripped for non-admin tokens | `api.test.js`, `extra.test.js` |
| 3 | Raw SQL from the browser (`/getDataFormQuery`, and the public `/dynaquayunsequary`) | Critical | Single read-only statement only. No file, sleep, lock, `INTO OUTFILE` or system-schema access. The public endpoint is limited to public lookup tables. | unit, plus all 389 frontend queries checked |
| 4 | Unauthenticated generic writes (`/save10`, `/update10`) | Critical | JWT required | `api.test.js` |
| 5 | Any user could reset any password (`/passwordresetbyadmin`) or delete any profile (`/deleteRequest`) | Critical | Admin-only, or own profile only | `api.test.js` |
| 6 | Open mail relay and public admin actions: `/sendCustmMail`, `/sendMailForChange`, `/expiredMail`, `/freeMail`, `/memberpaln`, `/eventImageUplode`, `/feedbackAdminEntry`, the `aboutus` writes and success-story edits | High | Admin token required | `extra.test.js`, `api.test.js` |
| 7 | Upload of arbitrary content (`data:image/php;…`) and path traversal through `user_Id` | High | Extension whitelist, magic-byte check, safe-name check, and every path confined to `UPLOAD_PATH` | unit + `api.test.js` |
| 8 | Identity proofs, horoscopes and payment slips publicly downloadable | High | `/storage/idproof\|horoscope\|paymentslip` need a JWT when served by Node (`PRIVATE_UPLOAD_FOLDERS`). **The web server must block these folders as well.** See "Required deployment actions". | `api.test.js` |
| 9 | `/dataBaseBackup` wrote a full dump to `C:/backup.sql`; the DB password appeared in the process list | High | Disabled by default; admin only; `MYSQL_PWD` env instead of the command line; timestamped file in a git-ignored folder; never overwrites | `api.test.js` |
| 10 | Error pages leaked paths, SQL, bound values and stack traces | Medium | Generic 500 JSON. Details go to the log only, or to the response when `APP_DEBUG=true`. SQL text is removed from messages. | parity + `api.test.js` |
| 11 | The user JWT carried the MD5 password hash | Medium | Removed (`JWT_INCLUDE_PASSWORD_CLAIM=false`) | `api.test.js` |
| 12 | Brute force on login, reset and password change | Medium | `express-rate-limit` per IP (`LOGIN_RATE_*`), plus a general API limit (`API_RATE_*`) | — |
| 13 | Secrets hard-coded in PHP (`constant.php`: the AES passphrase and the admin gate passwords) | Medium | All secrets come from `.env`. `.env` is git-ignored; `.env.example` holds no secrets. The app refuses to start without `JWT_SECRET`, `DB_DATABASE` and `CRYPTO_PASSPHRASE`. | — |
| 14 | Credentials in logs | Medium | The Winston logger redacts password, token, secret and key fields and anything that looks like a JWT | — |
| 15 | Timing attacks on password and gate comparisons | Low | `crypto.timingSafeEqual` | — |
| 16 | Missing security headers, `X-Powered-By` | Low | `helmet`; `x-powered-by` disabled. CSP is off because this is a JSON API and Swagger UI needs inline assets. | — |
| 17 | Cron endpoints callable by anyone, sending mass mail | Low | Optional `JOB_TRIGGER_KEY`, or use the built-in scheduler (`ENABLE_SCHEDULED_JOBS`) | — |

Dependency audit:
- `npm audit --omit=dev` reports **0 vulnerabilities**.
- `npm audit` reports 19 *moderate* findings, all in Jest's dev-only `glob`/`minimatch` chain. They are not shipped and not reachable at runtime.

## Required deployment actions

These are outside the Node code, and they need a decision or access from you.

1. **Rotate `JWT_SECRET`.** The current value is `test`, so anyone can forge an admin token. Changing it logs everyone out once. Both Lumen and Node must use the same value while both run.
2. **Block the private upload folders on the web server.** Today the Angular apps load `idproof/`, `horoscope/` and `paymentslip/` straight from Apache (`environment.filePath`). Either deny those folders in Apache (sample `.htaccess` in DEPLOYMENT_GUIDE) and serve them through Node, or accept that they stay public.
3. **Set `AUTH_COOKIE_SECURE=true` in production (HTTPS).** The cookie then uses `SameSite=None; Secure`.
4. **Restrict `CORS_ORIGINS`** to the real site and admin origins.
5. **Keep `APP_DEBUG=false`** in production.

## Remaining risks (not fixed, by design or pending a decision)

| Risk | Why it remains | Recommendation |
|---|---|---|
| A user token can still write to most non-admin tables through `/save`, `/update` and `/delete`, including other users' profile rows | The website's design depends on generic CRUD, and per-row ownership rules would need a per-table map. The Angular apps would also need re-testing. | Add ownership rules per table (for example `user_*.user_id` must match the token's profile) and test them with the website |
| Passwords: users are stored as unsalted MD5; admins and `password_created_by_admin` are stored as plaintext | Changing the storage format while Lumen is still running would break Lumen logins | After the cut-over: re-hash with bcrypt on the next successful login (Node already accepts bcrypt hashes), and clear `password_created_by_admin`. **This needs your approval, because it is a data change.** |
| CryptoJS passphrase shipped in the Angular bundles | It is client-side by design. The "encryption" hides payloads but is not a security boundary. | Rely on HTTPS and server-side authorization (done) |
| The admin "gate" passwords (`firstPass`, `secondPass`) are static shared secrets | Legacy UI flow | Replace them with per-admin credentials or MFA |
| Admin login compares plaintext | Legacy data | Hash the admin passwords (data change; needs approval) |

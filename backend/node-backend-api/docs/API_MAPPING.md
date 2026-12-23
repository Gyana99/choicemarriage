# API mapping: Lumen → Express

Every Lumen route keeps its path, method, request fields and response JSON. See API_INVENTORY.md for the full list.
This document explains where each piece of logic now lives and lists **every place where Express behaves differently**.

## Controller mapping

| Lumen controller | Express module |
|---|---|
| `dynamic_Crud_controller` (fetch, save, update, delete, makeActin*, insertData, unsecuredFatchquary) | `controllers/crudController.js` + `helpers/queryBuilder.js` + `services/accessPolicy.js` |
| `dynaController` (dynaQuay, dynaQuayUnsequary) | `controllers/crudController.js` (`dynaQuay`, `dynaQuayUnsequary`) |
| `loginController`, `AuthController` (adminLogin, auth, reset links, suspended) | `controllers/authController.js` |
| `userController`, `registerController` (registration, profile, images, activation) | `controllers/userController.js`, `controllers/accountController.js` (`coloumUpdated`) |
| `forgetPasswordController` (firstPass, secondPass, checkpass, passwordresetbyadmin) | `controllers/accountController.js` |
| `addItemControler` (country, state, city, zodiacs, CMS pages, social links) | `controllers/lookupController.js` |
| `memberController` | `controllers/memberController.js` |
| `planCalculationController` | `controllers/planController.js` |
| `filterController` (14 match variants, percentages) | `controllers/matchController.js` + `services/matchService.js` |
| `uplodeController` | `controllers/uploadController.js` + `services/fileStorageService.js` |
| `AppController`, `activityController`, `adminController` | `controllers/appController.js` |
| `mailcontroller` + `resources/views/mail/*.blade.php` | `controllers/mailController.js`, `services/mailService.js`, `views/mail/*.ejs` |
| `PdfGenerateController` (Dompdf) | `controllers/pdfController.js` + `services/pdfService.js` (pdfkit) |
| `successStoryConlroller` | `controllers/successStoryController.js` |
| `JwtMiddleware`, `CorsMiddleware` | `middleware/jwtAuth.js`, `middleware/cors.js` |
| `CryptoHelper` | `utils/cryptoJsAes.js` (byte-compatible with CryptoJS and the PHP helper) |

## Legacy behaviour kept on purpose

These look like bugs but the Angular apps receive them today, so they are reproduced exactly:

- `/filterData` always returns 500, because of an SQL syntax error in the PHP.
- `/Perfect_Match` always returns "No Match Found".
- `/recommend_matches` and `/premium_matches`: the PHP income-column bug (500) is fixed in Node. Empty preference lists are ignored, and a member without saved preferences gets "No Match Found".
- `/insertData` returns 404, because the controller method does not exist.
- `/sendEmail` returns 500, because its mail view is missing. Node sends nothing.
- `/contactViewOveralCalculation` returns 500 when both ids are sent.
- `/getUserBlockList` returns 500 for normal users. The PHP had a leftover `dd()`.
- `/fetch` with an empty `projection: []` returns `{count:0, erroe:…}`, because Laravel compiles `select  from …`. Both apps always send `["*"]`.
- A missing request key returns HTTP 500 wherever PHP would raise "Undefined array key", for example `match` on the cron endpoints or `data` on `/makeActinForMultipulData`.
- Typos in field names and messages are unchanged: `erroe`, `msg: 'data inseted'`, `Unautorize Access`, and `Update Successfully! ` with its trailing space.
- Plan dates use the 12-hour clock (`Y-m-d h:i:s`) and the Asia/Kolkata timezone in `getMembersheepPlan`, as in the PHP code.
- Mangalik preferences bind only the first array value, as Laravel's `where(col, array)` does.

## Differences: errors

| Case | Lumen | Express |
|---|---|---|
| Unhandled PHP error or exception | 500 HTML debug page with paths, SQL and stack trace | 500 `{"message":"Server Error"}`. Details appear only in the server log, or in the response when `APP_DEBUG=true`. |
| `getprofile` for an unknown user | `"ErrorErrorException: … in C:\…\userController.php:123 Stack trace …"` | `"ErrorErrorException: <message>"`, without the path or stack trace |
| SQL error messages returned inside JSON (for example registration) | Full SQL with bound values | `SQLSTATE[xxxxx]: <message>`, without the SQL text |
| Body larger than `MAX_BODY_SIZE` | PHP `post_max_size` warning | 413 |

## Differences: security hardening

The Angular apps are unaffected: they already send these tokens, or never call these endpoints. Each change is covered by Jest.

| Endpoint | Before (Lumen) | Now (Express) | Why the apps are unaffected |
|---|---|---|---|
| `/save10`, `/update10` | Public generic insert and update | JWT required | Not called by either app |
| `/memberpaln` | Public: change plan prices | Admin token | Called only from the admin panel, which sends its token on every request |
| `/sendMailForChange`, `/sendCustmMail`, `/expiredMail`, `/freeMail` | Public mail sending (open relay) | Admin token | Admin panel only |
| `/eventImageUplode`, `/feedbackAdminEntry` | Public | Admin token | Admin panel only |
| `/aboutus` with status 26 or 27 (writes) | Public | Admin token; reads stay public | Admin panel only |
| `/successStory` with `id > 0` (edit) | Public | Admin token; submitting a new story stays public | Edits are made in the admin panel |
| `/passwordresetbyadmin`, `/coloumUpdated` | Any JWT | Admin token | Admin panel only |
| `/deleteRequest` | Any JWT, any profile | Own profile, or an admin | The website deletes the logged-in user's own profile |
| `/dataBaseBackup` | Dump to `C:/backup.sql` | Disabled unless `ENABLE_DB_BACKUP_ENDPOINT=true`; admin only; timestamped file in `DB_BACKUP_DIR`; never overwrites | — |
| `/fetch`, `/save`, `/update`, `/delete`, `/makeActin*` | Any table and column for any JWT | Non-admin tokens cannot touch admin-only tables or password columns (`auth_password`, `password`, `password_created_by_admin`, …) | The website never reads those |
| `/getAllDataById`, `/fetch` and match responses | Returned `auth_password` and `password_created_by_admin` | Stripped for non-admin tokens | Not displayed by the website |
| `/getDataFormQuery` | Raw SQL behind a blacklist | One read-only `SELECT`/`WITH`/`UNION` statement. No file, sleep or lock functions. No system schemas, except `information_schema.tables`/`.columns` for admins. Admin tables need an admin token. | All 389 SQL strings in both apps were extracted and checked. Only one is refused: `findmatches.component.ts` `apply()`, which is dead code because `this.query` is never sent. |
| `/dynaquayunsequary` (public) | Raw SQL | As above, limited to public lookup tables | The website uses it only for the advertisement query |
| `/sendExpireMesagewhenpakageexpire`, `/SendMatchaes` | Public | Public; requires `?key=` when `JOB_TRIGGER_KEY` is set | Called by cron, not by the apps |
| Document uploads (`/idProofUplode`, `/horoscopeUplode`, `/paymentSlipUplode`, site images, `/upload`) | Extension taken from the MIME text; no content check | Only png, jpg, gif, webp, bmp and pdf, checked by magic bytes; ids restricted to `[A-Za-z0-9_@-]`; paths confined to `UPLOAD_PATH` | Real uploads are images or PDFs |
| `GET /storage/idproof/*`, `/storage/horoscope/*`, `/storage/paymentslip/*` (when Node serves the files) | Public files | Require a JWT (header or `authToken` cookie) | `<img>` requests carry the `authToken` cookie when `filePath` is on the same host as the API. Today `filePath` points at Apache, which serves `storage/` directly, so the web server must also block these folders; see DEPLOYMENT_GUIDE. |
| `/auth` token | Embedded the password hash | No password claim (`JWT_INCLUDE_PASSWORD_CLAIM=false`) | Neither app reads it |
| Login and reset endpoints | No limit | Rate-limited per IP (`LOGIN_RATE_*`) | — |

## Other implementation differences

- **PDF:** `/generate-pdf` and `/generatemergepdf` use pdfkit instead of Dompdf. The fields, order, file name and `Content-Disposition` are the same; the visual layout is similar but not pixel-identical. Images are read only from the local upload folder; Dompdf fetched remote URLs.
- **Password check:** user login also accepts bcrypt hashes, so passwords can be upgraded later without breaking anything. MD5 is still written so that Lumen and Node can run side by side.
- **Mail:** sent asynchronously after the response (Lumen used the `sync` queue, so the response waited for SMTP). `MAIL_MAILER=log` disables sending completely.
- **IDs:** `uniqid()` and the profile-ID generator follow the PHP formats.

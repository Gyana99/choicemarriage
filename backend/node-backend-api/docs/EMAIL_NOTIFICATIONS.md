# E-mail notifications

Registration, forgot password, profile like, new message and profile view.

## 1. How it works

```
controller finishes its work and answers  ->  rules checked against the stored row
  ->  row in email_notification_logs      ->  worker builds the e-mail and sends it
```

- The request never waits for SMTP and never fails because of it.
- The queue is the table itself, so waiting e-mails survive a restart. Several Node processes can share it.
- Failed sends are retried after 1, 5 and 15 minutes, then marked `failed`. Final answers such as "no such user" are not retried.
- Activity e-mails older than 24 hours are dropped. Reset e-mails are dropped once they are older than the link's lifetime.

| Type | Sent when | Not sent when | Repeat limit |
|---|---|---|---|
| `registration` | the account was stored | registration failed | once per member |
| `forgot_password` | the account exists | unknown account (same answer is shown) | 1 a minute, 3 an hour per account |
| `profile_like` | `isLiked = 1` was stored | unliked before sending | once per pair, ever |
| `new_message` | stored, unread, in a conversation of these two members | chat blocked | one per sender and recipient every 15 minutes |
| `profile_view` | the view was logged | own profile, private profile without permission, first view without a running plan | one per visitor and recipient in 24 hours |

For the last three, both members must be approved and active, neither may have blocked the other, the recipient must not be marked as married, and the logged-in member must really be the sender.

**There is no opt-out setting in the existing site or database**, so there was none to respect. Types can only be switched for everyone with the `MAIL_*_ENABLED` variables.

### Password reset

- 256-bit random token. Only its SHA-256 is stored, in the existing `password_resets` table.
- Valid for 15 minutes and for one use. A newer link ends the older one.
- The link is built from `FRONTEND_URL`. The `application_url` sent by the browser is ignored.
- The new password is stored the way login expects it (MD5, as everywhere in this system).
- Reset links sent by the previous version stop working when this version goes live (they lasted one hour).

### API changes

| Endpoint | Change |
|---|---|
| `POST /generate_reset_password` | Always the same success message. Also finds members by mobile number. Own rate limit (`RESET_RATE_MAX`, 10 per 15 minutes and address). |
| `GET /reset_password_token_validator` | The token is no longer a JWT. `encryptedAccessData` holds only `profile_id` (the site does not use it). |
| `POST /reset_password` | Authorised by the reset token, no longer by any JWT. Empty passwords and passwords under 4 characters are refused. |
| all others | unchanged |

## 2. Files

Paths are relative to `node-backend-api/` unless they start with `../`.

| Created | Purpose |
|---|---|
| `src/services/emailNotificationService.js` | the five send functions, rules, worker |
| `src/services/emailQueueService.js` | queue, duplicate prevention, retries |
| `src/services/passwordResetService.js` | reset tokens |
| `src/templates/email/*.template.js` | shared layout and the five e-mails |
| `tests/integration/email-notifications.test.js` | automated tests |
| `../database/migrations/email_notifications_upgrade.sql`, `..._rollback.sql` | migration |

| Modified | Change |
|---|---|
| `src/services/mailService.js` | `sendEmail()`, test mode for every e-mail including the older ones, address check |
| `src/config/environment.js` | mail settings, log table closed to members |
| `src/controllers/authController.js` | reset flow |
| `src/controllers/userController.js`, `crudController.js` | trigger after a successful save |
| `src/routes/index.js`, `src/middleware/rateLimiters.js`, `src/server.js` | reset routes, limits, worker start and stop |
| `tests/setup-env.js`, `tests/integration/extra.test.js`, `docs/openapi.json`, `.env.example` | follow the above |
| `../Patarabibaha/src/app/utils/authorization.interceptor.ts` | a signed-in session no longer overwrites the reset token |

Removed: `src/views/mail/resetLink.ejs` (replaced by the new reset e-mail).

## 3. Configuration

Nodemailer was already a dependency (`npm install nodemailer` is not needed). All settings are explained in `.env.example`.

`MAIL_TEST_MODE=true` sends **every** e-mail to `MAIL_TEST_RECIPIENT`. It is on by default unless `NODE_ENV=production`, and without a valid test recipient nothing is sent. The header `X-Test-Intended-Profile-Id` shows whose e-mail it was.

The four new types are off until their variable is set. Uploading the code alone therefore mails nobody new.

Production template (put real values only on the server):

```ini
NODE_ENV=production
FRONTEND_URL=https://patarabibaha.com

MAIL_ENABLED=true
MAIL_DRIVER=smtp
MAIL_HOST=mail.patarabibaha.com
MAIL_PORT=465
MAIL_SECURE=true
MAIL_USER=info@patarabibaha.com
MAIL_PASSWORD=YOUR_EMAIL_PASSWORD
MAIL_FROM_ADDRESS=info@patarabibaha.com
MAIL_FROM_NAME=Patarabibaha

# Start like this; see step 10
MAIL_TEST_MODE=true
MAIL_TEST_RECIPIENT=YOUR_OWN_ADDRESS

MAIL_REGISTRATION_ENABLED=true
MAIL_FORGOT_PASSWORD_ENABLED=true
MAIL_PROFILE_LIKE_ENABLED=true
MAIL_NEW_MESSAGE_ENABLED=true
MAIL_PROFILE_VIEW_ENABLED=true

MAIL_PROFILE_VIEW_COOLDOWN_HOURS=24
MAIL_MESSAGE_COOLDOWN_MINUTES=15
MAIL_RESET_TOKEN_EXPIRY_MINUTES=15
MAIL_HOURLY_LIMIT=0
```

For port 587 use `MAIL_PORT=587`, `MAIL_SECURE=false`, `MAIL_ENCRYPTION=tls`. The server then refuses to send unless STARTTLS succeeds. Certificate checks are always on.

## 4. cPanel deployment

Do these in order. **Nothing here has been done on the live server yet.**

1. **Mailbox.** Done: `info@patarabibaha.com` exists (outgoing server `mail.patarabibaha.com`, port 465).
2. **Sender address.** The same mailbox is the sender. Most servers refuse a sender that differs from the login.
3. **Find the SMTP settings.** *Email Accounts* → *Connect Devices* next to the mailbox → *Secure SSL/TLS Settings*. Note *Outgoing Server* and *SMTP Port*.
4. **Choose host and port.** Use the outgoing server name exactly as shown, usually port 465 with `MAIL_SECURE=true`. If sending later fails with `ERR_TLS_CERT_ALTNAME_INVALID`, the certificate belongs to another name: use the hostname named in the certificate, or run *SSL/TLS Status → AutoSSL*. Do not switch certificate checks off.
5. **Back up the live site.** phpMyAdmin → select the live database → *Export*. File Manager → compress the current API folder. Also copy the current `.env` or the variables.
6. **Apply the migration.** phpMyAdmin → select the live database → *Import* → `database/migrations/email_notifications_upgrade.sql`. It adds one table and changes nothing else. Do this before uploading the code.
7. **Build and upload.** On your computer run `npm run build` in `node-backend-api`. Upload the zip from `dist/`, extract it, and copy the **contents** of `patrabibaha-api/` over the current API folder. `.env`, `logs` and `uploads` contents are not in the package.
   Note: the working folder also holds other changes that are not committed yet (admin panel work). They are part of this package too. Review them before you upload.
8. **Set the variables.** *Setup Node.js App* → edit the application → *Environment variables*, or the `.env` in the API folder. Variables set in cPanel win over `.env`. Remove old `MAIL_MAILER`, `MAIL_USERNAME` and `MAIL_ENCRYPTION` entries.
9. **Install and restart.** In the same screen: *Run NPM Install*, then *Restart*. Check `https://patarabibaha.com/node-api/health`, then look in `logs/app.log` for `[mail] worker started (smtp, test mode on, …)`.
   Frontend: build and upload `Patarabibaha` as usual. It is only needed for the fix that lets a signed-in member use a reset link.
10. **Test on live, with test mode still on.** Use two test profiles of your own and go through all five cases. Every e-mail must reach `MAIL_TEST_RECIPIENT`. Open each link. Then, **only when you approve**, set `MAIL_TEST_MODE=false`, restart, and repeat with your own two profiles.
    A careful order is registration and reset first (set the other three to `false`), and the activity e-mails a few days later.
11. **SPF, DKIM, DMARC.** cPanel → *Email Deliverability* should show *Valid* for the domain. Checked by DNS on 2026-12-17, all three are already published:
    - SPF `v=spf1 +a +mx +ip4:… ~all`
    - DKIM key at `default._domainkey`
    - DMARC `p=none` (monitoring only). After some weeks without trouble, `p=quarantine` gives better protection.

    In Gmail open a received message → *Show original*: SPF, DKIM and DMARC must all say PASS.
12. **Failures and spam.** cPanel → *Track Delivery* shows what happened after the server accepted an e-mail. Failures before that are in the table:
    ```sql
    SELECT notification_type, status, error_message, COUNT(*) FROM email_notification_logs GROUP BY 1, 2, 3;
    ```
    `EAUTH` means wrong login. `ETIMEDOUT` or `ECONNREFUSED` means wrong host or port. `skipped` rows are intended and give the reason. To try failed ones again:
    ```sql
    UPDATE email_notification_logs SET status = 'pending', attempt_count = 0, next_attempt_at = NOW() WHERE status = 'failed';
    ```
    For spam problems use mail-tester.com with a test message.
13. **Sending limit.** Ask the host for the hourly limit per domain (shared hosting often allows only a few hundred). E-mails above it are usually discarded without notice. Set `MAIL_HOURLY_LIMIT` to about 80 % of it: likes, messages and views then wait, while registration and reset still go out.

Passenger stops an idle application. Waiting e-mails are sent when the next request starts it again.

## 5. Production checklist

- [ ] Database export and API folder backup downloaded
- [ ] `email_notification_logs` exists
- [ ] `/health` says `ok`; log shows the worker with the expected types
- [ ] `FRONTEND_URL` is `https://patarabibaha.com` and the links in the e-mails open it
- [ ] All five e-mails received in test mode
- [ ] Gmail shows SPF, DKIM and DMARC PASS
- [ ] Reset link works once, a second use is refused
- [ ] Two quick messages produce one e-mail; refreshing a profile produces none
- [ ] `https://patarabibaha.com/node-api/.env` and `…/logs/app.log` are not readable in a browser
- [ ] `MAIL_HOURLY_LIMIT` set
- [ ] Approved, then `MAIL_TEST_MODE=false`

## 6. Rollback

1. **Fastest:** `MAIL_ENABLED=false` and restart stops all e-mail, including password reset. Or switch off one type with its `MAIL_*_ENABLED`.
2. **Code:** restore the backed-up API folder and variables, run NPM install, restart. The new table can stay; the old code ignores it.
3. **Table:** `email_notifications_rollback.sql` renames it and keeps the rows.
4. **Local:** the backup from before this work is in `D:\xampp\backups-ptrabibaha\`. Read `RESTORE.txt` there first.

## 7. Local test report (2026-12-17)

Automated: `npm test`, 125 tests passed (99 existed before; the 3 old reset tests were replaced). They need the database `choicemarriage_node_test`.

A real API process was also driven over HTTP, with a copy of the database and test members that were removed afterwards. It ran once against a local SMTP receiver to inspect the raw messages, and once against Mailtrap Sandbox.

| Scenario | Result | Mailtrap |
|---|---|---|
| Registration | one e-mail each, correct profile ID, no password, none for a failed registration | accepted |
| Forgot password | same answer for unknown accounts, 15 minutes, single use even for simultaneous requests, old password stops working | accepted |
| Profile like | 2 simultaneous likes, 1 e-mail; re-like, none | accepted |
| New message | 3 messages, 1 e-mail; text and sender details absent | accepted |
| Profile view | 2 views, 1 e-mail; own and private profiles, none | accepted |

- **Recipients:** every message was addressed to `to@example.com` only; no member address appeared anywhere in the raw messages.
- **SMTP outage:** the chat message was stored as usual and the e-mail was delivered on the next try.
- **Layout:** rendered in Chrome at 680 and 360 pixels.
- **Website:** the reset page accepts a valid link and shows "Reset link expired" for a wrong one; links in e-mails lead through login to the right page.

Not tested: appearance in real Gmail, Outlook, Yahoo, Android and iOS apps; the Mailtrap inbox itself (only the server's acceptance was seen); submitting the website forms that have a captcha, and liking, chatting and viewing by clicking in the website (the same requests were sent directly).

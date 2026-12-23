# Connecting a child website to ChoiceMarriage

**Websites that run the Patarabibaha code base** (repository `patrabibaha`) have all of this built in. For them, follow `node-backend-api/docs/central-integration/README.md` in that repository: one migration, five settings, no code.

The rest of this guide is for a website with other code. The calls themselves are in [API_REFERENCE.md](API_REFERENCE.md).

## How it works

1. A member or an admin does something on the child website, and the change is saved in the child website's own database.
2. In the same transaction, the child website writes a row to its own outbox table.
3. A worker on the child website's **server** sends the row to ChoiceMarriage and stores the answer.

The child website keeps working when ChoiceMarriage is not reachable, because the worker sends the row later. ChoiceMarriage never calls the child website.

## 1. Get the credentials

The ChoiceMarriage server administrator runs `node scripts/central-sync-site.js add <website code> "<name>"` and gives you the website code and the API key. The key is shown once. Store both in the server's `.env`:

```ini
CHOICEMARRIAGE_API_URL=https://www.choicemarriage.com/node-api/v1/integration
CHOICEMARRIAGE_SITE_ID=gopalabibaha
CHOICEMARRIAGE_API_KEY=
```

Never put the key into Angular code, a web page or a repository. Every child website has its own key.

## 2. Ask for consent

Ask for two separate agreements and store the time of each:

- **Profile and photos** may be shown on ChoiceMarriage.com. Without it, do not send the member at all.
- **ID proof, salary slip and horoscope** may be sent to ChoiceMarriage.com. Ask this only if ChoiceMarriage accepts raw documents (`accepts.documents` in `GET /health`); normally it takes only their verification status, which is covered by the first agreement. Without it, do not send documents. If the member agrees later, send `documentConsent=true` and `consentAcceptedAt` with the first document.

## 3. Add an outbox table

```sql
CREATE TABLE choicemarriage_outbox (
  id char(36) NOT NULL PRIMARY KEY COMMENT 'X-Event-Id, a UUID',
  seq bigint unsigned NOT NULL AUTO_INCREMENT UNIQUE COMMENT 'sending order',
  user_id varchar(45) NOT NULL,
  activity varchar(40) NOT NULL,
  record_id varchar(50) DEFAULT NULL COMMENT 'photo or document id',
  version bigint unsigned NOT NULL COMMENT 'X-Record-Version',
  payload longtext DEFAULT NULL COMMENT 'JSON body; never a plain password',
  state varchar(10) NOT NULL DEFAULT 'pending' COMMENT 'pending | done | failed',
  attempts int unsigned NOT NULL DEFAULT 0,
  next_attempt_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_code varchar(40) DEFAULT NULL,
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_due (state, next_attempt_at),
  KEY idx_user (user_id, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

## 4. Write an event for each activity

| When this is saved on the child website | Send |
|---|---|
| Registration completed | `POST /users/register`, with all sections and photos |
| Member or admin changes the profile | `PUT /users/:userId/profile`, only the changed sections |
| Photo added or replaced | `POST /users/:userId/photos`, `photoId` = `user_profile_images.id` |
| Admin approves or rejects the new member | `PATCH /users/:userId/initial-approval` |
| Admin approves or rejects a photo, or it becomes the main picture | `PATCH /users/:userId/photos/:photoId/approval` |
| A document was uploaded, verified or rejected (**normal case**) | `PATCH /users/:userId/verification`, the status of all three documents, no file |
| ID proof uploaded (this and the next five rows only if raw documents are accepted) | `POST /users/:userId/id-proof`, `documentId` = `use_id_upload.id` |
| ID proof approved or rejected | `PATCH /users/:userId/id-proof/approval` |
| Salary slip uploaded | `POST /users/:userId/salary-slip`, `documentId` = `use_payment_slip_upload.id` |
| Salary slip approved or rejected | `PATCH /users/:userId/salary-slip/approval` |
| Horoscope uploaded | `POST /users/:userId/horoscope`, `documentId` = `use_horoscope_upload.id` |
| Horoscope approved or rejected | `PATCH /users/:userId/horoscope/approval` |
| E-mail, mobile, WhatsApp or gender change is accepted | `PATCH /users/:userId/account` |
| Password changed or reset | `PATCH /users/:userId/credentials`, with the new `auth_password` value. Only if password hashes are accepted |
| Photo deleted, or an approved photo is rejected | `DELETE /users/:userId/photos/:photoId` |
| Member unpublished, suspended or published again; consent withdrawn | `PATCH /users/:userId/status`, `inactive` or `active` |
| Delete request approved | `DELETE /users/:userId`. The profile is hidden and closed on ChoiceMarriage, and the ID cannot be registered again |

Send nothing else. Memberships, payments, messages, likes and notifications stay on each website, and the API refuses their fields.

To send many members at once, use `POST /events/batch` with up to 50 events. To compare both sides, use `GET /users` (page by page), `GET /users/:userId`, `GET /events/:eventId` and `GET /events`. They show sync data of the own website only, never profile data.

**If your website keeps the same row when a document is replaced**, the `documentId` stays the same. That is fine: the new file replaces the old one and waits for approval again.

## 5. Send the events

[examples/choicemarriage-client.js](examples/choicemarriage-client.js) sends one event with Node.js alone. The API reference has the same calls with Axios.

Rules for the worker:

- **Keep the order per member.** Send a member's next event only when the previous one is done. The registration must come before everything else, and an upload before its approval.
- **Event ID.** Create the UUID with the row and use it for every attempt. ChoiceMarriage then applies the event once, even if you did not receive the first answer.
- **Unchanged body.** The same event ID with different content is refused. The exception is an event that was refused before: you may correct it and send it with the same ID.
- **Version.** Use a number that grows for the same member, such as the time in milliseconds when the change was saved. Do not use the time of sending. If two changes can fall into the same millisecond, add 1 to the member's last version.
- **When to repeat.** Repeat after a network failure, `429` or `5xx`, for example after 1, 5, 15 and 60 minutes and then every 6 hours. Wait at least as long as `Retry-After` says.
- **When not to repeat.** Mark every other error as `failed` and show it to an admin. `STALE_VERSION` counts as done.
- **Speed.** At most 300 requests per minute by default. This matters when you send existing members for the first time.

```js
const { sendEvent } = require('./choicemarriage-client');

const result = await sendEvent({
  id: row.id,
  version: row.version,
  method: 'POST',
  path: `/users/${encodeURIComponent(row.user_id)}/id-proof`,
  form: { documentId: row.record_id },
  files: [{ field: 'file', path: '/home/account/storage/idproof/file.pdf' }],
});
// result.state: 'done' | 'retry' | 'failed'
```

## 6. Passwords

**By default no password is sent and none is accepted.** The member uses **Forgot password** on ChoiceMarriage once. The rest of this section applies only where both sides switched it on (`INTEGRATION_ACCEPT_PASSWORDS=true` on ChoiceMarriage).

ChoiceMarriage compares `md5(password)` with `auth_user.auth_password`, as the Lumen backend did. If the child website does the same, send the stored value from `auth_password`. The member can then sign in to ChoiceMarriage with the same password and with the user ID, e-mail address or mobile number.

- Never send, store in the outbox, or log the password itself. The API refuses fields such as `password`.
- If the child website uses another method (for example bcrypt), leave `auth_password` out. The member then uses **Forgot password** on ChoiceMarriage once. The answer says `"passwordStatus": "reset_required"`.
- Once a member sets a password on ChoiceMarriage, that one stays. Later password events get `PASSWORD_CHANGED_ON_CHOICEMARRIAGE`.
- An MD5 value is easy to attack if it leaks. Treat it like the password: do not log it, and remove it from the outbox after sending.

## 7. User IDs

Always use the child website's own user ID in the URL. If that ID is already used on ChoiceMarriage, or has digits only, ChoiceMarriage gives the member another one and returns it as `choiceMarriageUserId`. Show that ID to the member, because it is the user ID for signing in there.

## 8. Before going live

1. Ask for a second website code for testing, and use test members with your own e-mail addresses.
2. Run the Postman collection once from top to bottom.
3. Register a member, approve it and sign in on ChoiceMarriage.
4. Send one event twice and check that the answer is `duplicate`.
5. Stop the worker, change a profile, start it again and check that the change arrives.
6. Have the test members deleted on ChoiceMarriage and the test website disabled.

'use strict';

/**
 * Member notification e-mails: registration, password reset, profile like, new message, profile view.
 *
 * Flow: a controller calls one of the send*Email() functions after its own work succeeded -> checks
 * -> one row in the outbox (emailQueueService) -> the worker builds and sends it. Nothing here
 * throws into a request or delays it, so a mail problem never breaks a member's action.
 *
 * The rules are checked twice, when queued and again right before sending, always against the stored
 * like / message / view row and never against what the browser claimed.
 */
const config = require('../config/environment');
const db = require('../config/database');
const logger = require('../utils/logger');
const mail = require('./mailService');
const queue = require('./emailQueueService');
const passwordReset = require('./passwordResetService');
const registrationTemplate = require('../templates/email/registration.template');
const forgotPasswordTemplate = require('../templates/email/forgot-password.template');
const profileLikeTemplate = require('../templates/email/profile-like.template');
const newMessageTemplate = require('../templates/email/new-message.template');
const profileViewTemplate = require('../templates/email/profile-view.template');

const DAY = 24 * 60;

/** The stored event behind an activity e-mail; no row = the event is gone or not allowed. */
const ACTIVITY = {
  profile_like: {
    template: profileLikeTemplate,
    limits: () => [{ max: 1 }], // once per pair, whatever happens to the like afterwards
    sql: 'SELECT liked_by_profile_id AS sender, liked_profile AS recipient FROM user_like WHERE id = ? AND isLiked = 1',
  },
  new_message: {
    template: newMessageTemplate,
    limits: () => [{ max: 1, minutes: config.mail.messageCooldownMinutes }],
    // Unread, and sent inside an existing, unblocked conversation between exactly these two members.
    sql: `SELECT m.sender_id AS sender, m.receiver_id AS recipient FROM chat_messages m
      JOIN chat_connection_details c ON c.connection_id = m.chat_room_id AND c.block_status = 0
       AND ((c.requested_by = m.sender_id AND c.requested_to = m.receiver_id) OR (c.requested_by = m.receiver_id AND c.requested_to = m.sender_id))
      WHERE m.message_id = ? AND COALESCE(m.is_read, 0) = 0 LIMIT 1`,
  },
  profile_view: {
    template: profileViewTemplate,
    limits: () => [{ max: 1, minutes: config.mail.profileViewCooldownHours * 60 }],
    sql: 'SELECT profile_view_by_profile_id AS sender, viewed_profile_id AS recipient FROM user_activities_for_view_profile WHERE id = ?',
  },
};
/** Sent even when the hourly limit is reached. */
const ESSENTIAL = ['forgot_password', 'registration'];

const isOn = (type) => config.mail.enabled && config.mail.notifications[type] === true;

async function member(id) {
  const rows = await db.query(
    `SELECT a.auth_ID AS id, COALESCE(NULLIF(u.user_full_name, ''), a.auth_name) AS name, a.auth_email AS email,
        u.status, u.user_status, u.marriage_status, u.user_privacy
      FROM auth_user a JOIN user_info u ON u.user_id = a.auth_ID WHERE a.auth_ID = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const isLive = (m) => Boolean(m) && Number(m.status) === 1 && m.user_status === 'Approved';

async function blocked(a, b) {
  const rows = await db.query('SELECT user_id, user_block_list FROM user_activities WHERE user_id IN (?, ?)', [a, b]);
  return rows.some((r) => {
    const other = String(r.user_id).toLowerCase() === a.toLowerCase() ? b : a;
    return String(r.user_block_list || '').split(',').some((x) => x.trim().toLowerCase() === other.toLowerCase());
  });
}

/** May this stored event be mailed? @returns {Promise<{skip:string}|{sender:object, recipient:object}>} */
async function checkActivity(type, reference) {
  const [event] = await db.query(ACTIVITY[type].sql, [reference]);
  if (!event) return { skip: 'event-not-eligible' };
  const senderId = String(event.sender);
  const recipientId = String(event.recipient);
  if (senderId.toLowerCase() === recipientId.toLowerCase()) return { skip: 'own-profile' };
  const [sender, recipient] = [await member(senderId), await member(recipientId)];
  if (!isLive(sender) || !isLive(recipient)) return { skip: 'account-not-active' };
  if (Number(recipient.marriage_status) === 1) return { skip: 'recipient-married' };
  if (await blocked(sender.id, recipient.id)) return { skip: 'blocked' };
  if (type === 'profile_view' && recipient.user_privacy === 'private') {
    const allowed = await db.query(
      `SELECT 1 FROM user_activities_for_profile_privacy
        WHERE request_by_profile_id = ? AND requested_to_profile_id = ? AND acceptance_status = 'Allow' LIMIT 1`,
      [sender.id, recipient.id]
    );
    if (!allowed.length) return { skip: 'private-profile' };
  }
  return { sender, recipient };
}

/** Is the logged-in member really the one named as sender? (/save trusts the ids in the request.) */
async function actsAs(auth, profileId) {
  if (!auth || auth.loginFrom === 'ADMIN' || auth.user_id === undefined || auth.user_id === null || auth.user_id === '') return false;
  const login = String(auth.user_id);
  const rows = await db.query(
    'SELECT 1 FROM auth_user WHERE auth_ID = ? AND (auth_ID = ? OR auth_email = ? OR auth_phone_no = ?) LIMIT 1',
    [profileId, login, login, login]
  );
  return rows.length > 0;
}

async function hasActivePlan(profileId) {
  const rows = await db.query('SELECT 1 FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 AND plan_ending_date > NOW() LIMIT 1', [profileId]);
  return rows.length > 0;
}

// ------------------------------------------------------------------ queueing

/** Run in the background of a request: never throws, never blocks. */
async function guarded(type, fn) {
  if (!isOn(type)) return null;
  try {
    const id = await fn();
    if (id) wake();
    return id;
  } catch (err) {
    logger.error(`[mail] could not queue ${type}: ${err.code || err.message}`);
    return null;
  }
}

const sendRegistrationEmail = (profileId) =>
  guarded('registration', () => queue.enqueue({ type: 'registration', recipientId: profileId, limits: [{ max: 1 }] }));

/** The token is created when the mail is sent, so it is never stored in readable form. */
const sendForgotPasswordEmail = (profileId) =>
  guarded('forgot_password', () => queue.enqueue({
    type: 'forgot_password', recipientId: profileId, limits: [{ max: 1, minutes: 1 }, { max: config.mail.resetMaxPerHour, minutes: 60 }],
  }));

const sendActivityEmail = (type, { auth, eventId, isNew = true }) =>
  guarded(type, async () => {
    const r = await checkActivity(type, eventId);
    if (r.skip || !(await actsAs(auth, r.sender.id))) return null;
    // A first view needs a running membership; a profile opened before stays open (same rule as the site).
    if (type === 'profile_view' && isNew && !(await hasActivePlan(r.sender.id))) return null;
    return queue.enqueue({ type, recipientId: r.recipient.id, senderId: r.sender.id, reference: eventId, limits: ACTIVITY[type].limits() });
  });

const sendProfileLikeEmail = (event) => sendActivityEmail('profile_like', event);
const sendNewMessageEmail = (event) => sendActivityEmail('new_message', event);
const sendProfileViewEmail = (event) => sendActivityEmail('profile_view', event);

const isLike = (data) => [1, '1', true].includes(data && data.isLiked);

/** Likes, messages and views are written through the generic /save and /update endpoints. */
function afterSave(auth, table, row, eventId) {
  const t = String(table).toLowerCase();
  if (t === 'user_like' && isLike(row)) return sendProfileLikeEmail({ auth, eventId });
  if (t === 'chat_messages') return sendNewMessageEmail({ auth, eventId });
  if (t === 'user_activities_for_view_profile') return sendProfileViewEmail({ auth, eventId });
  return Promise.resolve(null);
}

/** Liking again and viewing again update the member's existing row: {id: n}. */
function afterUpdate(auth, table, data, where) {
  const eventId = where && !Array.isArray(where) && Object.keys(where).length === 1 ? where.id : undefined;
  if (eventId === undefined || eventId === null) return Promise.resolve(null);
  const t = String(table).toLowerCase();
  if (t === 'user_like' && isLike(data)) return sendProfileLikeEmail({ auth, eventId });
  if (t === 'user_activities_for_view_profile') return sendProfileViewEmail({ auth, eventId, isNew: false });
  return Promise.resolve(null);
}

// ------------------------------------------------------------------ worker

/** @returns {Promise<{skip:string}|{recipient:object, content:object}>} */
async function build(row) {
  if (!isOn(row.notification_type)) return { skip: 'switched-off' };
  if (row.notification_type === 'registration') {
    const recipient = await member(row.recipient_user_id);
    if (!recipient) return { skip: 'account-not-found' };
    return { recipient, content: registrationTemplate({ name: recipient.name, profileId: recipient.id }) };
  }
  if (row.notification_type === 'forgot_password') {
    if (row.age_minutes > config.mail.resetTokenExpiryMinutes) return { skip: 'too-old' };
    const recipient = await member(row.recipient_user_id);
    if (!recipient) return { skip: 'account-not-found' };
    if (!mail.isValidEmail(recipient.email)) return { skip: 'invalid-address' };
    const token = await passwordReset.issue(recipient.id, recipient.email);
    return { recipient, content: forgotPasswordTemplate({ name: recipient.name, token, expiryMinutes: config.mail.resetTokenExpiryMinutes }) };
  }
  if (!ACTIVITY[row.notification_type]) return { skip: 'unknown-type' };
  if (row.age_minutes > DAY) return { skip: 'too-old' };
  const r = await checkActivity(row.notification_type, row.event_reference_id);
  if (r.skip) return r;
  return { recipient: r.recipient, content: ACTIVITY[row.notification_type].template({ name: r.recipient.name, senderProfileId: r.sender.id }) };
}

/** 5xx answers are final, except "too many" style limits; everything else is worth another try. */
function isPermanent(err) {
  if (['EBADADDRESS', 'ENOTESTRCPT', 'EMAILOFF'].includes(err.code)) return true;
  if (err.code === 'EAUTH') return false; // wrong credentials get fixed, the message is fine
  return err.responseCode >= 500 && !/too many|rate|limit|quota|exceed/i.test(String(err.response || err.message));
}

async function processOne(id) {
  const row = await queue.claim(id);
  if (!row) return;
  const label = `${row.notification_type} #${row.id}`;
  let sent = false;
  try {
    if (row.attempt_count > config.mail.maxAttempts) {
      await queue.markFailed(row, { code: 'INTERRUPTED', permanent: true });
      return;
    }
    const job = await build(row);
    if (job.skip) {
      await queue.markSkipped(row.id, job.skip);
      logger.info(`[mail] ${label} skipped: ${job.skip}`);
      return;
    }
    await mail.sendEmail({
      to: job.recipient.email,
      toName: job.recipient.name,
      ...job.content,
      view: row.notification_type,
      messageId: `<notification-${row.id}@${config.mail.fromAddress.split('@').pop()}>`,
      headers: {
        'Auto-Submitted': 'auto-generated',
        // In test mode everybody's mail lands in one inbox: show whose it was (profile id only).
        ...(config.mail.testMode ? { 'X-Test-Intended-Profile-Id': job.recipient.id } : {}),
      },
    });
    sent = true;
    await queue.markSent(row.id);
    logger.info(`[mail] ${label} sent (attempt ${row.attempt_count})`);
  } catch (err) {
    if (sent) {
      // Try once more: an unmarked row would be sent again when its lease ends.
      await queue.markSent(row.id).catch(() => logger.error(`[mail] ${label} was sent but could not be marked: ${err.code || err.message}`));
      return;
    }
    const retry = await queue.markFailed(row, { code: [err.code, err.responseCode].filter(Boolean).join(' ') || 'ERROR', permanent: isPermanent(err) });
    logger.error(`[mail] ${label} failed (attempt ${row.attempt_count}, ${retry ? 'will retry' : 'giving up'}): ${mail.describeMailError(err)}`);
  }
}

let timer = null;
let running = null;
let stopping = false;
let again = false;
let lastQueueError = '';

/** Send everything that is due. Calls during a run are merged into one more pass. */
function processQueue() {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      let ids;
      do {
        again = false;
        // eslint-disable-next-line no-await-in-loop
        ids = config.mail.enabled ? await queue.dueIds(ESSENTIAL) : [];
        // eslint-disable-next-line no-await-in-loop
        for (const id of ids) if (!stopping) await processOne(id);
      } while (!stopping && (ids.length || again));
      lastQueueError = '';
    } catch (err) {
      const text = err.code || err.message;
      if (text !== lastQueueError) logger.error(`[mail] queue not processed: ${text}`); // once, not every poll
      lastQueueError = text;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** A new row arrived: send it now instead of at the next poll. */
function wake() {
  if (timer) setImmediate(processQueue);
}

function start() {
  const m = config.mail;
  if (!m.enabled || timer) return;
  stopping = false;
  if (config.isProduction && /localhost|127\.0\.0\.1/.test(config.frontendUrl)) logger.error('[mail] FRONTEND_URL is not set for production: links in e-mails would not work');
  if (!config.isProduction && m.mailer === 'smtp' && !m.testMode) logger.warn('[mail] MAIL_TEST_MODE is off outside production: real members will receive e-mails');
  if (m.testMode && m.mailer === 'smtp' && !mail.isValidEmail(m.testRecipient)) logger.error('[mail] MAIL_TEST_MODE is on without MAIL_TEST_RECIPIENT: nothing will be sent');
  const on = Object.keys(m.notifications).filter(isOn);
  logger.info(`[mail] worker started (${m.mailer}, test mode ${m.testMode ? 'on' : 'off'}, enabled: ${on.join(', ') || 'none'})`);
  timer = setInterval(processQueue, m.queuePollSeconds * 1000);
  timer.unref();
  processQueue();
}

/** Stop polling and let the message being sent finish. */
async function stop() {
  stopping = true;
  clearInterval(timer);
  timer = null;
  if (running) await running;
}

module.exports = {
  sendRegistrationEmail,
  sendForgotPasswordEmail,
  sendProfileLikeEmail,
  sendNewMessageEmail,
  sendProfileViewEmail,
  afterSave,
  afterUpdate,
  processQueue,
  start,
  stop,
  _internal: { isPermanent },
};

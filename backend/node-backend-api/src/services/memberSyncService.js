'use strict';

/**
 * Copies every new registration to a second site (e.g. choicemarriage.com) through that site's
 * existing Lumen API — the same API the old sites used to share registrations:
 *
 *   POST <MEMBER_SYNC_API_URL>addUserDataFirstApi10   registration, stored under OUR profile ID
 *   POST <MEMBER_SYNC_API_URL>addUserDataSecondApi    name / date of birth changed (registration step 2)
 *
 * Both write the same rows registration writes here (auth_user, user_info, user_religion).
 *
 *  - Registration here never waits for, or fails because of, the other site: the member is put in
 *    member_sync_queue and a background worker sends it, retrying with back-off when the other site
 *    is down or answers with an error.
 *  - The request is built from this site's database rows when it is sent, so a retry always sends
 *    the current data.
 *  - The other site refuses an e-mail or phone it already has ("already exists"): that member is
 *    marked "skipped" and nothing there is changed.
 */
const config = require('../config/environment');
const db = require('../config/database');
const logger = require('../utils/logger');

const QUEUE = 'member_sync_queue';
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 720];
const BATCH = 20;

let timer = null;
let running = null;
let stopping = false;

const cfg = () => config.memberSync;
const short = (s, n = 250) => String(s == null ? '' : s).slice(0, n);
const text = (v) => (v === null || v === undefined ? '' : String(v));
const orNull = (v) => (v === null || v === undefined || v === '' ? null : String(v));
/** "1996-03-04 00:00:00" -> "1996-03-04" (the other API computes the age from it). */
const dateOnly = (v) => text(v).slice(0, 10);

class Skip extends Error {}

async function memberRows(userId) {
  const one = async (sql) => (await db.query(sql, [userId]))[0] || null;
  return {
    auth: await one('SELECT * FROM auth_user WHERE auth_ID = ? LIMIT 1'),
    info: await one('SELECT * FROM user_info WHERE user_id = ? LIMIT 1'),
    religion: await one('SELECT * FROM user_religion WHERE user_ID = ? LIMIT 1'),
  };
}

/**
 * Where the member registered, for data_come_from on the other site (varchar(45)): MEMBER_SYNC_SOURCE,
 * else FRONTEND_URL, e.g. "https://gopalabibaha.choicemarriage.com". Too long -> host name only.
 */
function sourceSite() {
  const raw = text(cfg().source || config.frontendUrl).trim().replace(/\/+$/, '');
  if (raw.length <= 45) return raw;
  try {
    return new URL(raw).host.slice(0, 45);
  } catch (e) {
    return raw.slice(0, 45);
  }
}

/** Body of addUserDataFirstApi10: the same fields our own registration form sends, plus user_id. */
function createBody(userId, { auth, info, religion }) {
  const i = info || {};
  const r = religion || {};
  return {
    user_id: userId,
    profiletype: text(i.user_profileType) || 'myself',
    email: text(auth.auth_email),
    phone: text(auth.auth_phone_no),
    // the other site stores the MD5 itself, like ours does; registration keeps the typed password
    // in auth_user.password_created_by_admin, which is the only copy of it
    password: text(auth.password_created_by_admin),
    gender: text(i.user_gender),
    fname: text(i.user_fname),
    lname: text(i.user_lname),
    dob: dateOnly(i.user_dob),
    user_mother_toungh: text(i.user_mother_toungh),
    user_marital_status: text(i.user_marital_status),
    user_religion: text(r.user_religion),
    user_caste: text(r.user_caste),
    user_subcaste: text(r.user_subcaste),
    ccode: text(i.country_code),
    wccode: orNull(i.whats_app_c_code),
    wno: orNull(i.user_whatsapp_no),
    weside: sourceSite() || orNull(i.data_come_from), // shown to the other site's admins as the source website
    userchild: orNull(i.user_child),
  };
}

async function post(endpoint, body) {
  let res;
  try {
    res = await fetch(cfg().apiUrl + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg().timeoutSeconds * 1000),
    });
  } catch (e) {
    const cause = e.cause && (e.cause.code || e.cause.message);
    throw new Error(`${endpoint}: ${e.name === 'TimeoutError' ? 'no answer (timeout)' : cause || e.message}`);
  }
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    /* HTML error page */
  }
  if (!res.ok || !json || typeof json !== 'object') {
    throw new Error(`${endpoint}: HTTP ${res.status}${json && json.message ? ` ${json.message}` : ''}`);
  }
  return json;
}

/** Sends one member. Returns a note; throws Skip (no retry) or Error (retry later). */
async function sendMember(userId, action) {
  const rows = await memberRows(userId);
  if (!rows.auth) throw new Skip('member no longer exists on this site');

  if (action === 'update') {
    const i = rows.info || {};
    const r = await post('addUserDataSecondApi', { fname: text(i.user_fname), lname: text(i.user_lname), dob: dateOnly(i.user_dob), profileID: userId });
    // "Data not Inserted" also means "nothing changed" (same values were already there)
    return r.success ? 'updated' : 'already up to date';
  }

  const body = createBody(userId, rows);
  if (!body.password) throw new Skip('no password stored for this member, the other site needs one');
  const r = await post('addUserDataFirstApi10', body);
  if (r.success) return 'copied';
  throw new Skip(`refused by the other site: ${short(r.message, 120) || 'no reason given'}`);
}

/** Puts a member in the queue. action: 'create' (new registration) or 'update'. Never throws. */
async function enqueue(userId, action = 'create') {
  if (!cfg().enabled || !userId) return;
  try {
    // An update for a member the other site does not have yet stays a 'create' (it sends everything).
    await db.query(
      `INSERT INTO ${QUEUE} (user_id, action) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE action = IF(? = 'update' AND status = 'done', 'update', action),
         status = 'pending', attempts = 0, next_attempt_at = CURRENT_TIMESTAMP, last_error = NULL`,
      [userId, 'create', action]
    );
    if (timer) setImmediate(processQueue);
  } catch (e) {
    logger.error(`[member-sync] could not queue ${userId}: ${e.code || e.message}`);
  }
}

async function retryLater(item, err) {
  const attempts = Number(item.attempts) + 1;
  const msg = short(err.message);
  if (attempts >= cfg().maxAttempts) {
    await db.query(`UPDATE ${QUEUE} SET status = 'failed', attempts = ?, last_error = ? WHERE user_id = ?`, [attempts, msg, item.user_id]);
    logger.error(`[member-sync] ${item.user_id} failed (attempt ${attempts}, giving up): ${msg}`);
    return;
  }
  const wait = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
  await db.query(
    `UPDATE ${QUEUE} SET attempts = ?, last_error = ?, next_attempt_at = CURRENT_TIMESTAMP + INTERVAL ? MINUTE WHERE user_id = ?`,
    [attempts, msg, wait, item.user_id]
  );
  logger.error(`[member-sync] ${item.user_id} failed (attempt ${attempts}, will retry in ${wait} min): ${msg}`);
}

async function runOnce() {
  const due = await db.query(
    `SELECT user_id, action, attempts FROM ${QUEUE} WHERE status = 'pending' AND next_attempt_at <= CURRENT_TIMESTAMP ORDER BY next_attempt_at LIMIT ${BATCH}`
  );
  for (const item of due) {
    if (stopping) break;
    try {
      const note = await sendMember(item.user_id, item.action);
      await db.query(`UPDATE ${QUEUE} SET status = 'done', last_error = NULL WHERE user_id = ?`, [item.user_id]);
      logger.info(`[member-sync] ${item.user_id} ${note} (${cfg().apiUrl})`);
    } catch (e) {
      if (e instanceof Skip) {
        await db.query(`UPDATE ${QUEUE} SET status = 'skipped', last_error = ? WHERE user_id = ?`, [short(e.message), item.user_id]);
        logger.warn(`[member-sync] ${item.user_id} skipped: ${e.message}`);
      } else {
        await retryLater(item, e).catch((e2) => logger.error(`[member-sync] queue update failed: ${e2.message}`));
      }
    }
  }
  return due.length;
}

/** Sends what is due now (also used by the tests). Resolves when done. */
function processQueue() {
  if (running) return running;
  if (stopping) return Promise.resolve(0);
  running = runOnce()
    .catch((e) => {
      logger.error(`[member-sync] queue check failed: ${e.code || e.message}`);
      return 0;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

function start() {
  if (timer || !cfg().enabled) return;
  stopping = false;
  logger.info(`[member-sync] worker started: new registrations are copied to ${cfg().apiUrl}`);
  timer = setInterval(processQueue, cfg().pollSeconds * 1000);
  timer.unref();
  processQueue();
}

async function stop() {
  stopping = true;
  clearInterval(timer);
  timer = null;
  if (running) await running;
  stopping = false;
}

module.exports = { enqueue, start, stop, processQueue, createBody, sourceSite };

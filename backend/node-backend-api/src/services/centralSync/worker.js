'use strict';

/**
 * Background sender of central_sync_outbox (runs inside the API process, also after the admin has
 * closed the browser). One code path for every website and event:
 *
 *   POST <CENTRAL_API_BASE_URL>central/sync/events
 *   Authorization: Bearer <CENTRAL_API_KEY>     X-Sync-Site: <CENTRAL_SYNC_SITE_ID>
 *   { event: { id, type, version, event_version, occurred_at, source: { member_id, table, record_id }, data } }
 *
 * Central answers (receiver.js) and what happens here:
 *   applied | stale | duplicate  -> sent        (stale/duplicate: the central side already has newer / the same data)
 *   unmapped                     -> the member's registration is queued first, this event is retried after it
 *   conflict                     -> conflict    (e.g. e-mail used by another central profile: needs an admin; no merge)
 *   refused                      -> refused     (event not allowed for this site, site disabled ...)
 *   HTTP / network error         -> retried with back-off, then failed (an admin can retry)
 * Events of one member are sent in order: when one fails, the member's later events wait.
 */
const config = require('../../config/environment');
const db = require('../../config/database');
const logger = require('../../utils/logger');
const outbox = require('./outbox');
const payload = require('./payload');
const { SITE_ID } = require('./events');

const BATCH = 25;
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 720];
const cfg = () => config.centralSync;
const short = (s, n = 250) => String(s == null ? '' : s).slice(0, n);

let timer = null;
let running = null;
let stopping = false;

class Permanent extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function post(body) {
  let res;
  try {
    res = await fetch(`${cfg().apiBaseUrl}central/sync/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${cfg().apiKey}`,
        'X-Sync-Site': cfg().siteId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg().timeoutMs),
    });
  } catch (e) {
    const cause = e.cause && (e.cause.code || e.cause.message);
    throw new Error(e.name === 'TimeoutError' ? 'no answer from the central platform (timeout)' : `central platform not reachable: ${cause || e.message}`);
  }
  let json = null;
  try {
    json = await res.json();
  } catch (e) {
    /* not JSON */
  }
  if (!res.ok || !json || typeof json !== 'object') {
    throw new Error(`central platform answered HTTP ${res.status}${json && json.message ? `: ${json.message}` : ''}`);
  }
  return json;
}

async function sendOne(e) {
  let data;
  try {
    data = await payload.build(e);
  } catch (err) {
    if (err instanceof payload.Skip) throw new Permanent('refused', `not sent: ${err.message}`);
    throw err;
  }
  const answer = await post({
    event: {
      id: e.event_id,
      type: e.event_type,
      version: Number(e.id),
      event_version: Number(e.event_version),
      occurred_at: e.created_at,
      source: { member_id: e.user_id, table: e.source_table, record_id: e.source_id },
      data,
    },
  });
  return answer;
}

async function mark(id, fields) {
  const cols = Object.keys(fields);
  await db.query(`UPDATE ${outbox.TABLE} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => fields[c]), id]);
}

async function retryLater(e, message) {
  const attempts = Number(e.attempts) + 1;
  if (attempts >= cfg().maxRetries) {
    await mark(e.id, { status: 'failed', attempts, last_error: short(message) });
    logger.error(`[central-sync] ${e.event_type} ${e.user_id} failed after ${attempts} attempts: ${short(message, 120)}`);
    return;
  }
  const wait = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
  await db.query(`UPDATE ${outbox.TABLE} SET attempts = ?, last_error = ?, next_attempt_at = CURRENT_TIMESTAMP + INTERVAL ? MINUTE WHERE id = ?`, [attempts, short(message), wait, e.id]);
  logger.warn(`[central-sync] ${e.event_type} ${e.user_id} will be retried in ${wait} min: ${short(message, 120)}`);
}

/** The member is unknown centrally: queue the registration before this event (once). */
async function queueRegistration(e) {
  // the registration was already refused or is in conflict: this event cannot be applied either
  const stuck = await db.query(
    `SELECT status, last_error FROM ${outbox.TABLE} WHERE user_id = ? AND event_type IN ('MEMBER_REGISTERED', 'MEMBER_APPROVED') AND status IN ('refused', 'conflict', 'failed') ORDER BY id DESC LIMIT 1`,
    [e.user_id]
  );
  if (stuck.length) return stuck[0];
  const open = await db.query(
    `SELECT 1 FROM ${outbox.TABLE} WHERE user_id = ? AND event_type IN ('MEMBER_REGISTERED', 'MEMBER_APPROVED') AND status = 'pending' LIMIT 1`,
    [e.user_id]
  );
  if (!open.length) await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: e.user_id, sourceTable: 'user_info', sourceId: e.user_id });
  return null;
}

async function runOnce() {
  if (!(await outbox.tableExists())) return 0;
  const due = await db.query(
    `SELECT * FROM ${outbox.TABLE} WHERE status = 'pending' AND next_attempt_at <= CURRENT_TIMESTAMP ORDER BY id LIMIT ${BATCH}`
  );
  const blocked = new Set();
  for (const e of due) {
    if (stopping) break;
    if (blocked.has(e.user_id)) continue;
    // an earlier event of this member is still waiting for a retry: keep the order
    const earlier = await db.query(`SELECT 1 FROM ${outbox.TABLE} WHERE user_id = ? AND status = 'pending' AND id < ? LIMIT 1`, [e.user_id, e.id]);
    if (earlier.length && e.event_type !== 'MEMBER_REGISTERED') {
      blocked.add(e.user_id);
      continue;
    }
    try {
      const a = await sendOne(e);
      const result = String(a.result || '');
      if (['applied', 'stale', 'duplicate'].includes(result)) {
        await db.query(
          `UPDATE ${outbox.TABLE} SET status = 'sent', attempts = attempts + 1, last_error = ?, central_member_id = ?, sent_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [result === 'applied' ? null : short(a.message || result), a.central_member_id ? String(a.central_member_id) : null, e.id]
        );
      } else if (result === 'unmapped') {
        const stuck = await queueRegistration(e);
        if (stuck) {
          await mark(e.id, { status: stuck.status === 'failed' ? 'failed' : 'refused', attempts: Number(e.attempts) + 1, last_error: short(`the member is not on the central platform: ${stuck.last_error || stuck.status}`) });
          continue;
        }
        // the registration (exempt from the order rule) goes first; this event follows in the next round
        await db.query(`UPDATE ${outbox.TABLE} SET last_error = ?, next_attempt_at = CURRENT_TIMESTAMP WHERE id = ?`, ['waiting for the member to be registered centrally', e.id]);
      } else if (result === 'conflict' || result === 'refused') {
        await mark(e.id, { status: result, attempts: Number(e.attempts) + 1, last_error: short(a.message || result) });
        logger.warn(`[central-sync] ${e.event_type} ${e.user_id} ${result}: ${short(a.message, 120)}`);
      } else {
        throw new Error(`unexpected answer from the central platform: ${short(a.message || JSON.stringify(a), 120)}`);
      }
    } catch (err) {
      if (err instanceof Permanent) await mark(e.id, { status: err.status, attempts: Number(e.attempts) + 1, last_error: short(err.message) });
      else {
        await retryLater(e, err.message).catch((e2) => logger.error(`[central-sync] outbox update failed: ${e2.message}`));
        blocked.add(e.user_id);
      }
    }
  }
  return due.length;
}

/** Sends what is due now (also used by the tests and the admin "retry"). */
function processQueue() {
  if (running) return running;
  if (stopping || !outbox.active()) return Promise.resolve(0);
  running = runOnce()
    .catch((e) => {
      logger.error(`[central-sync] outbox check failed: ${e.code || e.message}`);
      return 0;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Problems that keep the sender from working (shown to admins and logged at start). */
function configProblems() {
  const c = cfg();
  const out = [];
  if (!c.enabled) return ['Central sync is switched off (CENTRAL_SYNC_ENABLED=false).'];
  if (!SITE_ID.test(c.siteId)) out.push('CENTRAL_SYNC_SITE_ID is missing or invalid (lower-case letters, digits, - and _).');
  if (!/^https?:\/\//i.test(c.apiBaseUrl)) out.push('CENTRAL_API_BASE_URL is missing.');
  if (!c.apiKey) out.push('CENTRAL_API_KEY is missing.');
  return out;
}

function start() {
  if (timer || !cfg().enabled) return;
  const problems = configProblems();
  if (problems.length) {
    logger.error(`[central-sync] not started: ${problems.join(' ')}`);
    return;
  }
  stopping = false;
  logger.info(`[central-sync] worker started for site "${cfg().siteId}" -> ${cfg().apiBaseUrl}`);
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

module.exports = { start, stop, processQueue, configProblems };

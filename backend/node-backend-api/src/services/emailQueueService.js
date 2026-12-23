'use strict';

/**
 * Persistent outbox on `email_notification_logs` (database/migrations/email_notifications_upgrade.sql).
 *
 * Rows hold ids and states only; the message is built from the database when it is sent, so no
 * address, message text or reset token is ever stored here. Several Node processes may share the
 * table (Passenger): duplicates are prevented with a named lock, and a row is claimed atomically.
 */
const crypto = require('crypto');
const config = require('../config/environment');
const db = require('../config/database');

const TABLE = 'email_notification_logs';
const LEASE_MINUTES = 5; // a process that died while sending gives the row back after this
const BACKOFF_MINUTES = [1, 5, 15, 60];

/**
 * Add one e-mail unless a limit is reached. Count and insert happen under a lock, so concurrent
 * requests cannot both pass. Failed and skipped rows do not count.
 * @param {{type:string, recipientId:string, senderId?:string|null, reference?:string|number|null,
 *          limits:{max:number, minutes?:number}[]}} job  no `minutes` = ever
 * @returns {Promise<number|null>} id of the new row, null when a limit applies
 */
async function enqueue({ type, recipientId, senderId = null, reference = null, limits }) {
  const key = [config.db.database, type, recipientId, senderId || ''].join('|').toLowerCase();
  const lock = `pbmail_${crypto.createHash('sha1').update(key).digest('hex')}`;
  const conn = await db.getPool().getConnection();
  try {
    const [[got]] = await conn.query('SELECT GET_LOCK(?, 5) AS ok', [lock]);
    if (Number(got.ok) !== 1) return null;
    try {
      for (const { max, minutes } of limits) {
        const params = [String(recipientId), type, senderId === null ? null : String(senderId)];
        let sql = `SELECT COUNT(*) AS c FROM ${TABLE}
          WHERE recipient_user_id = ? AND notification_type = ? AND sender_user_id <=> ? AND status IN ('pending', 'processing', 'sent')`;
        if (minutes !== undefined) {
          sql += ' AND created_at > NOW() - INTERVAL ? MINUTE';
          params.push(minutes);
        }
        // eslint-disable-next-line no-await-in-loop
        const [[row]] = await conn.query(sql, params);
        if (Number(row.c) >= max) return null;
      }
      const [r] = await conn.query(
        `INSERT INTO ${TABLE} (recipient_user_id, sender_user_id, notification_type, event_reference_id, next_attempt_at) VALUES (?, ?, ?, ?, NOW())`,
        [String(recipientId), senderId === null ? null : String(senderId), type, reference === null ? null : String(reference)]
      );
      return r.insertId;
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [lock]);
    }
  } finally {
    conn.release();
  }
}

/** Ids that are due, essential types first. Over the hourly limit only essential ones. */
async function dueIds(essentialTypes, limit = 20) {
  const marks = essentialTypes.map(() => '?').join(', ');
  let onlyEssential = '';
  const params = [];
  if (config.mail.hourlyLimit > 0) {
    const [row] = await db.query(`SELECT COUNT(*) AS c FROM ${TABLE} WHERE sent_at > NOW() - INTERVAL 1 HOUR`);
    if (Number(row.c) >= config.mail.hourlyLimit) {
      onlyEssential = ` AND notification_type IN (${marks})`;
      params.push(...essentialTypes);
    }
  }
  const rows = await db.query(
    `SELECT id FROM ${TABLE} WHERE status IN ('pending', 'processing') AND next_attempt_at <= NOW()${onlyEssential}
      ORDER BY notification_type IN (${marks}) DESC, id LIMIT ${limit}`,
    [...params, ...essentialTypes]
  );
  return rows.map((r) => r.id);
}

/** Take a row for this process. Returns null when another process was faster. */
async function claim(id) {
  const r = await db.query(
    `UPDATE ${TABLE} SET status = 'processing', attempt_count = attempt_count + 1, next_attempt_at = NOW() + INTERVAL ${LEASE_MINUTES} MINUTE
      WHERE id = ? AND status IN ('pending', 'processing') AND next_attempt_at <= NOW()`,
    [id]
  );
  if (r.affectedRows !== 1) return null;
  const [row] = await db.query(`SELECT *, TIMESTAMPDIFF(MINUTE, created_at, NOW()) AS age_minutes FROM ${TABLE} WHERE id = ?`, [id]);
  return row || null;
}

const markSent = (id) => db.query(`UPDATE ${TABLE} SET status = 'sent', sent_at = NOW(), error_message = NULL WHERE id = ?`, [id]);

/** The message is no longer wanted (blocked, unliked, read, too old, switched off). */
const markSkipped = (id, reason) => db.query(`UPDATE ${TABLE} SET status = 'skipped', error_message = ? WHERE id = ?`, [String(reason).slice(0, 255), id]);

/** Schedule the next try, or give up. @returns {Promise<boolean>} true when it will be retried */
async function markFailed(row, { code, permanent }) {
  const retry = !permanent && row.attempt_count < config.mail.maxAttempts;
  const wait = BACKOFF_MINUTES[Math.min(row.attempt_count, BACKOFF_MINUTES.length) - 1];
  await db.query(
    `UPDATE ${TABLE} SET status = ?, error_message = ?, next_attempt_at = NOW() + INTERVAL ${wait} MINUTE WHERE id = ?`,
    [retry ? 'pending' : 'failed', String(code).slice(0, 255), row.id]
  );
  return retry;
}

module.exports = { enqueue, dueIds, claim, markSent, markSkipped, markFailed };

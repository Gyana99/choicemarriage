'use strict';

/**
 * Transactional outbox of the central sync (table central_sync_outbox, migration
 * 20261223_central_sync_outbox.sql).
 *
 * record(handle, event) is called by the business code after its change succeeded, with the same
 * transaction handle (`tx`) when there is one: the event is stored if and only if the change is
 * committed. It never throws: a missing table or switched-off sync only means nothing is recorded,
 * and the local approval or update is never undone because of the sync.
 *
 * The site id comes from this deployment's configuration (CENTRAL_SYNC_SITE_ID), never from the
 * request: each website backend has its own database, so every member in it belongs to that site.
 */
const crypto = require('crypto');
const config = require('../../config/environment');
const db = require('../../config/database');
const logger = require('../../utils/logger');
const { EVENTS, EVENT_VERSION, SITE_ID } = require('./events');

const TABLE = 'central_sync_outbox';
const cfg = () => config.centralSync;
let tableState = { checkedAt: 0, exists: false };

/** Sync on, with a valid site id (an invalid id is reported once at start-up by the worker). */
function active() {
  const c = cfg();
  return Boolean(c.enabled && SITE_ID.test(c.siteId));
}

async function tableExists(handle = db) {
  if (Date.now() - tableState.checkedAt < 60000) return tableState.exists;
  const r = await handle.query('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1', [TABLE]);
  tableState = { checkedAt: Date.now(), exists: r.length > 0 };
  return tableState.exists;
}

function resetCache() {
  tableState = { checkedAt: 0, exists: false };
}

const actorOf = (req) => (req && req.auth && req.auth.user_id ? String(req.auth.user_id).slice(0, 100) : null);

/**
 * @param {{query: Function}} handle  db or the transaction `tx` of the change
 * @param {{type: string, userId: string, sourceTable?: string, sourceId?: string|number, snapshot?: object, req?: object}} e
 * @returns {Promise<string|null>} event id, or null when nothing was recorded
 */
async function record(handle, { type, userId, sourceTable = null, sourceId = null, snapshot = null, req = null }) {
  try {
    if (!active() || !EVENTS[type] || !userId) return null;
    if (!(await tableExists())) return null;
    const eventId = crypto.randomUUID();
    await handle.query(
      `INSERT INTO ${TABLE} (event_id, event_type, event_version, site_id, user_id, source_table, source_id, snapshot, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventId, type, EVENT_VERSION, cfg().siteId, String(userId), sourceTable, sourceId === null ? null : String(sourceId),
        snapshot ? JSON.stringify(snapshot) : null, actorOf(req),
      ]
    );
    return eventId;
  } catch (e) {
    logger.error(`[central-sync] could not record ${type} for ${userId}: ${e.code || e.message}`);
    return null;
  }
}

/** Latest event of a source record (status shown next to an approval), or null. */
async function statusOf(sourceTable, sourceId) {
  if (!(await tableExists())) return null;
  const rows = await db.query(
    `SELECT id, event_id, event_type, status, attempts, last_error, created_at, sent_at, next_attempt_at
       FROM ${TABLE} WHERE source_table = ? AND source_id = ? ORDER BY id DESC LIMIT 1`,
    [sourceTable, String(sourceId)]
  );
  return rows[0] || null;
}

module.exports = { record, statusOf, tableExists, resetCache, active, TABLE };

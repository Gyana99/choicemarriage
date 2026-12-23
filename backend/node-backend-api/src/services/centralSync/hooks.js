'use strict';

/**
 * Profile edits made through the generic save / update routes (/save, /update ...): when shared
 * columns of user_info / user_religion / user_education_occupations changed, one event per member is recorded.
 *   member editing their own profile (memberWriteGuard allows only their own row) -> PROFILE_UPDATED
 *   admin editing a member                                                       -> ACCOUNT_INFORMATION_UPDATED
 * Verified fields (gender, e-mail, phone, WhatsApp) cannot change here for members and travel only
 * with their approval events.
 */
const db = require('../../config/database');
const qb = require('../../helpers/queryBuilder');
const logger = require('../../utils/logger');
const outbox = require('./outbox');
const { PROFILE_FIELDS, RELIGION_FIELDS, EDUCATION_FIELDS } = require('./events');

const SHARED = {
  user_info: { id: 'user_id', fields: PROFILE_FIELDS },
  user_religion: { id: 'user_ID', fields: RELIGION_FIELDS },
  user_education_occupations: { id: 'user_ID', fields: EDUCATION_FIELDS },
};
const MAX_MEMBERS = 50;

async function afterGenericUpdate(req, table, data, where) {
  try {
    const t = SHARED[table];
    if (!t || !outbox.active() || !data || typeof data !== 'object') return;
    if (!Object.keys(data).some((k) => t.fields.includes(k))) return;
    const params = [];
    const w = qb.buildWhereClause(where, [], params);
    if (!w) return;
    const rows = await db.query(`SELECT DISTINCT ${db.escapeId(t.id)} AS id FROM ${db.escapeId(table)}${w} LIMIT ${MAX_MEMBERS}`, params);
    const admin = req.auth && req.auth.loginFrom === 'ADMIN';
    for (const r of rows) {
      if (!r.id) continue;
      await outbox.record(db, { type: admin ? 'ACCOUNT_INFORMATION_UPDATED' : 'PROFILE_UPDATED', userId: String(r.id), sourceTable: 'user_info', sourceId: String(r.id), req });
    }
  } catch (e) {
    logger.error(`[central-sync] profile update event not recorded: ${e.code || e.message}`);
  }
}

/** A section saved for the first time (/save): same event as an update of that member. */
async function afterGenericSave(req, table, row) {
  const t = SHARED[table];
  if (!t || !row || typeof row !== 'object' || !row[t.id]) return;
  await afterGenericUpdate(req, table, row, { [t.id]: row[t.id] });
}

module.exports = { afterGenericUpdate, afterGenericSave };

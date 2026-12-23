'use strict';

/**
 * Shared by the admin review actions (memberReviewController, approvalsController): the audit row,
 * the "refused" answer that rolls a transaction back, and the review columns of
 * 20261221_approval_review.sql (written only when the table has them).
 */
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { logTableExists } = require('../middleware/adminAudit');
const { columnsExist } = require('./optionalColumns');

/** Thrown inside a transaction to roll it back and answer with `message`. */
class Refused extends Error {}

async function audit(req, action, type, table, target) {
  try {
    if (!(await logTableExists())) return;
    await db.query(
      'INSERT INTO admin_activity_log (admin_user_id, admin_role, action, action_type, table_name, target_user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [String(req.auth.user_id || 'unknown').slice(0, 100), req.auth.role ? String(req.auth.role).slice(0, 50) : null, action, type, table, target]
    );
  } catch (e) {
    logger.warn(`admin activity log not written: ${e.message}`);
  }
}

/** Runs `fn` in a transaction; a Refused error answers { success: false, message } and returns null. */
async function run(res, fn) {
  try {
    return await db.transaction(fn);
  } catch (e) {
    if (e instanceof Refused) {
      send(res, { status: false, success: false, message: e.message });
      return null;
    }
    throw e;
  }
}

const REVIEW_COLS = ['review_status', 'review_note', 'reviewed_by', 'reviewed_at'];

/** Records who reviewed row `id` of `table` and the outcome (approved / NULL = back to waiting). */
async function markReviewed(tx, table, id, status, req) {
  if (!(await columnsExist(table, REVIEW_COLS))) return;
  if (status === null) {
    await tx.query(`UPDATE ${table} SET review_status = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?`, [id]);
  } else {
    await tx.query(`UPDATE ${table} SET review_status = ?, review_note = NULL, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`, [
      status,
      String(req.auth.user_id || 'unknown').slice(0, 100),
      id,
    ]);
  }
}

module.exports = { Refused, audit, run, markReviewed, REVIEW_COLS };

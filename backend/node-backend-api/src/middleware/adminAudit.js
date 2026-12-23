'use strict';

/**
 * Admin activity log (table admin_activity_log, database/migrations/20261219_admin_activity_log.sql).
 *
 * Wraps the endpoints that change data. When the caller is an admin and the request succeeded,
 * one row is written after the response has gone out, so the request is never slowed down or
 * failed by the log. Only the endpoint, the table, the request's "type" and the member profile
 * id it names are kept: never the data itself.
 * If the table does not exist yet, nothing is written (checked once, then every 10 minutes).
 */
const db = require('../config/database');
const logger = require('../utils/logger');
const { isAdmin } = require('./jwtAuth');
const { decryptedBody } = require('../helpers/input');

/** Endpoints that change data and are called from the admin panel. */
const AUDITED = new Set([
  '/save', '/update', '/delete', '/insertData', '/makeActinForMultipulData', '/makeActinForMultipuldeleteData',
  '/userActivation', '/profileValidation', '/updateEditedPlanDetails', '/uplodeimageadmin',
  '/logoUplode', '/homeLogoUplode', '/bannerUplode', '/bannerAdv', '/bannerAdvUpdate', '/bannerAdvDelete',
  '/waterMark', '/barCode', '/socialMediaLink', '/sendCustmMail', '/sendMailForChange', '/expiredMail', '/freeMail',
  '/feedbackAdminEntry', '/eventImageUplode', '/sendData',
]);

const RECHECK_MS = 10 * 60 * 1000;
let tableReady = null;
let checkedAt = 0;

async function logTableExists() {
  if (tableReady !== null && Date.now() - checkedAt < RECHECK_MS) return tableReady;
  try {
    const rows = await db.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'admin_activity_log' LIMIT 1"
    );
    tableReady = rows.length > 0;
  } catch (e) {
    tableReady = false;
  }
  checkedAt = Date.now();
  return tableReady;
}

const short = (v, n = 100) => (v === undefined || v === null || v === '' ? null : String(v).slice(0, n));

/** The table and the member profile id a request is about, from its plain or encrypted body. */
function describe(req) {
  let body = null;
  try {
    body = decryptedBody(req);
  } catch (e) {
    body = null;
  }
  if (!body || typeof body !== 'object') body = req.body && typeof req.body === 'object' ? req.body : {};
  const where = body.whereConditions && typeof body.whereConditions === 'object' ? body.whereConditions : {};
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {};
  const pick = (o) => o.user_id || o.user_ID || o.userId || o.profile_id || o.login_id;
  let target = pick(where) || pick(data) || pick(body);
  if (Array.isArray(target)) target = target.length === 1 ? target[0] : `${target.length} members`;
  if (Array.isArray(where) && where.length) target = where.length === 1 ? (pick(where[0] || {}) || null) : `${where.length} records`;
  return {
    table: short(body.table || body.tableName),
    type: short(body.type, 50),
    target: typeof target === 'object' ? null : short(target),
  };
}

/** True when a JSON answer says the change did not happen. */
function reportsFailure(payload) {
  if (typeof payload !== 'string' || payload[0] !== '{') return false;
  try {
    const o = JSON.parse(payload);
    return o && (o.success === false || o.status === false);
  } catch (e) {
    return false;
  }
}

function adminAudit(path) {
  return function auditMiddleware(req, res, next) {
    if (!isAdmin(req)) return next();
    let failed = false;
    const send = res.send;
    res.send = function patchedSend(payload) {
      failed = reportsFailure(payload);
      return send.call(this, payload);
    };
    res.on('finish', () => {
      if (failed || res.statusCode >= 400) return;
      const info = describe(req);
      logTableExists()
        .then((ok) => {
          if (!ok) return null;
          return db.query(
            'INSERT INTO admin_activity_log (admin_user_id, admin_role, action, action_type, table_name, target_user_id) VALUES (?, ?, ?, ?, ?, ?)',
            [short(req.auth.user_id) || 'unknown', short(req.auth.role, 50), path, info.type, info.table, info.target]
          );
        })
        .catch((e) => logger.warn(`admin activity log not written: ${e.message}`));
    });
    return next();
  };
}

module.exports = { adminAudit, AUDITED, logTableExists, _internal: { describe, reportsFailure } };

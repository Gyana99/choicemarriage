'use strict';

/**
 * Admin → Approve → Delete Request (/approve/deleterequest-page). JWT + admin only (routes/index.js).
 *
 *   POST /admin/deleteRequests          { search?, status?, from?, to?, sort?, dir?, offset?, limit? }
 *                                        → { data: rows, total, summary, features }
 *   POST /admin/deleteRequests/summary  → { summary, features }   (also the side menu badge)
 *   POST /admin/deleteRequests/detail   { requestId } → { request, member, otherRequests, activity }
 *   POST /admin/deleteRequests/approve  { requestId }
 *   POST /admin/deleteRequests/reject   { requestId, reason }
 *
 * Deletion policy (unchanged): approving a request keeps the member's name / e-mail / phone /
 * WhatsApp on the request row (states = 1) and removes the profile rows, exactly like
 * POST /deleteRequest (accountController.deleteProfileRows). Nothing else is deleted.
 *
 * Status of a request:
 *   approved = states = 1
 *   rejected = review_status = 'rejected' (needs database/migrations/20261220_delete_request_review.sql)
 *   pending  = anything else
 * Without the migration everything works except Reject, which answers with a clear message.
 *
 * Approve / reject lock the request row (SELECT ... FOR UPDATE) inside one transaction and refuse a
 * request that is no longer pending, so a double click or a second admin cannot process it twice.
 * Each success writes one admin_activity_log row.
 */
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { logTableExists } = require('../middleware/adminAudit');
const { deleteProfileRows } = require('./accountController');
const centralOutbox = require('../services/centralSync/outbox');

const TABLE = 'user_delete_request';
const STATUSES = ['pending', 'approved', 'rejected'];
const SORTS = { date: 'created_At', name: 'name', id: 'user_id', status: 'request_status' };
const MAX_LIMIT = 100;
const REASON_MIN = 5;
const REASON_MAX = 500;

const ok = (res, message, extra = {}) => send(res, { status: true, success: true, message, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });

class Refused extends Error {}

// ------------------------------------------------------------------ review columns (migration)

const RECHECK_MS = 10 * 60 * 1000;
let reviewReady = null;
let checkedAt = 0;

/** Do the review columns of the 20261220 migration exist? (checked once, then every 10 minutes) */
async function reviewColumns() {
  if (reviewReady !== null && Date.now() - checkedAt < RECHECK_MS) return reviewReady;
  try {
    const rows = await db.query(
      `SELECT COUNT(*) AS n FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ? AND column_name IN ('review_status', 'review_note', 'reviewed_by', 'reviewed_at')`,
      [TABLE]
    );
    reviewReady = Number(rows[0].n) === 4;
  } catch (e) {
    reviewReady = false;
  }
  checkedAt = Date.now();
  return reviewReady;
}

/** SQL for the status of request alias `r`. */
const statusSql = (review) =>
  review
    ? "CASE WHEN CAST(r.states AS UNSIGNED) = 1 THEN 'approved' WHEN r.review_status = 'rejected' THEN 'rejected' ELSE 'pending' END"
    : "CASE WHEN CAST(r.states AS UNSIGNED) = 1 THEN 'approved' ELSE 'pending' END";

/** WHERE condition (alias-free) for "still waiting for the admin", used by the dashboard too. */
async function pendingCondition() {
  return (await reviewColumns()) ? "states = 0 AND (review_status IS NULL OR review_status <> 'rejected')" : 'states = 0';
}

/**
 * One row per request with the member's current details; when the profile is gone (approved) the
 * contact details archived on the request are used instead.
 */
function baseSql(review) {
  return `SELECT r.request_id, r.user_id, r.user_cause AS reason, r.created_At,
                 ${statusSql(review)} AS request_status,
                 ${review ? 'r.review_note, r.reviewed_by, r.reviewed_at' : 'NULL AS review_note, NULL AS reviewed_by, NULL AS reviewed_at'},
                 COALESCE(NULLIF(TRIM(u.user_full_name), ''), NULLIF(TRIM(r.user_name), '')) AS name,
                 COALESCE(NULLIF(TRIM(u.user_email), ''), NULLIF(TRIM(r.user_mailid), '')) AS email,
                 COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(u.country_code), ''), NULLIF(TRIM(u.user_phone_no), ''))), ''),
                          NULLIF(TRIM(r.user_phone_number), '')) AS phone,
                 COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(u.whats_app_c_code), ''), NULLIF(TRIM(u.user_whatsapp_no), ''))), ''),
                          NULLIF(TRIM(r.user_whatsapp_number), '')) AS whatsapp,
                 u.user_profile_image AS photo, u.user_gender AS gender,
                 a.account_status, (u.user_id IS NOT NULL) AS profile_exists
            FROM ${TABLE} r
            LEFT JOIN user_info u ON u.user_id = r.user_id
            LEFT JOIN auth_user a ON a.auth_ID = r.user_id`;
}

function positiveInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v) => (typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

/** Normalises a row for the page (numbers and booleans instead of driver types). */
function shape(r) {
  return {
    request_id: Number(r.request_id),
    user_id: r.user_id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    whatsapp: r.whatsapp,
    photo: r.photo || null,
    gender: r.gender || null,
    reason: r.reason,
    created_at: r.created_At,
    status: r.request_status,
    review_note: r.review_note,
    reviewed_by: r.reviewed_by ? String(r.reviewed_by).replace(/^site:/, '') : r.reviewed_by,
    reviewed_at: r.reviewed_at,
    account_status: r.account_status || null,
    profile_exists: Number(r.profile_exists) === 1,
  };
}

async function summaryOf(review) {
  const rows = await db.query(`SELECT t.request_status AS s, COUNT(*) AS n FROM (SELECT ${statusSql(review)} AS request_status FROM ${TABLE} r) t GROUP BY t.request_status`);
  const out = { total: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of rows) {
    out[row.s] = Number(row.n);
    out.total += Number(row.n);
  }
  return out;
}

const features = (review) => ({ reject: review });

// ------------------------------------------------------------------ list / summary / detail

async function list(req, res) {
  const input = req.input || {};
  const review = await reviewColumns();
  const where = [];
  const params = [];

  const status = String(opt(input, 'status', 'all') || 'all');
  if (STATUSES.includes(status)) {
    where.push('t.request_status = ?');
    params.push(status);
  }
  const search = String(opt(input, 'search', '') || '').trim().slice(0, 100);
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push('(t.user_id LIKE ? OR t.name LIKE ? OR t.email LIKE ? OR t.phone LIKE ? OR t.whatsapp LIKE ?)');
    params.push(like, like, like, like, like);
  }
  const from = day(opt(input, 'from'));
  const to = day(opt(input, 'to'));
  if (from) {
    where.push('t.created_At >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    where.push('t.created_At < DATE_ADD(?, INTERVAL 1 DAY)');
    params.push(`${to} 00:00:00`);
  }

  const sortCol = SORTS[String(opt(input, 'sort', 'date'))] || SORTS.date;
  const dir = String(opt(input, 'dir', 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(positiveInt(opt(input, 'limit')) || 10, MAX_LIMIT);
  const offset = Math.max(0, Number.parseInt(opt(input, 'offset', 0), 10) || 0);

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from_ = `FROM (${baseSql(review)}) t ${whereSql}`;
  const [rows, count, summary] = await Promise.all([
    db.query(`SELECT t.* ${from_} ORDER BY t.${sortCol} ${dir}, t.request_id DESC LIMIT ${limit} OFFSET ${offset}`, params),
    db.query(`SELECT COUNT(*) AS n ${from_}`, params),
    summaryOf(review),
  ]);
  return ok(res, 'OK', { data: rows.map(shape), total: Number(count[0].n), summary, features: features(review) });
}

async function summary(req, res) {
  const review = await reviewColumns();
  return ok(res, 'OK', { summary: await summaryOf(review), features: features(review) });
}

async function detail(req, res) {
  const requestId = positiveInt(opt(req.input, 'requestId'));
  if (!requestId) return fail(res, 'Invalid request.');
  const review = await reviewColumns();
  const rows = await db.query(`SELECT t.* FROM (${baseSql(review)}) t WHERE t.request_id = ?`, [requestId]);
  if (!rows.length) return fail(res, 'This delete request no longer exists. The list has been refreshed.');
  const request = shape(rows[0]);

  const [member, account, others, activity] = await Promise.all([
    db.query(
      `SELECT user_id, user_full_name, user_gender, user_marital_status, user_status, user_creation_date_time,
              CAST(user_membership_plan_active AS UNSIGNED) AS plan_active
         FROM user_info WHERE user_id = ? LIMIT 1`,
      [request.user_id]
    ),
    db.query('SELECT account_status, created_date FROM auth_user WHERE auth_ID = ? LIMIT 1', [request.user_id]),
    db.query(
      `SELECT t.request_id, t.created_At, t.request_status, t.reason, t.review_note, t.reviewed_by, t.reviewed_at
         FROM (${baseSql(review)}) t WHERE t.user_id = ? AND t.request_id <> ? ORDER BY t.created_At DESC LIMIT 20`,
      [request.user_id, requestId]
    ),
    (async () => {
      if (!(await logTableExists())) return [];
      return db.query(
        `SELECT admin_user_id, action, action_type, created_at FROM admin_activity_log
          WHERE target_user_id = ? AND table_name = ? ORDER BY created_at DESC LIMIT 20`,
        [request.user_id, TABLE]
      );
    })(),
  ]);

  const m = member[0];
  const a = account[0];
  return ok(res, 'OK', {
    request,
    member: m
      ? {
          user_id: m.user_id,
          gender: m.user_gender,
          marital_status: m.user_marital_status,
          profile_status: m.user_status,
          registered_at: m.user_creation_date_time,
          plan_active: Number(m.plan_active) === 1,
          account_status: a ? a.account_status : null,
          login_created_at: a ? a.created_date : null,
        }
      : null,
    otherRequests: others.map((o) => ({
      request_id: Number(o.request_id),
      created_at: o.created_At,
      status: o.request_status,
      reason: o.reason,
      review_note: o.review_note,
      reviewed_by: o.reviewed_by ? String(o.reviewed_by).replace(/^site:/, '') : o.reviewed_by,
      reviewed_at: o.reviewed_at,
    })),
    activity,
    features: features(review),
  });
}

// ------------------------------------------------------------------ approve / reject

async function audit(req, action, type, target) {
  try {
    if (!(await logTableExists())) return;
    await db.query(
      'INSERT INTO admin_activity_log (admin_user_id, admin_role, action, action_type, table_name, target_user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [String(req.auth.user_id || 'unknown').slice(0, 100), req.auth.role ? String(req.auth.role).slice(0, 50) : null, action, type, TABLE, target]
    );
  } catch (e) {
    logger.warn(`admin activity log not written: ${e.message}`);
  }
}

async function run(res, fn) {
  try {
    return await db.transaction(fn);
  } catch (e) {
    if (e instanceof Refused) {
      fail(res, e.message);
      return null;
    }
    throw e;
  }
}

/** Locks the request and refuses it when it is not pending any more. */
async function lockPending(tx, requestId, review) {
  const rows = await tx.query(
    `SELECT request_id, user_id, CAST(states AS UNSIGNED) AS states${review ? ', review_status' : ''} FROM ${TABLE} WHERE request_id = ? FOR UPDATE`,
    [requestId]
  );
  if (!rows.length) throw new Refused('This delete request no longer exists. The list has been refreshed.');
  const r = rows[0];
  if (Number(r.states) === 1) throw new Refused('This delete request has already been approved.');
  if (review && r.review_status === 'rejected') throw new Refused('This delete request has already been rejected.');
  if (!r.user_id) throw new Refused('This delete request has no member profile ID.');
  return r;
}

const adminId = (req) => String((req.auth && req.auth.user_id) || 'unknown').slice(0, 100);

async function approve(req, res) {
  const requestId = positiveInt(opt(req.input, 'requestId'));
  if (!requestId) return fail(res, 'Invalid request.');
  const review = await reviewColumns();

  const out = await run(res, async (tx) => {
    const r = await lockPending(tx, requestId, review);
    const id = r.user_id;
    const users = await tx.query(
      'SELECT user_whatsapp_no, country_code, whats_app_c_code, user_full_name, user_email, user_phone_no FROM user_info WHERE user_id = ? FOR UPDATE',
      [id]
    );
    // archive the contact details on every open request of this member (same values as /deleteRequest)
    const s = (v) => (v === null || v === undefined ? '' : String(v));
    const reviewSet = review ? ", review_status = 'approved', reviewed_by = ?, reviewed_at = NOW()" : '';
    const reviewArgs = review ? [adminId(req)] : [];
    const openOnly = review ? "AND (request_id = ? OR (states = 0 AND (review_status IS NULL OR review_status <> 'rejected')))" : 'AND (request_id = ? OR states = 0)';
    if (users.length) {
      const u = users[0];
      await tx.query(
        `UPDATE ${TABLE} SET user_name = ?, user_mailid = ?, user_phone_number = ?, user_whatsapp_number = ?, states = 1${reviewSet}
          WHERE user_id = ? ${openOnly}`,
        [u.user_full_name, u.user_email, `${s(u.country_code)} ${s(u.user_phone_no)}`, `${s(u.whats_app_c_code)} ${s(u.user_whatsapp_no)}`, ...reviewArgs, id, requestId]
      );
      // the profile is removed here: the central platform gets the event (no personal data needed)
      await centralOutbox.record(tx, { type: 'DELETE_REQUEST_ACCEPTED', userId: id, sourceTable: TABLE, sourceId: requestId, snapshot: { request_id: requestId }, req });
      await deleteProfileRows(tx, id);
    } else {
      // profile already removed (e.g. by the member or from Suspended Users): only close the request
      await tx.query(`UPDATE ${TABLE} SET states = 1${reviewSet} WHERE user_id = ? ${openOnly}`, [...reviewArgs, id, requestId]);
    }
    return { userId: id, profileRemoved: users.length > 0 };
  });
  if (!out) return undefined;
  await audit(req, '/admin/deleteRequests/approve', 'Approve Delete Request', out.userId);
  return ok(
    res,
    out.profileRemoved
      ? `Request approved. The profile of ${out.userId} has been removed.`
      : `Request approved. The profile of ${out.userId} had already been removed.`,
    { user_id: out.userId }
  );
}

async function reject(req, res) {
  const requestId = positiveInt(opt(req.input, 'requestId'));
  const reason = String(opt(req.input, 'reason', '') || '').trim();
  if (!requestId) return fail(res, 'Invalid request.');
  if (reason.length < REASON_MIN) return fail(res, `Please enter a rejection reason of at least ${REASON_MIN} characters.`);
  if (reason.length > REASON_MAX) return fail(res, `The rejection reason can be at most ${REASON_MAX} characters.`);
  if (!(await reviewColumns())) {
    return fail(res, 'Rejecting needs the database update database/migrations/20261220_delete_request_review.sql. Please ask the administrator to run it.');
  }

  const out = await run(res, async (tx) => {
    const r = await lockPending(tx, requestId, true);
    await tx.query(`UPDATE ${TABLE} SET review_status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE request_id = ?`, [
      reason,
      adminId(req),
      requestId,
    ]);
    return { userId: r.user_id };
  });
  if (!out) return undefined;
  await audit(req, '/admin/deleteRequests/reject', 'Reject Delete Request', out.userId);
  return ok(res, `Request rejected. The profile of ${out.userId} stays active.`, { user_id: out.userId });
}

/** Total / pending / approved / rejected (admin home page). */
const counts = async () => summaryOf(await reviewColumns());

module.exports = { list, summary, detail, approve, reject, pendingCondition, counts, _internal: { reviewColumns, resetCache: () => { reviewReady = null; } } };

'use strict';

/**
 * Admin → Approve pages (one API for nine queues) and the approval cards of the admin home page.
 * Every route here is JWT + admin (routes/index.js ADMIN_ONLY).
 *
 *   POST /admin/approvals              { kind, status?, search?, from?, to?, sort?, dir?, page?, pageSize? }
 *   POST /admin/approvals/summary      {}                     counts of every queue + recent admin actions
 *   POST /admin/approvals/detail       { kind, id }           one request + the member's history
 *   POST /admin/approvals/reject       { kind, id, reason }   needs 20261221_approval_review.sql
 *   POST /admin/approvals/members      { q }                  member lookup (upload for a member)
 *
 * Kinds and what "pending / approved / rejected" means for each (unchanged meaning of the old
 * columns, see the migration):
 *   user                      user_info.user_status 'Pending' / 'Approved'; 'Rejected' is set only by a child website (integration API)
 *   photo                     user_profile_images.status 'pending' / 'approved' / 'reject'
 *   idProof, horoscope, sal   use_*_upload.status 0 / 1; rejected = status 0 + review_status 'rejected'
 *   gender, email, mobile,    *_update.change_states 0 = open; closed + review_status 'rejected' = rejected;
 *   whatsapp                  any other closed request = approved (older ones may have been replaced
 *                             by a newer request of the member, the old pages closed those too)
 *
 * Approving keeps using the existing actions (/admin/reviewPhoto, /admin/reviewDocument,
 * /admin/reviewChangeRequest, /userActivation); they record review_status when the columns exist.
 * Reject is new: one transaction, the row locked, refused when it is no longer pending, audited.
 */
const db = require('../config/database');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { columnsExist } = require('../helpers/optionalColumns');
const { logTableExists } = require('../middleware/adminAudit');
const { audit, Refused, run } = require('../helpers/adminReview');

const REVIEW_COLS = ['review_status', 'review_note', 'reviewed_by', 'reviewed_at'];
const PAGE_SIZES = [10, 25, 50, 100];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const DOC = (table, folder, name) => ({ group: 'doc', table, folder, name, date: 'x.created_At', dateOptional: true });
const CHANGE = (table, from, to, name, current, code) => ({ group: 'change', table, from, to, name, current, code, date: 'x.created_At' });

const KINDS = {
  user: { group: 'user', table: 'user_info', name: 'Member profile', date: 'u.user_creation_date_time' },
  photo: { group: 'photo', table: 'user_profile_images', name: 'Profile photo', date: 'x.created_At' },
  idProof: DOC('use_id_upload', 'idproof', 'ID proof'),
  horoscope: DOC('use_horoscope_upload', 'horoscope', 'Horoscope'),
  sal: DOC('use_payment_slip_upload', 'paymentslip', 'SAL / payment slip'),
  gender: CHANGE('gender_update', 'old_gender', 'new_gender', 'Gender', 'u.user_gender', null),
  email: CHANGE('email_id_update', 'old_email_id', 'new_email_id', 'Email ID', 'u.user_email', null),
  mobile: CHANGE('mobile_no_update', 'old_mobile_no', 'new_mobile_no', 'Mobile number', 'COALESCE(a.auth_phone_no, u.user_phone_no)', 'u.country_code'),
  whatsapp: CHANGE('whatsapp_no_update', 'old_whatsapp_no', 'new_whatsapp_no', 'WhatsApp number', 'u.user_whatsapp_no', 'u.whats_app_c_code'),
};

const ok = (res, extra = {}) => send(res, { status: true, success: true, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });
const num = (v) => Number(v) || 0;

/** Which optional columns this kind has on this database. */
async function features(kind) {
  if (kind.group === 'user') return { review: false, uploadDate: true };
  const review = await columnsExist(kind.table, REVIEW_COLS);
  const uploadDate = kind.group === 'doc' ? await columnsExist(kind.table, ['created_At']) : true;
  return { review, uploadDate };
}

/** SQL for the status of one row ('pending' | 'approved' | 'rejected'). */
function statusSql(kind, f) {
  switch (kind.group) {
    case 'user':
      return "CASE u.user_status WHEN 'Approved' THEN 'approved' WHEN 'Rejected' THEN 'rejected' ELSE 'pending' END";
    case 'photo':
      return "CASE x.status WHEN 'approved' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pending' END";
    case 'doc':
      return f.review
        ? "CASE WHEN CAST(x.status AS UNSIGNED) = 1 THEN 'approved' WHEN x.review_status = 'rejected' THEN 'rejected' ELSE 'pending' END"
        : "CASE WHEN CAST(x.status AS UNSIGNED) = 1 THEN 'approved' ELSE 'pending' END";
    default:
      return f.review
        ? "CASE WHEN CAST(x.change_states AS UNSIGNED) = 0 THEN 'pending' WHEN x.review_status = 'rejected' THEN 'rejected' ELSE 'approved' END"
        : "CASE WHEN CAST(x.change_states AS UNSIGNED) = 0 THEN 'pending' ELSE 'approved' END";
  }
}

/** FROM / JOIN of a kind; `u` = user_info of the member, `a` = auth_user. */
function fromSql(kind) {
  if (kind.group === 'user') return 'FROM user_info u LEFT JOIN auth_user a ON a.auth_ID = u.user_id';
  const col = kind.group === 'change' ? 'x.user_id' : 'x.user_ID';
  const doc = kind.group === 'doc' ? ' AND x.`delete` = 1' : '';
  return `FROM ${kind.table} x LEFT JOIN user_info u ON u.user_id = ${col} LEFT JOIN auth_user a ON a.auth_ID = ${col} WHERE 1=1${doc}`;
}

function columnsSql(kind, f) {
  const member = [
    'u.user_full_name AS name', 'u.user_gender AS gender', 'u.user_profile_image AS photo',
    'COALESCE(a.auth_phone_no, u.user_phone_no) AS phone', 'u.country_code AS phone_code', 'u.user_email AS email',
    'u.user_dob AS dob', 'u.user_age AS age', 'u.user_status AS member_status', '(u.user_id IS NOT NULL) AS profile_exists',
  ];
  const review = f.review
    ? ['x.review_note', 'x.reviewed_by', 'x.reviewed_at']
    : ['NULL AS review_note', 'NULL AS reviewed_by', 'NULL AS reviewed_at'];
  const status = `${statusSql(kind, f)} AS status`;
  switch (kind.group) {
    case 'user':
      return [
        'u.Id AS id', 'u.user_id AS user_id', ...member, status, 'u.user_creation_date_time AS created_at',
        'CAST(u.user_all_table_complited AS UNSIGNED) AS completed', 'CAST(u.user_has_complete_profile AS UNSIGNED) AS basic_done',
        'u.user_marital_status AS marital_status', 'u.user_profileType AS created_by',
        'CAST(u.user_membership_plan_active AS UNSIGNED) AS plan_active', 'u.user_privacy AS privacy',
        'NULL AS review_note', 'NULL AS reviewed_by', 'NULL AS reviewed_at',
      ].join(', ');
    case 'photo':
      return [
        'x.id', 'x.user_ID AS user_id', ...member, status, 'x.created_At AS created_at', 'x.user_profile_images AS file',
        '(u.user_profile_image = x.user_profile_images) AS is_profile',
        "(SELECT COUNT(*) FROM user_profile_images p WHERE p.user_ID = x.user_ID AND p.status = 'pending') AS member_pending",
        ...review,
      ].join(', ');
    case 'doc':
      return [
        'x.id', 'x.user_ID AS user_id', ...member, status, f.uploadDate ? 'x.created_At AS created_at' : 'NULL AS created_at',
        'x.ID_image AS file', ...review,
      ].join(', ');
    default:
      return [
        'x.id', 'x.user_id', ...member, status, 'x.created_At AS created_at',
        `x.${kind.from} AS old_value`, `x.${kind.to} AS new_value`, kind.code ? 'x.c_code AS new_code' : 'NULL AS new_code',
        `${kind.current} AS current_value`, kind.code ? `${kind.code} AS current_code` : 'NULL AS current_code',
        ...review,
      ].join(', ');
  }
}

/** WHERE for the filters (status, search, date range). Values go in `params`. */
function filterSql(kind, f, input, params) {
  let sql = kind.group === 'user' ? ' WHERE 1=1' : '';
  const status = String(opt(input, 'status', 'pending'));
  if (['pending', 'approved', 'rejected'].includes(status)) {
    sql += ` AND (${statusSql(kind, f)}) = ?`;
    params.push(status);
  }
  const search = String(opt(input, 'search', '') || '').trim().slice(0, 100);
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const idCol = kind.group === 'user' ? 'u.user_id' : kind.group === 'change' ? 'x.user_id' : 'x.user_ID';
    sql += ` AND (${idCol} LIKE ? OR u.user_full_name LIKE ? OR u.user_email LIKE ? OR COALESCE(a.auth_phone_no, u.user_phone_no) LIKE ?`;
    params.push(like, like, like, like);
    if (kind.group === 'change') {
      sql += ` OR x.${kind.to} LIKE ?`;
      params.push(like);
    }
    sql += ')';
  }
  const dateOk = !(kind.dateOptional && !f.uploadDate);
  for (const [key, op] of [['from', '>='], ['to', '<']]) {
    const v = String(opt(input, key, '') || '');
    if (dateOk && DATE.test(v)) {
      sql += op === '>=' ? ` AND ${kind.date} >= ?` : ` AND ${kind.date} < DATE_ADD(?, INTERVAL 1 DAY)`;
      params.push(v);
    }
  }
  return sql;
}

function orderSql(kind, f, input) {
  const dir = String(opt(input, 'dir', 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const idCol = kind.group === 'user' ? 'u.user_id' : kind.group === 'change' ? 'x.user_id' : 'x.user_ID';
  const key = kind.group === 'user' ? 'u.Id' : 'x.id';
  // documents uploaded before 20261221_approval_review.sql have no date: newest id first instead
  const dated = !(kind.dateOptional && !f.uploadDate);
  const sorts = {
    date: dated ? `${kind.date} ${dir}, ${key} ${dir}` : `${key} ${dir}`,
    name: `u.user_full_name ${dir}, ${key} DESC`,
    id: `${idCol} ${dir}, ${key} DESC`,
    status: `status ${dir}, ${key} DESC`,
  };
  return ` ORDER BY ${sorts[String(opt(input, 'sort', 'date'))] || sorts.date}`;
}

/** Total / pending / approved / rejected of one kind (all rows, no filter). */
async function countsOf(kind) {
  const f = await features(kind);
  const s = statusSql(kind, f);
  const rows = await db.query(
    `SELECT COUNT(*) AS total, SUM((${s}) = 'pending') AS pending, SUM((${s}) = 'approved') AS approved, SUM((${s}) = 'rejected') AS rejected
       ${fromSql(kind)}`
  );
  const r = rows[0] || {};
  return { total: num(r.total), pending: num(r.pending), approved: num(r.approved), rejected: num(r.rejected) };
}

function kindOf(input) {
  const key = String(opt(input, 'kind', ''));
  return Object.prototype.hasOwnProperty.call(KINDS, key) ? [key, KINDS[key]] : [null, null];
}

/** "site:patarabibaha" -> "patarabibaha": decided by the team of that website. */
const reviewerName = (v) => (v ? String(v).replace(/^site:/, '') : null);

function shape(kind, r) {
  const out = { ...r, profile_exists: Boolean(Number(r.profile_exists)), reviewed_by: reviewerName(r.reviewed_by) };
  if (kind.group === 'photo') out.is_profile = Boolean(Number(r.is_profile));
  if (kind.group === 'user') out.completed = Number(r.completed) === 1;
  return out;
}

async function list(req, res) {
  const [key, kind] = kindOf(req.input);
  if (!kind) return fail(res, 'Unknown approval list.');
  const f = await features(kind);
  const pageSize = PAGE_SIZES.includes(Number(opt(req.input, 'pageSize'))) ? Number(opt(req.input, 'pageSize')) : 10;
  const page = Math.max(1, Math.floor(Number(opt(req.input, 'page', 1)) || 1));
  const params = [];
  const where = filterSql(kind, f, req.input, params);
  const [rows, total, summary] = await Promise.all([
    db.query(`SELECT ${columnsSql(kind, f)} ${fromSql(kind)}${where}${orderSql(kind, f, req.input)} LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]),
    db.query(`SELECT COUNT(*) AS n ${fromSql(kind)}${where}`, params),
    countsOf(kind),
  ]);
  return ok(res, {
    kind: key,
    rows: rows.map((r) => shape(kind, r)),
    total: num(total[0] && total[0].n),
    page,
    pageSize,
    summary,
    features: { reject: kind.group !== 'user' && (kind.group === 'photo' || f.review), reason: f.review, uploadDate: f.uploadDate },
    folder: kind.folder || null,
  });
}

async function summary(req, res) {
  const keys = Object.keys(KINDS);
  const counts = await Promise.all(keys.map((k) => countsOf(KINDS[k])));
  const kinds = {};
  keys.forEach((k, i) => (kinds[k] = counts[i]));
  // the two queues with their own pages and APIs
  const [deleteRequest, story] = await Promise.all([
    require('./deleteRequestController').counts().catch(() => null),
    require('./storyAdminController').counts().catch(() => null),
  ]);
  if (deleteRequest) kinds.deleteRequest = deleteRequest;
  if (story) kinds.story = { total: story.total, pending: story.pending, approved: story.approved, rejected: story.rejected };
  let recent = [];
  if (await logTableExists()) {
    recent = await db.query(
      `SELECT l.action, l.action_type, l.table_name, l.target_user_id, l.admin_user_id, l.created_at, u.user_full_name AS member_name
         FROM admin_activity_log l LEFT JOIN user_info u ON u.user_id = l.target_user_id
        WHERE l.action LIKE '/admin/review%' OR l.action LIKE '/admin/approvals%' OR l.action LIKE '/admin/deleteRequests%'
           OR l.action LIKE '/admin/successStories%' OR l.action LIKE '/userActivation%'
        ORDER BY l.id DESC LIMIT 10`
    );
  }
  return ok(res, { kinds, recent });
}

async function detail(req, res) {
  const [, kind] = kindOf(req.input);
  const id = Number(opt(req.input, 'id'));
  if (!kind || !Number.isInteger(id) || id <= 0) return fail(res, 'Invalid request.');
  const f = await features(kind);
  const keyCol = kind.group === 'user' ? 'u.Id' : 'x.id';
  const joiner = kind.group === 'user' ? ' WHERE ' : ' AND ';
  const rows = await db.query(`SELECT ${columnsSql(kind, f)} ${fromSql(kind)}${joiner}${keyCol} = ? LIMIT 1`, [id]);
  if (!rows.length) return fail(res, 'This request no longer exists. The list has been refreshed.', { gone: true });
  const row = shape(kind, rows[0]);
  // earlier requests of the same member in this queue, and admin actions on the member
  let others = [];
  if (kind.group !== 'user') {
    const col = kind.group === 'change' ? 'x.user_id' : 'x.user_ID';
    others = await db.query(
      `SELECT ${columnsSql(kind, f)} ${fromSql(kind)} AND ${col} = ? AND x.id <> ? ORDER BY x.id DESC LIMIT 10`,
      [row.user_id, id]
    );
  }
  let activity = [];
  if (await logTableExists()) {
    activity = await db.query(
      'SELECT action, action_type, admin_user_id, created_at FROM admin_activity_log WHERE target_user_id = ? ORDER BY id DESC LIMIT 10',
      [row.user_id]
    );
  }
  return ok(res, { row, others: others.map((r) => shape(kind, r)), activity });
}

async function reject(req, res) {
  const [key, kind] = kindOf(req.input);
  const id = Number(opt(req.input, 'id'));
  if (!kind || !Number.isInteger(id) || id <= 0) return fail(res, 'Invalid request.');
  if (kind.group === 'user') return fail(res, 'Member profiles cannot be rejected here: there is no rejected state for a member.');
  const f = await features(kind);
  const reason = String(opt(req.input, 'reason', '') || '').replace(/\s+/g, ' ').trim();
  if (!f.review && kind.group !== 'photo') {
    return fail(res, 'Rejecting needs the database update 20261221_approval_review.sql first.');
  }
  if (f.review && (reason.length < 5 || reason.length > 500)) {
    return fail(res, 'Please give a reason of 5 to 500 characters. The member may see it.');
  }
  const by = String(req.auth.user_id || 'unknown').slice(0, 100);
  const userCol = kind.group === 'change' ? 'user_id' : 'user_ID';

  const out = await run(res, async (tx) => {
    const rows = await tx.query(`SELECT x.id, x.${userCol} AS user_id, ${statusSql(kind, f)} AS status${kind.group === 'doc' ? ', x.ID_image AS file' : ''} FROM ${kind.table} x WHERE x.id = ? FOR UPDATE`, [id]);
    if (!rows.length) throw new Refused('This request no longer exists. The list has been refreshed.');
    const r = rows[0];
    if (kind.group === 'doc' && !r.file) throw new Refused('There is no file to review for this record.');
    if (r.status === 'rejected') throw new Refused('This request is already rejected.');
    if (r.status === 'approved') {
      throw new Refused(kind.group === 'change' ? 'This request has already been approved (the new value is in use).' : `This ${kind.name.toLowerCase()} is already approved.`);
    }
    const review = f.review ? ", review_status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = NOW()" : '';
    const reviewParams = f.review ? [reason, by] : [];
    if (kind.group === 'photo') {
      await tx.query(`UPDATE ${kind.table} SET status = 'reject', user_profile_images_for_approval = 0${review} WHERE id = ?`, [...reviewParams, id]);
    } else if (kind.group === 'doc') {
      await tx.query(`UPDATE ${kind.table} SET status = 0${review} WHERE id = ?`, [...reviewParams, id]);
    } else {
      // closed without applying the value: the member's current value stays as it is
      await tx.query(`UPDATE ${kind.table} SET change_states = 1${review} WHERE id = ?`, [...reviewParams, id]);
    }
    return { userId: r.user_id };
  });
  if (!out) return undefined;
  await audit(req, '/admin/approvals/reject', `Reject ${kind.name}`, kind.table, out.userId);
  return ok(res, { message: `${kind.name} rejected.`, user_id: out.userId, kind: key });
}

/**
 * Members for "upload for a member".
 *   { all: true }  every member of user_info (ID, name, gender, status) for the dropdown
 *   { q }          by profile ID, name or phone; at most 10
 */
async function members(req, res) {
  if (opt(req.input, 'all') === true || opt(req.input, 'all') === 'true') {
    const rows = await db.query(
      `SELECT user_id, user_full_name AS name, user_gender AS gender, user_status AS member_status
         FROM user_info WHERE user_id IS NOT NULL AND user_id <> '' ORDER BY user_id LIMIT 50000`
    );
    return ok(res, { rows });
  }
  const q = String(opt(req.input, 'q', '') || '').trim().slice(0, 60);
  if (q.length < 2) return ok(res, { rows: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db.query(
    `SELECT u.user_id, u.user_full_name AS name, u.user_gender AS gender, u.user_profile_image AS photo, u.user_status AS member_status
       FROM user_info u LEFT JOIN auth_user a ON a.auth_ID = u.user_id
      WHERE u.user_id LIKE ? OR u.user_full_name LIKE ? OR a.auth_phone_no LIKE ?
      ORDER BY (u.user_id = ?) DESC, u.user_full_name LIMIT 10`,
    [like, like, like, q]
  );
  return ok(res, { rows });
}

module.exports = { list, summary, detail, reject, members, KINDS, _internal: { statusSql, countsOf } };

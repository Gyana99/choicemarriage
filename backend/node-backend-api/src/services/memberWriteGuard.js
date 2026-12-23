'use strict';

/**
 * Row-level rules for member tokens on the generic /save, /update and /delete endpoints
 * (admin tokens are not checked here). Without them a member could edit another member's
 * profile, delete their photos, file a deletion request in their name, or change verified
 * details (gender, e-mail, numbers, approval status) without the admin review.
 *
 *   user_info            update own row only; verified columns may not change (they go through
 *                        a change request: POST /member/changeRequest)
 *   user_profile_images  delete own photos only (uploads and reviews have their own endpoints)
 *   user_delete_request  insert for oneself only (user_id, user_cause), one open request at a time
 *   auth_user            no generic writes (password: /checkpass; login e-mail/phone: change request)
 *   user_education_occupations  insert / update own row only, with the education & occupation rules
 *
 * The review tables themselves (documents, change requests) are read-only for members in
 * accessPolicy.MEMBER_READ_ONLY_TABLES.
 */
const db = require('../config/database');
const qb = require('../helpers/queryBuilder');
const { isAdmin } = require('../middleware/jwtAuth');
const { profileIdOf } = require('../helpers/memberIdentity');
const { columnsExist } = require('../helpers/optionalColumns');
const { checkEducation } = require('./educationRules');

/** Changed only by an admin approval (or the admin panel). */
const USER_INFO_LOCKED = [
  'user_id', 'user_status', 'user_gender', 'user_email', 'user_phone_no', 'country_code',
  'user_whatsapp_no', 'whats_app_c_code', 'user_membership_plan_type',
];

/** Default picture the admin panel uses when a member has no approved photo. */
const NO_PHOTO = 'no_profile_picture_found.jpg';

const RULES = {
  user_info: { owner: 'user_id', ops: ['update'] },
  user_profile_images: { owner: 'user_ID', ops: ['delete'] },
  user_delete_request: { owner: 'user_id', ops: ['insert'], insertColumns: ['user_id', 'user_cause'] },
  auth_user: { ops: [] },
  // own row only; the field rules of services/educationRules.js (no-job occupations, optional additional degree)
  user_education_occupations: { owner: 'user_ID', ops: ['insert', 'update'], check: checkEducation },
};

const deny = (message) => ({ ok: false, message });
const same = (a, b) => String(a === null || a === undefined ? '' : a).trim() === String(b === null || b === undefined ? '' : b).trim();

/**
 * @returns {Promise<{ok: true} | {ok: false, message: string}>}
 */
async function checkMemberWrite(req, table, op, data, where) {
  const rule = RULES[String(table).toLowerCase()];
  if (isAdmin(req)) {
    // admins are not restricted, but get the same clean-up (blank income -> NULL, NA defaults)
    if (rule && rule.check && op !== 'delete') for (const row of Array.isArray(data) ? data : [data]) rule.check(row);
    return { ok: true };
  }
  if (!rule) return { ok: true };
  if (!rule.ops.includes(op)) return deny('This change is not allowed from the member site.');
  const me = await profileIdOf(req);
  if (!me) return deny('Unauthorized Access');
  if (rule.check && op !== 'delete') {
    for (const row of Array.isArray(data) ? data : [data]) {
      const r = rule.check(row);
      if (!r.ok) return deny(r.message);
    }
  }

  if (op === 'insert') {
    const rows = Array.isArray(data) ? data : [data];
    if (rows.length !== 1 || !rows[0] || typeof rows[0] !== 'object') return deny('Invalid request data');
    const row = rows[0];
    if (!same(row[rule.owner], me)) return deny('Unauthorized Access');
    if (rule.insertColumns && Object.keys(row).some((c) => !rule.insertColumns.includes(c))) return deny('Invalid request data');
    if (String(table).toLowerCase() === 'user_delete_request') {
      if (!String(row.user_cause || '').trim()) return deny('Please tell us why you want to delete your profile.');
      if (String(row.user_cause).length > 1000) return deny('The reason is too long (at most 1000 characters).');
      const review = await columnsExist('user_delete_request', ['review_status']);
      const open = await db.query(
        `SELECT 1 FROM user_delete_request WHERE user_id = ? AND CAST(states AS UNSIGNED) = 0${review ? " AND (review_status IS NULL OR review_status <> 'rejected')" : ''} LIMIT 1`,
        [me]
      );
      if (open.length) return deny('Your delete request is already waiting for review.');
    }
    return { ok: true };
  }

  // update / delete: every row the condition reaches must be the member's own
  const params = [];
  const w = qb.buildWhereClause(where, [], params);
  if (!w) return deny('Unauthorized Access');
  const lockedCols = op === 'update' && table.toLowerCase() === 'user_info' && data && typeof data === 'object'
    ? USER_INFO_LOCKED.filter((c) => Object.prototype.hasOwnProperty.call(data, c))
    : [];
  const cols = [rule.owner, ...lockedCols.filter((c) => c !== rule.owner)].map((c) => db.escapeId(c)).join(', ');
  const rows = await db.query(`SELECT ${cols} FROM ${db.escapeId(table)}${w} LIMIT 51`, params);
  if (rows.some((r) => !same(r[rule.owner], me))) return deny('Unauthorized Access');
  for (const c of lockedCols) {
    if (rows.some((r) => !same(r[c], data[c]))) {
      return deny('Gender, e-mail, mobile and WhatsApp number are changed through a change request, which our team reviews.');
    }
  }
  // the profile photo is shown in searches: only an approved photo of the member (or the default)
  if (op === 'update' && table.toLowerCase() === 'user_info' && data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, 'user_profile_image')) {
    const file = String(data.user_profile_image === null || data.user_profile_image === undefined ? '' : data.user_profile_image).trim();
    if (file && file !== NO_PHOTO) {
      const approved = await db.query(
        "SELECT 1 FROM user_profile_images WHERE user_ID = ? AND status = 'approved' AND (user_profile_images = ? OR user_profile_images LIKE ?) LIMIT 1",
        [me, file, `%/${file.replace(/[\\%_]/g, (c) => `\\${c}`)}`]
      );
      if (!approved.length) return deny('Only an approved photo can be used as your profile photo.');
    }
  }
  return { ok: true };
}

module.exports = { checkMemberWrite, USER_INFO_LOCKED };

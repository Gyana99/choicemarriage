'use strict';

/** Port of forgetPasswordController and registerController. */
const crypto = require('crypto');
const db = require('../config/database');
const qb = require('../helpers/queryBuilder');
const config = require('../config/environment');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send, sendEmpty } = require('../utils/response');
const { need } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');
const { sanitizeAll } = require('./appController');

const emptyInput = (input) => !input || Object.keys(input).length === 0;

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Admin "first password" gate (value from ADMIN_GATE_FIRST_PASS, was config/constant.php). */
async function firstPass(req, res) {
  if (emptyInput(req.input)) return send(res, { status: false, success: false });
  const ok = Boolean(config.adminGate.first) && safeEqual(need(req.input, 'first'), config.adminGate.first);
  return send(res, { status: ok, success: ok });
}

async function secondPass(req, res) {
  if (emptyInput(req.input)) return send(res, { status: false, success: false });
  const ok = Boolean(config.adminGate.second) && safeEqual(need(req.input, 'second'), config.adminGate.second);
  return send(res, { status: ok, success: ok });
}

/** Admin sets a user's password. Any logged-in user could do this in Lumen; now admin tokens only. */
async function passwordresetbyadmin(req, res) {
  if (emptyInput(req.input)) return send(res, { status: false, success: false });
  if (!isAdmin(req)) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
  const userId = need(req.input, 'user_id');
  const pass = need(req.input, 'pass');
  const r = await db.query('UPDATE auth_user SET auth_password = ?, password_created_by_admin = ?, change_pass_count = 0 WHERE auth_ID = ?', [
    php.md5(pass), pass, userId,
  ]);
  const ok = r.changedRows > 0;
  return send(res, { status: ok, success: ok });
}

/** User password change (old password required). */
async function checkpass(req, res) {
  if (php.phpEmpty(req.input) || emptyInput(req.input)) {
    return send(res, { status: false, success: false, msg: 'No data provided' });
  }
  const s = sanitizeAll(req.input);
  const id = need(s, 'auth_ID');
  const rows = await db.query('SELECT * FROM auth_user WHERE auth_ID = ? LIMIT 1', [id]);
  if (!rows.length) return send(res, { status: false, success: false, msg: 'User not found' });
  const user = rows[0];
  const oldHash = php.md5(need(s, 'oldPassword'));
  if (user.auth_password !== oldHash) {
    await db.query('UPDATE auth_user SET change_pass_count = change_pass_count + 1 WHERE auth_ID = ?', [id]);
    return send(res, { status: false, success: false, msg: 'Wrong password' });
  }
  const newHash = php.md5(need(s, 'newPassword'));
  if (newHash === user.auth_password) {
    return send(res, { status: false, success: false, msg: 'Old password and New password Same' });
  }
  await db.query('UPDATE auth_user SET auth_password = ?, change_pass_count = 0 WHERE auth_ID = ?', [newHash, id]);
  return send(res, { status: true, success: true, msg: 'Password changed successfully' });
}

// ------------------------------------------------------------------ registerController

const DELETE_TABLES = [
  'user_info', 'auth_user', 'user_diet_hobbies', 'user_education_occupations', 'user_family', 'user_horoscope', 'user_like',
  'user_locations', 'user_partnerpreference', 'user_physical_details', 'user_plan_details', 'user_profile_images', 'user_religion',
];

/** Removes the member's profile, login, photos records, preferences and likes (inside `tx`). */
async function deleteProfileRows(tx, id) {
  for (const table of DELETE_TABLES) {
    let col = null;
    if (await qb.hasColumn(table, 'user_id')) col = 'user_id';
    else if (await qb.hasColumn(table, 'auth_ID')) col = 'auth_ID';
    if (col) await tx.query(`DELETE FROM ${db.escapeId(table)} WHERE ${db.escapeId(col)} = ?`, [id]);
  }
}

/** Token login id (profile id, e-mail or phone) refers to this profile? */
async function ownsProfile(req, profileId) {
  if (isAdmin(req)) return true;
  const login = req.auth ? req.auth.user_id : undefined;
  if (login === undefined || login === null || login === '') return false;
  const rows = await db.query(
    'SELECT 1 FROM auth_user WHERE auth_ID = ? AND (auth_ID = ? OR auth_email = ? OR auth_phone_no = ?) LIMIT 1',
    [profileId, login, login, login]
  );
  return rows.length > 0;
}

/** Account deletion: archive contact details, then delete the profile rows (own account or admin). */
async function deleteRequest(req, res) {
  const raw = need(req.input, 'id');
  const id = php.looseEquals(raw, '') || php.looseEquals(raw, null) ? '' : raw;
  if (php.looseEquals(id, '')) return send(res, { status: false, success: false, message: 'Id missing' });
  if (!(await ownsProfile(req, id))) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);

  let result;
  try {
    result = await db.transaction(async (tx) => {
      const users = await tx.query(
        'SELECT user_whatsapp_no, country_code, whats_app_c_code, user_full_name, user_email, user_phone_no FROM user_info WHERE user_id = ?',
        [id]
      );
      let out;
      const s = (v) => (v === null || v === undefined ? '' : String(v));
      for (const u of users) {
        const row = {
          user_name: u.user_full_name,
          user_mailid: u.user_email,
          user_phone_number: `${s(u.country_code)} ${s(u.user_phone_no)}`,
          user_whatsapp_number: `${s(u.whats_app_c_code)} ${s(u.user_whatsapp_no)}`,
          states: 1,
        };
        const exists = await tx.query('SELECT 1 FROM user_delete_request WHERE user_id = ? LIMIT 1', [id]);
        if (exists.length) {
          await tx.query(
            'UPDATE user_delete_request SET user_name = ?, user_mailid = ?, user_phone_number = ?, user_whatsapp_number = ?, states = ? WHERE user_id = ? LIMIT 1',
            [row.user_name, row.user_mailid, row.user_phone_number, row.user_whatsapp_number, row.states, id]
          );
        } else {
          await tx.query(
            'INSERT INTO user_delete_request (user_id, user_name, user_mailid, user_phone_number, user_whatsapp_number, states) VALUES (?, ?, ?, ?, ?, ?)',
            [id, row.user_name, row.user_mailid, row.user_phone_number, row.user_whatsapp_number, row.states]
          );
        }
        await deleteProfileRows(tx, id);
        out = { status: true, success: true, message: 'Deleted' };
      }
      return out;
    });
  } catch (e) {
    result = { status: false, success: false, message: {} };
  }
  if (!result) throw new HttpError(500, 'Undefined variable $user_arr', { expose: false });
  return send(res, result);
}

/** Admin bulk rename of a value in one column (e.g. a caste name). Empty response, as before. */
async function coloumUpdated(req, res) {
  if (!isAdmin(req)) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
  const val = (k) => {
    const v = need(req.input, k);
    return php.looseEquals(v, '') || php.looseEquals(v, null) ? '' : v;
  };
  const oldData = val('oldcast');
  const newData = val('newdata');
  const table = val('tablename');
  const column = val('coulemnname');
  await qb.assertTable(table);
  if (!(await qb.hasColumn(table, column))) throw new HttpError(500, 'Unknown column', { expose: false });
  const col = qb.quoteColumn(column);
  await db.query(`UPDATE ${db.escapeId(table)} SET ${col} = ? WHERE ${col} = ?`, [newData, oldData]);
  return sendEmpty(res);
}

module.exports = { firstPass, secondPass, passwordresetbyadmin, checkpass, deleteRequest, coloumUpdated, ownsProfile, deleteProfileRows };

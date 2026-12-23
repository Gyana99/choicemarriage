'use strict';

/** Port of App\Http\Controllers\memberController (membership plans and plan upgrades). */
const db = require('../config/database');
const qb = require('../helpers/queryBuilder');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send } = require('../utils/response');
const { rawObj } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

const PLAN_COUNTER_SQL =
  'photoviwe = ?, sendmessage = ?, horscope = ?, contact_view = ?, contact_view_other = ?, chating = ?, profile_viwe = ?';

function planCounters(plan) {
  return [
    plan.membership_plan_no_of_photo,
    plan.membership_plan_of_send_message,
    plan.membership_plan_no_of_horscope,
    plan.membership_plan_no_of_contact,
    plan.membership_plan_show_contact_number_other,
    plan.membership_plan_chating,
    plan.membership_plan_visibility,
  ];
}

/** PHP 8 "+" on DB values: numeric strings add, non-numeric strings throw TypeError (HTTP 500). */
function phpAdd(a, b) {
  const num = (v) => {
    if (v === null || v === undefined || v === '') return 0;
    if (typeof v === 'number') return v;
    if (php.isNumericString(String(v))) return Number(v);
    throw new HttpError(500, 'Unsupported operand types: string + int', { expose: false });
  };
  return num(a) + num(b);
}

/** Seconds in which a second activation of the same package for the same member is refused. */
const DUPLICATE_WINDOW_SECONDS = 120;

/**
 * Unused balance + new package (upgrade while the plan is still running, as before).
 * -1 means unlimited: an unlimited new package stays unlimited; an unlimited old balance does not
 * carry over into a limited package (the new package's number applies).
 */
function carry(left, added) {
  const isUnlimited = (v) => v !== null && v !== undefined && v !== '' && Number(v) === -1;
  if (isUnlimited(added)) return -1;
  if (isUnlimited(left)) return phpAdd(0, added);
  return phpAdd(Math.max(0, Number(left) || 0) === Number(left) ? left : 0, added);
}

/** date('Y-m-d h:i:s', strtotime(date('Y-m-d h:i:s') . " +{$days}days")) */
function validUntil(days) {
  if (!(typeof days === 'number' || php.isNumericString(String(days)))) return '1970-01-01 12:00:00';
  const base = php.parseDateTime(php.phpDate('Y-m-d h:i:s'));
  return php.phpDate('Y-m-d h:i:s', php.addDays(base, Number(days)));
}

// ------------------------------------------------------------------ /memberpaln (admin)

async function memberpaln(req, res) {
  if (!isAdmin(req)) return send(res, { error: 'Token not provided' }, 401);
  const data = rawObj(req);
  if (data === null || php.looseEqualsNull(data) || typeof data !== 'object') {
    return send(res, { status: false, success: false, message: 'Where is your data!' });
  }
  let result;
  try {
    const value = data.value && typeof data.value === 'object' && !Array.isArray(data.value) ? { ...data.value } : null;
    if (!value || !Object.prototype.hasOwnProperty.call(value, 'Id')) throw new Error('Undefined array key "Id"');
    // A blank Id is a new plan, as in PHP where '' < 0 is true.
    if (String(value.Id ?? '').trim() === '' || Number(value.Id) < 0) {
      value.membership_plan_id = `${Math.floor(Date.now() / 1000)}${php.rand(100, 999)}`;
      delete value.Id;
      await qb.assertTable('membership_plan');
      const { sql, params } = qb.compileInsert('membership_plan', value);
      await db.query(sql, params);
      await db.query('UPDATE `type` SET used = 1 WHERE name = ?', [value.membership_plan_type ?? null]);
      result = { status: true, success: true, message: 'Data Inserted Successfully!' };
    } else {
      const id = value.Id;
      delete value.Id;
      delete value.membership_plan_type;
      const params = [];
      const set = qb.compileAssignments(value, params);
      params.push(id);
      await db.query(`UPDATE membership_plan SET ${set} WHERE Id = ?`, params);
      result = { status: true, success: true, message: 'Data Updated Successfully!' };
    }
  } catch (e) {
    result = { status: false, success: false, message: e.sqlMessage ? `SQLSTATE[${e.sqlState}]: ${e.sqlMessage}` : e.message };
  }
  return send(res, result);
}

// ------------------------------------------------------------------ /getAllData

async function getAllData(req, res) {
  const data = rawObj(req);
  const raw = data && typeof data === 'object' ? data.id : undefined;
  const id = raw === undefined || php.looseEqualsNull(raw) ? '' : raw;
  const rows = php.looseEquals(id, '')
    ? await db.query('SELECT * FROM membership_plan WHERE membership_plan_default = 0 AND membership_plan_status = 1 ORDER BY membership_plan_amount')
    : await db.query('SELECT * FROM membership_plan WHERE Id = ?', [id]);
  if (rows.length > 0) return send(res, { status: true, success: true, message: rows });
  return send(res, { status: false, success: false, message: [] });
}

// ------------------------------------------------------------------ /getUserPlan

async function getMembersheepPlan(req, res) {
  const input = req.input;
  if (!input || Object.keys(input).length === 0) {
    return send(res, { status: false, success: false, message: 'Where is your data!' });
  }
  try {
    if (!Object.prototype.hasOwnProperty.call(input, 'userId')) throw new Error('Undefined array key "userId"');
    const userId = input.userId;
    const active = await db.query('SELECT * FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 LIMIT 1', [userId]);
    if (!active.length) throw new Error('Attempt to read property "user_plan_id" on null');
    const a = active[0];
    const planRows = await db.query('SELECT * FROM membership_plan WHERE membership_plan_id = ? LIMIT 1', [a.user_plan_id]);
    const expired = await db.query('SELECT * FROM user_plan_deatils WHERE user_id = ? AND active_status = 0', [userId]);

    // PHP switched to Asia/Kolkata and used the 12-hour clock ("h") for "now".
    const tz = 'Asia/Kolkata';
    const now = php.parseDateTime(php.phpDate('Y-m-d h:i:s', new Date(), tz), tz);
    const end = php.parseDateTime(a.plan_ending_date, tz);
    const days = end && now ? Math.round((end.getTime() - now.getTime()) / 1000 / 86400) : Math.round(-Math.floor(now.getTime() / 1000) / 86400);

    return send(res, {
      status: true,
      success: true,
      message: 'Done',
      profile_id: userId,
      current_active_plan: a,
      currect_active_plan_id: a.user_plan_id,
      plan_history: expired,
      plan_start_date: a.plan_stating_date,
      plan_end_date: a.plan_ending_date,
      plan_type: a.user_plan_type,
      currect_active_plan_information: planRows.length ? planRows[0] : null,
      plan_expire_in_days: days === 0 ? 0 : days,
    });
  } catch (e) {
    return send(res, { status: false, success: false, message: 'Where is your data!', ERROR: {} });
  }
}

// ------------------------------------------------------------------ /updateEditedPlanDetails

function inputValue(input, key) {
  if (!Object.prototype.hasOwnProperty.call(input, key)) throw new Error(`Undefined array key "${key}"`);
  return php.looseEqualsNull(input[key]) && input[key] !== 0 && input[key] !== false ? '' : input[key];
}

/** Carbon 2 diffInDays($end, false): whole days, truncated toward zero, signed. */
function diffInDays(from, to) {
  const d = (to.getTime() - from.getTime()) / 86400000;
  return d < 0 ? Math.ceil(d) : Math.floor(d);
}

/**
 * Activates `planId` for member `id` inside transaction `tx` (assign, renew or upgrade): the rules of
 * /updateEditedPlanDetails, shared with the admin Add to Paid and Upgrade pages
 * (planAssignController.js). Input keys: id, curentplan, palnType, paymentType, planId.
 * Returns the answer object ({ status, success, message, duplicate? }).
 */
async function activatePlan(tx, input) {
  const one = async (sql, params) => {
    const r = await tx.query(sql, params);
    return r.length ? r[0] : null;
  };
  const id = inputValue(input, 'id');
  // FOR UPDATE: two approvals of the same member (double click, two admins) run one after the other.
  const userinfo = await one('SELECT * FROM user_info WHERE user_id = ? LIMIT 1 FOR UPDATE', [id]);
  if (!userinfo) throw new Error('Attempt to read property "user_status" on null');
  if (userinfo.user_status !== 'Approved') {
    return { status: false, success: false, message: `Not Approved contact admin with User id ${id}` };
  }
  const curentplan = inputValue(input, 'curentplan');
  const palnType = inputValue(input, 'palnType');
  const paymentType = inputValue(input, 'paymentType');
  const planId = inputValue(input, 'planId');
  const plan = await one('SELECT * FROM membership_plan WHERE membership_plan_id = ? LIMIT 1', [planId]);
  await one('SELECT * FROM membership_plan WHERE membership_plan_default = 1 LIMIT 1', []);
  const plandetails = await one('SELECT * FROM plan_details WHERE user_id = ? LIMIT 1', [id]);
  const edited = await one('SELECT * FROM edited_plan_details WHERE User_id = ? LIMIT 1', [id]);
  if (!plandetails) throw new Error('get_object_vars(): Argument #1 ($object) must be of type object, null given');
  const leftRow = { ...plandetails };
  delete leftRow.id;
  const userPlan = await one('SELECT * FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 LIMIT 1', [id]);
  // Duplicate activation: the same package was switched on for this member a moment ago and is
  // still running (renewing an expired plan is never a duplicate).
  const recent = await one(
    `SELECT id FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 AND user_plan_id = ?
      AND plan_stating_date > NOW() - INTERVAL ${DUPLICATE_WINDOW_SECONDS} SECOND AND plan_ending_date > NOW() LIMIT 1`,
    [id, planId]
  );
  if (recent) {
    return { status: false, success: false, duplicate: true, message: 'This plan was already activated for this member a moment ago. Refresh the page to see it.' };
  }
  const today = php.phpDate('Y-m-d');
  const requirePlan = () => {
    if (!plan) throw new Error('Attempt to read property on null');
    return plan;
  };

  const insertLeft = async (note) => {
    const row = { ...leftRow, plan_deatils: note };
    const { sql, params } = qb.compileInsert('left_plan', row);
    await tx.query(sql, params);
  };
  const setCounters = async (values) => {
    await tx.query(`UPDATE edited_plan_details SET ${PLAN_COUNTER_SQL} WHERE User_id = ?`, [...values, id]);
    await tx.query(`UPDATE plan_details SET ${PLAN_COUNTER_SQL} WHERE User_id = ?`, [...values, id]);
  };
  const setPlanDetailsThenEdited = async (values) => {
    await tx.query(`UPDATE plan_details SET ${PLAN_COUNTER_SQL} WHERE User_id = ?`, [...values, id]);
    await tx.query(`UPDATE edited_plan_details SET ${PLAN_COUNTER_SQL} WHERE User_id = ?`, [...values, id]);
  };
  const switchActivePlan = async (p, email, endDate) => {
    await tx.query('UPDATE user_plan_deatils SET active_status = 0 WHERE user_id = ?', [id]);
    await tx.query('UPDATE user_info SET user_membership_plan_type = ? WHERE user_id = ?', [p.membership_plan_type, id]);
    await tx.query(
      'INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date, planactiveted_mode) VALUES (?, ?, ?, ?, ?, ?)',
      [id, email, p.membership_plan_type, p.membership_plan_id, endDate, paymentType]
    );
  };
  const added = (p) => {
    if (!edited) throw new Error('Attempt to read property "photoviwe" on null');
    return [
      carry(edited.photoviwe, p.membership_plan_no_of_photo),
      carry(edited.sendmessage, p.membership_plan_of_send_message),
      carry(edited.horscope, p.membership_plan_no_of_horscope),
      carry(edited.contact_view, p.membership_plan_no_of_contact),
      carry(edited.contact_view_other, p.membership_plan_show_contact_number_other),
      carry(edited.chating, p.membership_plan_chating),
      carry(edited.profile_viwe, p.membership_plan_visibility),
    ];
  };
  const s = (v) => (v === null || v === undefined ? '' : String(v));

  if (curentplan === 'Free') {
    await insertLeft(`Previous plan: ${s(curentplan)}. Current plan: ${s(palnType)}. curent plan Taken at: ${today}`);
    const p = requirePlan();
    await setCounters(planCounters(p));
    await switchActivePlan(p, userinfo.user_email, validUntil(p.membership_plan_validity_date));
    return { status: true, success: true, message: 'Plan Upgraded free to' };
  }

  if (!userPlan) throw new Error('Attempt to read property "plan_ending_date" on null');
  const endStr = s(userPlan.plan_ending_date);
  if (endStr < php.phpDate('Y-m-d h:i:s')) {
    await insertLeft(`Previous expired .  Previous plan: ${s(curentplan)}. Current plan: ${s(palnType)}. curent plan Taken at: ${today}`);
    const p = requirePlan();
    await setCounters(planCounters(p));
    await switchActivePlan(p, userinfo.user_email, validUntil(p.membership_plan_validity_date));
    return { status: true, success: true, message: 'Plan Upgraded ' };
  }

  const endDate = php.parseDateTime(endStr);
  if (!endDate || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(endStr)) throw new Error('Carbon: unexpected data found');
  const daysLeft = diffInDays(new Date(), endDate);
  const p = requirePlan();
  if (daysLeft >= Number(p.membership_plan_validity_date)) {
    await insertLeft(`Previous not expired. Previous validity add.   Previous plan: ${s(curentplan)}. Current plan: ${s(palnType)}. curent plan Taken at: ${today}`);
    await setPlanDetailsThenEdited(added(p));
    await switchActivePlan(p, userPlan.user_email, userPlan.plan_ending_date);
  } else {
    await insertLeft(`Previous not expired. curent validity add.   Previous plan: ${s(curentplan)}. Current plan: ${s(palnType)}. curent plan Taken at: ${today}`);
    await setPlanDetailsThenEdited(added(p));
    await switchActivePlan(p, userPlan.user_email, validUntil(p.membership_plan_validity_date));
  }
  return { status: true, success: true, message: 'Plan Upgraded ' };
}

async function updateEditedPlanDetails(req, res) {
  const input = req.input;
  if (!input || Object.keys(input).length === 0) {
    return send(res, { status: false, success: false, message: 'Where is your data!' });
  }
  try {
    const result = await db.transaction((tx) => activatePlan(tx, input));
    return send(res, result);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    return send(res, { status: false, success: false, message: 'Contact To admin!', e: {} });
  }
}

module.exports = { memberpaln, getAllData, getMembersheepPlan, updateEditedPlanDetails, activatePlan, _internal: { validUntil, diffInDays, phpAdd, carry } };

'use strict';

/**
 * Approving a member: user_status 'Approved' plus this website's own default (free) plan. Used by the
 * admin's "Approve & Activate" (/userActivation) and by the integration API's initial approval, so
 * a member of a child website gets the plan any new ChoiceMarriage member gets, without its free
 * contact views (those belong to the member's own website). Plan data from a child website is never read.
 */
const db = require('../config/database');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');

async function defaultPlan() {
  const plan = await db.query('SELECT * FROM membership_plan WHERE membership_plan_default = 1');
  if (!plan.length) throw new HttpError(500, 'Undefined array key 0', { expose: false });
  return plan[0];
}

/** date('Y-m-d h:i:s', strtotime(date('Y-m-d h:i:s') . ' +N days'))  — note the 12-hour clock. */
function planEndingDate(days) {
  const nowStr = php.phpDate('Y-m-d h:i:s');
  if (!php.isNumericString(String(days)) && typeof days !== 'number') return '1970-01-01 12:00:00';
  const base = php.parseDateTime(nowStr);
  return php.phpDate('Y-m-d h:i:s', php.addDays(base, Number(days)));
}

/**
 * One transaction (`tx`), and the member row is locked first: an unknown member, or one that already
 * has a plan (second click, second admin), is refused before anything is written, so the plan
 * counters are never added twice.
 * @returns {Promise<{success: boolean, message: string}>}
 */
async function activate(tx, id, plan, { contactViews = plan.membership_plan_no_of_contact } = {}) {
  const counters = [id, plan.membership_plan_no_of_photo, plan.membership_plan_of_send_message, plan.membership_plan_no_of_horscope,
    contactViews, plan.membership_plan_show_contact_number_other, plan.membership_plan_chating, plan.membership_plan_visibility];
  const cols = '(user_id, photoviwe, sendmessage, horscope, contact_view, contact_view_other, chating, profile_viwe) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
  const user = await tx.query('SELECT user_id, user_email FROM user_info WHERE user_id = ? FOR UPDATE', [id]);
  if (!user.length) return { success: false, message: 'Member not found.' };
  const hasPlan = await tx.query('SELECT 1 FROM user_plan_deatils WHERE user_id = ? LIMIT 1', [id]);
  if (hasPlan.length) return { success: false, message: 'This member is already activated and has a membership plan.' };

  await tx.query(`INSERT INTO edited_plan_details ${cols}`, counters);
  await tx.query(`INSERT INTO plan_details ${cols}`, counters);
  await tx.query(
    "UPDATE user_info SET user_membership_plan_type = ?, user_ready_for_active_account = 0, user_membership_plan_active = 1, user_status = 'Approved' WHERE user_id = ?",
    [plan.membership_plan_type, id]
  );
  await tx.query(
    'INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date) VALUES (?, ?, ?, ?, ?)',
    [id, user[0].user_email, plan.membership_plan_type, plan.membership_plan_id, planEndingDate(plan.membership_plan_validity_date)]
  );
  return { success: true, message: 'Member approved and the default plan activated.' };
}

module.exports = { defaultPlan, planEndingDate, activate };

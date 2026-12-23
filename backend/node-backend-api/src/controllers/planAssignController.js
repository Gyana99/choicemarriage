'use strict';

/**
 * Admin → Add to Paid (/addtopaid) and Upgrade (/upgrade): give a member a plan and record the payment.
 * Every route is JWT + admin (routes/index.js ADMIN_ONLY).
 *
 *   POST /admin/membership/search    { q, limit? }                      members by ID, name, mobile or email
 *   POST /admin/membership/member    { id }                             profile, current plan, usage, history
 *   POST /admin/membership/plans     {}                                 plans an admin can give (active, not the default)
 *   POST /admin/membership/preview   { id, planId }                     what activating would do (dry run, nothing saved)
 *   POST /admin/membership/activate  { id, planId, action, payment, requestKey, expectedPayable }
 *
 * The membership rules are the existing ones (memberController.activatePlan, also behind
 * /updateEditedPlanDetails): from Free or an expired plan the member gets the new plan's balances and
 * validity from today; from a running plan the new balances are added to what is left and the
 * validity is the longer of the remaining days and the new plan's days. No proration, no credit.
 * The preview runs exactly that code in a transaction that is rolled back.
 *
 * Payments: the price is worked out here (amount less discount %, rounded up, as on the website).
 * The amount received must equal it (part payments are not supported). With the
 * 20261222_membership_payment migration each activation stores a payment row (amount, mode, date,
 * reference, receipt, remarks, admin); a repeated submission (same request key) or a reference number
 * used before is refused. Without it, activation works as before and only the mode is stored.
 */
const db = require('../config/database');
const storage = require('../services/fileStorageService');
const membership = require('../services/membershipService');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { audit, Refused, run } = require('../helpers/adminReview');
const { columnsExist } = require('../helpers/optionalColumns');
const { activatePlan } = require('./memberController');

const ok = (res, extra = {}) => send(res, { status: true, success: true, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });

/** Payment modes the plan pages have always offered (user_plan_deatils.planactiveted_mode). */
const MODES = ['online', 'offline', 'direct', 'other'];
const BENEFITS = [
  ['membership_plan_visibility', 'profile_viwe', 'Profile views'],
  ['membership_plan_no_of_photo', 'photoviwe', 'Photo views'],
  ['membership_plan_no_of_contact', 'contact_view', 'Contact views'],
  ['membership_plan_show_contact_number_other', 'contact_view_other', 'Your number shown to others'],
  ['membership_plan_of_send_message', 'sendmessage', 'Messages'],
  ['membership_plan_chating', 'chating', 'Chats'],
  ['membership_plan_no_of_horscope', 'horscope', 'Horoscope views and Kundali requests'],
];
const PAYMENT_COLS = ['id', 'user_id', 'user_plan_row_id', 'payable_amount', 'received_amount', 'payment_mode', 'reference_no', 'receipt_file', 'request_key', 'created_by'];
const MEMBER_ID = /^[A-Za-z0-9@._-]{1,60}$/;
const RECEIPT_FOLDER = 'paymentslip';

const hasPayments = () => columnsExist('membership_payment', PAYMENT_COLS);
const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

function payable(plan) {
  const a = num(plan.membership_plan_amount);
  const d = num(plan.membership_plan_dicount);
  return Math.ceil((a * (100 - (d > 0 && d < 100 ? d : 0))) / 100);
}

function age(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob || ''));
  if (!m) return null;
  const now = new Date();
  let a = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]))) a -= 1;
  return a >= 0 && a < 130 ? a : null;
}

function shapePlan(p) {
  return {
    Id: p.Id,
    membership_plan_id: p.membership_plan_id,
    membership_plan_type: p.membership_plan_type,
    membership_plan_name: p.membership_plan_name,
    membership_plan_amount: num(p.membership_plan_amount),
    membership_plan_dicount: num(p.membership_plan_dicount),
    membership_plan_currency: p.membership_plan_currency || 'INR',
    membership_plan_validity_date: num(p.membership_plan_validity_date),
    ...Object.fromEntries(BENEFITS.map(([col]) => [col, p[col] === null || p[col] === undefined || p[col] === '' ? null : Number(p[col])])),
    membership_plan_default: Number(p.membership_plan_default) === 1 ? 1 : 0,
    membership_plan_status: Number(p.membership_plan_status) === 1 ? 1 : 0,
    payable: payable(p),
  };
}

const PLAN_SELECT = `SELECT Id, membership_plan_id, membership_plan_type, membership_plan_name, membership_plan_amount, membership_plan_dicount,
  membership_plan_currency, membership_plan_validity_date, ${BENEFITS.map(([c]) => c).join(', ')},
  CAST(membership_plan_default AS UNSIGNED) AS membership_plan_default, CAST(membership_plan_status AS UNSIGNED) AS membership_plan_status
  FROM membership_plan`;

// ------------------------------------------------------------------ search

async function search(req, res) {
  const q = String(opt(req.input, 'q', '') || '').trim().slice(0, 80);
  if (q.length < 2) return ok(res, { rows: [] });
  const limit = Math.min(20, Math.max(1, Number(opt(req.input, 'limit', 10)) || 10));
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const digits = q.replace(/\D/g, '');
  const rows = await db.query(
    `SELECT u.user_id, u.user_fname, u.user_lname, u.user_gender, u.user_dob, u.user_email, u.user_phone_no, u.user_status,
            u.user_membership_plan_type, u.user_profile_image,
            p.plan_ending_date, (p.plan_ending_date > NOW()) AS live, m.membership_plan_name, CAST(m.membership_plan_default AS UNSIGNED) AS is_default
       FROM user_info u
       LEFT JOIN user_plan_deatils p ON p.id = (SELECT MAX(x.id) FROM user_plan_deatils x WHERE x.user_id = u.user_id AND x.active_status = 1)
       LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
      WHERE u.user_id = ? OR u.user_id LIKE ? OR u.user_email LIKE ? OR CONCAT_WS(' ', u.user_fname, u.user_lname) LIKE ?
         ${digits.length >= 5 ? 'OR u.user_phone_no LIKE ? OR u.user_whatsapp_no LIKE ?' : ''}
      ORDER BY (u.user_id = ?) DESC, u.user_fname
      LIMIT ?`,
    [q, `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, like, like, ...(digits.length >= 5 ? [`%${digits}%`, `%${digits}%`] : []), q, limit]
  );
  return ok(res, {
    rows: rows.map((r) => ({
      user_id: r.user_id,
      name: [r.user_fname, r.user_lname].filter(Boolean).join(' ').trim() || r.user_id,
      gender: r.user_gender || null,
      age: age(r.user_dob),
      email: r.user_email || null,
      phone: r.user_phone_no || null,
      approved: r.user_status === 'Approved',
      user_status: r.user_status || null,
      photo: r.user_profile_image || null,
      plan: r.membership_plan_name || r.user_membership_plan_type || null,
      planState: !r.plan_ending_date ? 'none' : Number(r.live) === 1 ? (Number(r.is_default) === 1 ? 'free' : 'active') : 'expired',
    })),
  });
}

// ------------------------------------------------------------------ member

async function historyOf(userId, payments) {
  const rows = await db.query(
    `SELECT p.id, p.user_plan_type, p.user_plan_id, p.plan_stating_date, p.plan_ending_date, p.planactiveted_mode,
            CAST(p.active_status AS UNSIGNED) AS active, m.membership_plan_name
            ${payments ? `, pay.action, pay.previous_plan, pay.payable_amount, pay.received_amount, pay.currency, pay.payment_mode,
              pay.payment_date, pay.reference_no, pay.receipt_file, pay.payment_status, pay.remarks, pay.created_by, pay.created_at AS paid_at` : ''}
       FROM user_plan_deatils p
       LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
       ${payments ? 'LEFT JOIN membership_payment pay ON pay.user_plan_row_id = p.id' : ''}
      WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 50`,
    [userId]
  );
  return rows.map((h) => ({
    id: h.id,
    plan: h.membership_plan_name || h.user_plan_type,
    type: h.user_plan_type,
    startedAt: h.plan_stating_date,
    endsAt: h.plan_ending_date,
    current: Number(h.active) === 1,
    mode: h.payment_mode || h.planactiveted_mode || null,
    payment: payments && h.payment_mode
      ? {
          action: h.action,
          previousPlan: h.previous_plan,
          payable: num(h.payable_amount),
          received: num(h.received_amount),
          currency: h.currency,
          date: h.payment_date,
          reference: h.reference_no,
          receipt: h.receipt_file,
          status: h.payment_status,
          remarks: h.remarks,
          by: h.created_by,
          at: h.paid_at,
        }
      : null,
  }));
}

async function member(req, res) {
  const id = String(opt(req.input, 'id', '') || '').trim();
  if (!MEMBER_ID.test(id)) return fail(res, 'Invalid profile ID.');
  const rows = await db.query(
    `SELECT u.user_id, u.user_fname, u.user_lname, u.user_gender, u.user_dob, u.user_email, u.user_phone_no, u.country_code,
            u.user_status, u.user_membership_plan_type, u.user_profile_image, u.user_creation_date_time, a.auth_phone_no
       FROM user_info u LEFT JOIN auth_user a ON a.auth_ID = u.user_id WHERE u.user_id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) return fail(res, `No member has the profile ID "${id}".`, { notFound: true });
  const u = rows[0];
  const payments = await hasPayments();
  const [summary, history, slip, current] = await Promise.all([
    membership.summary(id),
    historyOf(id, payments),
    db.query(
      "SELECT id, ID_image, CAST(status AS UNSIGNED) AS status FROM use_payment_slip_upload WHERE user_ID = ? AND ID_image <> '' ORDER BY id DESC LIMIT 1",
      [id]
    ),
    db.query(
      `${PLAN_SELECT} WHERE membership_plan_id = (SELECT user_plan_id FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 ORDER BY id DESC LIMIT 1) LIMIT 1`,
      [id]
    ),
  ]);
  return ok(res, {
    currentPlan: current.length ? shapePlan(current[0]) : null,
    member: {
      user_id: u.user_id,
      name: [u.user_fname, u.user_lname].filter(Boolean).join(' ').trim() || u.user_id,
      gender: u.user_gender || null,
      age: age(u.user_dob),
      dob: u.user_dob || null,
      email: u.user_email || null,
      phone: u.user_phone_no || u.auth_phone_no || null,
      countryCode: u.country_code || null,
      registeredAt: u.user_creation_date_time || null,
      user_status: u.user_status || null,
      approved: u.user_status === 'Approved',
      photo: u.user_profile_image || null,
      planType: u.user_membership_plan_type || null,
    },
    membership: summary.membership,
    activities: summary.activities,
    history,
    slip: slip.length ? { id: slip[0].id, file: slip[0].ID_image, verified: Number(slip[0].status) === 1 } : null,
    features: { payments },
  });
}

// ------------------------------------------------------------------ plans

async function plans(req, res) {
  const rows = await db.query(`${PLAN_SELECT} WHERE membership_plan_status = 1 AND membership_plan_default = 0 ORDER BY membership_plan_amount, Id`);
  return ok(res, { rows: rows.map(shapePlan), modes: MODES, features: { payments: await hasPayments() } });
}

// ------------------------------------------------------------------ preview (dry run)

class DryRun extends Error {
  constructor(value) {
    super('dry run');
    this.value = value;
  }
}

const COUNTERS = BENEFITS.map(([, c]) => c);
const pickCounters = (row) => (row ? Object.fromEntries(COUNTERS.map((c) => [c, row[c] === null || row[c] === undefined ? 0 : Number(row[c])])) : null);

/** Loads the member and plan, checks them; throws Refused with the reason. */
async function loadPair(q, id, planId, lock = false) {
  const users = await q(`SELECT user_id, user_fname, user_lname, user_email, user_status, user_membership_plan_type FROM user_info WHERE user_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!users.length) throw new Refused(`No member has the profile ID "${id}".`);
  if (users[0].user_status !== 'Approved') throw new Refused('This profile is not approved. Approve the profile before giving it a plan.');
  const plansFound = await q(`${PLAN_SELECT} WHERE membership_plan_id = ? LIMIT 1`, [planId]);
  if (!plansFound.length) throw new Refused('This plan no longer exists. Refresh the page and choose another one.');
  const plan = plansFound[0];
  if (Number(plan.membership_plan_status) !== 1) throw new Refused('This plan is inactive. Choose an active plan.');
  if (Number(plan.membership_plan_default) === 1) throw new Refused('The default plan is given automatically and cannot be sold.');
  return { user: users[0], plan };
}

/** Runs activatePlan inside `tx`; returns before / after of the member's plan and balances. */
async function simulate(tx, user, plan, mode) {
  const before = {
    counters: pickCounters((await tx.query('SELECT * FROM edited_plan_details WHERE user_id = ? LIMIT 1', [user.user_id]))[0]),
    plan: (await tx.query(
      'SELECT id, user_plan_type, plan_stating_date, plan_ending_date FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 ORDER BY id DESC LIMIT 1',
      [user.user_id]
    ))[0] || null,
  };
  let answer;
  try {
    answer = await activatePlan(tx, {
      id: user.user_id,
      curentplan: user.user_membership_plan_type ?? '',
      palnType: plan.membership_plan_type,
      paymentType: mode,
      planId: plan.membership_plan_id,
    });
  } catch (e) {
    // activatePlan throws on records it cannot read (no plan row, no balance row): say so instead of a 500
    throw new Refused("This member's current plan or balance record is missing, so the plan cannot be changed here. Contact the developer to repair the member's plan records.");
  }
  if (!answer || !answer.status) return { answer, before, after: null };
  const note = (await tx.query('SELECT plan_deatils FROM left_plan WHERE user_id = ? ORDER BY id DESC LIMIT 1', [user.user_id]))[0];
  const row = (await tx.query(
    'SELECT id, user_plan_type, plan_stating_date, plan_ending_date FROM user_plan_deatils WHERE user_id = ? AND active_status = 1 ORDER BY id DESC LIMIT 1',
    [user.user_id]
  ))[0];
  const after = { counters: pickCounters((await tx.query('SELECT * FROM edited_plan_details WHERE user_id = ? LIMIT 1', [user.user_id]))[0]), plan: row };
  return { answer, before, after, note: note ? String(note.plan_deatils || '') : '' };
}

/**
 * Which existing rule applied (from the note activatePlan writes to left_plan):
 *   fresh          from Free or an expired plan: the new plan's balances, validity from today
 *   add_keep_date  running plan with more days left than the new plan: balances added, end date kept
 *   add_new_date   running plan: balances added, validity from today
 */
function describe(result) {
  const { before, after, note } = result;
  let rule = 'fresh';
  if (/Previous validity add/i.test(note)) rule = 'add_keep_date';
  else if (/curent validity add/i.test(note)) rule = 'add_new_date';
  return {
    rule,
    before: before.plan
      ? { type: before.plan.user_plan_type, startedAt: before.plan.plan_stating_date, endsAt: before.plan.plan_ending_date, counters: before.counters }
      : { type: null, counters: before.counters },
    after: { type: after.plan.user_plan_type, startsAt: after.plan.plan_stating_date, endsAt: after.plan.plan_ending_date, counters: after.counters },
  };
}

async function preview(req, res) {
  const id = String(opt(req.input, 'id', '') || '').trim();
  const planId = String(opt(req.input, 'planId', '') || '').trim();
  if (!MEMBER_ID.test(id) || !planId) return fail(res, 'Choose a member and a plan.');
  try {
    await db.transaction(async (tx) => {
      const { user, plan } = await loadPair(tx.query, id, planId, true);
      const result = await simulate(tx, user, plan, 'other');
      if (!result.answer.status) throw new Refused(result.answer.message || 'This plan cannot be given to this member.');
      throw new DryRun({ plan: shapePlan(plan), payable: payable(plan), ...describe(result) });
    });
  } catch (e) {
    if (e instanceof DryRun) return ok(res, e.value);
    if (e instanceof Refused) return fail(res, e.message);
    throw e;
  }
  return fail(res, 'Nothing to show.');
}

// ------------------------------------------------------------------ activate

/** Checks the payment block; returns { value } or { error, field }. */
function checkPayment(p, due) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { error: 'Please fill in the payment details.' };
  const mode = String(p.mode || '');
  if (!MODES.includes(mode)) return { error: 'Please choose the payment mode.', field: 'mode' };
  const received = Number(p.received);
  if (!Number.isInteger(received) || received < 0) return { error: 'The amount received must be a whole number.', field: 'received' };
  if (received !== due) {
    return { error: `The amount received (₹${received.toLocaleString('en-IN')}) must equal the amount payable (₹${due.toLocaleString('en-IN')}). Part payments are not supported.`, field: 'received' };
  }
  const date = String(p.date || '');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || d.getUTCDate() !== Number(m[3])) return { error: 'Please enter a valid payment date.', field: 'date' };
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  if (d.getTime() > todayUtc) return { error: 'The payment date cannot be in the future.', field: 'date' };
  if (todayUtc - d.getTime() > 365 * 86400000) return { error: 'The payment date cannot be more than a year ago.', field: 'date' };
  const reference = String(p.reference ?? '').trim();
  if (reference.length > 100 || (reference && !/^[A-Za-z0-9 ._/#:-]+$/.test(reference))) {
    return { error: 'The reference number can have letters, numbers and . _ / # : - (at most 100).', field: 'reference' };
  }
  if (due > 0 && mode !== 'direct' && !reference) return { error: 'Please enter the transaction or reference number.', field: 'reference' };
  const remarks = String(p.remarks ?? '').trim();
  if (remarks.length > 500) return { error: 'Remarks can have at most 500 characters.', field: 'remarks' };
  const linkSlip = p.linkSlip === true;
  return { value: { mode, received, date, reference: reference || null, remarks: remarks || null, receipt: p.receipt || null, linkSlip } };
}

async function activate(req, res) {
  const input = req.input || {};
  const id = String(opt(input, 'id', '') || '').trim();
  const planId = String(opt(input, 'planId', '') || '').trim();
  const action = opt(input, 'action') === 'upgrade' ? 'upgrade' : 'assign';
  const requestKey = String(opt(input, 'requestKey', '') || '');
  if (!MEMBER_ID.test(id) || !planId) return fail(res, 'Choose a member and a plan.');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestKey)) return fail(res, 'Refresh the page and try again.');
  const payments = await hasPayments();
  const admin = String(req.auth.user_id || 'unknown').slice(0, 100);

  // the receipt is written before the transaction and removed again if nothing is saved
  let receiptFile = null;
  const rawPayment = opt(input, 'payment');
  if (payments && rawPayment && rawPayment.receipt) {
    const parsed = storage.parseDataUri(rawPayment.receipt);
    if (!parsed || !storage.isSafeNamePart(id)) return fail(res, 'The receipt must be a JPG, PNG or PDF file of at most the upload size limit.', { field: 'receipt' });
    receiptFile = `receipt_${id}_${Date.now()}${Math.floor(Math.random() * 1000)}.${parsed.ext}`;
    if (!(await storage.writeFile(RECEIPT_FOLDER, receiptFile, parsed.buffer))) return fail(res, 'The receipt could not be saved. Please try again.');
  }

  let out;
  try {
    out = await run(res, async (tx) => {
      const { user, plan } = await loadPair(tx.query, id, planId, true);
      const due = payable(plan);
      const expected = Number(opt(input, 'expectedPayable'));
      if (Number.isFinite(expected) && expected !== due) {
        throw new Refused(`The price of this plan changed to ₹${due.toLocaleString('en-IN')} while the page was open. Check the amount and submit again.`);
      }
      const checked = checkPayment(rawPayment, due);
      if (checked.error) throw new Refused(checked.error);
      const pay = checked.value;
      if (payments) {
        const again = await tx.query('SELECT id FROM membership_payment WHERE request_key = ? LIMIT 1', [requestKey]);
        if (again.length) throw new Refused('This payment was already recorded. Refresh the member to see it.');
        if (pay.reference) {
          const dup = await tx.query('SELECT user_id, payment_date FROM membership_payment WHERE reference_no = ? LIMIT 1', [pay.reference]);
          if (dup.length) throw new Refused(`The reference number "${pay.reference}" was already recorded for ${dup[0].user_id === id ? 'this member' : `member ${dup[0].user_id}`}. A payment cannot be entered twice.`);
        }
      }
      const result = await simulate(tx, user, plan, pay.mode);
      if (!result.answer.status) throw new Refused(result.answer.message || 'The plan could not be activated.');
      const summary = describe(result);
      if (payments) {
        let slipId = null;
        if (pay.linkSlip) {
          const slip = await tx.query("SELECT id FROM use_payment_slip_upload WHERE user_ID = ? AND ID_image <> '' ORDER BY id DESC LIMIT 1", [id]);
          slipId = slip.length ? slip[0].id : null;
        }
        await tx.query(
          `INSERT INTO membership_payment (user_id, user_plan_row_id, membership_plan_id, plan_type, previous_plan, action, plan_amount, discount_percent,
              payable_amount, received_amount, currency, payment_mode, payment_date, reference_no, receipt_file, slip_id, payment_status, remarks, request_key, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?)`,
          [
            id, result.after.plan.id, plan.membership_plan_id, plan.membership_plan_type, user.user_membership_plan_type || null, action,
            num(plan.membership_plan_amount), num(plan.membership_plan_dicount), due, pay.received, plan.membership_plan_currency || 'INR',
            pay.mode, pay.date, pay.reference, receiptFile, slipId, pay.remarks, requestKey, admin,
          ]
        );
      }
      return { message: result.answer.message, summary, plan: shapePlan(plan), payable: due };
    });
  } catch (e) {
    if (receiptFile) await storage.removeFile(RECEIPT_FOLDER, receiptFile);
    if (e && e.code === 'ER_DUP_ENTRY') return fail(res, 'This payment was already recorded (same submission or reference number).');
    throw e;
  }
  if (!out) {
    if (receiptFile) await storage.removeFile(RECEIPT_FOLDER, receiptFile);
    return undefined;
  }
  await audit(req, '/admin/membership/activate', action === 'upgrade' ? 'Upgrade membership' : 'Assign paid membership', 'user_plan_deatils', id);
  const name = out.plan.membership_plan_name || out.plan.membership_plan_type;
  return ok(res, {
    message: `${name} is active for ${id} until ${out.summary.after.endsAt}.${payments ? '' : ' Payment details other than the mode were not saved (the payment update is not applied on this database).'}`,
    ...out,
  });
}

module.exports = { search, member, plans, preview, activate, _internal: { payable, checkPayment, MODES } };

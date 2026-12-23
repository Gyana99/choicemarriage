'use strict';

/**
 * Member profile: "View Contact" and "Request for Kundali".
 *
 * The rules come from the old Angular member-profile page (showContactDetails / showHoroscopeDetails)
 * and planCalculationController (contactViewCalculation, contactViewOtherCalculation). They ran in the
 * browser, one counter call at a time, so anybody could skip a check by calling the counters directly.
 * Here every check, the deduction and the activity row happen in one transaction on the server.
 *
 * View Contact, in the old order:
 *   1. the viewer's active plan (user_plan_deatils.active_status = 1, not past plan_ending_date) and
 *      its package (membership_plan.membership_plan_no_of_contact > 0, or a counter set by an admin);
 *   2. contact already unlocked for this member (user_activities_for_contact_details.viewed_contact = 1)
 *      -> shown again, nothing deducted;
 *   3. the viewer's edited_plan_details.contact_view > 0              (else "upgrade");
 *   4. the member's edited_plan_details.contact_view_other > 0        (else "contact admin");
 *   5. a paid viewer and a member on the Free plan: the number is not shared ("contact admin");
 *   6. both counters - 1, activity row with viewed_contact = 1, CONTACT_VIEW notification.
 * Changes against the old page: nothing is deducted when the contact is not shown (the old page took
 * both counters in step 5), and a member without any phone, WhatsApp or e-mail is not charged.
 *
 * Request for Kundali (the old "Send Request" item was an empty stub, so there was no table):
 *   active plan with horoscope access (membership_plan_no_of_horscope > 0 or edited horscope > 0),
 *   member has no approved Kundali yet (use_horoscope_upload.status = 1), one request per pair
 *   (UNIQUE key on kundali_request), KUNDALI_REQUEST notification. Nothing is deducted: the horoscope
 *   counter is still taken when a Kundali is viewed (horscopeCalculation), as before.
 */
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');
const membership = require('../services/membershipService');

const PROFILE_ID = /^[A-Za-z0-9@._-]{1,60}$/;
const PROFILE_PATH = (id) => `/v1/member-profile/${encodeURIComponent(id)}`;

/** Result codes the Angular page understands, with the text shown to the member. */
const MESSAGES = {
  UNLOCKED: 'Contact details unlocked.',
  ALREADY_UNLOCKED: 'You have already unlocked this contact.',
  NO_ACTIVE_PLAN: 'You do not have an active membership plan. Upgrade your plan to view contact details.',
  PLAN_EXPIRED: 'Your membership plan has expired. Renew or upgrade your plan to continue.',
  NO_PERMISSION: 'Your current plan does not include viewing contact details. Upgrade your plan to view them.',
  LIMIT_EXHAUSTED: 'You have used all the contact views in your plan. Upgrade your plan to view more contacts.',
  MEMBER_LIMIT_REACHED: 'This member\'s contact details are not available right now. Please contact the support team.',
  CONTACT_NOT_SHARED: 'This member\'s contact details are shared through the support team. Please contact them.',
  CONTACT_UNAVAILABLE: 'This member has not added any contact details yet. Nothing was deducted from your plan.',
  KUNDALI_REQUESTED: 'Your Kundali request has been sent.',
  ALREADY_REQUESTED: 'You have already requested this member\'s Kundali.',
  KUNDALI_AVAILABLE: 'This member\'s Kundali is already available.',
  KUNDALI_NO_PERMISSION: 'Your current plan does not include horoscope access. Upgrade your plan to request a Kundali.',
  KUNDALI_LIMIT_EXHAUSTED: 'You have used all the horoscope views in your plan. Upgrade your plan to request and view more Kundalis.',
  NOT_FOUND: 'This profile is not available.',
  PRIVATE_PROFILE: 'This profile is private. Your request to view it must be accepted first.',
  INVALID: 'Invalid request.',
  UNAUTHORIZED: 'Unauthorized Access',
  ERROR: 'Something went wrong. Please try again.',
};

const reply = (res, code, extra = {}, httpStatus = 200) => {
  const ok = ['UNLOCKED', 'ALREADY_UNLOCKED', 'KUNDALI_REQUESTED', 'ALREADY_REQUESTED'].includes(code);
  return send(res, { status: ok, success: ok, code, message: MESSAGES[code], ...extra }, httpStatus);
};

const clean = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return /^(|na|null|undefined|nan|0)$/i.test(s) ? '' : s;
};

function withCode(code, number) {
  const n = clean(number);
  if (!n) return '';
  const c = clean(code).replace(/[^\d+]/g, '');
  if (!c || n.startsWith('+')) return n;
  return `${c.startsWith('+') ? c : `+${c}`} ${n}`;
}

/** The contact fields shown on the page; '' when missing. */
function contactDetails(m) {
  const name = clean([clean(m.user_fname), clean(m.user_lname)].filter(Boolean).join(' ')) || clean(m.user_full_name);
  return {
    name,
    mobile: withCode(m.country_code, clean(m.auth_phone_no) || clean(m.user_phone_no)),
    whatsapp: withCode(m.whats_app_c_code, m.user_whatsapp_no),
    email: clean(m.user_email),
    address: clean(m.user_Address),
    permanentAddress: clean(m.user_Permanent_Address),
  };
}

const hasContact = (d) => Boolean(d.mobile || d.whatsapp || d.email);

/** Profile id of the logged-in member (the token holds the login: profile id, e-mail or phone). */
async function callerId(req) {
  if (!req.auth || isAdmin(req)) return null;
  const login = req.auth.user_id;
  if (typeof login !== 'string' || login === '') return null;
  const rows = await db.query(
    'SELECT auth_ID FROM auth_user WHERE auth_ID = ? OR auth_email = ? OR auth_phone_no = ? ORDER BY (auth_ID = ?) DESC LIMIT 1',
    [login, login, login, login]
  );
  return rows.length ? rows[0].auth_ID : null;
}

async function blocked(a, b) {
  const rows = await db.query('SELECT user_id, user_block_list FROM user_activities WHERE user_id IN (?, ?)', [a, b]);
  return rows.some((r) => {
    const other = String(r.user_id).toLowerCase() === String(a).toLowerCase() ? b : a;
    return String(r.user_block_list || '').split(',').some((x) => x.trim().toLowerCase() === String(other).toLowerCase());
  });
}

/** The member being viewed, with contact columns (never sent unless unlocked). */
async function loadMember(id) {
  const rows = await db.query(
    `SELECT u.user_id, u.user_fname, u.user_lname, u.user_full_name, u.user_email, u.user_whatsapp_no, u.whats_app_c_code,
        u.user_phone_no, u.country_code, u.user_privacy, u.marriage_status, u.user_status, u.user_profile_image,
        a.auth_phone_no, l.user_Address, l.user_Permanent_Address
      FROM user_info u
      LEFT JOIN auth_user a ON a.auth_ID = u.user_id
      LEFT JOIN user_locations l ON l.user_ID = u.user_id
      WHERE u.user_id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Who is asking, about whom, and may they look at this profile at all.
 * @returns {Promise<{code:string, http?:number}|{viewer:string, member:object}>}
 */
async function resolvePair(req, { allowPrivate = false } = {}) {
  const viewer = await callerId(req);
  if (!viewer) return { code: 'UNAUTHORIZED', http: 403 };
  const viewid = opt(req.input, 'viewid', '');
  if (typeof viewid !== 'string' || !PROFILE_ID.test(viewid) || viewid.toLowerCase() === viewer.toLowerCase()) return { code: 'INVALID' };
  const member = await loadMember(viewid);
  if (!member || member.user_status !== 'Approved') return { code: 'NOT_FOUND' };
  if (await blocked(viewer, member.user_id)) return { code: 'NOT_FOUND' };
  if (!allowPrivate && member.user_privacy === 'private' && Number(member.marriage_status) === 0) {
    const allowed = await db.query(
      `SELECT 1 FROM user_activities_for_profile_privacy
        WHERE request_by_profile_id = ? AND requested_to_profile_id = ? AND acceptance_status = 'allow' LIMIT 1`,
      [viewer, member.user_id]
    );
    if (!allowed.length) return { code: 'PRIVATE_PROFILE' };
  }
  return { viewer, member };
}

/** Active membership of a member: type, package limits and whether it is still running. */
async function activePlan(q, profileId) {
  const rows = await q(
    `SELECT p.user_plan_type, p.user_plan_id, (p.plan_ending_date > NOW()) AS live,
        m.membership_plan_no_of_contact AS plan_contact, m.membership_plan_no_of_horscope AS plan_horoscope
      FROM user_plan_deatils p
      LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
      WHERE p.user_id = ? AND p.active_status = 1
      ORDER BY p.id DESC LIMIT 1`,
    [profileId]
  );
  return rows[0] || null;
}

/** Package limit of the member's contact being shown to others (-1 = unlimited). */
async function activePlanLimits(q, profileId) {
  const rows = await q(
    `SELECT m.membership_plan_show_contact_number_other AS other FROM user_plan_deatils p
      LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
      WHERE p.user_id = ? AND p.active_status = 1 ORDER BY p.id DESC LIMIT 1`,
    [profileId]
  );
  return rows[0] || { other: 0 };
}

/** Plan and usage for the upgrade prompt (title, package, allocated / used / remaining). */
function planInfo(ev) {
  return {
    activity: ev.activity,
    usage: ev.usage,
    membership: ev.membership,
    ...(ev.prompt ? { title: ev.prompt.title, prompt: ev.prompt } : {}),
  };
}

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
const isFree = (plan) => String(plan && plan.user_plan_type ? plan.user_plan_type : '').toLowerCase() === 'free';

async function viewerProfile(q, id) {
  const rows = await q('SELECT user_fname, user_lname, user_full_name, user_profile_image FROM user_info WHERE user_id = ? LIMIT 1', [id]);
  const r = rows[0] || {};
  return {
    name: clean([clean(r.user_fname), clean(r.user_lname)].filter(Boolean).join(' ')) || clean(r.user_full_name),
    image: clean(r.user_profile_image),
  };
}

/** Same notification row the Angular CommonService.createNotification wrote; never fails the request. */
async function notify(by, to, type, desc) {
  try {
    const now = new Date();
    const expires = new Date(now.getTime() + 5 * 86400000);
    await db.query(
      `INSERT INTO notification (notify_by_id, notify_to_id, notify_created_date_time, notify_status_view, notify_desc,
          notify_type, notify_url, notify_update_date_time, notify_expire_data_time, notify_action_taken)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, 0)`,
      [by, to, now.toISOString(), desc, type, PROFILE_PATH(by), now.toISOString(), expires.toISOString()]
    );
  } catch (e) {
    logger.warn(`[member-access] notification ${type} not saved: ${e.code || e.message}`);
  }
}

/** Latest contact-view row of this pair (older pages could write several). */
async function lastContactRow(q, viewer, member, lock = false) {
  const rows = await q(
    `SELECT id, CAST(viewed_contact AS UNSIGNED) AS viewed, contact_view_reason
      FROM user_activities_for_contact_details
      WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? ORDER BY id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [viewer, member]
  );
  return rows[0] || null;
}

async function writeContactRow(q, prev, viewer, member, viewed, reason) {
  const me = await viewerProfile(q, viewer);
  const values = {
    profile_view_by_profile_id: viewer,
    profile_view_by_name: me.name,
    viewed_profile_id: member.user_id,
    viewed_profile_name: contactDetails(member).name,
    profile_view_by_profile_picture: me.image || null,
    viewed_contact: viewed ? 1 : 0,
    created_At: new Date().toISOString(),
    contact_view_reason: reason,
  };
  const cols = Object.keys(values);
  if (prev) {
    await q(`UPDATE user_activities_for_contact_details SET ${cols.map((c) => `${db.escapeId(c)} = ?`).join(', ')} WHERE id = ?`, [
      ...cols.map((c) => values[c]),
      prev.id,
    ]);
  } else {
    await q(`INSERT INTO user_activities_for_contact_details (${cols.map((c) => db.escapeId(c)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => values[c]));
  }
}

/** Contact states for the page: unlocked, locked (may try) or admin (route through support). */
function contactState(row) {
  if (!row) return 'locked';
  if (Number(row.viewed) === 1) return 'unlocked';
  return ['free member', 'contact view other end'].includes(String(row.contact_view_reason || '').toLowerCase()) ? 'admin' : 'locked';
}

async function kundaliAvailable(member) {
  const rows = await db.query("SELECT 1 FROM use_horoscope_upload WHERE user_ID = ? AND status = 1 AND ID_image <> '' LIMIT 1", [member]);
  return rows.length > 0;
}

/** null when the kundali_request table has not been created yet (migration not run). */
async function kundaliRequest(viewer, member) {
  try {
    const rows = await db.query(
      'SELECT status, created_at FROM kundali_request WHERE requested_by = ? AND requested_to = ? LIMIT 1',
      [viewer, member]
    );
    return rows[0] || false;
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      logger.warn('[member-access] table kundali_request is missing: run database/migrations/20261219_kundali_request.sql');
      return null;
    }
    throw e;
  }
}

// ------------------------------------------------------------------ POST /memberProfileAccess

/** State of both buttons when the page opens. Contact details only when already unlocked. */
async function memberProfileAccess(req, res) {
  try {
    const pair = await resolvePair(req);
    if (pair.code) return reply(res, pair.code, {}, pair.http);
    const { viewer, member } = pair;
    const row = await lastContactRow(db.query, viewer, member.user_id);
    const state = contactState(row);
    const details = contactDetails(member);
    const request = await kundaliRequest(viewer, member.user_id);
    return send(res, {
      status: true,
      success: true,
      contact: { state, details: state === 'unlocked' ? details : null },
      kundali: {
        available: await kundaliAvailable(member.user_id),
        requested: Boolean(request),
        requestStatus: request ? request.status : null,
        requestedAt: request ? request.created_at : null,
      },
    });
  } catch (e) {
    logger.error(`[member-access] status failed: ${e.message}`);
    return reply(res, 'ERROR', {}, 500);
  }
}

// ------------------------------------------------------------------ POST /viewMemberContact

async function viewMemberContact(req, res) {
  let pair;
  try {
    pair = await resolvePair(req);
    if (pair.code) return reply(res, pair.code, {}, pair.http);
    const { viewer, member } = pair;
    const details = contactDetails(member);

    const result = await db.transaction(async (tx) => {
      // One viewer at a time: the counter rows are locked in a fixed order (no deadlock between
      // two members viewing each other), then the earlier view is read again under the lock.
      const counters = await tx.query(
        'SELECT user_id, contact_view, contact_view_other FROM edited_plan_details WHERE user_id IN (?, ?) ORDER BY user_id FOR UPDATE',
        [viewer, member.user_id]
      );
      const theirs = counters.find((c) => String(c.user_id).toLowerCase() === String(member.user_id).toLowerCase());
      const prev = await lastContactRow(tx.query, viewer, member.user_id, true);

      if (prev && Number(prev.viewed) === 1) return { code: 'ALREADY_UNLOCKED' };

      // Plan, expiry, package and balance: the shared membership rules (-1 = unlimited).
      const state = await membership.loadState(tx.query, viewer);
      const ev = await membership.evaluate(tx.query, viewer, 'contact_view', { state, repeated: false });
      if (['NO_ACTIVE_PLAN', 'PLAN_EXPIRED'].includes(ev.code)) return { code: ev.code, ev };
      if (ev.code === 'NOT_INCLUDED') return { code: 'NO_PERMISSION', ev };
      if (!hasContact(details)) return { code: 'CONTACT_UNAVAILABLE' };
      if (ev.code === 'LIMIT_EXHAUSTED') return { code: 'LIMIT_EXHAUSTED', ev };

      const otherUnlimited = (theirs && num(theirs.contact_view_other) === membership.UNLIMITED)
        || membership.toInt((await activePlanLimits(tx.query, member.user_id)).other) === membership.UNLIMITED;
      if (!otherUnlimited && (!theirs || !(num(theirs.contact_view_other) > 0))) {
        await writeContactRow(tx.query, prev, viewer, member, false, 'Contact View Other End');
        return { code: 'MEMBER_LIMIT_REACHED' };
      }
      const memberPlan = await activePlan(tx.query, member.user_id);
      if (!isFree(state.plan) && isFree(memberPlan)) {
        await writeContactRow(tx.query, prev, viewer, member, false, 'free member');
        return { code: 'CONTACT_NOT_SHARED' };
      }

      const charged = await membership.deduct(tx.query, viewer, 'contact_view', ev);
      if (!otherUnlimited) {
        const b = await tx.query(
          'UPDATE edited_plan_details SET contact_view_other = contact_view_other - 1 WHERE user_id = ? AND contact_view_other > 0',
          [member.user_id]
        );
        if (b.affectedRows !== 1) throw new Error('contact counters changed while locked');
      }
      await writeContactRow(tx.query, prev, viewer, member, true, 'done');
      return { code: 'UNLOCKED', remaining: charged.usage.unlimited ? null : charged.usage.remaining, ev: charged };
    });

    if (result.code === 'UNLOCKED') await notify(viewer, member.user_id, 'CONTACT_VIEW_NOTIFICATION_OPERATION', 'Viewed your CONTACT');
    const show = result.code === 'UNLOCKED' || result.code === 'ALREADY_UNLOCKED';
    const extra = { details: show ? details : null };
    if (result.remaining !== undefined) extra.remaining = result.remaining;
    if (['MEMBER_LIMIT_REACHED', 'CONTACT_NOT_SHARED'].includes(result.code)) extra.contactAdmin = true;
    if (['NO_ACTIVE_PLAN', 'PLAN_EXPIRED', 'NO_PERMISSION', 'LIMIT_EXHAUSTED'].includes(result.code)) extra.upgrade = true;
    if (result.ev) Object.assign(extra, planInfo(result.ev));
    return reply(res, result.code, extra);
  } catch (e) {
    logger.error(`[member-access] view contact failed: ${e.message}`);
    return reply(res, 'ERROR', {}, 500);
  }
}

// ------------------------------------------------------------------ POST /requestKundali

async function requestKundali(req, res) {
  try {
    const pair = await resolvePair(req);
    if (pair.code) return reply(res, pair.code, {}, pair.http);
    const { viewer, member } = pair;

    const existing = await kundaliRequest(viewer, member.user_id);
    if (existing === null) return reply(res, 'ERROR', {}, 500);
    if (existing) return reply(res, 'ALREADY_REQUESTED', { requestStatus: existing.status, requestedAt: existing.created_at });
    if (await kundaliAvailable(member.user_id)) return reply(res, 'KUNDALI_AVAILABLE');

    // Needs horoscope access and a horoscope balance to view the Kundali once it arrives (nothing is deducted here).
    const ev = await membership.evaluate(db.query, viewer, 'kundali_request', { repeated: false });
    if (ev.code === 'NO_ACTIVE_PLAN' || ev.code === 'PLAN_EXPIRED') return reply(res, ev.code, { upgrade: true, ...planInfo(ev) });
    if (ev.code === 'NOT_INCLUDED') return reply(res, 'KUNDALI_NO_PERMISSION', { upgrade: true, ...planInfo(ev) });
    if (ev.code === 'LIMIT_EXHAUSTED') return reply(res, 'KUNDALI_LIMIT_EXHAUSTED', { upgrade: true, ...planInfo(ev) });

    // The UNIQUE (requested_by, requested_to) key settles double clicks and parallel calls.
    const r = await db.query(
      `INSERT IGNORE INTO kundali_request (requested_by, requested_to, status, created_at, updated_at)
        VALUES (?, ?, 'pending', NOW(), NOW())`,
      [viewer, member.user_id]
    );
    const row = await kundaliRequest(viewer, member.user_id);
    if (r.affectedRows !== 1) return reply(res, 'ALREADY_REQUESTED', { requestStatus: row && row.status, requestedAt: row && row.created_at });
    await notify(viewer, member.user_id, 'KUNDALI_REQUEST_NOTIFICATION_OPERATION', 'Requested your Kundali');
    return reply(res, 'KUNDALI_REQUESTED', { requestStatus: row ? row.status : 'pending', requestedAt: row ? row.created_at : null });
  } catch (e) {
    logger.error(`[member-access] kundali request failed: ${e.message}`);
    return reply(res, 'ERROR', {}, 500);
  }
}

module.exports = {
  memberProfileAccess, viewMemberContact, requestKundali, callerId, contactDetails, MESSAGES,
  resolvePair, notify, viewerProfile, kundaliAvailable, blocked, clean,
};

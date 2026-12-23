'use strict';

/**
 * Admin review actions and member activity for the admin member profile page and the approval pages.
 * Every route here is JWT + admin (routes/index.js ADMIN_ONLY).
 *
 *   POST /admin/reviewPhoto          { photoId, action: approve | reject | setProfile | delete }
 *   POST /admin/reviewDocument       { kind: horoscope | idProof | paymentSlip, docId, action: approve | reject }
 *   POST /admin/reviewChangeRequest  { kind: email | mobile | whatsapp | gender, requestId }
 *   POST /admin/memberActivity       { id, type?, offset?, limit? }
 *
 * Review rules (the ones the pages always applied, now checked on the server):
 *   - the record is locked (SELECT ... FOR UPDATE) and the change runs in one transaction;
 *   - a record already in the requested state is refused ("already approved"), so a double click
 *     or a second admin cannot process it twice;
 *   - a change request must still be open (change_states = 0), and the new e-mail / phone must not
 *     belong to another member;
 *   - each successful action writes one admin_activity_log row (who, what, which member).
 */
const db = require('../config/database');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { logTableExists } = require('../middleware/adminAudit');
const { Refused, audit, run, markReviewed } = require('../helpers/adminReview');
const centralOutbox = require('../services/centralSync/outbox');
const { CHANGE_EVENTS, DOCUMENT_EVENTS } = require('../services/centralSync/events');

const MEMBER_ID = /^[A-Za-z0-9_@-]{1,64}$/; // generated ids can hold "@" (chr(64))
const NO_PHOTO = 'no_profile_picture_found.jpg';

const ok = (res, message, extra = {}) => send(res, { status: true, success: true, message, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });

function positiveInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// ------------------------------------------------------------------ photos

const PHOTO_ACTIONS = {
  approve: { label: 'Approve Photo', done: 'Photo approved.' },
  reject: { label: 'Reject Photo', done: 'Photo rejected.' },
  setProfile: { label: 'Set Profile Photo', done: 'Profile photo updated.' },
  delete: { label: 'Delete Photo', done: 'Photo deleted.' },
};

async function reviewPhoto(req, res) {
  const photoId = positiveInt(opt(req.input, 'photoId'));
  const action = String(opt(req.input, 'action', ''));
  if (!photoId || !PHOTO_ACTIONS[action]) return fail(res, 'Invalid photo or action.');

  const out = await run(res, async (tx) => {
    const rows = await tx.query('SELECT id, user_ID, user_profile_images AS file, status FROM user_profile_images WHERE id = ? FOR UPDATE', [photoId]);
    if (!rows.length) throw new Refused('This photo no longer exists. The list has been refreshed.');
    const photo = rows[0];
    const status = String(photo.status || 'pending').toLowerCase();
    const member = await tx.query('SELECT user_profile_image FROM user_info WHERE user_id = ? FOR UPDATE', [photo.user_ID]);
    const isProfile = member.length && member[0].user_profile_image === photo.file;

    if (action === 'approve') {
      if (status === 'approved') throw new Refused('This photo is already approved.');
      await tx.query("UPDATE user_profile_images SET status = 'approved', user_profile_images_for_approval = 1 WHERE id = ?", [photoId]);
      await markReviewed(tx, 'user_profile_images', photoId, 'approved', req);
    } else if (action === 'reject') {
      if (status === 'reject') throw new Refused('This photo is already rejected.');
      await tx.query("UPDATE user_profile_images SET status = 'reject', user_profile_images_for_approval = 0 WHERE id = ?", [photoId]);
      await markReviewed(tx, 'user_profile_images', photoId, 'rejected', req);
    } else if (action === 'setProfile') {
      if (status !== 'approved') throw new Refused('Approve the photo before using it as the profile photo.');
      if (isProfile) throw new Refused('This is already the profile photo.');
      await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [photo.file, photo.user_ID]);
    } else {
      await tx.query('DELETE FROM user_profile_images WHERE id = ?', [photoId]);
      // the member must not keep pointing at a photo that is gone
      if (isProfile) await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [NO_PHOTO, photo.user_ID]);
    }
    // approved photo, or approved photo now the profile photo: shared with the central platform
    if (action === 'approve' || action === 'setProfile') {
      await centralOutbox.record(tx, { type: 'PHOTO_APPROVED', userId: photo.user_ID, sourceTable: 'user_profile_images', sourceId: photoId, req });
    }
    return { userId: photo.user_ID };
  });
  if (!out) return undefined;
  await audit(req, '/admin/reviewPhoto', PHOTO_ACTIONS[action].label, 'user_profile_images', out.userId);
  return ok(res, PHOTO_ACTIONS[action].done, { user_id: out.userId });
}

// ------------------------------------------------------------------ documents

const DOCUMENTS = {
  horoscope: { table: 'use_horoscope_upload', name: 'Horoscope' },
  idProof: { table: 'use_id_upload', name: 'Identity proof' },
  paymentSlip: { table: 'use_payment_slip_upload', name: 'Payment slip' },
};

async function reviewDocument(req, res) {
  const kind = DOCUMENTS[String(opt(req.input, 'kind', ''))];
  const docId = positiveInt(opt(req.input, 'docId'));
  const action = String(opt(req.input, 'action', ''));
  if (!kind || !docId || !['approve', 'reject'].includes(action)) return fail(res, 'Invalid document or action.');
  const approve = action === 'approve';

  const out = await run(res, async (tx) => {
    const rows = await tx.query(`SELECT id, user_ID, ID_image, CAST(status AS UNSIGNED) AS status FROM ${kind.table} WHERE id = ? FOR UPDATE`, [docId]);
    if (!rows.length) throw new Refused('This document no longer exists. The list has been refreshed.');
    if (!rows[0].ID_image) throw new Refused('There is no file to review for this record.');
    const current = Number(rows[0].status) === 1;
    if (approve && current) throw new Refused(`${kind.name} is already verified.`);
    if (!approve && !current) throw new Refused(`${kind.name} is already waiting for review (not verified).`);
    await tx.query(`UPDATE ${kind.table} SET status = ? WHERE id = ?`, [approve ? 1 : 0, docId]);
    // verified: approved; "not verified" again: back to waiting for review
    await markReviewed(tx, kind.table, docId, approve ? 'approved' : null, req);
    const event = DOCUMENT_EVENTS[String(opt(req.input, 'kind', ''))];
    if (approve && event) await centralOutbox.record(tx, { type: event, userId: rows[0].user_ID, sourceTable: kind.table, sourceId: docId, req });
    return { userId: rows[0].user_ID };
  });
  if (!out) return undefined;
  await audit(req, '/admin/reviewDocument', `${approve ? 'Verify' : 'Unverify'} ${kind.name}`, kind.table, out.userId);
  return ok(res, approve ? `${kind.name} verified.` : `${kind.name} marked as not verified.`, { user_id: out.userId });
}

// ------------------------------------------------------------------ change requests

const CHANGES = {
  email: { table: 'email_id_update', from: 'old_email_id', to: 'new_email_id', name: 'Email ID' },
  mobile: { table: 'mobile_no_update', from: 'old_mobile_no', to: 'new_mobile_no', name: 'Mobile number', code: true },
  whatsapp: { table: 'whatsapp_no_update', from: 'old_whatsapp_no', to: 'new_whatsapp_no', name: 'WhatsApp number', code: true },
  gender: { table: 'gender_update', from: 'old_gender', to: 'new_gender', name: 'Gender' },
};

async function reviewChangeRequest(req, res) {
  const key = String(opt(req.input, 'kind', ''));
  const kind = CHANGES[key];
  const requestId = positiveInt(opt(req.input, 'requestId'));
  if (!kind || !requestId) return fail(res, 'Invalid change request.');

  const out = await run(res, async (tx) => {
    const cols = `id, user_id, ${kind.from} AS old_value, ${kind.to} AS new_value, CAST(change_states AS UNSIGNED) AS done${kind.code ? ', c_code' : ''}`;
    const rows = await tx.query(`SELECT ${cols} FROM ${kind.table} WHERE id = ? FOR UPDATE`, [requestId]);
    if (!rows.length) throw new Refused('This request no longer exists.');
    const r = rows[0];
    if (Number(r.done) === 1) throw new Refused('This request has already been approved.');
    const value = r.new_value === null || r.new_value === undefined ? '' : String(r.new_value).trim();
    if (!value) throw new Refused('The request has no new value.');
    const member = await tx.query('SELECT user_id FROM user_info WHERE user_id = ? FOR UPDATE', [r.user_id]);
    if (!member.length) throw new Refused('The member of this request no longer exists.');

    if (key === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Refused(`"${value}" is not a valid email address.`);
      const taken = await tx.query('SELECT auth_ID FROM auth_user WHERE auth_email = ? AND auth_ID <> ? LIMIT 1', [value, r.user_id]);
      if (taken.length) throw new Refused(`This email ID is already used by member ${taken[0].auth_ID}.`);
      await tx.query('UPDATE user_info SET user_email = ? WHERE user_id = ?', [value, r.user_id]);
      await tx.query('UPDATE auth_user SET auth_email = ? WHERE auth_ID = ?', [value, r.user_id]);
    } else if (key === 'mobile') {
      const taken = await tx.query('SELECT auth_ID FROM auth_user WHERE auth_phone_no = ? AND auth_ID <> ? LIMIT 1', [value, r.user_id]);
      if (taken.length) throw new Refused(`This mobile number is already used by member ${taken[0].auth_ID}.`);
      await tx.query('UPDATE user_info SET user_phone_no = ?, country_code = COALESCE(?, country_code) WHERE user_id = ?', [value, r.c_code || null, r.user_id]);
      await tx.query('UPDATE auth_user SET auth_phone_no = ? WHERE auth_ID = ?', [value, r.user_id]);
    } else if (key === 'whatsapp') {
      const taken = await tx.query('SELECT user_id FROM user_info WHERE user_whatsapp_no = ? AND user_id <> ? LIMIT 1', [value, r.user_id]);
      if (taken.length) throw new Refused(`This WhatsApp number is already used by member ${taken[0].user_id}.`);
      await tx.query('UPDATE user_info SET user_whatsapp_no = ?, whats_app_c_code = COALESCE(?, whats_app_c_code) WHERE user_id = ?', [value, r.c_code || null, r.user_id]);
    } else {
      if (!['Male', 'Female'].includes(value)) throw new Refused(`"${value}" is not a valid gender.`);
      await tx.query('UPDATE user_info SET user_gender = ? WHERE user_id = ?', [value, r.user_id]);
    }
    // as before: every open request of this kind for the member is closed
    await tx.query(`UPDATE ${kind.table} SET change_states = 1 WHERE user_id = ? AND change_states = 0`, [r.user_id]);
    await markReviewed(tx, kind.table, requestId, 'approved', req);
    await centralOutbox.record(tx, { type: CHANGE_EVENTS[key], userId: r.user_id, sourceTable: kind.table, sourceId: requestId, req });
    return { userId: r.user_id, oldValue: r.old_value, newValue: value };
  });
  if (!out) return undefined;
  await audit(req, '/admin/reviewChangeRequest', `Approve ${kind.name} Change`, kind.table, out.userId);
  return ok(res, `${kind.name} changed for member ${out.userId}.`, { user_id: out.userId, old_value: out.oldValue, new_value: out.newValue, type: kind.name });
}

// ------------------------------------------------------------------ member activity

const PERSON = (alias, col) =>
  `LEFT JOIN user_info ${alias} ON ${alias}.user_id = ${col}`;
const PERSON_COLS = (alias) =>
  `${alias}.user_full_name AS other_name, ${alias}.user_gender AS other_gender, ${alias}.user_profile_image AS other_photo`;

/**
 * Each activity: how to count it and how to list it for member ?. `other` is the member on the other side.
 * Dates are returned as stored (ISO strings or "Y-m-d H:i:s"); the page formats them.
 */
const ACTIVITY = {
  views_received: { label: 'Viewed this profile', group: 'Profile views', table: 'user_activities_for_view_profile', mine: 'viewed_profile_id', other: 'profile_view_by_profile_id', date: 'created_At' },
  views_sent: { label: 'Profiles viewed', group: 'Profile views', table: 'user_activities_for_view_profile', mine: 'profile_view_by_profile_id', other: 'viewed_profile_id', date: 'created_At' },
  likes_received: { label: 'Interests received', group: 'Interests (likes)', table: 'user_like', mine: 'liked_profile', other: 'liked_by_profile_id', date: 'created_At', where: 'isLiked = 1' },
  likes_sent: { label: 'Interests sent', group: 'Interests (likes)', table: 'user_like', mine: 'liked_by_profile_id', other: 'liked_profile', date: 'created_At', where: 'isLiked = 1' },
  shortlisted_by: { label: 'Shortlisted by', group: 'Shortlists', table: 'user_activities_for_shortlisted_profile', mine: 'shortlist_user_id', other: 'shortlisted_by_user_id', date: 'created_At' },
  shortlisted: { label: 'Shortlisted', group: 'Shortlists', table: 'user_activities_for_shortlisted_profile', mine: 'shortlisted_by_user_id', other: 'shortlist_user_id', date: 'created_At' },
  contacts_viewed: { label: 'Contacts viewed', group: 'Contact details', table: 'user_activities_for_contact_details', mine: 'profile_view_by_profile_id', other: 'viewed_profile_id', date: 'created_At', where: 'viewed_contact = 1', note: 'contact_view_reason' },
  contact_viewed_by: { label: 'Contact viewed by', group: 'Contact details', table: 'user_activities_for_contact_details', mine: 'viewed_profile_id', other: 'profile_view_by_profile_id', date: 'created_At', where: 'viewed_contact = 1', note: 'contact_view_reason' },
  horoscopes_viewed: { label: 'Horoscopes viewed', group: 'Horoscope', table: 'user_activities_for_horoscope_details', mine: 'profile_view_by_profile_id', other: 'viewed_profile_id', date: 'created_At', where: "viewed_horoscope = '1'" },
  horoscope_viewed_by: { label: 'Horoscope viewed by', group: 'Horoscope', table: 'user_activities_for_horoscope_details', mine: 'viewed_profile_id', other: 'profile_view_by_profile_id', date: 'created_At', where: "viewed_horoscope = '1'" },
  kundali_sent: { label: 'Kundali requests sent', group: 'Horoscope', table: 'kundali_request', mine: 'requested_by', other: 'requested_to', date: 'created_at', note: 'status' },
  kundali_received: { label: 'Kundali requests received', group: 'Horoscope', table: 'kundali_request', mine: 'requested_to', other: 'requested_by', date: 'created_at', note: 'status' },
  chats: { label: 'Chats', group: 'Chat', custom: 'chats' },
  blocked: { label: 'Blocked / ignored', group: 'Blocked', custom: 'blocked' },
  blocked_by: { label: 'Blocked / ignored by', group: 'Blocked', custom: 'blockedBy' },
  logins: { label: 'Login history', group: 'Account', custom: 'logins' },
  admin_actions: { label: 'Admin actions', group: 'Account', custom: 'adminActions' },
};

async function blockList(id) {
  const rows = await db.query('SELECT user_block_list FROM user_activities WHERE user_id = ? LIMIT 1', [id]);
  if (!rows.length || !rows[0].user_block_list) return [];
  return [...new Set(String(rows[0].user_block_list).split(',').map((s) => s.trim()).filter(Boolean))];
}

async function countOf(type, id) {
  const a = ACTIVITY[type];
  if (!a.custom) {
    const r = await db.query(`SELECT COUNT(*) AS n FROM ${a.table} WHERE ${a.mine} = ?${a.where ? ` AND ${a.where}` : ''}`, [id]);
    return Number(r[0].n);
  }
  if (a.custom === 'chats') {
    const r = await db.query('SELECT COUNT(*) AS n FROM chat_connection_details WHERE requested_by = ? OR requested_to = ?', [id, id]);
    return Number(r[0].n);
  }
  if (a.custom === 'blocked') return (await blockList(id)).length;
  if (a.custom === 'blockedBy') {
    const r = await db.query('SELECT COUNT(*) AS n FROM user_activities WHERE user_id <> ? AND FIND_IN_SET(?, REPLACE(user_block_list, \' \', \'\'))', [id, id]);
    return Number(r[0].n);
  }
  if (a.custom === 'logins') {
    const r = await db.query('SELECT COUNT(*) AS n FROM login_activity WHERE user_id = ?', [id]);
    return Number(r[0].n);
  }
  const ready = await logTableExists();
  if (!ready) return 0;
  const r = await db.query('SELECT COUNT(*) AS n FROM admin_activity_log WHERE target_user_id = ?', [id]);
  return Number(r[0].n);
}

async function listOf(type, id, offset, limit) {
  const a = ACTIVITY[type];
  if (!a.custom) {
    return db.query(
      `SELECT t.id, t.${a.other} AS other_id, t.${a.date} AS at${a.note ? `, t.${a.note} AS note` : ''}, ${PERSON_COLS('o')}
         FROM ${a.table} t ${PERSON('o', `t.${a.other}`)}
        WHERE t.${a.mine} = ?${a.where ? ` AND t.${a.where}` : ''}
        ORDER BY t.id DESC LIMIT ? OFFSET ?`,
      [id, limit, offset]
    );
  }
  if (a.custom === 'chats') {
    return db.query(
      `SELECT c.id, IF(c.requested_by = ?, c.requested_to, c.requested_by) AS other_id, c.created_At AS at,
          IF(c.block_status = 1, 'Blocked', IF(c.requested_by = ?, 'Started by this member', 'Started by the other member')) AS note,
          (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_room_id = c.connection_id) AS messages, ${PERSON_COLS('o')}
         FROM chat_connection_details c ${PERSON('o', 'IF(c.requested_by = ?, c.requested_to, c.requested_by)')}
        WHERE c.requested_by = ? OR c.requested_to = ?
        ORDER BY c.id DESC LIMIT ? OFFSET ?`,
      [id, id, id, id, id, limit, offset]
    );
  }
  if (a.custom === 'blocked') {
    const ids = (await blockList(id)).slice(offset, offset + limit);
    if (!ids.length) return [];
    const people = await db.query(`SELECT user_id, ${PERSON_COLS('u')} FROM user_info u WHERE u.user_id IN (${ids.map(() => '?').join(', ')})`, ids);
    const byId = new Map(people.map((p) => [p.user_id, p]));
    return ids.map((o, i) => ({ id: i + offset + 1, other_id: o, at: null, ...(byId.get(o) || {}) }));
  }
  if (a.custom === 'blockedBy') {
    return db.query(
      `SELECT a.id, a.user_id AS other_id, NULL AS at, ${PERSON_COLS('o')}
         FROM user_activities a ${PERSON('o', 'a.user_id')}
        WHERE a.user_id <> ? AND FIND_IN_SET(?, REPLACE(a.user_block_list, ' ', ''))
        ORDER BY a.id DESC LIMIT ? OFFSET ?`,
      [id, id, limit, offset]
    );
  }
  if (a.custom === 'logins') {
    return db.query(
      `SELECT id, login_date_time AS at, logout_date_time AS until, CAST(current_login_states AS UNSIGNED) AS online
         FROM login_activity WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
      [id, limit, offset]
    );
  }
  if (!(await logTableExists())) return [];
  return db.query(
    `SELECT id, created_at AS at, admin_user_id AS admin, admin_role AS role, action, action_type AS note, table_name
       FROM admin_activity_log WHERE target_user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
    [id, limit, offset]
  );
}

async function memberActivity(req, res) {
  const id = String(opt(req.input, 'id', '') ?? '').trim();
  if (!MEMBER_ID.test(id)) return fail(res, 'Invalid member ID');
  const type = String(opt(req.input, 'type', ''));

  if (!type) {
    const keys = Object.keys(ACTIVITY);
    const counts = await Promise.all(keys.map((k) => countOf(k, id)));
    return ok(res, 'Activity counts', {
      types: keys.map((k, i) => ({ key: k, label: ACTIVITY[k].label, group: ACTIVITY[k].group, count: counts[i] })),
    });
  }
  if (!ACTIVITY[type]) return fail(res, 'Unknown activity type');
  const limit = Math.min(100, positiveInt(opt(req.input, 'limit')) || 20);
  const offset = Math.max(0, Number.parseInt(opt(req.input, 'offset', 0), 10) || 0);
  const [total, rows] = await Promise.all([countOf(type, id), listOf(type, id, offset, limit)]);
  return ok(res, `${rows.length} records`, { type, total, offset, limit, data: rows });
}

// ------------------------------------------------------------------ contact change by an admin

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[0-9]{6,15}$/;

/**
 * POST /admin/updateMemberContact { id, kind: email | phone, value, countryCode? }
 * The admin "Update Phone / Email" dialog: checked for format and for other members using the
 * value, then auth_user, user_info (and the plan rows' copy of the e-mail) change together.
 */
async function updateMemberContact(req, res) {
  const id = String(opt(req.input, 'id', '') ?? '').trim();
  const kind = String(opt(req.input, 'kind', ''));
  const value = String(opt(req.input, 'value', '') ?? '').trim();
  const code = String(opt(req.input, 'countryCode', '') ?? '').replace(/^\+/, '').trim();
  if (!MEMBER_ID.test(id) || !['email', 'phone'].includes(kind)) return fail(res, 'Invalid request.');
  if (kind === 'email' && !EMAIL.test(value)) return fail(res, 'Enter a valid email address.');
  if (kind === 'phone' && !PHONE.test(value)) return fail(res, 'Enter a valid phone number: digits only, 6 to 15 digits.');
  if (kind === 'phone' && code && !/^[0-9]{1,4}$/.test(code)) return fail(res, 'Invalid country code.');

  const out = await run(res, async (tx) => {
    const rows = await tx.query(
      'SELECT u.user_id, u.user_email, u.user_phone_no, u.country_code FROM user_info u WHERE u.user_id = ? FOR UPDATE',
      [id]
    );
    if (!rows.length) throw new Refused('Member not found.');
    const auth = await tx.query('SELECT auth_email, auth_phone_no FROM auth_user WHERE auth_ID = ? FOR UPDATE', [id]);
    if (!auth.length) throw new Refused('This member has no login account.');
    if (kind === 'email') {
      if (String(auth[0].auth_email || '').toLowerCase() === value.toLowerCase()) throw new Refused('This is already the member\'s email address.');
      const taken = await tx.query('SELECT auth_ID FROM auth_user WHERE auth_email = ? AND auth_ID <> ? LIMIT 1', [value, id]);
      if (taken.length) throw new Refused(`This email address is already used by member ${taken[0].auth_ID}.`);
      await tx.query('UPDATE auth_user SET auth_email = ? WHERE auth_ID = ?', [value, id]);
      await tx.query('UPDATE user_info SET user_email = ? WHERE user_id = ?', [value, id]);
      await tx.query('UPDATE user_plan_deatils SET user_email = ? WHERE user_id = ?', [value, id]);
      await centralOutbox.record(tx, { type: 'EMAIL_UPDATED', userId: id, sourceTable: 'user_info', sourceId: id, req });
      return { old: auth[0].auth_email };
    }
    if (String(auth[0].auth_phone_no || '') === value && (!code || String(rows[0].country_code || '') === code)) {
      throw new Refused('This is already the member\'s phone number.');
    }
    const taken = await tx.query('SELECT auth_ID FROM auth_user WHERE auth_phone_no = ? AND auth_ID <> ? LIMIT 1', [value, id]);
    if (taken.length) throw new Refused(`This phone number is already used by member ${taken[0].auth_ID}.`);
    await tx.query('UPDATE auth_user SET auth_phone_no = ? WHERE auth_ID = ?', [value, id]);
    await tx.query('UPDATE user_info SET user_phone_no = ?, country_code = COALESCE(NULLIF(?, \'\'), country_code) WHERE user_id = ?', [value, code, id]);
    await centralOutbox.record(tx, { type: 'MOBILE_UPDATED', userId: id, sourceTable: 'user_info', sourceId: id, req });
    return { old: auth[0].auth_phone_no };
  });
  if (!out) return undefined;
  await audit(req, '/admin/updateMemberContact', kind === 'email' ? 'Change Email' : 'Change Phone', 'user_info', id);
  return ok(res, kind === 'email' ? 'Email address updated.' : 'Phone number updated.', { old_value: out.old, new_value: value });
}

module.exports = {
  reviewPhoto,
  reviewDocument,
  reviewChangeRequest,
  memberActivity,
  updateMemberContact,
  _internal: { ACTIVITY, PHOTO_ACTIONS, DOCUMENTS, CHANGES },
};

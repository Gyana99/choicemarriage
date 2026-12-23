'use strict';

/**
 * Member side of the approval requests (member token; the profile is the token's own).
 *
 *   POST /member/requests        every request of the member with its review state and reason
 *   POST /member/changeRequest   { kind: email|mobile|whatsapp|gender, value, code? }
 *
 * States, from the same columns the admin queues use (approvalsController.statusSql):
 *   not_submitted | pending | approved | rejected (reason in `note`; the member may send again).
 * A change request is applied by the admin's approval only (memberReviewController); here it is
 * validated with the same rules the approval checks, so a request that cannot be approved is
 * refused at once. One open request per kind: a second one is refused until the first is reviewed.
 */
const db = require('../config/database');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { columnsExist } = require('../helpers/optionalColumns');
const { profileIdOf } = require('../helpers/memberIdentity');
const { REVIEW_COLS } = require('../helpers/adminReview');
const storySvc = require('../services/successStoryService');

const ok = (res, extra = {}) => send(res, { status: true, success: true, ...extra });
const fail = (res, message, extra = {}, code = 200) => send(res, { status: false, success: false, message, ...extra }, code);

const DOCS = {
  idProof: { table: 'use_id_upload', name: 'ID proof' },
  horoscope: { table: 'use_horoscope_upload', name: 'Horoscope' },
  paymentSlip: { table: 'use_payment_slip_upload', name: 'Income proof' },
};
const CHANGES = {
  email: { table: 'email_id_update', from: 'old_email_id', to: 'new_email_id', name: 'Email ID' },
  mobile: { table: 'mobile_no_update', from: 'old_mobile_no', to: 'new_mobile_no', name: 'Mobile number', code: true },
  whatsapp: { table: 'whatsapp_no_update', from: 'old_whatsapp_no', to: 'new_whatsapp_no', name: 'WhatsApp number', code: true },
  gender: { table: 'gender_update', from: 'old_gender', to: 'new_gender', name: 'Gender' },
};
const EMAIL = /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/;

const iso = (v) => (v instanceof Date ? v.toISOString() : v || null);

async function me(req, res) {
  const id = await profileIdOf(req);
  if (!id) {
    fail(res, 'Please sign in with your member account.', {}, 403);
    return null;
  }
  return id;
}

// ------------------------------------------------------------------ status

async function documentState(kind, id) {
  const review = await columnsExist(kind.table, REVIEW_COLS);
  const dated = await columnsExist(kind.table, ['created_At']);
  const rows = await db.query(
    `SELECT id, CAST(status AS UNSIGNED) AS verified${review ? ', review_status, review_note, reviewed_at' : ''}${dated ? ', created_At' : ''}
       FROM ${kind.table} WHERE user_ID = ? AND \`delete\` = 1 ORDER BY id DESC LIMIT 1`,
    [id]
  );
  if (!rows.length) return { state: 'not_submitted', name: kind.name };
  const r = rows[0];
  const state = Number(r.verified) === 1 ? 'approved' : review && r.review_status === 'rejected' ? 'rejected' : 'pending';
  return {
    state,
    name: kind.name,
    submittedAt: iso(r.created_At),
    reviewedAt: state === 'pending' ? null : iso(r.reviewed_at),
    note: state === 'rejected' ? r.review_note || null : null,
  };
}

async function changeState(kind, id, user) {
  const review = await columnsExist(kind.table, REVIEW_COLS);
  const rows = await db.query(
    `SELECT id, ${kind.from} AS old_value, ${kind.to} AS new_value${kind.code ? ', c_code' : ''}, CAST(change_states AS UNSIGNED) AS done,
            created_At${review ? ', review_status, review_note, reviewed_at' : ''}
       FROM ${kind.table} WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
    [id]
  );
  const current = {
    email: user.user_email,
    mobile: user.user_phone_no,
    whatsapp: user.user_whatsapp_no,
    gender: user.user_gender,
  }[Object.keys(CHANGES).find((k) => CHANGES[k] === kind)];
  const base = { name: kind.name, current: current || null };
  if (!rows.length) return { ...base, state: 'not_submitted' };
  const r = rows[0];
  const state = Number(r.done) === 0 ? 'pending' : review && r.review_status === 'rejected' ? 'rejected' : 'approved';
  return {
    ...base,
    state,
    requested: r.new_value,
    code: kind.code ? r.c_code || null : undefined,
    previous: r.old_value,
    submittedAt: iso(r.created_At),
    reviewedAt: state === 'pending' ? null : iso(r.reviewed_at),
    note: state === 'rejected' ? r.review_note || null : null,
  };
}

async function requests(req, res) {
  const id = await me(req, res);
  if (!id) return undefined;
  const users = await db.query(
    'SELECT user_id, user_status, user_email, user_phone_no, country_code, user_whatsapp_no, whats_app_c_code, user_gender FROM user_info WHERE user_id = ? LIMIT 1',
    [id]
  );
  if (!users.length) return fail(res, 'Your profile was not found.');
  const user = users[0];

  const documents = {};
  for (const [k, kind] of Object.entries(DOCS)) documents[k] = await documentState(kind, id);

  const changes = {};
  for (const [k, kind] of Object.entries(CHANGES)) changes[k] = await changeState(kind, id, user);

  // photos: state of each upload; rejected ones carry the reason
  const photoReview = await columnsExist('user_profile_images', ['review_note', 'reviewed_at']);
  const photos = await db.query(
    `SELECT id, user_profile_images AS file, status, created_At${photoReview ? ', review_note, reviewed_at' : ''}
       FROM user_profile_images WHERE user_ID = ? ORDER BY id DESC LIMIT 50`,
    [id]
  );
  const photoState = (s) => (s === 'approved' ? 'approved' : s === 'reject' ? 'rejected' : 'pending');
  const photoList = photos.map((p) => ({
    id: p.id,
    file: p.file,
    state: photoState(p.status),
    submittedAt: iso(p.created_At),
    reviewedAt: photoState(p.status) === 'pending' ? null : iso(p.reviewed_at),
    note: photoState(p.status) === 'rejected' ? p.review_note || null : null,
  }));

  // account deletion request
  const delReview = await columnsExist('user_delete_request', REVIEW_COLS);
  const del = await db.query(
    `SELECT request_id, user_cause, CAST(states AS UNSIGNED) AS states, created_At${delReview ? ', review_status, review_note, reviewed_at' : ''}
       FROM user_delete_request WHERE user_id = ? ORDER BY request_id DESC LIMIT 1`,
    [id]
  );
  let deleteRequest = { state: 'not_submitted' };
  if (del.length) {
    const d = del[0];
    const state = Number(d.states) === 1 ? 'approved' : delReview && d.review_status === 'rejected' ? 'rejected' : 'pending';
    deleteRequest = {
      state,
      reason: d.user_cause,
      submittedAt: iso(d.created_At),
      reviewedAt: state === 'pending' ? null : iso(d.reviewed_at),
      note: state === 'rejected' ? d.review_note || null : null,
    };
  }

  // success stories the member sent
  const storyReview = await columnsExist('success_story_by_user', REVIEW_COLS);
  const stories = await db.query(
    `SELECT s.id, s.partner_name, s.marriage_date, s.created_At, ${storySvc.approvalSql(storyReview)} AS approval, CAST(s.status AS UNSIGNED) AS published
            ${storyReview ? ', s.review_note, s.reviewed_at' : ''}
       FROM success_story_by_user s WHERE s.login_id = ? ORDER BY s.id DESC LIMIT 10`,
    [id]
  );

  return ok(res, {
    profile: { id, status: user.user_status === 'Approved' ? 'approved' : 'pending' },
    documents,
    changes,
    photos: {
      total: photoList.length,
      pending: photoList.filter((p) => p.state === 'pending').length,
      approved: photoList.filter((p) => p.state === 'approved').length,
      rejected: photoList.filter((p) => p.state === 'rejected').length,
      items: photoList,
    },
    deleteRequest,
    stories: stories.map((s) => ({
      id: s.id,
      partner: s.partner_name,
      marriageDate: s.marriage_date,
      submittedAt: iso(s.created_At),
      state: s.approval,
      published: Number(s.published) === 1,
      note: s.approval === 'rejected' ? s.review_note || null : null,
    })),
  });
}

// ------------------------------------------------------------------ change request

async function changeRequest(req, res) {
  const id = await me(req, res);
  if (!id) return undefined;
  const key = String(opt(req.input, 'kind', ''));
  const kind = CHANGES[key];
  if (!kind) return fail(res, 'Unknown change request.');
  let value = String(opt(req.input, 'value', '') ?? '').trim();
  let code = String(opt(req.input, 'code', '') ?? '').trim().replace(/^\+/, '');

  try {
    const out = await db.transaction(async (tx) => {
      const users = await tx.query(
        `SELECT u.user_id, u.user_email, u.user_gender, u.user_whatsapp_no, u.whats_app_c_code, u.country_code,
                COALESCE(a.auth_phone_no, u.user_phone_no) AS phone
           FROM user_info u LEFT JOIN auth_user a ON a.auth_ID = u.user_id WHERE u.user_id = ? FOR UPDATE`,
        [id]
      );
      if (!users.length) return { error: 'Your profile was not found.' };
      const u = users[0];
      const current = { email: u.user_email, mobile: u.phone, whatsapp: u.user_whatsapp_no, gender: u.user_gender }[key];

      const open = await tx.query(`SELECT ${kind.to} AS v FROM ${kind.table} WHERE user_id = ? AND CAST(change_states AS UNSIGNED) = 0 ORDER BY id DESC LIMIT 1`, [id]);
      if (open.length) {
        return { error: `Your ${kind.name.toLowerCase()} change to "${open[0].v}" is already waiting for review. You can ask again after it is reviewed.`, pending: true };
      }

      if (key === 'gender') {
        if (!['Male', 'Female'].includes(u.user_gender)) return { error: 'Your current gender is not set. Please contact support.' };
        value = u.user_gender === 'Male' ? 'Female' : 'Male';
      } else if (key === 'email') {
        value = value.toLowerCase();
        if (!value || value.length > 100 || !EMAIL.test(value)) return { error: 'Please enter a valid email address.', field: 'value' };
        if (String(current || '').toLowerCase() === value) return { error: 'This is already your email address.', field: 'value' };
        const taken = await tx.query('SELECT 1 FROM auth_user WHERE auth_email = ? AND auth_ID <> ? UNION SELECT 1 FROM user_info WHERE user_email = ? AND user_id <> ? LIMIT 1', [value, id, value, id]);
        if (taken.length) return { error: 'This email address is already registered with another profile.', field: 'value' };
      } else {
        value = value.replace(/[\s-]/g, '');
        if (!/^\d{1,4}$/.test(code)) return { error: 'Please choose the country code.', field: 'code' };
        const country = await tx.query('SELECT 1 FROM country WHERE phonecode = ? OR phonecode = ? LIMIT 1', [code, `+${code}`]);
        if (!country.length) return { error: 'Please choose a valid country code.', field: 'code' };
        const len = code === '91' ? /^[6-9]\d{9}$/ : /^\d{6,15}$/;
        if (!len.test(value)) return { error: code === '91' ? 'Please enter a valid 10-digit mobile number.' : 'Please enter a valid number (6 to 15 digits).', field: 'value' };
        const currentCode = key === 'mobile' ? u.country_code : u.whats_app_c_code;
        if (String(current || '') === value && String(currentCode || '91').replace(/^\+/, '') === code) {
          return { error: `This is already your ${kind.name.toLowerCase()}.`, field: 'value' };
        }
        const taken =
          key === 'mobile'
            ? await tx.query('SELECT 1 FROM auth_user WHERE auth_phone_no = ? AND auth_ID <> ? LIMIT 1', [value, id])
            : await tx.query('SELECT 1 FROM user_info WHERE user_whatsapp_no = ? AND user_id <> ? LIMIT 1', [value, id]);
        if (taken.length) return { error: `This number is already registered with another profile.`, field: 'value' };
      }

      const cols = ['user_id', kind.from, kind.to, 'change_states'];
      const vals = [id, current === null || current === undefined ? '' : String(current), value, 0];
      if (kind.code) {
        cols.push('c_code');
        vals.push(code);
      }
      if (await columnsExist(kind.table, ['created_At'])) cols.push('created_At');
      const r = await tx.query(
        `INSERT INTO ${kind.table} (${cols.join(', ')}) VALUES (${vals.map(() => '?').join(', ')}${cols.includes('created_At') ? ', NOW()' : ''})`,
        vals
      );
      return { id: r.insertId, previous: current, requested: value };
    });
    if (out.error) return fail(res, out.error, { pending: !!out.pending, field: out.field || null });
    return ok(res, {
      message: `Your ${kind.name.toLowerCase()} change request has been sent. It will show on your profile after our team approves it.`,
      request: { id: out.id, kind: key, state: 'pending', previous: out.previous, requested: out.requested, code: kind.code ? code : undefined },
    });
  } catch (e) {
    return fail(res, 'The request could not be sent. Please try again.');
  }
}

module.exports = { requests, changeRequest, _internal: { CHANGES, DOCS } };

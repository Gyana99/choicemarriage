'use strict';

/**
 * Member profile: View Contact / Request for Kundali (/memberProfileAccess, /viewMemberContact,
 * /requestKundali). Runs against the TEST database; every row it creates is removed afterwards.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const { createApp } = require('../../src/app');

const app = createApp();
const tag = `mt${Date.now().toString(36)}`;
const id = (n) => `${tag}_${n}`;
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const memberToken = (profile) => token({ user_id: profile, role: 'user', loginFrom: 'FontendApplication' });
const adminToken = token({ user_id: 'admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });

const post = (url, body, t) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  return r.send(body);
};

const PAID_PLAN = `${tag}_paid`;
const NOCONTACT_PLAN = `${tag}_nocontact`;
let FREE_PLAN;
let seq = 0;
const phones = {};
const nextPhone = () => `8${String(Date.now() % 1e6).padStart(6, '0')}${String(seq++).padStart(3, '0')}`;

async function addMember(n, { plan = 'free', live = true, contact = 5, other = 5, horscope = 5, phone = nextPhone(), email, whatsapp = '9000000002', privacy = 'public' } = {}) {
  const pid = id(n);
  phones[pid] = phone;
  const planId = plan === 'paid' ? PAID_PLAN : plan === 'nocontact' ? NOCONTACT_PLAN : FREE_PLAN;
  const planType = plan === 'paid' ? `${tag}Paid` : plan === 'nocontact' ? `${tag}NoContact` : 'Free';
  await db.query("INSERT INTO auth_user (auth_ID, auth_name, auth_email, auth_phone_no) VALUES (?, ?, ?, ?)", [pid, n, `${pid}@example.test`, phone]);
  await db.query(
    `INSERT INTO user_info (user_id, user_fname, user_lname, user_email, user_whatsapp_no, user_phone_no, user_status, status, user_privacy, marriage_status)
      VALUES (?, ?, 'Test', ?, ?, ?, 'Approved', 1, ?, 0)`,
    [pid, n, email === undefined ? `${pid}@example.test` : email, whatsapp, phone, privacy]
  );
  await db.query("INSERT INTO user_locations (user_ID, user_Address) VALUES (?, 'Test address')", [pid]);
  if (plan !== 'none') {
    await db.query(
      `INSERT INTO user_plan_deatils (user_id, user_plan_type, user_plan_id, plan_ending_date, active_status)
        VALUES (?, ?, ?, ?, 1)`,
      [pid, planType, planId, live ? '2099-01-01 00:00:00' : '2000-01-01 00:00:00']
    );
  }
  await db.query(
    'INSERT INTO edited_plan_details (user_id, contact_view, contact_view_other, horscope) VALUES (?, ?, ?, ?)',
    [pid, contact, other, horscope]
  );
  return pid;
}

const counters = async (pid) => (await db.query('SELECT contact_view, contact_view_other, horscope FROM edited_plan_details WHERE user_id = ?', [pid]))[0];
const contactRows = async (a, b) => db.query(
  'SELECT CAST(viewed_contact AS UNSIGNED) AS viewed, contact_view_reason FROM user_activities_for_contact_details WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ?', [a, b]
);
const view = (viewer, member) => post('/viewMemberContact', { viewid: member }, memberToken(viewer));
const status = (viewer, member) => post('/memberProfileAccess', { viewid: member }, memberToken(viewer));
const ask = (viewer, member) => post('/requestKundali', { viewid: member }, memberToken(viewer));

beforeAll(async () => {
  const free = await db.query("SELECT membership_plan_id FROM membership_plan WHERE membership_plan_type = 'Free' LIMIT 1");
  FREE_PLAN = free[0].membership_plan_id;
  await db.query(
    `INSERT INTO membership_plan (membership_plan_id, membership_plan_type, membership_plan_name, membership_plan_no_of_contact, membership_plan_no_of_horscope)
      VALUES (?, ?, 'Test paid', 5, 5), (?, ?, 'Test no contact', 0, 0)`,
    [PAID_PLAN, `${tag}Paid`, NOCONTACT_PLAN, `${tag}NoContact`]
  );
});

afterAll(async () => {
  const like = `${tag}%`;
  await db.query('DELETE FROM user_activities_for_contact_details WHERE profile_view_by_profile_id LIKE ?', [like]);
  await db.query('DELETE FROM notification WHERE notify_by_id LIKE ?', [like]);
  await db.query('DELETE FROM kundali_request WHERE requested_by LIKE ?', [like]);
  await db.query('DELETE FROM use_horoscope_upload WHERE user_ID LIKE ?', [like]);
  await db.query('DELETE FROM user_activities_for_profile_privacy WHERE request_by_profile_id LIKE ?', [like]);
  for (const t of ['edited_plan_details', 'user_plan_deatils']) await db.query(`DELETE FROM ${t} WHERE user_id LIKE ?`, [like]);
  await db.query('DELETE FROM user_locations WHERE user_ID LIKE ?', [like]);
  await db.query('DELETE FROM user_info WHERE user_id LIKE ?', [like]);
  await db.query('DELETE FROM auth_user WHERE auth_ID LIKE ?', [like]);
  await db.query('DELETE FROM membership_plan WHERE membership_plan_id LIKE ?', [like]);
  await db.close();
});

describe('View Contact', () => {
  test('no token, admin token and own profile are refused', async () => {
    const m = await addMember('auth_m');
    expect((await post('/viewMemberContact', { viewid: m })).status).toBe(401);
    expect((await post('/viewMemberContact', { viewid: m }, adminToken)).status).toBe(403);
    expect((await view(m, m)).body.code).toBe('INVALID');
  });

  test('1. without an active plan', async () => {
    const v = await addMember('noplan_v', { plan: 'none' });
    const m = await addMember('noplan_m');
    const r = await view(v, m);
    expect(r.body).toMatchObject({ success: false, code: 'NO_ACTIVE_PLAN', upgrade: true, details: null });
    expect(await counters(m)).toMatchObject({ contact_view_other: 5 });
  });

  test('2. with an expired plan', async () => {
    const v = await addMember('expired_v', { live: false });
    const m = await addMember('expired_m');
    expect((await view(v, m)).body).toMatchObject({ code: 'PLAN_EXPIRED', upgrade: true });
    expect(await counters(v)).toMatchObject({ contact_view: 5 });
  });

  test('4. plan without contact permission', async () => {
    const v = await addMember('perm_v', { plan: 'nocontact', contact: 0 });
    const m = await addMember('perm_m');
    expect((await view(v, m)).body).toMatchObject({ code: 'NO_PERMISSION', upgrade: true });
  });

  test('5. contact view limit used up', async () => {
    const v = await addMember('limit_v', { contact: 0 });
    const m = await addMember('limit_m');
    expect((await view(v, m)).body).toMatchObject({ code: 'LIMIT_EXHAUSTED', upgrade: true, details: null });
    expect(await counters(m)).toMatchObject({ contact_view_other: 5 });
  });

  test('3, 6, 7. first view deducts once; a repeat view is free', async () => {
    const v = await addMember('ok_v');
    const m = await addMember('ok_m');

    const before = await status(v, m);
    expect(before.body.contact).toEqual({ state: 'locked', details: null }); // nothing before it is unlocked
    expect(JSON.stringify(before.body)).not.toContain(phones[m]);

    const first = await view(v, m);
    expect(first.body).toMatchObject({ success: true, code: 'UNLOCKED', remaining: 4 });
    expect(first.body.details).toMatchObject({ mobile: phones[m], whatsapp: '9000000002', email: `${m}@example.test`, address: 'Test address' });
    expect(await counters(v)).toMatchObject({ contact_view: 4 });
    expect(await counters(m)).toMatchObject({ contact_view_other: 4 });
    expect(await contactRows(v, m)).toEqual([{ viewed: 1, contact_view_reason: 'done' }]);
    const note = await db.query("SELECT notify_type, notify_url FROM notification WHERE notify_by_id = ? AND notify_to_id = ?", [v, m]);
    expect(note).toEqual([{ notify_type: 'CONTACT_VIEW_NOTIFICATION_OPERATION', notify_url: `/v1/member-profile/${v}` }]);

    const again = await view(v, m);
    expect(again.body).toMatchObject({ success: true, code: 'ALREADY_UNLOCKED' });
    expect(again.body.details.mobile).toBe(phones[m]);
    expect(await counters(v)).toMatchObject({ contact_view: 4 });
    expect(await counters(m)).toMatchObject({ contact_view_other: 4 });
    expect((await contactRows(v, m)).length).toBe(1);

    expect((await status(v, m)).body.contact).toMatchObject({ state: 'unlocked', details: { mobile: phones[m] } });
  });

  test('8. member without contact details: message, nothing deducted', async () => {
    const v = await addMember('none_v');
    const m = await addMember('none_m', { phone: null, whatsapp: null, email: '' });
    expect((await view(v, m)).body).toMatchObject({ code: 'CONTACT_UNAVAILABLE', details: null });
    expect(await counters(v)).toMatchObject({ contact_view: 5 });
  });

  test('member whose own contact limit is used up: contact admin, nothing deducted', async () => {
    const v = await addMember('other_v');
    const m = await addMember('other_m', { other: 0 });
    expect((await view(v, m)).body).toMatchObject({ code: 'MEMBER_LIMIT_REACHED', contactAdmin: true });
    expect(await counters(v)).toMatchObject({ contact_view: 5 });
    expect((await status(v, m)).body.contact.state).toBe('admin');
  });

  test('paid member viewing a Free member: shared through support, nothing deducted', async () => {
    const v = await addMember('paid_v', { plan: 'paid' });
    const m = await addMember('paid_m');
    expect((await view(v, m)).body).toMatchObject({ code: 'CONTACT_NOT_SHARED', contactAdmin: true, details: null });
    expect(await counters(v)).toMatchObject({ contact_view: 5 });
    expect(await counters(m)).toMatchObject({ contact_view_other: 5 });
  });

  test('private profile needs an accepted request', async () => {
    const v = await addMember('priv_v');
    const m = await addMember('priv_m', { privacy: 'private' });
    expect((await view(v, m)).body.code).toBe('PRIVATE_PROFILE');
    await db.query(
      `INSERT INTO user_activities_for_profile_privacy (request_by_profile_id, request_by_name, requested_by_profile_img, created_At,
        requested_to_profile_id, requested_to_profile_name, requested_to_profile_img, acceptance_status) VALUES (?, '', '', '', ?, '', '', 'allow')`,
      [v, m]
    );
    expect((await view(v, m)).body.code).toBe('UNLOCKED');
  });

  test('16. ten parallel clicks deduct only once', async () => {
    const v = await addMember('race_v');
    const m = await addMember('race_m');
    const results = await Promise.all(Array.from({ length: 10 }, () => view(v, m)));
    const codes = results.map((r) => r.body.code);
    expect(codes.filter((c) => c === 'UNLOCKED').length).toBe(1);
    expect(codes.every((c) => c === 'UNLOCKED' || c === 'ALREADY_UNLOCKED')).toBe(true);
    expect(await counters(v)).toMatchObject({ contact_view: 4 });
    expect(await counters(m)).toMatchObject({ contact_view_other: 4 });
    expect((await contactRows(v, m)).length).toBe(1);
  });
});

describe('Request for Kundali', () => {
  test('9, 10, 12. first request, duplicate, status kept for the next visit', async () => {
    const v = await addMember('k_v');
    const m = await addMember('k_m');
    expect((await status(v, m)).body.kundali).toMatchObject({ available: false, requested: false, requestStatus: null });

    const first = await ask(v, m);
    expect(first.body).toMatchObject({ success: true, code: 'KUNDALI_REQUESTED', requestStatus: 'pending' });
    expect(await counters(v)).toMatchObject({ horscope: 5 }); // a request takes nothing from the plan
    const note = await db.query('SELECT notify_type FROM notification WHERE notify_by_id = ? AND notify_to_id = ?', [v, m]);
    expect(note).toEqual([{ notify_type: 'KUNDALI_REQUEST_NOTIFICATION_OPERATION' }]);

    expect((await ask(v, m)).body).toMatchObject({ code: 'ALREADY_REQUESTED', requestStatus: 'pending' });
    // a new login is just a new token for the same member
    expect((await status(v, m)).body.kundali).toMatchObject({ requested: true, requestStatus: 'pending' });
    expect((await db.query('SELECT COUNT(*) AS n FROM kundali_request WHERE requested_by = ? AND requested_to = ?', [v, m]))[0].n).toBe(1);
  });

  test('11, 16. parallel requests create one row and one notification', async () => {
    const v = await addMember('kr_v');
    const m = await addMember('kr_m');
    const results = await Promise.all(Array.from({ length: 8 }, () => ask(v, m)));
    expect(results.filter((r) => r.body.code === 'KUNDALI_REQUESTED').length).toBe(1);
    expect(results.every((r) => ['KUNDALI_REQUESTED', 'ALREADY_REQUESTED'].includes(r.body.code))).toBe(true);
    expect((await db.query('SELECT COUNT(*) AS n FROM kundali_request WHERE requested_by = ?', [v]))[0].n).toBe(1);
    expect((await db.query('SELECT COUNT(*) AS n FROM notification WHERE notify_by_id = ?', [v]))[0].n).toBe(1);
  });

  test('plan checks and an already available Kundali', async () => {
    const noPlan = await addMember('kn_v', { plan: 'none' });
    const expired = await addMember('ke_v', { live: false });
    const noHoro = await addMember('kh_v', { plan: 'nocontact', horscope: 0 });
    const m = await addMember('kp_m');
    expect((await ask(noPlan, m)).body).toMatchObject({ code: 'NO_ACTIVE_PLAN', upgrade: true });
    expect((await ask(expired, m)).body).toMatchObject({ code: 'PLAN_EXPIRED', upgrade: true });
    expect((await ask(noHoro, m)).body).toMatchObject({ code: 'KUNDALI_NO_PERMISSION', upgrade: true });

    const withKundali = await addMember('ka_m');
    await db.query("INSERT INTO use_horoscope_upload (user_ID, ID_image, status) VALUES (?, 'k.jpg', 1)", [withKundali]);
    const v = await addMember('ka_v');
    expect((await ask(v, withKundali)).body.code).toBe('KUNDALI_AVAILABLE');
    expect((await status(v, withKundali)).body.kundali.available).toBe(true);
  });
});

describe('15. counters cannot be called directly', () => {
  test('old counters are admin only (members use /membership/* and /viewMemberContact)', async () => {
    const v = await addMember('direct_v');
    const m = await addMember('direct_m');
    expect((await post('/contactViewCalculation', { userid: v }, memberToken(v))).status).toBe(403);
    expect((await post('/contactViewOtherCalculation', { userid: m }, memberToken(v))).status).toBe(403);
    expect((await post('/horscopeCalculation', { userid: m }, memberToken(v))).status).toBe(403);
    expect((await post('/horscopeCalculation', { userid: v }, memberToken(v))).status).toBe(403);
    expect(await counters(m)).toMatchObject({ contact_view_other: 5, horscope: 5 });
    expect(await counters(v)).toMatchObject({ horscope: 5 });
  });
});

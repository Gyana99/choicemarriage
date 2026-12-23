'use strict';

/**
 * Membership packages: validation, usage counting, My Plan data and upgrades
 * (/membership/*, /viewMemberContact, /requestKundali, /updateEditedPlanDetails, generic write lock).
 * Runs against the TEST database; every row it creates is removed afterwards.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const membership = require('../../src/services/membershipService');
const { createApp } = require('../../src/app');

const app = createApp();
const tag = `ms${Date.now().toString(36)}`;
const id = (n) => `${tag}_${n}`;
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const memberToken = (profile) => token({ user_id: profile, role: 'user', loginFrom: 'FontendApplication' });
const adminToken = token({ user_id: 'admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });

const post = (url, body, t) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  return r.send(body);
};
const sealed = (url, body, t) => request(app).post(url).set('Content-Type', 'application/json').set('Authorization', `Bearer ${t}`).send(cryptoJsAes.encrypt(body));

const PLANS = {
  paid: { id: `${tag}_paid`, type: `${tag}Paid`, values: [10, 10, 5, 5, 20, 5, 3, 30] },
  gold: { id: `${tag}_gold`, type: `${tag}Gold`, values: [50, 50, 10, 10, 30, 10, 10, 60] },
  zero: { id: `${tag}_zero`, type: `${tag}Zero`, values: [5, 0, 0, 0, 0, 0, 0, 30] },
  unl: { id: `${tag}_unl`, type: `${tag}Unl`, values: [-1, -1, -1, -1, -1, -1, -1, 30] },
};
// visibility, photo, message, horoscope, contact, contact_other, chat, validity
const COUNTERS = ['profile_viwe', 'photoviwe', 'sendmessage', 'horscope', 'contact_view', 'contact_view_other', 'chating'];
let seq = 0;

async function addMember(n, { plan = 'paid', live = true, counters, photo = 'pic.jpg', kundali = false, approved = true } = {}) {
  const pid = id(n);
  const p = PLANS[plan];
  const phone = `7${String(Date.now() % 1e6).padStart(6, '0')}${String(seq++).padStart(3, '0')}`;
  await db.query('INSERT INTO auth_user (auth_ID, auth_name, auth_email, auth_phone_no) VALUES (?, ?, ?, ?)', [pid, n, `${pid}@example.test`, phone]);
  await db.query(
    `INSERT INTO user_info (user_id, user_fname, user_lname, user_email, user_whatsapp_no, user_phone_no, user_status, status, user_privacy, marriage_status, user_profile_image)
      VALUES (?, ?, 'Test', ?, '9000000001', ?, ?, 1, 'public', 0, ?)`,
    [pid, n, `${pid}@example.test`, phone, approved ? 'Approved' : 'Pending', photo]
  );
  await db.query("INSERT INTO user_locations (user_ID, user_Address) VALUES (?, 'Test address')", [pid]);
  if (plan !== 'none' && p) {
    await db.query(
      'INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date, active_status) VALUES (?, ?, ?, ?, ?, 1)',
      [pid, `${pid}@example.test`, p.type, p.id, live ? '2099-01-01 00:00:00' : '2000-01-01 00:00:00']
    );
  }
  const vals = counters || (p ? p.values.slice(0, 7) : [0, 0, 0, 0, 0, 0, 0]);
  for (const t of ['edited_plan_details', 'plan_details']) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(`INSERT INTO ${t} (user_id, ${COUNTERS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [pid, ...vals]);
  }
  if (kundali) await db.query("INSERT INTO use_horoscope_upload (user_ID, ID_image, status) VALUES (?, 'k.jpg', 1)", [pid]);
  return pid;
}

const left = async (pid) => (await db.query(`SELECT ${COUNTERS.join(', ')} FROM edited_plan_details WHERE user_id = ?`, [pid]))[0];
const view = (v, m) => post('/membership/profileView', { viewid: m }, memberToken(v));

beforeAll(async () => {
  for (const p of Object.values(PLANS)) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(
      `INSERT INTO membership_plan (membership_plan_id, membership_plan_type, membership_plan_name, membership_plan_amount, membership_plan_visibility,
          membership_plan_no_of_photo, membership_plan_of_send_message, membership_plan_no_of_horscope, membership_plan_no_of_contact,
          membership_plan_show_contact_number_other, membership_plan_chating, membership_plan_validity_date)
        VALUES (?, ?, ?, 100, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.id, p.type, `${p.type} name`, ...p.values]
    );
  }
});

afterAll(async () => {
  const like = `${tag}%`;
  const del = [
    ['user_activities_for_view_profile', 'profile_view_by_profile_id'], ['user_activities_for_contact_details', 'profile_view_by_profile_id'],
    ['user_activities_for_horoscope_details', 'profile_view_by_profile_id'], ['chat_messages', 'sender_id'], ['chat_connection_details', 'requested_by'],
    ['kundali_request', 'requested_by'], ['notification', 'notify_by_id'], ['email_notification_logs', 'recipient_user_id'],
    ['use_horoscope_upload', 'user_ID'], ['left_plan', 'user_id'], ['plan_details', 'user_id'], ['edited_plan_details', 'user_id'],
    ['user_plan_deatils', 'user_id'], ['user_locations', 'user_ID'], ['user_info', 'user_id'], ['auth_user', 'auth_ID'],
    ['membership_plan', 'membership_plan_id'],
  ];
  for (const [t, c] of del) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(`DELETE FROM ${t} WHERE ${c} LIKE ?`, [like]);
  }
  await db.close();
});

describe('authentication', () => {
  test('no token, admin token, unknown activity', async () => {
    expect((await post('/membership/status', {})).status).toBe(401);
    expect((await post('/membership/status', {}, adminToken)).status).toBe(403);
    const v = await addMember('auth_v');
    expect((await post('/membership/check', { activity: 'nonsense' }, memberToken(v))).body).toMatchObject({ status: false, code: 'INVALID' });
    expect((await post('/membership/check', { activity: 'contact_view_other' }, memberToken(v))).body.code).toBe('INVALID');
  });
});

describe('My Plan data (/membership/status)', () => {
  test('package, dates, allocated / used / remaining and states', async () => {
    const v = await addMember('status_v', { counters: [10, 1, 0, 2, 19, 5, 3] });
    await db.query('UPDATE plan_details SET profile_viwe = 10, photoviwe = 10, sendmessage = 5, horscope = 5, contact_view = 20 WHERE user_id = ?', [v]);
    const r = await post('/membership/status', {}, memberToken(v));
    expect(r.status).toBe(200);
    expect(r.body.membership).toMatchObject({ status: 'active', name: `${tag}Paid name`, type: `${tag}Paid`, free: false, validityDays: 30 });
    expect(r.body.membership.daysLeft).toBeGreaterThan(1000);
    const a = Object.fromEntries(r.body.activities.map((x) => [x.key, x]));
    expect(a.contact_view).toMatchObject({ allocated: 20, used: 1, remaining: 19, state: 'available', unlimited: false, included: true });
    expect(a.photo_view).toMatchObject({ allocated: 10, used: 9, remaining: 1, state: 'low' });
    expect(a.send_message).toMatchObject({ allocated: 5, used: 5, remaining: 0, state: 'exhausted' });
    expect(r.body.unrestricted.map((x) => x.key)).toEqual(expect.arrayContaining(['like', 'shortlist', 'search', 'premium_matches', 'recommended_matches']));
    expect(r.body.history[0]).toMatchObject({ current: true, type: `${tag}Paid` });
  });

  test('unlimited and not included', async () => {
    const u = await addMember('status_u', { plan: 'unl' });
    const z = await addMember('status_z', { plan: 'zero' });
    const ru = await post('/membership/status', {}, memberToken(u));
    expect(ru.body.activities.every((x) => x.unlimited && x.state === 'unlimited')).toBe(true);
    const rz = await post('/membership/status', {}, memberToken(z));
    const a = Object.fromEntries(rz.body.activities.map((x) => [x.key, x]));
    expect(a.chat).toMatchObject({ included: false, state: 'not_included' });
    expect(a.profile_view).toMatchObject({ included: true, remaining: 5 });
  });

  test('expired and no plan', async () => {
    const e = await addMember('status_e', { live: false });
    expect((await post('/membership/status', {}, memberToken(e))).body.membership).toMatchObject({ status: 'expired', daysLeft: 0 });
    const n = await addMember('status_n', { plan: 'none' });
    expect((await post('/membership/status', {}, memberToken(n))).body.membership.status).toBe('none');
  });
});

describe('profile + photo view', () => {
  test('first view deducts one profile and one photo view; a repeat deducts nothing', async () => {
    const v = await addMember('pv_v');
    const m = await addMember('pv_m');
    const r = await view(v, m);
    expect(r.body).toMatchObject({ status: true, code: 'OK', activity: 'profile_view', photos: { allowed: true, code: 'OK' } });
    expect(r.body.usage).toMatchObject({ allocated: 10, used: 1, remaining: 9 });
    expect(await left(v)).toMatchObject({ profile_viwe: 9, photoviwe: 9 });
    const again = await view(v, m);
    expect(again.body).toMatchObject({ status: true, code: 'ALREADY_DONE', photos: { allowed: true, code: 'ALREADY_DONE' } });
    expect(await left(v)).toMatchObject({ profile_viwe: 9, photoviwe: 9 });
    const rows = await db.query('SELECT photo_viewed FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ?', [v, m]);
    expect(rows).toHaveLength(1);
    expect(rows[0].photo_viewed).toBe(1);
  });

  test('photo views used up: the profile opens, photos stay locked with an upgrade prompt', async () => {
    const v = await addMember('pv_nophoto_v', { counters: [5, 0, 0, 0, 0, 0, 0] });
    await db.query('UPDATE plan_details SET photoviwe = 10 WHERE user_id = ?', [v]);
    const m = await addMember('pv_nophoto_m');
    const r = await view(v, m);
    expect(r.body).toMatchObject({ status: true, code: 'OK', photos: { allowed: false, code: 'LIMIT_EXHAUSTED', upgrade: true, title: 'Photo View Limit Reached' } });
    expect(await left(v)).toMatchObject({ profile_viwe: 4, photoviwe: 0 });
  });

  test('a member without photos costs no photo view', async () => {
    const v = await addMember('pv_np_v');
    const m = await addMember('pv_np_m', { photo: '' });
    const r = await view(v, m);
    expect(r.body.photos).toMatchObject({ allowed: true, code: 'NO_PHOTOS' });
    expect(await left(v)).toMatchObject({ profile_viwe: 9, photoviwe: 10 });
  });

  test('one left, then used up; never negative', async () => {
    const v = await addMember('pv_one_v', { counters: [1, 1, 0, 0, 0, 0, 0] });
    await db.query('UPDATE plan_details SET profile_viwe = 10 WHERE user_id = ?', [v]);
    const m1 = await addMember('pv_one_m1');
    const m2 = await addMember('pv_one_m2');
    expect((await view(v, m1)).body).toMatchObject({ status: true, code: 'OK', usage: { remaining: 0, state: 'exhausted' } });
    const r = await view(v, m2);
    expect(r.body).toMatchObject({ status: false, code: 'LIMIT_EXHAUSTED', upgrade: true, title: 'Profile View Limit Reached' });
    expect(r.body.membership).toMatchObject({ name: `${tag}Paid name` });
    expect(r.body.usage).toMatchObject({ allocated: 10, used: 10, remaining: 0 });
    expect(await left(v)).toMatchObject({ profile_viwe: 0 });
    expect((await view(v, m1)).body.code).toBe('ALREADY_DONE'); // still free for the member already seen
  });

  test('expired: blocked with "Membership Expired", nothing deducted; earlier views stay open', async () => {
    const v = await addMember('pv_exp_v');
    const m1 = await addMember('pv_exp_m1');
    const m2 = await addMember('pv_exp_m2');
    await view(v, m1);
    await db.query("UPDATE user_plan_deatils SET plan_ending_date = '2000-01-01 00:00:00' WHERE user_id = ?", [v]);
    const r = await view(v, m2);
    expect(r.body).toMatchObject({ status: false, code: 'PLAN_EXPIRED', title: 'Membership Expired', upgrade: true });
    expect(await left(v)).toMatchObject({ profile_viwe: 9 });
    expect((await view(v, m1)).body.code).toBe('ALREADY_DONE');
  });

  test('no plan, unknown, unapproved and own profile', async () => {
    const n = await addMember('pv_none', { plan: 'none' });
    const m = await addMember('pv_none_m');
    expect((await view(n, m)).body).toMatchObject({ status: false, code: 'NO_ACTIVE_PLAN', title: 'No Active Membership' });
    expect((await view(m, id('nobody'))).body.code).toBe('NOT_FOUND');
    const p = await addMember('pv_pending', { approved: false });
    expect((await view(m, p)).body.code).toBe('NOT_FOUND');
    expect((await view(m, m)).body.code).toBe('INVALID');
  });

  test('unlimited: always allowed, balance stays -1', async () => {
    const v = await addMember('pv_unl_v', { plan: 'unl' });
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const m = await addMember(`pv_unl_m${i}`);
      // eslint-disable-next-line no-await-in-loop
      expect((await view(v, m)).body).toMatchObject({ status: true, code: 'OK', usage: { unlimited: true } });
    }
    expect(await left(v)).toMatchObject({ profile_viwe: -1, photoviwe: -1 });
  });

  test('parallel views: 3 left, 8 different members at once -> exactly 3 succeed', async () => {
    const v = await addMember('pv_par_v', { counters: [3, 3, 0, 0, 0, 0, 0] });
    const ms = [];
    for (let i = 0; i < 8; i += 1) ms.push(await addMember(`pv_par_m${i}`)); // eslint-disable-line no-await-in-loop
    const rs = await Promise.all(ms.map((m) => view(v, m)));
    expect(rs.filter((r) => r.body.code === 'OK')).toHaveLength(3);
    expect(rs.filter((r) => r.body.code === 'LIMIT_EXHAUSTED')).toHaveLength(5);
    expect(await left(v)).toMatchObject({ profile_viwe: 0, photoviwe: 0 });
  });

  test('parallel views of the same member deduct once', async () => {
    const v = await addMember('pv_same_v');
    const m = await addMember('pv_same_m');
    const rs = await Promise.all(Array.from({ length: 6 }, () => view(v, m)));
    expect(rs.filter((r) => r.body.code === 'OK')).toHaveLength(1);
    expect(rs.filter((r) => r.body.code === 'ALREADY_DONE')).toHaveLength(5);
    expect(await left(v)).toMatchObject({ profile_viwe: 9, photoviwe: 9 });
  });
});

describe('contact view (existing flow)', () => {
  test('20 contact views -> 19 after one new contact; repeat is free', async () => {
    const v = await addMember('cv_v');
    const m = await addMember('cv_m');
    const r = await post('/viewMemberContact', { viewid: m }, memberToken(v));
    expect(r.body).toMatchObject({ status: true, code: 'UNLOCKED', remaining: 19 });
    expect(r.body.details.email).toBe(`${m}@example.test`);
    expect(await left(v)).toMatchObject({ contact_view: 19 });
    expect(await left(m)).toMatchObject({ contact_view_other: 4 });
    expect((await post('/viewMemberContact', { viewid: m }, memberToken(v))).body.code).toBe('ALREADY_UNLOCKED');
    expect(await left(v)).toMatchObject({ contact_view: 19 });
  });

  test('used up -> "Contact View Limit Reached" with plan and usage', async () => {
    const v = await addMember('cv_out_v', { counters: [5, 5, 0, 0, 0, 0, 0] });
    await db.query('UPDATE plan_details SET contact_view = 20 WHERE user_id = ?', [v]);
    const m = await addMember('cv_out_m');
    const r = await post('/viewMemberContact', { viewid: m }, memberToken(v));
    expect(r.body).toMatchObject({ status: false, code: 'LIMIT_EXHAUSTED', upgrade: true, title: 'Contact View Limit Reached', usage: { allocated: 20, used: 20, remaining: 0 } });
  });

  test('unlimited viewer and member: allowed, counters untouched', async () => {
    const v = await addMember('cv_unl_v', { plan: 'unl' });
    const m = await addMember('cv_unl_m', { plan: 'unl' });
    const r = await post('/viewMemberContact', { viewid: m }, memberToken(v));
    expect(r.body).toMatchObject({ status: true, code: 'UNLOCKED', remaining: null });
    expect(await left(v)).toMatchObject({ contact_view: -1 });
    expect(await left(m)).toMatchObject({ contact_view_other: -1 });
  });
});

describe('horoscope view and Kundali request', () => {
  test('view deducts once per member; no Kundali -> nothing deducted', async () => {
    const v = await addMember('hv_v');
    const m = await addMember('hv_m', { kundali: true });
    const none = await addMember('hv_none');
    expect((await post('/membership/horoscopeView', { viewid: none }, memberToken(v))).body.code).toBe('KUNDALI_NOT_AVAILABLE');
    expect((await post('/membership/horoscopeView', { viewid: m }, memberToken(v))).body).toMatchObject({ status: true, code: 'OK', usage: { remaining: 4 } });
    expect((await post('/membership/horoscopeView', { viewid: m }, memberToken(v))).body.code).toBe('ALREADY_DONE');
    expect(await left(v)).toMatchObject({ horscope: 4 });
  });

  test('Kundali request needs a horoscope balance and is never charged', async () => {
    const v = await addMember('kr_v');
    const m = await addMember('kr_m');
    expect((await post('/requestKundali', { viewid: m }, memberToken(v))).body.code).toBe('KUNDALI_REQUESTED');
    expect(await left(v)).toMatchObject({ horscope: 5 });
    const out = await addMember('kr_out', { counters: [5, 5, 5, 0, 5, 5, 5] });
    await db.query('UPDATE plan_details SET horscope = 5 WHERE user_id = ?', [out]);
    const r = await post('/requestKundali', { viewid: m }, memberToken(out));
    expect(r.body).toMatchObject({ status: false, code: 'KUNDALI_LIMIT_EXHAUSTED', upgrade: true, title: 'Kundali Request Limit Reached' });
    const z = await addMember('kr_zero', { plan: 'zero' });
    expect((await post('/requestKundali', { viewid: m }, memberToken(z))).body).toMatchObject({ code: 'KUNDALI_NO_PERMISSION', upgrade: true });
  });
});

describe('chat and messages', () => {
  test('starting a chat: one per new member, reopening and the other direction are free', async () => {
    const a = await addMember('ch_a');
    const b = await addMember('ch_b');
    const r = await post('/membership/startChat', { viewid: b }, memberToken(a));
    expect(r.body).toMatchObject({ status: true, code: 'OK' });
    expect(r.body.connection_id).toMatch(/^[a-f0-9]+_\d+_[a-f0-9]+$/);
    const again = await post('/membership/startChat', { viewid: b }, memberToken(a));
    expect(again.body).toMatchObject({ code: 'ALREADY_DONE', connection_id: r.body.connection_id });
    const back = await post('/membership/startChat', { viewid: a }, memberToken(b));
    expect(back.body).toMatchObject({ code: 'ALREADY_DONE', connection_id: r.body.connection_id });
    expect(await left(a)).toMatchObject({ chating: 2 });
    expect(await left(b)).toMatchObject({ chating: 3 });
  });

  test('chat not included -> "Chat Not Included", no room created', async () => {
    const z = await addMember('ch_zero', { plan: 'zero' });
    const b = await addMember('ch_zero_b');
    const r = await post('/membership/startChat', { viewid: b }, memberToken(z));
    expect(r.body).toMatchObject({ status: false, code: 'NOT_INCLUDED', title: 'Chat Not Included' });
    expect(await db.query('SELECT 1 FROM chat_connection_details WHERE requested_by = ?', [z])).toHaveLength(0);
  });

  test('messages: one per message, room checks, parallel sends never overspend', async () => {
    const a = await addMember('msg_a', { counters: [5, 5, 3, 5, 5, 5, 5] });
    const b = await addMember('msg_b');
    const c = await addMember('msg_c');
    const room = (await post('/membership/startChat', { viewid: b }, memberToken(a))).body.connection_id;
    const send = (who, text = 'Hello') => post('/membership/sendMessage', { chat_room_id: room, message_content: text }, memberToken(who));
    expect((await send(c)).body.code).toBe('NOT_FOUND'); // not in this room
    expect((await post('/membership/sendMessage', { chat_room_id: 'missing_room', message_content: 'x' }, memberToken(a))).body.code).toBe('NOT_FOUND');
    expect((await send(a, '')).body.code).toBe('INVALID');
    expect(await left(a)).toMatchObject({ sendmessage: 3 });
    const rs = await Promise.all(Array.from({ length: 6 }, () => send(a)));
    expect(rs.filter((r) => r.body.code === 'OK')).toHaveLength(3);
    expect(rs.filter((r) => r.body.code === 'LIMIT_EXHAUSTED')).toHaveLength(3);
    expect(rs.find((r) => r.body.code === 'LIMIT_EXHAUSTED').body.title).toBe('Message Limit Reached');
    expect(await left(a)).toMatchObject({ sendmessage: 0 });
    expect(await db.query('SELECT 1 FROM chat_messages WHERE sender_id = ?', [a])).toHaveLength(3);
    await db.query('UPDATE chat_connection_details SET block_status = 1 WHERE connection_id = ?', [room]);
    expect((await send(b)).body.code).toBe('BLOCKED');
    expect(await left(b)).toMatchObject({ sendmessage: 5 });
  });
});

describe('failed requests deduct nothing', () => {
  test('an error while recording rolls the deduction back', async () => {
    const v = await addMember('fail_v');
    await expect(
      membership.consume(v, 'send_message', {
        record: async () => {
          throw new Error('disk full');
        },
      })
    ).rejects.toThrow('disk full');
    expect(await left(v)).toMatchObject({ sendmessage: 5 });
  });
});

describe('read-only check (/membership/check)', () => {
  test('restricted, repeated and unrestricted activities', async () => {
    const v = await addMember('chk_v', { counters: [5, 5, 5, 5, 0, 5, 5] });
    const m = await addMember('chk_m');
    const ask = (activity, viewid) => post('/membership/check', { activity, viewid }, memberToken(v));
    expect((await ask('contact_view', m)).body).toMatchObject({ status: false, code: 'LIMIT_EXHAUSTED', title: 'Contact View Limit Reached' });
    expect((await ask('profile_view', m)).body).toMatchObject({ status: true, code: 'OK' });
    expect((await ask('like', m)).body).toMatchObject({ status: true, code: 'UNRESTRICTED', upgrade: false });
    expect((await ask('search')).body.code).toBe('UNRESTRICTED');
    await view(v, m);
    expect((await ask('profile_view', m)).body.code).toBe('ALREADY_DONE');
    expect(await left(v)).toMatchObject({ profile_viwe: 4 }); // the checks themselves cost nothing
  });
});

describe('direct API calls cannot change balances or activity rows', () => {
  test('generic writes to plan and activity tables are refused for members, allowed for admins', async () => {
    const v = await addMember('direct_v');
    const t = memberToken(v);
    const refused = { success: false, message: 'Unauthorized Access' };
    expect((await sealed('/update', { table: 'edited_plan_details', data: { contact_view: 999 }, whereConditions: { user_id: v } }, t)).body).toMatchObject(refused);
    expect((await sealed('/save', { table: 'plan_details', data: { user_id: v, contact_view: 999 } }, t)).body).toMatchObject(refused);
    expect((await sealed('/save', { table: 'user_activities_for_contact_details', data: { profile_view_by_profile_id: v, viewed_profile_id: 'x', viewed_contact: 1 } }, t)).body).toMatchObject(refused);
    expect((await sealed('/update', { table: 'user_plan_deatils', data: { plan_ending_date: '2199-01-01' }, whereConditions: { user_id: v } }, t)).body).toMatchObject(refused);
    expect((await sealed('/update', { table: 'membership_plan', data: { membership_plan_no_of_contact: 999 }, whereConditions: { membership_plan_id: PLANS.paid.id } }, t)).body).toMatchObject(refused);
    expect((await sealed('/save', { table: 'chat_messages', data: { sender_id: v, receiver_id: 'x', message_content: 'x', chat_room_id: 'x' } }, t)).body).toMatchObject(refused);
    expect((await sealed('/update', { table: 'chat_messages', data: { message_content: 'edited' }, whereConditions: { sender_id: v } }, t)).body).toMatchObject(refused);
    expect((await post('/profileView', { loginuserid: v, viewuserid: 'x' }, t)).status).toBe(403);
    expect((await post('/sendMessageCalculation', { userid: v }, t)).status).toBe(403);
    expect(await left(v)).toMatchObject({ contact_view: 20 });
    // marking a message as read is still allowed
    expect((await sealed('/update', { table: 'chat_messages', data: { is_read: 1 }, whereConditions: { receiver_id: v, is_read: 0 } }, t)).body.message).not.toBe('Unauthorized Access');
    // admin keeps full access
    const ok = await sealed('/update', { table: 'edited_plan_details', data: { contact_view: 21 }, whereConditions: { user_id: v } }, adminToken);
    expect(ok.body.success).toBe(true);
  });
});

describe('upgrade and renewal (/updateEditedPlanDetails)', () => {
  const activate = (pid, current, plan, mode = 'Cash') => post('/updateEditedPlanDetails', { id: pid, curentplan: current, palnType: plan.type, paymentType: mode, planId: plan.id }, adminToken);

  test('active plan: new package added to the unused balance, history kept, My Plan shows it', async () => {
    const v = await addMember('up_v', { counters: [4, 4, 1, 2, 7, 3, 1] });
    const before = (await db.query('SELECT COUNT(*) AS n FROM user_plan_deatils WHERE user_id = ?', [v]))[0].n;
    const r = await activate(v, `${tag}Paid`, PLANS.gold);
    expect(r.body.status).toBe(true);
    expect(await left(v)).toMatchObject({ profile_viwe: 54, photoviwe: 54, sendmessage: 11, horscope: 12, contact_view: 37, contact_view_other: 13, chating: 11 });
    const hist = await db.query('SELECT user_plan_id, CAST(active_status AS UNSIGNED) AS a FROM user_plan_deatils WHERE user_id = ? ORDER BY id', [v]);
    expect(hist).toHaveLength(before + 1);
    expect(hist[hist.length - 1]).toMatchObject({ user_plan_id: PLANS.gold.id, a: 1 });
    expect(hist.slice(0, -1).every((h) => h.a === 0)).toBe(true);
    expect(await db.query('SELECT 1 FROM left_plan WHERE user_id = ?', [v])).toHaveLength(1);
    const s = await post('/membership/status', {}, memberToken(v));
    expect(s.body.membership).toMatchObject({ name: `${tag}Gold name`, status: 'active' });
    expect(s.body.activities.find((a) => a.key === 'contact_view')).toMatchObject({ allocated: 37, used: 0, remaining: 37 });
  });

  test('a second activation of the same package straight away is refused', async () => {
    const v = await addMember('dup_v');
    const [a, b] = await Promise.all([activate(v, `${tag}Paid`, PLANS.gold), activate(v, `${tag}Paid`, PLANS.gold)]);
    expect([a.body.status, b.body.status].sort()).toEqual([false, true]);
    expect([a.body, b.body].find((x) => !x.status).duplicate).toBe(true);
    expect(await db.query('SELECT 1 FROM user_plan_deatils WHERE user_id = ? AND user_plan_id = ?', [v, PLANS.gold.id])).toHaveLength(1);
    expect(await left(v)).toMatchObject({ contact_view: 50 });
  });

  test('expired plan renewed: fresh balance and validity, then activities work again', async () => {
    const v = await addMember('ren_v', { live: false, counters: [0, 0, 0, 0, 3, 0, 0] });
    const m = await addMember('ren_m');
    expect((await view(v, m)).body.code).toBe('PLAN_EXPIRED');
    const r = await activate(v, `${tag}Paid`, PLANS.paid);
    expect(r.body.status).toBe(true);
    expect(await left(v)).toMatchObject({ profile_viwe: 10, contact_view: 20 });
    expect((await view(v, m)).body).toMatchObject({ status: true, code: 'OK' });
    const s = await post('/membership/status', {}, memberToken(v));
    expect(s.body.membership.status).toBe('active');
    expect(s.body.membership.daysLeft).toBeGreaterThanOrEqual(29);
  });

  test('unlimited package: stays unlimited; unlimited balance does not carry into a limited one', async () => {
    const v = await addMember('unl_up_v');
    await activate(v, `${tag}Paid`, PLANS.unl);
    expect(await left(v)).toMatchObject({ contact_view: -1, profile_viwe: -1 });
    await db.query('UPDATE user_plan_deatils SET plan_stating_date = NOW() - INTERVAL 1 HOUR WHERE user_id = ?', [v]);
    await activate(v, `${tag}Unl`, PLANS.gold);
    expect(await left(v)).toMatchObject({ contact_view: 30, profile_viwe: 50 });
  });
});

describe('persistence across sessions', () => {
  test('a new login (another token) sees the same counts', async () => {
    const v = await addMember('persist_v');
    const m = await addMember('persist_m');
    await view(v, m);
    const second = jwt.sign({ user_id: `${v}@example.test`, role: 'user', loginFrom: 'FontendApplication', exp: Math.floor(Date.now() / 1000) + 600 }, config.jwt.secret);
    const s = await post('/membership/status', {}, second);
    expect(s.body.activities.find((a) => a.key === 'profile_view')).toMatchObject({ remaining: 9, used: 1 });
    expect((await view(v, m)).body.code).toBe('ALREADY_DONE');
  });
});

describe('a plan made on the admin Add Plan page (/admin/plans/save)', () => {
  test('activated for a member, its limits are enforced; editing it later does not change that member', async () => {
    const typeName = `${tag} Admin`;
    const typeKey = typeName.replace(/ /g, '_');
    try {
      expect((await post('/admin/planTypes/save', { type_name: typeName }, adminToken)).body.success).toBe(true);
      const created = (
        await post(
          '/admin/plans/save',
          {
            plan: {
              membership_plan_type: typeKey, membership_plan_name: `${tag} admin plan`, membership_plan_currency: 'INR',
              membership_plan_amount: 300, membership_plan_dicount: 0, membership_plan_validity_date: 30,
              membership_plan_visibility: 2, membership_plan_no_of_photo: -1, membership_plan_no_of_contact: 1,
              membership_plan_show_contact_number_other: 0, membership_plan_of_send_message: 0, membership_plan_chating: 0, membership_plan_no_of_horscope: 0,
            },
          },
          adminToken
        )
      ).body;
      expect(created.success).toBe(true);
      const v = await addMember('adm_v', { plan: 'none' });
      const r = await post('/updateEditedPlanDetails', { id: v, curentplan: 'Free', palnType: typeKey, paymentType: 'Cash', planId: created.planId }, adminToken);
      expect(r.body.status).toBe(true);
      expect(await left(v)).toMatchObject({ profile_viwe: 2, photoviwe: -1, contact_view: 1, chating: 0, sendmessage: 0 });
      const status = (await post('/membership/status', {}, memberToken(v))).body.membership;
      expect(status).toMatchObject({ name: `${tag} admin plan`, status: 'active' });

      // the admin raises the limit afterwards: the member keeps what was bought
      expect((await post('/admin/plans/save', { plan: { Id: created.id, membership_plan_visibility: 50 } }, adminToken)).body.success).toBe(true);
      const [m1, m2, m3] = [await addMember('adm_m1'), await addMember('adm_m2'), await addMember('adm_m3')];
      expect((await view(v, m1)).body.code).toBe('OK');
      expect((await view(v, m2)).body.code).toBe('OK');
      expect((await view(v, m3)).body).toMatchObject({ status: false, code: 'LIMIT_EXHAUSTED' });
      expect(await left(v)).toMatchObject({ profile_viwe: 0, photoviwe: -1 });
      expect((await post('/membership/check', { activity: 'chat' }, memberToken(v))).body.status).toBe(false);
    } finally {
      await db.query('DELETE FROM user_plan_deatils WHERE user_plan_type = ?', [typeKey]);
      await db.query('DELETE FROM membership_plan WHERE membership_plan_type = ?', [typeKey]);
      await db.query('DELETE FROM `type` WHERE name = ?', [typeKey]);
      await db.query("DELETE FROM admin_activity_log WHERE admin_user_id = 'admin' AND action LIKE '/admin/plan%'");
    }
  });
});

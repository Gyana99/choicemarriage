'use strict';

/**
 * Admin Add to Paid / Upgrade (/admin/membership/*). TEST database only; every member, plan, payment
 * and receipt created here is removed afterwards.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const storage = require('../../src/services/fileStorageService');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');

const app = createApp();
const tag = `pa${Date.now().toString(36)}`;
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = `${tag}admin`;
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const memberToken = (id) => token({ user_id: id, role: 'user', loginFrom: 'FontendApplication' });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const COUNTERS = ['profile_viwe', 'photoviwe', 'sendmessage', 'horscope', 'contact_view', 'contact_view_other', 'chating'];
// visibility, photo, message, horoscope, contact, contact_other, chat, validity
const PLAN = { id: `${tag}_gold`, type: `${tag}Gold`, values: [40, -1, 10, 5, 20, 20, 10, 60], amount: 1000, discount: 10 };
const PLAN2 = { id: `${tag}_silver`, type: `${tag}Silver`, values: [10, 10, 2, 0, 5, 5, 0, 30], amount: 300, discount: 0 };
let free;
let seq = 0;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const key = () => `${tag}-${seq++}-${Math.random().toString(36).slice(2, 10)}`;

async function addMember(n, { planType = 'Free', planId, ends = '2099-01-01 00:00:00', counters = [5, 5, 0, 0, 0, 0, 0], approved = true } = {}) {
  const id = `${tag}${n}`;
  const phone = `8${String(Date.now() % 1e6).padStart(6, '0')}${String(seq++).padStart(3, '0')}`;
  await db.query('INSERT INTO auth_user (auth_ID, auth_name, auth_email, auth_phone_no) VALUES (?, ?, ?, ?)', [id, n, `${id}@example.test`, phone]);
  await db.query(
    `INSERT INTO user_info (user_id, user_fname, user_lname, user_email, user_phone_no, user_status, status, user_membership_plan_type, user_dob, user_gender)
      VALUES (?, ?, 'Tester', ?, ?, ?, 1, ?, '1995-05-10', 'Female')`,
    [id, n, `${id}@example.test`, phone, approved ? 'Approved' : 'Pending', planType]
  );
  await db.query('INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date, active_status) VALUES (?, ?, ?, ?, ?, 1)', [
    id, `${id}@example.test`, planType, planId || free.membership_plan_id, ends,
  ]);
  for (const t of ['edited_plan_details', 'plan_details']) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(`INSERT INTO ${t} (user_id, ${COUNTERS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, ...counters]);
  }
  return id;
}
const left = async (id) => one(`SELECT ${COUNTERS.join(', ')} FROM edited_plan_details WHERE user_id = ?`, [id]);
const payment = (over = {}) => ({ mode: 'online', received: 900, date: today(), reference: `${tag}REF${seq++}`, remarks: 'Paid by UPI', ...over });

beforeAll(async () => {
  free = await one('SELECT membership_plan_id FROM membership_plan WHERE membership_plan_default = 1 LIMIT 1');
  for (const p of [PLAN, PLAN2]) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(
      `INSERT INTO membership_plan (membership_plan_id, membership_plan_type, membership_plan_name, membership_plan_amount, membership_plan_dicount, membership_plan_visibility,
          membership_plan_no_of_photo, membership_plan_of_send_message, membership_plan_no_of_horscope, membership_plan_no_of_contact,
          membership_plan_show_contact_number_other, membership_plan_chating, membership_plan_validity_date, membership_plan_status, membership_plan_default)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      [p.id, p.type, `${p.type} plan`, p.amount, p.discount, ...p.values]
    );
  }
});

afterAll(async () => {
  const like = `${tag}%`;
  const files = await db.query('SELECT receipt_file FROM membership_payment WHERE user_id LIKE ? AND receipt_file IS NOT NULL', [like]);
  for (const f of files) {
    // eslint-disable-next-line no-await-in-loop
    await storage.removeFile('paymentslip', f.receipt_file);
  }
  for (const [t, c] of [
    ['membership_payment', 'user_id'], ['left_plan', 'user_id'], ['plan_details', 'user_id'], ['edited_plan_details', 'user_id'],
    ['user_plan_deatils', 'user_id'], ['user_info', 'user_id'], ['auth_user', 'auth_ID'], ['membership_plan', 'membership_plan_id'],
    ['admin_activity_log', 'admin_user_id'],
  ]) {
    // eslint-disable-next-line no-await-in-loop
    await db.query(`DELETE FROM ${t} WHERE ${c} LIKE ?`, [like]);
  }
  await db.close();
});

describe('access', () => {
  test.each(['/admin/membership/search', '/admin/membership/member', '/admin/membership/plans', '/admin/membership/preview', '/admin/membership/activate'])(
    '%s: admins only',
    async (url) => {
      expect((await call(url, {}, null)).status).toBe(401);
      const m = await call(url, {}, memberToken(`${tag}x`));
      expect(m.status === 403 || m.body.success === false).toBe(true);
    }
  );
});

describe('search and member', () => {
  let id;
  beforeAll(async () => {
    id = await addMember('Searchme');
  });

  test('by profile ID, name, email and mobile; short text finds nothing', async () => {
    expect((await call('/admin/membership/search', { q: id })).body.rows[0]).toMatchObject({ user_id: id, approved: true, planState: 'free', age: expect.any(Number) });
    expect((await call('/admin/membership/search', { q: 'Searchme Tester' })).body.rows.some((r) => r.user_id === id)).toBe(true);
    expect((await call('/admin/membership/search', { q: `${id}@example.test` })).body.rows.some((r) => r.user_id === id)).toBe(true);
    const phone = (await one('SELECT user_phone_no FROM user_info WHERE user_id = ?', [id])).user_phone_no;
    expect((await call('/admin/membership/search', { q: phone })).body.rows.some((r) => r.user_id === id)).toBe(true);
    expect((await call('/admin/membership/search', { q: 'a' })).body.rows).toEqual([]);
  });

  test('member card, plan, usage and history; unknown ID', async () => {
    const r = (await call('/admin/membership/member', { id })).body;
    expect(r.member).toMatchObject({ user_id: id, name: 'Searchme Tester', gender: 'Female', approved: true });
    expect(r.membership).toMatchObject({ status: 'active', type: 'Free' });
    expect(r.activities.find((a) => a.key === 'profile_view')).toMatchObject({ remaining: 5 });
    expect(r.history).toHaveLength(1);
    expect(r.features.payments).toBe(true);
    const missing = (await call('/admin/membership/member', { id: `${tag}nobody` })).body;
    expect(missing).toMatchObject({ success: false, notFound: true });
  });

  test('plans: active and not the default, with the price after discount', async () => {
    const r = (await call('/admin/membership/plans', {})).body;
    const gold = r.rows.find((p) => p.membership_plan_id === PLAN.id);
    expect(gold).toMatchObject({ payable: 900, membership_plan_no_of_photo: -1 });
    expect(r.rows.some((p) => p.membership_plan_default === 1)).toBe(false);
    expect(r.modes).toEqual(['online', 'offline', 'direct', 'other']);
  });
});

describe('assign (Add to Paid)', () => {
  test('preview is a dry run: shows the result, changes nothing', async () => {
    const id = await addMember('Preview');
    const r = (await call('/admin/membership/preview', { id, planId: PLAN.id })).body;
    expect(r).toMatchObject({ success: true, rule: 'fresh', payable: 900 });
    expect(r.after.counters).toMatchObject({ profile_viwe: 40, photoviwe: -1, contact_view: 20 });
    expect(r.after.type).toBe(PLAN.type);
    expect(await left(id)).toMatchObject({ profile_viwe: 5 });
    expect((await one('SELECT COUNT(*) n FROM user_plan_deatils WHERE user_id = ?', [id])).n).toBe(1);
    expect((await one('SELECT COUNT(*) n FROM left_plan WHERE user_id = ?', [id])).n).toBe(0);
  });

  test.each([
    [{ received: 800 }, /must equal/],
    [{ date: '2999-01-01' }, /future/],
    [{ date: '2026-02-30' }, /valid payment date/],
    [{ reference: '' }, /reference/],
    [{ mode: 'bitcoin' }, /payment mode/],
    [{ reference: "x'; DROP" }, /reference number can have/],
  ])('payment refused: %j', async (over, msg) => {
    const id = await addMember(`Bad${seq++}`);
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, action: 'assign', requestKey: key(), expectedPayable: 900, payment: payment(over) })).body;
    expect(r.success).toBe(false);
    expect(r.message).toMatch(msg);
    expect((await one('SELECT user_plan_type FROM user_plan_deatils WHERE user_id = ? AND active_status = 1', [id])).user_plan_type).toBe('Free');
  });

  test('price changed while the page was open; pending profile; default plan', async () => {
    const id = await addMember('Stale');
    expect((await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey: key(), expectedPayable: 1000, payment: payment() })).body.message).toMatch(/price of this plan changed/);
    const pending = await addMember('Pending', { approved: false });
    expect((await call('/admin/membership/activate', { id: pending, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment() })).body.message).toMatch(/not approved/);
    expect((await call('/admin/membership/preview', { id, planId: free.membership_plan_id })).body.message).toMatch(/default plan/);
  });

  test('free member: activated, payment and receipt stored, history shows it; repeat and duplicate reference refused', async () => {
    const id = await addMember('Buyer');
    const requestKey = key();
    const pay = payment({ receipt: PNG });
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, action: 'assign', requestKey, expectedPayable: 900, payment: pay })).body;
    expect(r).toMatchObject({ success: true, payable: 900, summary: { rule: 'fresh' } });
    expect(await left(id)).toMatchObject({ profile_viwe: 40, photoviwe: -1, sendmessage: 10, contact_view: 20 });
    const plan = await one('SELECT id, user_plan_type, planactiveted_mode FROM user_plan_deatils WHERE user_id = ? AND active_status = 1', [id]);
    expect(plan).toMatchObject({ user_plan_type: PLAN.type, planactiveted_mode: 'online' });
    expect((await one('SELECT user_membership_plan_type t FROM user_info WHERE user_id = ?', [id])).t).toBe(PLAN.type);
    const row = await one('SELECT * FROM membership_payment WHERE user_id = ?', [id]);
    expect(row).toMatchObject({ user_plan_row_id: plan.id, action: 'assign', previous_plan: 'Free', plan_amount: 1000, discount_percent: 10, payable_amount: 900, received_amount: 900, payment_status: 'paid', created_by: ADMIN, reference_no: pay.reference });
    expect(row.receipt_file).toMatch(/^receipt_/);
    expect(storage.existsSync('paymentslip', row.receipt_file)).toBe(true);
    // the old Free activation is kept, not overwritten
    expect((await one('SELECT COUNT(*) n FROM user_plan_deatils WHERE user_id = ?', [id])).n).toBe(2);
    const m = (await call('/admin/membership/member', { id })).body;
    expect(m.history[0]).toMatchObject({ current: true, type: PLAN.type, payment: { received: 900, reference: pay.reference, by: ADMIN } });
    expect(m.history[1]).toMatchObject({ current: false, type: 'Free', payment: null });

    const again = (await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey, expectedPayable: 900, payment: payment() })).body;
    expect(again).toMatchObject({ success: false });
    expect(again.message).toMatch(/already recorded/);
    const other = await addMember('Other');
    const dup = (await call('/admin/membership/activate', { id: other, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment({ reference: pay.reference }) })).body;
    expect(dup.message).toMatch(/already recorded for member/);
    expect((await one('SELECT COUNT(*) n FROM membership_payment WHERE user_id IN (?, ?)', [id, other])).n).toBe(1);
  });

  test('two clicks at once: one activation, one payment', async () => {
    const id = await addMember('Double');
    const requestKey = key();
    const body = { id, planId: PLAN2.id, requestKey, expectedPayable: 300, payment: payment({ received: 300 }) };
    const [a, b] = await Promise.all([call('/admin/membership/activate', body), call('/admin/membership/activate', body)]);
    expect([a.body.success, b.body.success].filter(Boolean)).toHaveLength(1);
    expect((await one('SELECT COUNT(*) n FROM membership_payment WHERE user_id = ?', [id])).n).toBe(1);
    expect((await one('SELECT COUNT(*) n FROM user_plan_deatils WHERE user_id = ?', [id])).n).toBe(2);
  });

  test('expired paid member: fresh balances and validity from today', async () => {
    const id = await addMember('Expired', { planType: PLAN2.type, planId: PLAN2.id, ends: '2000-01-01 00:00:00', counters: [3, 3, 1, 0, 2, 2, 0] });
    const pre = (await call('/admin/membership/preview', { id, planId: PLAN.id })).body;
    expect(pre.rule).toBe('fresh');
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment() })).body;
    expect(r.success).toBe(true);
    expect(await left(id)).toMatchObject({ profile_viwe: 40, contact_view: 20 });
  });
});

describe('upgrade', () => {
  test('running plan: new balances added to what is left (existing rule), preview equals the result', async () => {
    const id = await addMember('Upgrader', { planType: PLAN2.type, planId: PLAN2.id, ends: '2099-01-01 00:00:00', counters: [4, 6, 1, 0, 2, 2, 0] });
    const pre = (await call('/admin/membership/preview', { id, planId: PLAN.id })).body;
    expect(pre.rule).toBe('add_keep_date'); // far more days left than the new plan's 60
    expect(pre.after.counters).toMatchObject({ profile_viwe: 44, photoviwe: -1, sendmessage: 11, contact_view: 22 });
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, action: 'upgrade', requestKey: key(), expectedPayable: 900, payment: payment({ mode: 'direct', reference: '' }) })).body;
    expect(r.success).toBe(true);
    expect(await left(id)).toMatchObject(pre.after.counters);
    const row = await one('SELECT action, previous_plan, reference_no, payment_mode FROM membership_payment WHERE user_id = ?', [id]);
    expect(row).toMatchObject({ action: 'upgrade', previous_plan: PLAN2.type, reference_no: null, payment_mode: 'direct' });
    // the member's website My Plan shows the new plan
    const status = await request(app).post('/membership/status').set('Authorization', `Bearer ${memberToken(id)}`).send({});
    const body = status.body.ct ? cryptoJsAes.decrypt(status.body) : status.body;
    expect(body.membership).toMatchObject({ type: PLAN.type, status: 'active' });
  });

  test('same plan again within two minutes: refused as a duplicate activation', async () => {
    const id = await addMember('Twice', { planType: PLAN2.type, planId: PLAN2.id, counters: [1, 1, 0, 0, 0, 0, 0] });
    expect((await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment() })).body.success).toBe(true);
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment() })).body;
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/already activated/);
    expect((await one('SELECT COUNT(*) n FROM membership_payment WHERE user_id = ?', [id])).n).toBe(1);
  });

  test('member with no balance record: a clear refusal, nothing changed', async () => {
    const id = await addMember('Broken', { planType: PLAN2.type, planId: PLAN2.id });
    await db.query('DELETE FROM plan_details WHERE user_id = ?', [id]);
    const r = (await call('/admin/membership/activate', { id, planId: PLAN.id, requestKey: key(), expectedPayable: 900, payment: payment() })).body;
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/record is missing/);
    expect((await one('SELECT COUNT(*) n FROM membership_payment WHERE user_id = ?', [id])).n).toBe(0);
  });
});

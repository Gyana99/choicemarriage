'use strict';

/**
 * Admin membership plans and plan types (/admin/plans*, /admin/planTypes*). TEST database only.
 * Everything created here carries the test tag and is removed in afterAll; the existing plans and
 * types of the test database are only read (and the default plan is only refused).
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = 'plans-test-admin';
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'PLANTESTMEMBER', role: 'user', loginFrom: 'FontendApplication' });
const tag = `PT${Date.now().toString(36).toUpperCase()}`;
const TYPE_A = `${tag} Alpha`;
const TYPE_B = `${tag} Beta`;
const MEMBER = `${tag}M`;

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const plan = (over = {}) => ({
  membership_plan_name: `${tag} Plan`,
  membership_plan_type: TYPE_A.replace(/ /g, '_'),
  membership_plan_currency: 'INR',
  membership_plan_amount: 999,
  membership_plan_dicount: 10,
  membership_plan_validity_date: 60,
  membership_plan_visibility: 50,
  membership_plan_no_of_photo: -1,
  membership_plan_no_of_contact: 20,
  membership_plan_show_contact_number_other: 20,
  membership_plan_of_send_message: 0,
  membership_plan_chating: 10,
  membership_plan_no_of_horscope: 5,
  ...over,
});
const ids = {};

afterAll(async () => {
  await db.query('DELETE FROM user_plan_deatils WHERE user_id = ?', [MEMBER]);
  await db.query('DELETE FROM edited_plan_details WHERE user_id = ?', [MEMBER]);
  await db.query('DELETE FROM membership_plan WHERE membership_plan_name LIKE ? OR membership_plan_type LIKE ?', [`${tag}%`, `${tag}%`]);
  await db.query('DELETE FROM `type` WHERE type_name LIKE ?', [`${tag}%`]);
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
  await db.close();
});

describe('authorization', () => {
  test.each(['/admin/plans', '/admin/plans/detail', '/admin/plans/save', '/admin/plans/status', '/admin/plans/delete', '/admin/planTypes', '/admin/planTypes/save', '/admin/planTypes/status', '/admin/planTypes/delete'])(
    '%s: admins only',
    async (url) => {
      expect((await call(url, {}, null)).status).toBe(401);
      const m = await call(url, {}, memberToken);
      expect(m.status === 403 || m.body.success === false).toBe(true);
    }
  );
});

describe('plan types', () => {
  test('add, duplicate (any case) refused, empty refused', async () => {
    const a = (await call('/admin/planTypes/save', { type_name: TYPE_A })).body;
    expect(a.success).toBe(true);
    ids.typeA = a.id;
    expect(await one('SELECT name, CAST(deleted AS UNSIGNED) d, CAST(used AS UNSIGNED) u FROM `type` WHERE id = ?', [a.id])).toEqual({ name: TYPE_A.replace(/ /g, '_'), d: 1, u: 0 });
    expect((await call('/admin/planTypes/save', { type_name: TYPE_A.toLowerCase() })).body.success).toBe(false);
    expect((await call('/admin/planTypes/save', { type_name: '   ' })).body.success).toBe(false);
    const b = (await call('/admin/planTypes/save', { type_name: `${tag} Bet` })).body;
    ids.typeB = b.id;
  });

  test('rename while unused', async () => {
    const r = (await call('/admin/planTypes/save', { id: ids.typeB, type_name: TYPE_B })).body;
    expect(r.success).toBe(true);
    expect((await one('SELECT name FROM `type` WHERE id = ?', [ids.typeB])).name).toBe(TYPE_B.replace(/ /g, '_'));
  });

  test('list with summary and search', async () => {
    const r = (await call('/admin/planTypes', { search: tag, pageSize: 25 })).body;
    expect(r.success).toBe(true);
    expect(r.rows.map((x) => x.id).sort()).toEqual([ids.typeA, ids.typeB].sort());
    expect(r.summary.total).toBeGreaterThanOrEqual(8);
  });
});

describe('plans', () => {
  test.each([
    [{ membership_plan_amount: -1 }, 'price'],
    [{ membership_plan_dicount: 100 }, 'discount'],
    [{ membership_plan_amount: 0, membership_plan_dicount: 5 }, 'free'],
    [{ membership_plan_validity_date: 0 }, 'validity'],
    [{ membership_plan_no_of_contact: -2 }, 'benefit'],
    [{ membership_plan_chating: 'ten' }, 'benefit'],
    [{ membership_plan_name: '' }, 'name'],
    [{ membership_plan_type: '' }, 'type'],
    [{ membership_plan_type: 'NoSuchType' }, 'unknown type'],
  ])('refused: %j (%s)', async (over) => {
    const r = (await call('/admin/plans/save', { plan: plan(over) })).body;
    expect(r.success).toBe(false);
    expect(r.message).toEqual(expect.any(String));
  });

  test('create; two at once with the same type: exactly one', async () => {
    const [x, y] = await Promise.all([
      call('/admin/plans/save', { plan: plan() }),
      call('/admin/plans/save', { plan: plan({ membership_plan_name: `${tag} Plan Two` }) }),
    ]);
    expect([x.body.success, y.body.success].filter(Boolean).length).toBe(1);
    const created = x.body.success ? x.body : y.body;
    ids.plan = created.id;
    ids.planId = created.planId;
    const row = await one('SELECT * , CAST(membership_plan_status AS UNSIGNED) st FROM membership_plan WHERE Id = ?', [ids.plan]);
    expect(row).toMatchObject({ membership_plan_amount: 999, membership_plan_dicount: 10, membership_plan_no_of_photo: -1, membership_plan_of_send_message: 0, st: 1 });
    expect(Number((await one('SELECT CAST(used AS UNSIGNED) u FROM `type` WHERE id = ?', [ids.typeA])).u)).toBe(1);
  });

  test('a second plan with a used type, or with the same name, is refused', async () => {
    expect((await call('/admin/plans/save', { plan: plan({ membership_plan_name: `${tag} Other` }) })).body.success).toBe(false);
    const sameName = (await call('/admin/plans/save', { plan: plan({ membership_plan_type: TYPE_B.replace(/ /g, '_'), membership_plan_name: `${tag} plan` }) })).body;
    expect(sameName.success).toBe(false);
    expect(sameName.message).toMatch(/already called/);
  });

  test('list: price after discount, subscribers, filters and summary', async () => {
    const r = (await call('/admin/plans', { search: tag })).body;
    expect(r.success).toBe(true);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ Id: ids.plan, payable: 900, membership_plan_status: 1, active_subscribers: 0, type_name: TYPE_A });
    expect((await call('/admin/plans', { search: tag, minPrice: 901 })).body.rows).toHaveLength(0);
    expect((await call('/admin/plans', { search: tag, maxPrice: 900 })).body.rows).toHaveLength(1);
    expect((await call('/admin/plans', { type: TYPE_A.replace(/ /g, '_') })).body.rows[0].Id).toBe(ids.plan);
    expect((await call('/admin/plans', { search: tag, status: 'inactive' })).body.rows).toHaveLength(0);
    const all = (await call('/admin/plans', { sort: 'price', dir: 'desc', pageSize: 100 })).body;
    expect(all.summary.total).toBe(all.total);
    expect(all.summary.active + all.summary.inactive).toBe(all.summary.total);
    expect(all.types.some((t) => t.id === ids.typeA)).toBe(true);
  });

  test('a type used by a plan cannot be renamed or deleted', async () => {
    expect((await call('/admin/planTypes/save', { id: ids.typeA, type_name: `${tag} Renamed` })).body.success).toBe(false);
    expect((await call('/admin/planTypes/delete', { id: ids.typeA })).body.success).toBe(false);
    const listed = (await call('/admin/planTypes', { search: tag })).body.rows.find((t) => t.id === ids.typeA);
    expect(listed.plan).toMatchObject({ id: ids.plan, active: true });
  });

  test('update: values saved, type unchanged, existing member balances untouched', async () => {
    await db.query("INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date, active_status) VALUES (?, 'x@example.test', ?, ?, DATE_ADD(NOW(), INTERVAL 30 DAY), 1)", [
      MEMBER,
      TYPE_A.replace(/ /g, '_'),
      ids.planId,
    ]);
    await db.query('INSERT INTO edited_plan_details (user_id, photoviwe, sendmessage, horscope, contact_view, contact_view_other, chating, profile_viwe) VALUES (?, -1, 0, 5, 20, 20, 10, 50)', [MEMBER]);
    const r = (await call('/admin/plans/save', { plan: plan({ Id: ids.plan, membership_plan_type: 'Gold', membership_plan_no_of_contact: 99, membership_plan_amount: 1500 }) })).body;
    expect(r.success).toBe(true);
    const row = await one('SELECT membership_plan_type, membership_plan_no_of_contact, membership_plan_amount, membership_plan_updated_date_time FROM membership_plan WHERE Id = ?', [ids.plan]);
    expect(row).toMatchObject({ membership_plan_type: TYPE_A.replace(/ /g, '_'), membership_plan_no_of_contact: 99, membership_plan_amount: 1500 });
    expect(row.membership_plan_updated_date_time).not.toBeNull();
    expect((await one('SELECT contact_view FROM edited_plan_details WHERE user_id = ?', [MEMBER])).contact_view).toBe(20);
    const d = (await call('/admin/plans/detail', { id: ids.plan })).body;
    expect(d.plan).toMatchObject({ active_subscribers: 1, activations: 1, payable: 1350 });
  });

  test('partial update: only the fields sent change; a blank field is refused, not saved', async () => {
    const before = await one('SELECT * FROM membership_plan WHERE Id = ?', [ids.plan]);
    const r = (await call('/admin/plans/save', { plan: { Id: ids.plan, membership_plan_chating: -1 } })).body;
    expect(r.success).toBe(true);
    expect(r.changed).toEqual(['membership_plan_chating']);
    const after = await one('SELECT * FROM membership_plan WHERE Id = ?', [ids.plan]);
    expect(after.membership_plan_chating).toBe(-1);
    for (const k of ['membership_plan_name', 'membership_plan_amount', 'membership_plan_dicount', 'membership_plan_no_of_contact', 'membership_plan_visibility']) {
      expect(after[k]).toEqual(before[k]);
    }
    expect((await call('/admin/plans/save', { plan: { Id: ids.plan, membership_plan_no_of_photo: '' } })).body.success).toBe(false);
    expect((await call('/admin/plans/save', { plan: { Id: ids.plan, membership_plan_amount: 0 } })).body.message).toMatch(/free plan/i);
    expect((await call('/admin/plans/save', { plan: { Id: ids.plan } })).body).toMatchObject({ success: true, unchanged: true });
    expect((await one('SELECT membership_plan_no_of_photo FROM membership_plan WHERE Id = ?', [ids.plan])).membership_plan_no_of_photo).toBe(-1);
  });

  test('list and detail return the website plan list for colour themes', async () => {
    const r = (await call('/admin/plans/detail', { id: ids.plan })).body;
    expect(r.sitePlans.some((p) => p.membership_plan_id === ids.planId)).toBe(true);
    const def = await one('SELECT membership_plan_id FROM membership_plan WHERE membership_plan_default = 1 LIMIT 1');
    expect(r.sitePlans.some((p) => p.membership_plan_id === def.membership_plan_id)).toBe(false);
  });

  test('deactivate hides it from the website list; activate shows it again', async () => {
    expect((await call('/admin/plans/status', { id: ids.plan, active: false })).body.success).toBe(true);
    expect((await call('/admin/plans/status', { id: ids.plan, active: false })).body.success).toBe(false);
    const site = await request(app).post('/getAllData').send({});
    const plans = site.body.ct ? cryptoJsAes.decrypt(site.body) : site.body;
    expect((plans.message || []).some((p) => p.Id === ids.plan)).toBe(false);
    expect((await call('/admin/plans/status', { id: ids.plan, active: true })).body.success).toBe(true);
    const site2 = await request(app).post('/getAllData').send({});
    const plans2 = site2.body.ct ? cryptoJsAes.decrypt(site2.body) : site2.body;
    expect((plans2.message || []).some((p) => p.Id === ids.plan)).toBe(true);
  });

  test('the default plan cannot be deactivated or deleted', async () => {
    const def = await one('SELECT Id FROM membership_plan WHERE membership_plan_default = 1 LIMIT 1');
    expect((await call('/admin/plans/status', { id: def.Id, active: false })).body.success).toBe(false);
    expect((await call('/admin/plans/delete', { id: def.Id })).body.success).toBe(false);
    expect(Number((await one('SELECT CAST(membership_plan_status AS UNSIGNED) s FROM membership_plan WHERE Id = ?', [def.Id])).s)).toBe(1);
  });

  test('a plan with activations cannot be deleted; without, it can and its type is free again', async () => {
    const refused = (await call('/admin/plans/delete', { id: ids.plan })).body;
    expect(refused.success).toBe(false);
    expect(refused.message).toMatch(/Deactivate/);
    await db.query('DELETE FROM user_plan_deatils WHERE user_id = ?', [MEMBER]);
    expect((await call('/admin/plans/delete', { id: ids.plan })).body.success).toBe(true);
    expect(await one('SELECT Id FROM membership_plan WHERE Id = ?', [ids.plan])).toBeUndefined();
    expect(Number((await one('SELECT CAST(used AS UNSIGNED) u FROM `type` WHERE id = ?', [ids.typeA])).u)).toBe(0);
    expect((await call('/admin/plans/detail', { id: ids.plan })).body.success).toBe(false);
  });

  test('an inactive type cannot be used for a new plan; an unused type can be deleted', async () => {
    expect((await call('/admin/planTypes/status', { id: ids.typeB, active: false })).body.success).toBe(true);
    const r = (await call('/admin/plans/save', { plan: plan({ membership_plan_type: TYPE_B.replace(/ /g, '_'), membership_plan_name: `${tag} B` }) })).body;
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/inactive/);
    expect((await call('/admin/planTypes/delete', { id: ids.typeB })).body.success).toBe(true);
    expect(await one('SELECT id FROM `type` WHERE id = ?', [ids.typeB])).toBeUndefined();
  });

  test('every change is in the admin activity log', async () => {
    const n = await one('SELECT COUNT(*) n FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
    expect(Number(n.n)).toBeGreaterThanOrEqual(8);
  });
});

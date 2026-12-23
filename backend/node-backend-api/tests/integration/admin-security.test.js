'use strict';

/**
 * Admin login and role rules. Runs against the TEST database; the accounts it creates are removed.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');

const app = createApp();
const tag = `t${Date.now().toString(36)}`;
const PASS = `Pw-${tag}`;
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const superToken = token({ user_id: 'admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const subToken = token({ user_id: tag, role: 'SUBADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'member', role: 'user', loginFrom: 'FontendApplication' });

const post = (url, body, t) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  return typeof body === 'string' ? r.set('Content-Type', 'text/plain').send(body) : r.send(body);
};
/** Encrypted request / response, as the Angular apps send them. */
const sealed = async (url, body, t) => {
  const r = await post(url, cryptoJsAes.encrypt(body), t);
  return r.body && r.body.ct ? cryptoJsAes.decrypt(r.body) : r.body;
};

beforeAll(async () => {
  await db.query("INSERT INTO admin (UserId, Password, name, role, permission, published) VALUES (?, ?, 'Test Sub', 'SUBADMIN', '[]', 1)", [tag, PASS]);
});
afterAll(async () => {
  await db.query('DELETE FROM admin WHERE UserId LIKE ?', [`${tag}%`]);
  await db.close();
});

describe('/adminLogin', () => {
  test('accepts the right password and refuses a wrong one', async () => {
    expect((await post('/adminLogin', { userId: tag, password: PASS })).body.success).toBe(true);
    expect((await post('/adminLogin', { userId: tag, password: 'wrong' })).body.success).toBe(false);
  });
  test.each([[{ password: true }], [{ password: 0 }], [{ password: [] }], [{ password: {} }], [{ password: '' }], [{ userId: 0, password: true }]])(
    'refuses %j', async (body) => {
      const r = await post('/adminLogin', { userId: tag, ...body });
      expect(r.body.success).not.toBe(true);
      expect(r.body.token).toBeUndefined();
    }
  );
});

describe('admin accounts', () => {
  const change = { table: 'admin', data: { role: 'SUPER_ADMIN' }, whereConditions: { UserId: tag } };
  test('a sub-admin cannot change, add or delete them', async () => {
    expect((await sealed('/update', change, subToken)).success).toBe(false);
    expect((await sealed('/save', { table: 'admin', data: { UserId: `${tag}b`, role: 'SUPER_ADMIN' } }, subToken)).success).toBe(false);
    const del = await request(app).delete('/delete').set('Authorization', `Bearer ${subToken}`)
      .send(cryptoJsAes.encrypt({ table: 'admin', whereConditions: { UserId: tag } }));
    expect(del.body.success).toBe(false);
    const [row] = await db.query('SELECT role FROM admin WHERE UserId = ?', [tag]);
    expect(row.role).toBe('SUBADMIN');
  });
  test('only a super admin receives the Password column', async () => {
    const q = { table: 'admin', projection: ['*'], whereConditions: { UserId: tag } };
    const sub = await sealed('/fetch', q, subToken);
    expect(sub.data[0].UserId).toBe(tag);
    expect(sub.data[0].Password).toBeUndefined();
    expect((await sealed('/fetch', q, superToken)).data[0].Password).toBe(PASS);
    expect((await sealed('/fetch', q, memberToken)).success).toBe(false);
  });
});

describe('admin-only endpoints', () => {
  test.each(['/userActivation', '/updateEditedPlanDetails', '/logoUplode', '/bannerAdv', '/makeActinForMultipulData'])(
    '%s refuses a member token', async (url) => {
      expect((await post(url, {}, memberToken)).status).toBe(403);
      expect((await post(url, {})).status).toBe(401);
    }
  );
  test('members may read lookups but not add to them', async () => {
    expect((await post('/annual_income', { status: 23 }, memberToken)).body.success).toBe(true);
    expect((await post('/annual_income', { status: 25, annualincome: tag }, memberToken)).status).toBe(401);
  });
});

test('/dynaquayunsequary serves public tables only, however they are written', async () => {
  expect((await post('/dynaquayunsequary', 'SELECT * FROM country LIMIT 1')).body.success).toBe(true);
  for (const sql of ['SELECT * FROM`auth_user`', 'SELECT * FROM(admin)', 'SELECT * FROM/**/user_info']) {
    // eslint-disable-next-line no-await-in-loop
    expect((await post('/dynaquayunsequary', sql)).body.success).toBe(false);
  }
});

test('/memberpaln adds a plan for a blank Id, as the Angular form sends it', async () => {
  const value = { Id: '', membership_plan_type: tag, membership_plan_name: tag, membership_plan_amount: 10 };
  try {
    expect((await post('/memberpaln', { value }, superToken)).body.success).toBe(true);
    const rows = await db.query('SELECT membership_plan_id FROM membership_plan WHERE membership_plan_name = ?', [tag]);
    expect(rows).toHaveLength(1);
    expect(rows[0].membership_plan_id).toBeTruthy();
  } finally {
    await db.query('DELETE FROM membership_plan WHERE membership_plan_name = ?', [tag]);
  }
});

test('bulk mail skips unknown addresses and works without a published logo', async () => {
  const body = { Subject: 'x', message: 'x', mailIds: ['nobody@example.test'], filepath: '', imgpath: '200' };
  expect((await post('/sendCustmMail', body, superToken)).status).toBe(200);
});

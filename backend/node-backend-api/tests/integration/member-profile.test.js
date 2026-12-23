'use strict';

/**
 * POST /admin/memberProfile (admin member profile page) and the secret stripping of /getprofile
 * and /getAllDataById. Runs against the TEST database and only reads.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { _internal: profile } = require('../../src/controllers/memberProfileController');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const adminToken = token({ user_id: 'admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'member', role: 'user', loginFrom: 'FontendApplication' });

const call = async (url, body, t) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};

let memberId = null;
beforeAll(async () => {
  const rows = await db.query('SELECT u.user_id FROM user_info u JOIN auth_user a ON a.auth_ID = u.user_id LIMIT 1');
  memberId = rows.length ? rows[0].user_id : null;
});
afterAll(async () => {
  await db.close();
});

describe('/admin/memberProfile', () => {
  test('needs an admin token', async () => {
    expect((await call('/admin/memberProfile', { id: 'X' })).status).toBe(401);
    expect((await call('/admin/memberProfile', { id: 'X' }, memberToken)).status).toBe(403);
  });

  test('invalid and unknown ids answer found: false', async () => {
    for (const id of ['', "x' OR 1=1 --", 'NOPE_DOES_NOT_EXIST_123']) {
      const r = await call('/admin/memberProfile', { id }, adminToken);
      expect(r.status).toBe(200);
      expect(r.body.found).toBe(false);
    }
  });

  test('returns every section without secrets', async () => {
    if (!memberId) return;
    const r = await call('/admin/memberProfile', { id: memberId }, adminToken);
    expect(r.body.found).toBe(true);
    expect(r.body.member.user_id).toBe(memberId);
    for (const c of config.security.sensitiveColumns) expect(r.body.member).not.toHaveProperty(c);
    expect(r.body).toHaveProperty('membership.activities');
    expect(r.body).toHaveProperty('documents.idProof');
    expect(Array.isArray(r.body.photos)).toBe(true);
    expect(r.body.completion.total).toBeGreaterThan(0);
  });
});

describe('secrets are never sent', () => {
  test('/getAllDataById strips auth_password for admins too', async () => {
    if (!memberId) return;
    const r = await call('/getAllDataById', { id: memberId }, adminToken);
    expect(r.body.status).toBe(true);
    for (const c of config.security.sensitiveColumns) expect(r.body.data[0]).not.toHaveProperty(c);
  });

  test('/getprofile does not send the OTP', async () => {
    if (!memberId) return;
    const r = await call('/getprofile', { userid: memberId }, adminToken);
    expect(r.body.success).toBe(true);
    expect(r.body.user_info).not.toHaveProperty('user_otp');
  });
});

describe('labels', () => {
  test('height', () => {
    expect(profile.heightLabel(142)).toBe('4ft 8in (142 cm)');
    expect(profile.heightLabel('152')).toBe('5ft (152 cm)');
    expect(profile.heightLabel(null)).toBeNull();
    expect(profile.heightLabel('')).toBeNull();
  });

  test('annual income: 0 is "No Income", not missing', () => {
    const label = profile.incomeLabeler([{ annualincome: 10, amount: 10, annualincome_text: 'Lakh' }]);
    expect(label(10)).toBe('10 Lakh');
    expect(label('10')).toBe('10 Lakh');
    expect(label(0)).toBe('No Income');
    expect(label('')).toBeNull();
    expect(label(null)).toBeNull();
  });
});

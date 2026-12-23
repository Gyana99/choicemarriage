'use strict';

/**
 * Admin delete request page (/admin/deleteRequests*). Runs against the TEST database with the
 * 20261220_delete_request_review migration applied. Every member and request it creates is its own
 * (ids starting with the test tag) and is removed again in afterAll.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const ctl = require('../../src/controllers/deleteRequestController');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = 'delreq-test-admin';
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'member', role: 'user', loginFrom: 'FontendApplication' });
const tag = `DR${Date.now().toString(36).toUpperCase()}`;
const A = `${tag}A`; // approved in the tests (profile removed)
const B = `${tag}B`; // rejected in the tests (profile kept)
const C = `${tag}C`; // request without a profile any more

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const req = {};

async function addMember(id, name) {
  await db.query(
    "INSERT INTO user_info (user_id, user_full_name, user_email, user_phone_no, country_code, user_gender, user_profile_image) VALUES (?, ?, ?, '9000000001', '+91', 'Male', NULL)",
    [id, name, `${id.toLowerCase()}@example.test`]
  );
  await db.query("INSERT INTO auth_user (auth_ID, auth_email, account_status) VALUES (?, ?, 'active')", [id, `${id.toLowerCase()}@example.test`]);
}
async function addRequest(id, cause) {
  return (await db.query('INSERT INTO user_delete_request (user_id, user_cause) VALUES (?, ?)', [id, cause])).insertId;
}

beforeAll(async () => {
  ctl._internal.resetCache();
  await addMember(A, `${tag} Alpha`);
  await addMember(B, `${tag} Beta`);
  req.a = await addRequest(A, 'Found my partner');
  req.b = await addRequest(B, 'Taking a break');
  req.c = await addRequest(C, 'Old request');
});

afterAll(async () => {
  for (const id of [A, B, C]) {
    await db.query('DELETE FROM user_delete_request WHERE user_id = ?', [id]);
    await db.query('DELETE FROM user_info WHERE user_id = ?', [id]);
    await db.query('DELETE FROM auth_user WHERE auth_ID = ?', [id]);
  }
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
  await db.close();
});

describe('authorization', () => {
  test.each(['/admin/deleteRequests', '/admin/deleteRequests/summary', '/admin/deleteRequests/detail', '/admin/deleteRequests/approve', '/admin/deleteRequests/reject'])(
    '%s needs an admin',
    async (url) => {
      expect((await call(url, {}, null)).status).toBe(401);
      expect((await call(url, {}, memberToken)).status).toBe(403);
    }
  );
});

describe('list and summary', () => {
  test('lists the requests with member details, newest first, and real counts', async () => {
    const r = await call('/admin/deleteRequests', { search: tag, limit: 10 });
    expect(r.body.success).toBe(true);
    expect(r.body.total).toBe(3);
    expect(r.body.features).toEqual({ reject: true });
    const a = r.body.data.find((x) => x.user_id === A);
    expect(a).toMatchObject({ request_id: req.a, name: `${tag} Alpha`, email: `${A.toLowerCase()}@example.test`, phone: '+91 9000000001', reason: 'Found my partner', status: 'pending', profile_exists: true, account_status: 'active' });
    const c = r.body.data.find((x) => x.user_id === C);
    expect(c).toMatchObject({ status: 'pending', profile_exists: false, name: null, photo: null });
    const total = await one('SELECT COUNT(*) AS n FROM user_delete_request');
    expect(r.body.summary.total).toBe(Number(total.n));
    expect(r.body.summary.pending + r.body.summary.approved + r.body.summary.rejected).toBe(r.body.summary.total);
  });

  test('paging, sorting, status and date filters', async () => {
    const page1 = await call('/admin/deleteRequests', { search: tag, limit: 2, offset: 0, sort: 'id', dir: 'asc' });
    const page2 = await call('/admin/deleteRequests', { search: tag, limit: 2, offset: 2, sort: 'id', dir: 'asc' });
    expect(page1.body.data.map((x) => x.user_id)).toEqual([A, B]);
    expect(page2.body.data.map((x) => x.user_id)).toEqual([C]);
    expect((await call('/admin/deleteRequests', { search: tag, status: 'approved' })).body.total).toBe(0);
    expect((await call('/admin/deleteRequests', { search: tag, from: '2000-01-01', to: '2000-01-02' })).body.total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await call('/admin/deleteRequests', { search: tag, from: '2000-01-01', to: today })).body.total).toBeGreaterThanOrEqual(2);
    // bad input falls back to safe defaults instead of reaching SQL
    const odd = await call('/admin/deleteRequests', { search: "x' OR 1=1 --", sort: 'drop table', dir: 'sideways', limit: 99999, from: 'yesterday' });
    expect(odd.body.success).toBe(true);
    expect(odd.body.total).toBe(0);
  });

  test('summary endpoint', async () => {
    const r = await call('/admin/deleteRequests/summary', {});
    expect(r.body.success).toBe(true);
    expect(r.body.summary.pending).toBeGreaterThanOrEqual(3);
  });
});

describe('detail', () => {
  test('member, request and other requests', async () => {
    const r = await call('/admin/deleteRequests/detail', { requestId: req.a });
    expect(r.body.success).toBe(true);
    expect(r.body.request.user_id).toBe(A);
    expect(r.body.member).toMatchObject({ user_id: A, gender: 'Male', account_status: 'active' });
    expect(r.body.otherRequests).toEqual([]);
  });
  test('unknown request', async () => {
    expect((await call('/admin/deleteRequests/detail', { requestId: 999999999 })).body.success).toBe(false);
    expect((await call('/admin/deleteRequests/detail', { requestId: 'abc' })).body.success).toBe(false);
  });
});

describe('reject', () => {
  test('needs a reason', async () => {
    const r = await call('/admin/deleteRequests/reject', { requestId: req.b, reason: '  ' });
    expect(r.body.success).toBe(false);
    expect(r.body.message).toMatch(/reason/);
    expect((await one('SELECT review_status FROM user_delete_request WHERE request_id = ?', [req.b])).review_status).toBeNull();
  });

  test('rejects once, keeps the profile, refuses a second time and an approval', async () => {
    const r = await call('/admin/deleteRequests/reject', { requestId: req.b, reason: 'Member asked to keep the profile' });
    expect(r.body.success).toBe(true);
    const row = await one('SELECT CAST(states AS UNSIGNED) AS states, review_status, review_note, reviewed_by, reviewed_at FROM user_delete_request WHERE request_id = ?', [req.b]);
    expect(row).toMatchObject({ states: 0, review_status: 'rejected', review_note: 'Member asked to keep the profile', reviewed_by: ADMIN });
    expect(row.reviewed_at).not.toBeNull();
    expect(await db.query('SELECT 1 FROM user_info WHERE user_id = ?', [B])).toHaveLength(1);
    expect((await call('/admin/deleteRequests/reject', { requestId: req.b, reason: 'again and again' })).body.message).toMatch(/already been rejected/);
    expect((await call('/admin/deleteRequests/approve', { requestId: req.b })).body.message).toMatch(/already been rejected/);
    expect(await db.query('SELECT 1 FROM user_info WHERE user_id = ?', [B])).toHaveLength(1);
    const list = await call('/admin/deleteRequests', { search: B });
    expect(list.body.data[0].status).toBe('rejected');
  });
});

describe('approve', () => {
  test('archives the contact details, removes the profile, closes duplicates, refuses a second time', async () => {
    const dup = await addRequest(A, 'Second request');
    const r = await call('/admin/deleteRequests/approve', { requestId: req.a });
    expect(r.body.success).toBe(true);
    expect(r.body.message).toMatch(/has been removed/);
    expect(await db.query('SELECT 1 FROM user_info WHERE user_id = ?', [A])).toHaveLength(0);
    expect(await db.query('SELECT 1 FROM auth_user WHERE auth_ID = ?', [A])).toHaveLength(0);
    const rows = await db.query(
      'SELECT request_id, CAST(states AS UNSIGNED) AS states, review_status, reviewed_by, user_name, user_mailid, user_phone_number FROM user_delete_request WHERE user_id = ? ORDER BY request_id',
      [A]
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ states: 1, review_status: 'approved', reviewed_by: ADMIN, user_name: `${tag} Alpha`, user_phone_number: '+91 9000000001' });
    }
    expect(rows.map((x) => x.request_id)).toEqual([req.a, dup]);
    const again = await call('/admin/deleteRequests/approve', { requestId: req.a });
    expect(again.body.success).toBe(false);
    expect(again.body.message).toMatch(/already been approved/);
    // approved request still lists, with the archived details
    const list = await call('/admin/deleteRequests', { search: A, status: 'approved' });
    expect(list.body.data[0]).toMatchObject({ name: `${tag} Alpha`, profile_exists: false, status: 'approved' });
    const log = await db.query("SELECT action_type FROM admin_activity_log WHERE admin_user_id = ? AND target_user_id = ?", [ADMIN, A]);
    expect(log.map((x) => x.action_type)).toContain('Approve Delete Request');
  });

  test('a request whose profile is already gone is only closed', async () => {
    const r = await call('/admin/deleteRequests/approve', { requestId: req.c });
    expect(r.body.success).toBe(true);
    expect(r.body.message).toMatch(/already been removed/);
  });

  test('two approvals at once: exactly one succeeds', async () => {
    await addMember(`${A}2`, 'Race');
    const id = await addRequest(`${A}2`, 'race');
    try {
      const [x, y] = await Promise.all([call('/admin/deleteRequests/approve', { requestId: id }), call('/admin/deleteRequests/approve', { requestId: id })]);
      expect([x.body.success, y.body.success].filter(Boolean)).toHaveLength(1);
    } finally {
      await db.query('DELETE FROM user_delete_request WHERE user_id = ?', [`${A}2`]);
      await db.query('DELETE FROM user_info WHERE user_id = ?', [`${A}2`]);
      await db.query('DELETE FROM auth_user WHERE auth_ID = ?', [`${A}2`]);
    }
  });
});

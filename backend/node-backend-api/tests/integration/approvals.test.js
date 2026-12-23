'use strict';

/**
 * Approve pages API (/admin/approvals*) with the existing approve actions. Runs against the TEST
 * database with 20261221_approval_review.sql applied. Members and rows it creates carry the test
 * tag and are removed in afterAll.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { resetColumnsCache } = require('../../src/helpers/optionalColumns');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = 'approvals-test-admin';
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const tag = `AP${Date.now().toString(36).toUpperCase()}`;
const A = `${tag}A`;
const B = `${tag}B`;
const memberToken = token({ user_id: A, role: 'user', loginFrom: 'FontendApplication' });
const PHONE = `7${String(Date.now()).slice(-8)}`;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const insertId = async (sql, p) => (await db.query(sql, p)).insertId;
const ids = {};

beforeAll(async () => {
  resetColumnsCache();
  for (const [id, gender, n] of [[A, 'Female', 1], [B, 'Male', 2]]) {
    await db.query(
      "INSERT INTO user_info (user_id, user_fname, user_full_name, user_gender, user_email, user_status, user_whatsapp_no, user_creation_date_time) VALUES (?, 'Ap', ?, ?, ?, 'Pending', ?, NOW())",
      [id, `${tag} Member ${n}`, gender, `${id.toLowerCase()}@example.test`, `${PHONE}${n}`]
    );
    await db.query("INSERT INTO auth_user (auth_ID, auth_email, auth_phone_no, account_status) VALUES (?, ?, ?, 'active')", [id, `${id.toLowerCase()}@example.test`, `${PHONE}${n}`]);
  }
  ids.doc = await insertId('INSERT INTO use_id_upload (user_ID, ID_image) VALUES (?, ?)', [A, `${tag}.jpg`]);
  ids.horo = await insertId('INSERT INTO use_horoscope_upload (user_ID, ID_image) VALUES (?, ?)', [A, `${tag}h.jpg`]);
  ids.photo = await insertId("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, ?, ?, 'pending')", [A, `${tag}p.jpg`, `${tag}p.jpg`]);
  ids.email = await insertId('INSERT INTO email_id_update (user_id, old_email_id, new_email_id, change_states) VALUES (?, ?, ?, 0)', [A, `${A.toLowerCase()}@example.test`, `${tag.toLowerCase()}new@example.test`]);
  ids.emailTaken = await insertId('INSERT INTO email_id_update (user_id, old_email_id, new_email_id, change_states) VALUES (?, ?, ?, 0)', [B, `${B.toLowerCase()}@example.test`, `${A.toLowerCase()}@example.test`]);
  ids.gender = await insertId("INSERT INTO gender_update (user_id, old_gender, new_gender, change_states) VALUES (?, 'Female', 'Male', 0)", [A]);
  ids.whatsapp = await insertId("INSERT INTO whatsapp_no_update (user_id, old_whatsapp_no, new_whatsapp_no, c_code, change_states) VALUES (?, ?, ?, '91', 0)", [B, `${PHONE}2`, `${PHONE}9`]);
});

afterAll(async () => {
  for (const t of ['use_id_upload', 'use_horoscope_upload', 'use_payment_slip_upload', 'user_profile_images']) await db.query(`DELETE FROM ${t} WHERE user_ID IN (?, ?)`, [A, B]);
  for (const t of ['email_id_update', 'gender_update', 'mobile_no_update', 'whatsapp_no_update']) await db.query(`DELETE FROM ${t} WHERE user_id IN (?, ?)`, [A, B]);
  await db.query('DELETE FROM user_info WHERE user_id IN (?, ?)', [A, B]);
  await db.query('DELETE FROM auth_user WHERE auth_ID IN (?, ?)', [A, B]);
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
  await db.close();
});

describe('authorization', () => {
  test.each(['/admin/approvals', '/admin/approvals/summary', '/admin/approvals/detail', '/admin/approvals/reject', '/admin/approvals/members'])('%s: admins only', async (url) => {
    expect((await call(url, { kind: 'email' }, null)).status).toBe(401);
    const asMember = await call(url, { kind: 'email' }, memberToken);
    expect(asMember.status === 403 || asMember.body.success === false).toBe(true);
  });
});

describe('lists', () => {
  test('unknown kind is refused', async () => {
    expect((await call('/admin/approvals', { kind: 'nope' })).body.success).toBe(false);
  });

  test.each([
    ['user', A], ['photo', A], ['idProof', A], ['horoscope', A], ['email', A], ['gender', A], ['whatsapp', B],
  ])('%s: pending row of the member, with summary and features', async (kind, member) => {
    const r = (await call('/admin/approvals', { kind, status: 'pending', search: member, pageSize: 25 })).body;
    expect(r.success).toBe(true);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.status === 'pending')).toBe(true);
    expect(r.rows.some((x) => x.user_id === member)).toBe(true); // the search also matches requested values
    expect(r.summary).toEqual(expect.objectContaining({ total: expect.any(Number), pending: expect.any(Number) }));
    expect(r.features.reject).toBe(kind !== 'user');
    expect(r.rows.find((x) => x.user_id === member).name).toContain(tag);
  });

  test('change request rows carry the current and the requested value', async () => {
    const r = (await call('/admin/approvals', { kind: 'whatsapp', search: B })).body.rows[0];
    expect(r).toMatchObject({ current_value: `${PHONE}2`, new_value: `${PHONE}9`, new_code: '91' });
  });

  test('search by requested value, paging and sorting', async () => {
    const r = (await call('/admin/approvals', { kind: 'email', status: 'all', search: `${tag.toLowerCase()}new`, sort: 'name', dir: 'asc', page: 1, pageSize: 10 })).body;
    expect(r.total).toBe(1);
    expect(r.rows[0].id).toBe(ids.email);
  });

  test('date filter on the upload date', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const r = (await call('/admin/approvals', { kind: 'idProof', status: 'all', search: A, from: today, to: today })).body;
    expect(r.rows.map((x) => x.id)).toContain(ids.doc);
    const old = (await call('/admin/approvals', { kind: 'idProof', status: 'all', search: A, to: '2000-01-01' })).body;
    expect(old.total).toBe(0);
  });

  test('summary of every queue for the home page', async () => {
    const r = (await call('/admin/approvals/summary', {})).body;
    expect(Object.keys(r.kinds).sort()).toEqual(['deleteRequest', 'email', 'gender', 'horoscope', 'idProof', 'mobile', 'photo', 'sal', 'story', 'user', 'whatsapp']);
    expect(r.kinds.story).toEqual(expect.objectContaining({ pending: expect.any(Number) }));
    expect(r.kinds.email.pending).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(r.recent)).toBe(true);
  });

  test('member lookup', async () => {
    const r = (await call('/admin/approvals/members', { q: A })).body;
    expect(r.rows[0].user_id).toBe(A);
  });

  test('every member for the upload dropdown', async () => {
    const r = (await call('/admin/approvals/members', { all: true })).body;
    const n = (await one('SELECT COUNT(*) n FROM user_info WHERE user_id IS NOT NULL AND user_id <> ""')).n;
    expect(r.rows.length).toBe(Number(n));
    expect(r.rows.find((m) => m.user_id === B)).toMatchObject({ name: expect.stringContaining(tag), member_status: 'Pending' });
  });
});

describe('reject', () => {
  test('needs a reason', async () => {
    const r = (await call('/admin/approvals/reject', { kind: 'gender', id: ids.gender, reason: 'no' })).body;
    expect(r.success).toBe(false);
    expect(Number((await one('SELECT CAST(change_states AS UNSIGNED) s FROM gender_update WHERE id = ?', [ids.gender])).s)).toBe(0);
  });

  test('member profiles cannot be rejected', async () => {
    const u = await one('SELECT Id FROM user_info WHERE user_id = ?', [A]);
    expect((await call('/admin/approvals/reject', { kind: 'user', id: u.Id, reason: 'Not allowed' })).body.success).toBe(false);
  });

  test('a change request: closed, the current value is not changed, refused twice', async () => {
    const r = (await call('/admin/approvals/reject', { kind: 'gender', id: ids.gender, reason: 'Proof does not match' })).body;
    expect(r.success).toBe(true);
    const row = await one('SELECT CAST(change_states AS UNSIGNED) s, review_status, review_note, reviewed_by FROM gender_update WHERE id = ?', [ids.gender]);
    expect(row).toMatchObject({ review_status: 'rejected', review_note: 'Proof does not match', reviewed_by: ADMIN });
    expect(Number(row.s)).toBe(1);
    expect((await one('SELECT user_gender g FROM user_info WHERE user_id = ?', [A])).g).toBe('Female');
    expect((await call('/admin/approvals/reject', { kind: 'gender', id: ids.gender, reason: 'Proof does not match' })).body.success).toBe(false);
    expect((await call('/admin/reviewChangeRequest', { kind: 'gender', requestId: ids.gender })).body.success).toBe(false);
    const listed = (await call('/admin/approvals', { kind: 'gender', status: 'rejected', search: A })).body.rows;
    expect(listed.map((x) => x.id)).toContain(ids.gender);
  });

  test('a document: stays unverified with the reason; a new upload makes it pending again', async () => {
    expect((await call('/admin/approvals/reject', { kind: 'idProof', id: ids.doc, reason: 'The photo is blurred' })).body.success).toBe(true);
    let row = await one('SELECT CAST(status AS UNSIGNED) s, review_status, review_note FROM use_id_upload WHERE id = ?', [ids.doc]);
    expect(row).toMatchObject({ review_status: 'rejected', review_note: 'The photo is blurred' });
    expect(Number(row.s)).toBe(0);
    // the member uploads again (same endpoint the website uses)
    const up = await call('/idProofUplode', { data: PNG, user_Id: A }, memberToken);
    expect(up.body.success).toBe(true);
    row = await one('SELECT review_status, review_note, created_At FROM use_id_upload WHERE id = ?', [ids.doc]);
    expect(row.review_status).toBeNull();
    expect(row.review_note).toBeNull();
    expect(row.created_At).not.toBeNull();
  });

  test('a photo: status reject with the reason', async () => {
    expect((await call('/admin/approvals/reject', { kind: 'photo', id: ids.photo, reason: 'Group photo, face not clear' })).body.success).toBe(true);
    expect(await one('SELECT status, review_note FROM user_profile_images WHERE id = ?', [ids.photo])).toEqual({ status: 'reject', review_note: 'Group photo, face not clear' });
  });
});

describe('approve (existing actions) records the review', () => {
  test('document verify', async () => {
    expect((await call('/admin/reviewDocument', { kind: 'horoscope', docId: ids.horo, action: 'approve' })).body.success).toBe(true);
    const row = await one('SELECT CAST(status AS UNSIGNED) s, review_status, reviewed_by FROM use_horoscope_upload WHERE id = ?', [ids.horo]);
    expect(row).toMatchObject({ review_status: 'approved', reviewed_by: ADMIN });
    expect((await call('/admin/approvals/reject', { kind: 'horoscope', id: ids.horo, reason: 'Too late now' })).body.success).toBe(false);
  });

  test('email change: refused when another member uses the address, the value is untouched', async () => {
    const r = (await call('/admin/reviewChangeRequest', { kind: 'email', requestId: ids.emailTaken })).body;
    expect(r.success).toBe(false);
    expect((await one('SELECT user_email e FROM user_info WHERE user_id = ?', [B])).e).toBe(`${B.toLowerCase()}@example.test`);
  });

  test('email change: applied to profile and login, recorded, only once (two admins at the same time)', async () => {
    const [x, y] = await Promise.all([
      call('/admin/reviewChangeRequest', { kind: 'email', requestId: ids.email }),
      call('/admin/reviewChangeRequest', { kind: 'email', requestId: ids.email }),
    ]);
    expect([x.body.success, y.body.success].filter(Boolean).length).toBe(1);
    const email = `${tag.toLowerCase()}new@example.test`;
    expect((await one('SELECT user_email e FROM user_info WHERE user_id = ?', [A])).e).toBe(email);
    expect((await one('SELECT auth_email e FROM auth_user WHERE auth_ID = ?', [A])).e).toBe(email);
    expect((await one('SELECT review_status r FROM email_id_update WHERE id = ?', [ids.email])).r).toBe('approved');
    const listed = (await call('/admin/approvals', { kind: 'email', status: 'approved', search: A })).body.rows;
    expect(listed.map((z) => z.id)).toContain(ids.email);
  });

  test('WhatsApp change does not touch the registered mobile number', async () => {
    expect((await call('/admin/reviewChangeRequest', { kind: 'whatsapp', requestId: ids.whatsapp })).body.success).toBe(true);
    const u = await one('SELECT user_whatsapp_no w FROM user_info WHERE user_id = ?', [B]);
    const a = await one('SELECT auth_phone_no p FROM auth_user WHERE auth_ID = ?', [B]);
    expect(u.w).toBe(`${PHONE}9`);
    expect(a.p).toBe(`${PHONE}2`);
  });

  test('detail: row, earlier requests and admin actions on the member', async () => {
    const r = (await call('/admin/approvals/detail', { kind: 'email', id: ids.email })).body;
    expect(r.success).toBe(true);
    expect(r.row).toMatchObject({ id: ids.email, status: 'approved', user_id: A });
    expect(r.activity.some((a) => a.admin_user_id === ADMIN)).toBe(true);
    expect((await call('/admin/approvals/detail', { kind: 'email', id: 999999999 })).body.success).toBe(false);
  });
});

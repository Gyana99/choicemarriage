'use strict';

/**
 * Member requests end to end (TEST database): ownership rules on the generic endpoints and the
 * document uploads, private files, /member/requests and /member/changeRequest, with the admin's
 * approve / reject in between. Members and rows it creates carry the test tag and are removed.
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { resetColumnsCache } = require('../../src/helpers/optionalColumns');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = 'member-requests-test-admin';
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const tag = `MR${Date.now().toString(36).toUpperCase()}`;
const A = `${tag}A`;
const B = `${tag}B`;
const mail = (id) => `${id.toLowerCase()}@example.test`;
// member A signs in with the e-mail address: the token carries the login, not the profile id
const tokenA = token({ user_id: mail(A), role: 'user', loginFrom: 'FontendApplication' });
const tokenB = token({ user_id: B, role: 'user', loginFrom: 'FontendApplication' });
const PHONE = `9${String(Date.now()).slice(-8)}`;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
/** Encrypted generic CRUD call, as the Angular apps send it. */
const sealed = async (method, url, body, t) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${t}`);
  const res = await r.send(cryptoJsAes.encrypt(body));
  return res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body;
};
const get = (url, t) => {
  const r = request(app).get(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  return r;
};
const one = async (sql, p) => (await db.query(sql, p))[0];

beforeAll(async () => {
  resetColumnsCache();
  for (const [id, gender, n] of [[A, 'Female', 1], [B, 'Male', 2]]) {
    await db.query(
      "INSERT INTO user_info (user_id, user_fname, user_full_name, user_gender, user_email, user_phone_no, country_code, user_status, user_whatsapp_no, whats_app_c_code, user_creation_date_time) VALUES (?, 'Mr', ?, ?, ?, ?, '91', 'Approved', ?, '91', NOW())",
      [id, `${tag} Member ${n}`, gender, mail(id), `${PHONE}${n}`, `${PHONE}${n}`]
    );
    await db.query("INSERT INTO auth_user (auth_ID, auth_email, auth_phone_no, account_status) VALUES (?, ?, ?, 'active')", [id, mail(id), `${PHONE}${n}`]);
  }
});

afterAll(async () => {
  for (const t of ['use_id_upload', 'use_horoscope_upload', 'use_payment_slip_upload', 'user_profile_images']) {
    const rows = await db.query(`SELECT ID_image FROM ${t} WHERE user_ID IN (?, ?)`, [A, B]).catch(() => []);
    for (const r of rows) {
      for (const f of ['idproof', 'horoscope', 'paymentslip']) fs.rmSync(path.join(config.uploads.path, f, String(r.ID_image || '')), { force: true });
    }
    await db.query(`DELETE FROM ${t} WHERE user_ID IN (?, ?)`, [A, B]);
  }
  for (const t of ['email_id_update', 'gender_update', 'mobile_no_update', 'whatsapp_no_update', 'user_delete_request']) await db.query(`DELETE FROM ${t} WHERE user_id IN (?, ?)`, [A, B]);
  await db.query('DELETE FROM user_info WHERE user_id IN (?, ?)', [A, B]);
  await db.query('DELETE FROM auth_user WHERE auth_ID IN (?, ?)', [A, B]);
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
  await db.close();
});

describe('generic endpoints: members change their own rows only', () => {
  test("a member cannot edit another member's profile", async () => {
    const r = await sealed('post', '/update', { table: 'user_info', data: { user_fname: 'Hacked' }, whereConditions: { user_id: B } }, tokenA);
    expect(r.success).toBe(false);
    expect((await one('SELECT user_fname FROM user_info WHERE user_id = ?', [B])).user_fname).toBe('Mr');
  });

  test('a member edits their own profile; verified details sent unchanged are accepted', async () => {
    const r = await sealed('post', '/update', {
      table: 'user_info',
      data: { user_fname: 'Ms', user_gender: 'Female', user_email: mail(A), user_whatsapp_no: `${PHONE}1` },
      whereConditions: { user_id: A },
    }, tokenA);
    expect(r.success).toBe(true);
    expect((await one('SELECT user_fname FROM user_info WHERE user_id = ?', [A])).user_fname).toBe('Ms');
  });

  test.each([
    ['user_gender', 'Male'], ['user_email', 'other@example.test'], ['user_whatsapp_no', '9000000000'], ['user_status', 'Approved2'], ['user_membership_plan_type', 'Gold'],
  ])('a member cannot change %s directly', async (col, value) => {
    const before = await one(`SELECT ${col} AS v FROM user_info WHERE user_id = ?`, [A]);
    const r = await sealed('post', '/update', { table: 'user_info', data: { [col]: value }, whereConditions: { user_id: A } }, tokenA);
    expect(r.success).toBe(false);
    expect((await one(`SELECT ${col} AS v FROM user_info WHERE user_id = ?`, [A])).v).toBe(before.v);
  });

  test('review tables are read-only for members (no self-verification, no direct change requests)', async () => {
    await db.query('INSERT INTO use_id_upload (user_ID, ID_image) VALUES (?, ?)', [A, `${tag}self.jpg`]);
    const upd = await sealed('post', '/update', { table: 'use_id_upload', data: { status: 1 }, whereConditions: { user_ID: A } }, tokenA);
    expect(upd.success).toBe(false);
    expect(Number((await one('SELECT CAST(status AS UNSIGNED) AS s FROM use_id_upload WHERE user_ID = ?', [A])).s)).toBe(0);
    await db.query('DELETE FROM use_id_upload WHERE user_ID = ?', [A]);
    const ins = await sealed('post', '/save', { table: 'email_id_update', data: { user_id: A, old_email_id: mail(A), new_email_id: 'x@example.test' } }, tokenA);
    expect(ins.success).toBe(false);
    const closeAll = await sealed('post', '/update', { table: 'gender_update', data: { change_states: 1 }, whereConditions: { user_id: A } }, tokenA);
    expect(closeAll.success).toBe(false);
  });

  test('login records cannot be written by members', async () => {
    const r = await sealed('post', '/update', { table: 'auth_user', data: { auth_phone_no: '9111111111' }, whereConditions: { auth_ID: A } }, tokenA);
    expect(r.success).toBe(false);
  });

  test("photos: a member deletes their own photo, not another member's", async () => {
    const mine = (await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, 'a.jpg', 'a.jpg', 'pending')", [A])).insertId;
    const theirs = (await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, 'b.jpg', 'b.jpg', 'approved')", [B])).insertId;
    expect((await sealed('delete', '/delete', { table: 'user_profile_images', whereConditions: { id: theirs } }, tokenA)).success).toBe(false);
    expect(await one('SELECT id FROM user_profile_images WHERE id = ?', [theirs])).toBeTruthy();
    expect((await sealed('post', '/update', { table: 'user_profile_images', data: { status: 'approved' }, whereConditions: { id: mine } }, tokenA)).success).toBe(false);
    expect((await sealed('delete', '/delete', { table: 'user_profile_images', whereConditions: { id: mine } }, tokenA)).success).toBe(true);
    await db.query('DELETE FROM user_profile_images WHERE id = ?', [theirs]);
  });

  test('delete request: only for oneself, one open request, resubmission after rejection', async () => {
    expect((await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: B, user_cause: 'not mine' } }, tokenA)).success).toBe(false);
    expect((await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: A, user_cause: '' } }, tokenA)).success).toBe(false);
    expect((await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: A, user_cause: 'Found a match', states: 1 } }, tokenA)).success).toBe(false);
    expect((await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: A, user_cause: 'Found a match' } }, tokenA)).success).toBe(true);
    const again = await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: A, user_cause: 'Again' } }, tokenA);
    expect(again.success).toBe(false);
    expect(again.message).toMatch(/already waiting/);
    expect((await call('/member/requests', {}, tokenA)).body.deleteRequest).toMatchObject({ state: 'pending', reason: 'Found a match' });

    const row = await one('SELECT request_id FROM user_delete_request WHERE user_id = ?', [A]);
    const rej = await call('/admin/deleteRequests/reject', { requestId: row.request_id, reason: 'Please contact support first' });
    expect(rej.body.success).toBe(true);
    const status = (await call('/member/requests', {}, tokenA)).body.deleteRequest;
    expect(status).toMatchObject({ state: 'rejected', note: 'Please contact support first' });
    expect((await sealed('post', '/save', { table: 'user_delete_request', data: { user_id: A, user_cause: 'Asking again' } }, tokenA)).success).toBe(true);
    await db.query('DELETE FROM user_delete_request WHERE user_id = ?', [A]);
    // the profile itself was not touched
    expect(await one('SELECT user_id FROM user_info WHERE user_id = ?', [A])).toBeTruthy();
  });
});

describe('documents: ownership, private files, status', () => {
  test("a member cannot upload a document for another member", async () => {
    const r = await call('/idProofUplode', { data: PNG, user_Id: B }, tokenA);
    expect(r.status).toBe(403);
    expect(await one('SELECT id FROM use_id_upload WHERE user_ID = ?', [B])).toBeUndefined();
  });

  test('member and admin uploads work, and the file is private to its owner and the admin', async () => {
    expect((await call('/idProofUplode', { data: PNG, user_Id: A }, tokenA)).body.success).toBe(true);
    expect((await call('/idProofUplode', { data: PNG, user_Id: B })).body.success).toBe(true);
    const a = await one('SELECT ID_image FROM use_id_upload WHERE user_ID = ?', [A]);
    const url = `/storage/idproof/${a.ID_image}`;
    expect((await get(url)).status).toBe(401);
    expect((await get(url, tokenB)).status).toBe(403);
    expect((await get(url, tokenA)).status).toBe(200);
    expect((await get(url, adminToken)).status).toBe(200);
    expect((await get('/storage/idproof/not-a-file.png', tokenA)).status).toBe(403);
    expect((await call('/member/requests', {}, tokenA)).body.documents.idProof.state).toBe('pending');
  });

  test('a rejected ID proof shows the reason to the member; a new upload makes it pending again', async () => {
    const doc = await one('SELECT id FROM use_id_upload WHERE user_ID = ?', [A]);
    expect((await call('/admin/approvals/reject', { kind: 'idProof', id: doc.id, reason: 'The photo is blurred' })).body.success).toBe(true);
    expect((await call('/member/requests', {}, tokenA)).body.documents.idProof).toMatchObject({ state: 'rejected', note: 'The photo is blurred' });
    expect((await call('/idProofUplode', { data: PNG, user_Id: A }, tokenA)).body.success).toBe(true);
    const after = (await call('/member/requests', {}, tokenA)).body.documents.idProof;
    expect(after.state).toBe('pending');
    expect(after.note).toBeNull();
    const again = await one('SELECT id FROM use_id_upload WHERE user_ID = ?', [A]);
    expect((await call('/admin/reviewDocument', { kind: 'idProof', docId: again.id, action: 'approve' })).body.success).toBe(true);
    expect((await call('/member/requests', {}, tokenA)).body.documents.idProof.state).toBe('approved');
  });

  test('horoscope: verified ones are readable by signed-in members, unverified ones only by the owner', async () => {
    expect((await call('/horoscopeUplode', { data: PNG, user_Id: B }, tokenB)).body.success).toBe(true);
    const h = await one('SELECT id, ID_image FROM use_horoscope_upload WHERE user_ID = ?', [B]);
    const url = `/storage/horoscope/${h.ID_image}`;
    expect((await get(url, tokenA)).status).toBe(403);
    expect((await get(url, tokenB)).status).toBe(200);
    await db.query('UPDATE use_horoscope_upload SET status = 1 WHERE id = ?', [h.id]);
    expect((await get(url, tokenA)).status).toBe(200);
  });
});

describe('change requests', () => {
  test('requests list shows the current values and nothing submitted yet', async () => {
    const r = (await call('/member/requests', {}, tokenA)).body;
    expect(r.success).toBe(true);
    expect(r.profile.id).toBe(A);
    expect(r.changes.email).toMatchObject({ state: 'not_submitted', current: mail(A) });
    expect(r.changes.gender).toMatchObject({ state: 'not_submitted', current: 'Female' });
  });

  test('admins and anonymous callers have no member requests', async () => {
    expect((await call('/member/requests', {})).status).toBe(403);
    expect((await call('/member/requests', {}, null)).status).toBe(401);
  });

  test.each([
    [{ kind: 'nope', value: 'x' }, /Unknown/],
    [{ kind: 'email', value: 'not-an-email' }, /valid email/],
    [{ kind: 'email', value: 'MRTEST@example.test'.replace('MRTEST', A) }, /already your email/],
    [{ kind: 'email', value: mail(B) }, /already registered/],
    [{ kind: 'mobile', value: '12345', code: '91' }, /10-digit/],
    [{ kind: 'mobile', value: `${PHONE}2`, code: '91' }, /already registered/],
    [{ kind: 'mobile', value: '9876501234', code: '' }, /country code/],
    [{ kind: 'whatsapp', value: '<script>', code: '91' }, /10-digit/],
  ])('refused: %j', async (body, msg) => {
    const r = (await call('/member/changeRequest', body, tokenA)).body;
    expect(r.success).toBe(false);
    expect(r.message).toMatch(msg);
  });

  test('email: request, one open request only, admin approval applies it', async () => {
    const next = `${tag.toLowerCase()}new@example.test`;
    const r = (await call('/member/changeRequest', { kind: 'email', value: next.toUpperCase() }, tokenA)).body;
    expect(r.success).toBe(true);
    expect(r.request).toMatchObject({ state: 'pending', previous: mail(A), requested: next });
    const dup = (await call('/member/changeRequest', { kind: 'email', value: `x${next}` }, tokenA)).body;
    expect(dup).toMatchObject({ success: false, pending: true });
    expect((await one('SELECT COUNT(*) AS n FROM email_id_update WHERE user_id = ?', [A])).n).toBe(1);
    // nothing changes before the approval
    expect((await one('SELECT user_email FROM user_info WHERE user_id = ?', [A])).user_email).toBe(mail(A));
    const status = (await call('/member/requests', {}, tokenA)).body.changes.email;
    expect(status).toMatchObject({ state: 'pending', current: mail(A), requested: next });

    expect((await call('/admin/reviewChangeRequest', { kind: 'email', requestId: r.request.id })).body.success).toBe(true);
    expect((await one('SELECT user_email FROM user_info WHERE user_id = ?', [A])).user_email).toBe(next);
    expect((await one('SELECT auth_email FROM auth_user WHERE auth_ID = ?', [A])).auth_email).toBe(next);
    // the old token (signed in with the old e-mail) no longer resolves to the profile
    expect((await call('/member/requests', {}, tokenA)).status).toBe(403);
    const fresh = token({ user_id: A, role: 'user', loginFrom: 'FontendApplication' });
    expect((await call('/member/requests', {}, fresh)).body.changes.email).toMatchObject({ state: 'approved', current: next });
  });

  test('gender: rejected with a reason, the value stays, the member may ask again', async () => {
    const t = token({ user_id: A, role: 'user', loginFrom: 'FontendApplication' });
    const r = (await call('/member/changeRequest', { kind: 'gender', value: 'Anything' }, t)).body;
    expect(r.request).toMatchObject({ previous: 'Female', requested: 'Male' });
    expect((await call('/admin/approvals/reject', { kind: 'gender', id: r.request.id, reason: 'Please send a document' })).body.success).toBe(true);
    expect((await one('SELECT user_gender FROM user_info WHERE user_id = ?', [A])).user_gender).toBe('Female');
    expect((await call('/member/requests', {}, t)).body.changes.gender).toMatchObject({ state: 'rejected', note: 'Please send a document' });
    expect((await call('/member/changeRequest', { kind: 'gender' }, t)).body.success).toBe(true);
  });

  test('WhatsApp: approval changes the WhatsApp number only, not the login mobile', async () => {
    const r = (await call('/member/changeRequest', { kind: 'whatsapp', value: '98765 43210', code: '+91' }, tokenB)).body;
    expect(r.success).toBe(true);
    expect(r.request).toMatchObject({ requested: '9876543210', code: '91' });
    expect((await call('/admin/reviewChangeRequest', { kind: 'whatsapp', requestId: r.request.id })).body.success).toBe(true);
    const u = await one('SELECT user_whatsapp_no, user_phone_no FROM user_info WHERE user_id = ?', [B]);
    expect(u).toEqual({ user_whatsapp_no: '9876543210', user_phone_no: `${PHONE}2` });
    expect((await one('SELECT auth_phone_no FROM auth_user WHERE auth_ID = ?', [B])).auth_phone_no).toBe(`${PHONE}2`);
  });

  test('mobile: two requests sent at the same time give one open request', async () => {
    const [x, y] = await Promise.all([
      call('/member/changeRequest', { kind: 'mobile', value: '9123400001', code: '91' }, tokenB),
      call('/member/changeRequest', { kind: 'mobile', value: '9123400002', code: '91' }, tokenB),
    ]);
    expect([x.body.success, y.body.success].filter(Boolean)).toHaveLength(1);
    expect((await one('SELECT COUNT(*) AS n FROM mobile_no_update WHERE user_id = ? AND change_states = 0', [B])).n).toBe(1);
  });
});

describe('profile photo', () => {
  test('only an approved photo of the member can become the profile photo', async () => {
    const t = token({ user_id: A, role: 'user', loginFrom: 'FontendApplication' });
    await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, ?, ?, 'pending')", [A, `${tag}wait.jpg`, `${tag}wait.jpg`]);
    await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, ?, ?, 'approved')", [A, `${tag}ok.jpg`, `${tag}ok.jpg`]);
    await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status) VALUES (?, ?, ?, 'approved')", [B, `${tag}other.jpg`, `${tag}other.jpg`]);
    const set = (file) => sealed('post', '/update', { table: 'user_info', data: { user_profile_image: file }, whereConditions: { user_id: A } }, t);
    expect((await set(`${tag}wait.jpg`)).success).toBe(false);
    expect((await set(`${tag}other.jpg`)).success).toBe(false);
    expect((await set(`${tag}ok.jpg`)).success).toBe(true);
    expect((await one('SELECT user_profile_image FROM user_info WHERE user_id = ?', [A])).user_profile_image).toBe(`${tag}ok.jpg`);
    expect((await set('no_profile_picture_found.jpg')).success).toBe(true);
    const photos = (await call('/member/requests', {}, t)).body.photos;
    expect(photos).toMatchObject({ pending: 1, approved: 1 });
  });
});

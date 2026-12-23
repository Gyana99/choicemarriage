'use strict';

/**
 * Admin review actions (/admin/reviewPhoto, /admin/reviewDocument, /admin/reviewChangeRequest) and
 * /admin/memberActivity. Runs against the TEST database: every row it creates is removed again,
 * and the member it changes is put back as it was.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const adminToken = token({ user_id: 'review-test-admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'member', role: 'user', loginFrom: 'FontendApplication' });
const tag = `rv${Date.now().toString(36)}`;

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];

let member = null;
let original = null;
const created = { photos: [], docs: [], email: [], gender: [] };

beforeAll(async () => {
  member = await one('SELECT u.user_id FROM user_info u JOIN auth_user a ON a.auth_ID = u.user_id ORDER BY u.Id LIMIT 1');
  original = await one('SELECT user_profile_image, user_email, user_gender FROM user_info WHERE user_id = ?', [member.user_id]);
  const a = await one('SELECT auth_email, auth_phone_no FROM auth_user WHERE auth_ID = ?', [member.user_id]);
  original.auth_email = a.auth_email;
  original.auth_phone_no = a.auth_phone_no;
  original.contact = await one('SELECT user_phone_no, country_code FROM user_info WHERE user_id = ?', [member.user_id]);
});

afterAll(async () => {
  for (const id of created.photos) await db.query('DELETE FROM user_profile_images WHERE id = ?', [id]);
  for (const id of created.docs) await db.query('DELETE FROM use_id_upload WHERE id = ?', [id]);
  for (const id of created.email) await db.query('DELETE FROM email_id_update WHERE id = ?', [id]);
  for (const id of created.gender) await db.query('DELETE FROM gender_update WHERE id = ?', [id]);
  await db.query('UPDATE user_info SET user_profile_image = ?, user_email = ?, user_gender = ? WHERE user_id = ?', [
    original.user_profile_image, original.user_email, original.user_gender, member.user_id,
  ]);
  await db.query('UPDATE auth_user SET auth_email = ?, auth_phone_no = ? WHERE auth_ID = ?', [original.auth_email, original.auth_phone_no, member.user_id]);
  await db.query('UPDATE user_info SET user_phone_no = ?, country_code = ? WHERE user_id = ?', [original.contact.user_phone_no, original.contact.country_code, member.user_id]);
  await db.query('UPDATE user_plan_deatils SET user_email = ? WHERE user_id = ?', [original.user_email, member.user_id]);
  await db.query("DELETE FROM admin_activity_log WHERE admin_user_id = 'review-test-admin'");
  await db.close();
});

describe('authorization', () => {
  test.each(['/admin/reviewPhoto', '/admin/reviewDocument', '/admin/reviewChangeRequest', '/admin/memberActivity', '/admin/updateMemberContact'])('%s needs an admin', async (url) => {
    expect((await call(url, {}, null)).status).toBe(401);
    expect((await call(url, {}, memberToken)).status).toBe(403);
  });
});

describe('/admin/reviewPhoto', () => {
  let photoId;
  beforeAll(async () => {
    const r = await db.query(
      "INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status, completed) VALUES (?, ?, ?, 'pending', 1)",
      [member.user_id, `${tag}.jpg`, `${tag}.jpg`]
    );
    photoId = r.insertId;
    created.photos.push(photoId);
  });

  test('approve once, refuse a second approval', async () => {
    const r1 = await call('/admin/reviewPhoto', { photoId, action: 'approve' });
    expect(r1.body.success).toBe(true);
    expect((await one('SELECT status FROM user_profile_images WHERE id = ?', [photoId])).status).toBe('approved');
    const r2 = await call('/admin/reviewPhoto', { photoId, action: 'approve' });
    expect(r2.body.success).toBe(false);
    expect(r2.body.message).toMatch(/already approved/i);
  });

  test('set as profile photo, then delete resets the profile photo', async () => {
    expect((await call('/admin/reviewPhoto', { photoId, action: 'setProfile' })).body.success).toBe(true);
    expect((await one('SELECT user_profile_image FROM user_info WHERE user_id = ?', [member.user_id])).user_profile_image).toBe(`${tag}.jpg`);
    expect((await call('/admin/reviewPhoto', { photoId, action: 'delete' })).body.success).toBe(true);
    expect(await one('SELECT id FROM user_profile_images WHERE id = ?', [photoId])).toBeUndefined();
    expect((await one('SELECT user_profile_image FROM user_info WHERE user_id = ?', [member.user_id])).user_profile_image).toBe('no_profile_picture_found.jpg');
  });

  test('a rejected photo cannot become the profile photo', async () => {
    const r = await db.query(
      "INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status, completed) VALUES (?, ?, ?, 'pending', 1)",
      [member.user_id, `${tag}b.jpg`, `${tag}b.jpg`]
    );
    created.photos.push(r.insertId);
    expect((await call('/admin/reviewPhoto', { photoId: r.insertId, action: 'reject' })).body.success).toBe(true);
    expect((await call('/admin/reviewPhoto', { photoId: r.insertId, action: 'setProfile' })).body.success).toBe(false);
  });

  test('bad input', async () => {
    expect((await call('/admin/reviewPhoto', { photoId: 'x', action: 'approve' })).body.success).toBe(false);
    expect((await call('/admin/reviewPhoto', { photoId, action: 'drop' })).body.success).toBe(false);
    expect((await call('/admin/reviewPhoto', { photoId: 999999999, action: 'approve' })).body.success).toBe(false);
  });

  test('actions are written to the admin activity log', async () => {
    const n = await one("SELECT COUNT(*) AS n FROM admin_activity_log WHERE admin_user_id = 'review-test-admin' AND target_user_id = ?", [member.user_id]);
    expect(Number(n.n)).toBeGreaterThanOrEqual(4);
  });
});

describe('/admin/reviewDocument', () => {
  test('verify only the chosen document, once', async () => {
    const a = (await db.query('INSERT INTO use_id_upload (user_ID, ID_image, status, `delete`) VALUES (?, ?, 0, 1)', [member.user_id, `${tag}a.jpg`])).insertId;
    const b = (await db.query('INSERT INTO use_id_upload (user_ID, ID_image, status, `delete`) VALUES (?, ?, 0, 1)', [member.user_id, `${tag}b.jpg`])).insertId;
    created.docs.push(a, b);
    expect((await call('/admin/reviewDocument', { kind: 'idProof', docId: a, action: 'approve' })).body.success).toBe(true);
    expect(Number((await one('SELECT CAST(status AS UNSIGNED) s FROM use_id_upload WHERE id = ?', [a])).s)).toBe(1);
    expect(Number((await one('SELECT CAST(status AS UNSIGNED) s FROM use_id_upload WHERE id = ?', [b])).s)).toBe(0); // the other one is untouched
    expect((await call('/admin/reviewDocument', { kind: 'idProof', docId: a, action: 'approve' })).body.success).toBe(false);
    expect((await call('/admin/reviewDocument', { kind: 'idProof', docId: a, action: 'reject' })).body.success).toBe(true);
    expect((await call('/admin/reviewDocument', { kind: 'passport', docId: a, action: 'approve' })).body.success).toBe(false);
  });
});

describe('/admin/reviewChangeRequest', () => {
  test('email: applied to user_info and auth_user in one go, refused the second time', async () => {
    const newEmail = `${tag}@example.test`;
    const id = (await db.query('INSERT INTO email_id_update (user_id, old_email_id, new_email_id, change_states) VALUES (?, ?, ?, 0)', [
      member.user_id, original.user_email, newEmail,
    ])).insertId;
    created.email.push(id);
    const r = await call('/admin/reviewChangeRequest', { kind: 'email', requestId: id });
    expect(r.body.success).toBe(true);
    expect((await one('SELECT user_email FROM user_info WHERE user_id = ?', [member.user_id])).user_email).toBe(newEmail);
    expect((await one('SELECT auth_email FROM auth_user WHERE auth_ID = ?', [member.user_id])).auth_email).toBe(newEmail);
    expect((await call('/admin/reviewChangeRequest', { kind: 'email', requestId: id })).body.message).toMatch(/already been approved/);
  });

  test('email already used by another member is refused and nothing changes', async () => {
    const other = await one('SELECT auth_ID, auth_email FROM auth_user WHERE auth_ID <> ? AND auth_email LIKE ? LIMIT 1', [member.user_id, '%@%']);
    if (!other) return;
    const before = (await one('SELECT user_email FROM user_info WHERE user_id = ?', [member.user_id])).user_email;
    const id = (await db.query('INSERT INTO email_id_update (user_id, old_email_id, new_email_id, change_states) VALUES (?, ?, ?, 0)', [
      member.user_id, before, other.auth_email,
    ])).insertId;
    created.email.push(id);
    const r = await call('/admin/reviewChangeRequest', { kind: 'email', requestId: id });
    expect(r.body.success).toBe(false);
    expect(r.body.message).toMatch(/already used/);
    expect((await one('SELECT user_email FROM user_info WHERE user_id = ?', [member.user_id])).user_email).toBe(before);
    expect(Number((await one('SELECT CAST(change_states AS UNSIGNED) s FROM email_id_update WHERE id = ?', [id])).s)).toBe(0);
  });

  test('gender must be Male or Female', async () => {
    const id = (await db.query('INSERT INTO gender_update (user_id, old_gender, new_gender, change_states) VALUES (?, ?, ?, 0)', [
      member.user_id, original.user_gender, 'Unknown',
    ])).insertId;
    created.gender.push(id);
    expect((await call('/admin/reviewChangeRequest', { kind: 'gender', requestId: id })).body.success).toBe(false);
  });
});

describe('/admin/memberActivity', () => {
  test('counts for every type, then one list with paging', async () => {
    const r = await call('/admin/memberActivity', { id: member.user_id });
    expect(r.body.success).toBe(true);
    const keys = r.body.types.map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(['views_received', 'likes_sent', 'chats', 'logins', 'admin_actions']));
    for (const t of r.body.types) expect(Number.isInteger(t.count)).toBe(true);

    const views = r.body.types.find((t) => t.key === 'views_sent');
    const list = await call('/admin/memberActivity', { id: member.user_id, type: 'views_sent', limit: 5 });
    expect(list.body.total).toBe(views.count);
    expect(list.body.data.length).toBe(Math.min(5, views.count));
  });

  test('every list type runs', async () => {
    const types = (await call('/admin/memberActivity', { id: member.user_id })).body.types;
    for (const t of types) {
      const r = await call('/admin/memberActivity', { id: member.user_id, type: t.key, limit: 3 });
      expect(r.body.success).toBe(true);
      expect(r.body.total).toBe(t.count);
    }
  });

  test('refuses bad ids and types', async () => {
    expect((await call('/admin/memberActivity', { id: "x' OR 1" })).body.success).toBe(false);
    expect((await call('/admin/memberActivity', { id: member.user_id, type: 'secrets' })).body.success).toBe(false);
  });
});

describe('/admin/updateMemberContact', () => {
  test('validates format and refuses another member\'s value', async () => {
    expect((await call('/admin/updateMemberContact', { id: member.user_id, kind: 'email', value: 'not-an-email' })).body.success).toBe(false);
    expect((await call('/admin/updateMemberContact', { id: member.user_id, kind: 'phone', value: '12ab' })).body.success).toBe(false);
    const other = await one('SELECT auth_ID, auth_phone_no FROM auth_user WHERE auth_ID <> ? AND auth_phone_no REGEXP \'^[0-9]{6,15}$\' LIMIT 1', [member.user_id]);
    if (other) {
      const r = await call('/admin/updateMemberContact', { id: member.user_id, kind: 'phone', value: other.auth_phone_no });
      expect(r.body.message).toMatch(/already used/);
    }
  });

  test('phone changes auth_user and user_info together', async () => {
    const phone = `9${String(Date.now()).slice(-9)}`;
    const r = await call('/admin/updateMemberContact', { id: member.user_id, kind: 'phone', value: phone, countryCode: '+91' });
    expect(r.body.success).toBe(true);
    expect((await one('SELECT auth_phone_no FROM auth_user WHERE auth_ID = ?', [member.user_id])).auth_phone_no).toBe(phone);
    const u = await one('SELECT user_phone_no, country_code FROM user_info WHERE user_id = ?', [member.user_id]);
    expect(u.user_phone_no).toBe(phone);
    expect(String(u.country_code)).toBe('91');
    expect((await call('/admin/updateMemberContact', { id: member.user_id, kind: 'phone', value: phone, countryCode: '91' })).body.success).toBe(false);
  });
});

describe('/userActivation (Approve & Activate)', () => {
  const counts = async (id) => ({
    plan: Number((await one('SELECT COUNT(*) AS n FROM plan_details WHERE user_id = ?', [id])).n),
    edited: Number((await one('SELECT COUNT(*) AS n FROM edited_plan_details WHERE user_id = ?', [id])).n),
  });

  test('a member who already has a plan is refused and no counters are added', async () => {
    const m = await one('SELECT p.user_id FROM user_plan_deatils p JOIN user_info u ON u.user_id = p.user_id LIMIT 1');
    if (!m) return;
    const before = await counts(m.user_id);
    const r = await call('/userActivation', { id: m.user_id });
    expect(r.body.success).toBe(false);
    expect(r.body.message).toMatch(/already activated/);
    expect(await counts(m.user_id)).toEqual(before);
  });

  test('an unknown member is refused before anything is written', async () => {
    const r = await call('/userActivation', { id: `${tag}NOPE` });
    expect(r.body.success).toBe(false);
    expect(await counts(`${tag}NOPE`)).toEqual({ plan: 0, edited: 0 });
  });
});

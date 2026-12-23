'use strict';

/**
 * One-way integration API for child websites (/v1/integration) and its admin pages, over HTTP, on
 * its own TEST database choicemarriage_integration_test: the structure of the working database plus
 * the lookup and plan rows, no members (docs/integration/TESTING_REPORT.md says how to create it).
 * Every row and file made here carries the test tag and is removed in afterAll.
 */
process.env.DB_DATABASE = 'choicemarriage_integration_test';
process.env.INTEGRATION_API_ENABLED = 'true';
process.env.INTEGRATION_REQUIRE_HTTPS = 'true';
process.env.INTEGRATION_RATE_PER_MINUTE = '5';
process.env.INTEGRATION_FAILED_AUTH_PER_MINUTE = '3';
// the optional parts are tested switched on; "what is closed by default" tests them switched off
process.env.INTEGRATION_ACCEPT_DOCUMENTS = 'true';
process.env.INTEGRATION_ACCEPT_PASSWORDS = 'true';

const fs = require('fs');
const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const storage = require('../../src/services/fileStorageService');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const php = require('../../src/utils/php');
const { createApp } = require('../../src/app');
const { INTEGRATION } = require('../../src/routes/integration');

const app = createApp();
const tag = `IT${Date.now().toString(36).toUpperCase()}`;
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const superAdmin = token({ user_id: `${tag}-admin`, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const subAdmin = token({ user_id: `${tag}-sub`, role: 'SUBADMIN', loginFrom: 'ADMIN' });
const memberToken = (id) => token({ user_id: id, role: 'user', loginFrom: 'FontendApplication' });
const SITE = { a: `${tag.toLowerCase()}-a`, b: `${tag.toLowerCase()}-b` };
const keys = {};
let version = 1000;
let phones = 0;
const phone = () => `9${String(Date.now()).slice(-6)}${String((phones += 1)).padStart(3, '0')}`;
const one = async (sql, p) => (await db.query(sql, p))[0];
const md5 = php.md5;

const admin = async (url, body = {}, t = superAdmin) => {
  const res = await request(app).post(url).set('Authorization', `Bearer ${t}`).send(body);
  return { http: res.status, ...(res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body) };
};

/** A request as a child website's server sends it. */
function call(method, path, { site = 'a', key, event = crypto.randomUUID(), v = (version += 1), https = true } = {}) {
  const r = request(app)[method](`/v1/integration${path}`).set('X-Sync-Site', SITE[site] || site).set('X-Event-Id', event).set('X-Record-Version', String(v));
  if (https) r.set('X-Forwarded-Proto', 'https');
  if (key !== null) r.set('Authorization', `Bearer ${key || keys[site]}`);
  return r;
}
const image = (r, g = 10, b = 10) => sharp({ create: { width: 40, height: 50, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();
const PDF = Buffer.from(`%PDF-1.4\n% ${tag} test document\n%%EOF\n`);

const registration = (n, extra = {}) => ({
  userId: `${tag}${n}`,
  consent: { profileSharing: true, documentSharing: true, acceptedAt: '2026-12-20T10:00:00Z' },
  auth_user: { auth_email: `${tag.toLowerCase()}${n}@example.test`, auth_phone_no: phone(), auth_password: md5('secret-1') },
  user_info: { user_fname: 'Test', user_lname: `Member${n}`, user_gender: 'Female', user_dob: '1998-2-3', user_marital_status: 'Single', user_mother_toungh: 'Odia', user_profileType: 'myself', country_code: '91' },
  user_religion: { user_religion: 'Hindu', user_caste: 'Patara', user_subcaste: '' },
  ...extra,
});
async function register(n, { site = 'a', ...extra } = {}) {
  const body = registration(n, extra);
  const res = await call('post', '/users/register', { site }).send(body);
  expect([res.status, res.body.result, res.body.error]).toEqual([201, 'applied', undefined]);
  return { ...body, id: body.userId, central: res.body.choiceMarriageUserId, res };
}
const approve = (id, o) => call('patch', `/users/${id}/initial-approval`, o).send({ status: 'approved' });
const login = (userID, password) => request(app).post('/auth').send({ userID, password, login_date_time: '2026-12-23 10:00:00' });
const MEMBERSHIP = ['user_plan_deatils', 'plan_details', 'edited_plan_details', 'membership_payment', 'left_plan'];
const membershipOf = async (id) => {
  const out = {};
  for (const t of MEMBERSHIP) {
    const has = await one('SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?', [t, 'user_id']);
    if (Number(has.n)) out[t] = await db.query(`SELECT * FROM ${t} WHERE user_id = ?`, [id]);
  }
  out.flags = await one('SELECT user_membership_plan_type, user_membership_plan_active, user_ready_for_active_account FROM user_info WHERE user_id = ?', [id]);
  return out;
};

beforeAll(async () => {
  expect((await db.query('SELECT DATABASE() AS d'))[0].d).toBe('choicemarriage_integration_test');
  for (const s of ['a', 'b']) {
    const r = await admin('/admin/integration/sites/save', { siteId: SITE[s], name: `Child ${s}`, domain: `${SITE[s]}.example.com`, isNew: true });
    expect(r).toMatchObject({ success: true, apiKey: expect.any(String) });
    keys[s] = r.apiKey;
  }
});

afterAll(async () => {
  const sites = Object.values(SITE);
  const ids = (await db.query('SELECT central_member_id AS id FROM sync_member_map WHERE site_id IN (?, ?)', sites)).map((r) => r.id);
  ids.push(...(await db.query('SELECT user_id AS id FROM user_info WHERE user_id LIKE ?', [`${tag}%`])).map((r) => r.id));
  for (const id of new Set(ids)) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ...['user_info', 'user_horoscope', 'user_plan_deatils', 'plan_details', 'edited_plan_details'].map((x) => [x, 'user_id']),
      ...['user_religion', 'user_locations', 'user_family', 'user_physical_details', 'user_about', 'user_diet_hobbies', 'user_education_occupations', 'user_partnerpreference',
        'user_profile_images', 'use_id_upload', 'use_payment_slip_upload', 'use_horoscope_upload'].map((x) => [x, 'user_ID']),
      ...['user_delete_request', 'email_id_update', 'mobile_no_update', 'whatsapp_no_update', 'gender_update'].map((x) => [x, 'user_id']), ['success_story_by_user', 'login_id']]) await db.query(`DELETE FROM ${t} WHERE ${c} = ?`, [id]);
  }
  for (const t of ['sync_member_state', 'sync_inbox', 'sync_record_map', 'sync_member_map', 'sync_site']) await db.query(`DELETE FROM ${t} WHERE site_id IN (?, ?)`, sites);
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id LIKE ?', [`${tag}%`]);
  await db.close();
  if (/patrabibaha-node-test-uploads/.test(config.uploads.path)) fs.rmSync(config.uploads.path, { recursive: true, force: true });
});

describe('access', () => {
  const body = { user_about: { user_about: 'x' } };
  test('no key, wrong key, unknown site and another site\'s key are refused alike', async () => {
    for (const o of [{ key: null }, { key: 'wrong' }, { site: 'nobody', key: 'wrong' }, { site: 'a', key: 'B' }]) {
      const res = await call('put', '/users/X/profile', { ...o, key: o.key === 'B' ? keys.b : o.key }).send(body);
      expect([res.status, res.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    }
  });
  test('plain http and browsers are refused', async () => {
    expect((await call('put', '/users/X/profile', { https: false }).send(body)).body.error.code).toBe('HTTPS_REQUIRED');
    expect((await call('put', '/users/X/profile').set('Origin', 'https://child.example').send(body)).body.error.code).toBe('BROWSER_NOT_ALLOWED');
  });
  test('event id and record version are required', async () => {
    expect((await call('put', '/users/X/profile', { event: 'abc' }).send(body)).body.error.code).toBe('INVALID_EVENT_ID');
    for (const v of ['0', '-1', 'x', '1.5']) expect((await call('put', '/users/X/profile', { v }).send(body)).body.error.code).toBe('INVALID_RECORD_VERSION');
  });
  test('all endpoints exist; other methods get 405, other paths 404', async () => {
    expect(INTEGRATION).toHaveLength(21);
    for (const [method, path] of INTEGRATION) {
      const p = path.replace(':userId', 'nobody1').replace(/:(photoId|recordId)/, '1');
      expect((await call(method, p).send({})).body.error.code).not.toBe('UNKNOWN_ENDPOINT');
      expect((await call(method === 'post' ? 'put' : 'post', p)).status).toBe(405);
    }
    expect((await call('get', '/nothing')).status).toBe(404);
  });
  test('wrong content types and broken JSON', async () => {
    expect((await call('put', '/users/X/profile').set('Content-Type', 'application/json').send('{oops')).body.error.code).toBe('INVALID_JSON');
    expect((await call('put', '/users/X/profile').set('Content-Type', 'text/plain').send('{}')).status).toBe(415);
    expect((await call('post', '/users/X/photos').send({ photoId: '1' })).body.error.code).toBe('MULTIPART_REQUIRED');
  });
  test('the API does not exist where it is not enabled', async () => {
    config.integration.enabled = false;
    try {
      expect((await call('put', '/users/X/profile').send(body)).status).toBe(404);
    } finally {
      config.integration.enabled = true;
    }
  });
  test('rate limits: per website, and for wrong credentials', async () => {
    process.env.RATE_LIMIT_IN_TESTS = 'true';
    try {
      const bad = [];
      for (let i = 0; i < 5; i += 1) bad.push((await call('put', '/users/X/profile', { key: 'wrong' }).send(body)).status);
      expect(bad).toEqual([401, 401, 401, 429, 429]);
    } finally {
      delete process.env.RATE_LIMIT_IN_TESTS;
    }
    process.env.RATE_LIMIT_IN_TESTS = 'true';
    try {
      const site = require('../../src/controllers/integrationController').siteLimiter;
      const run = (id) => new Promise((resolve) => {
        const res = { headersSent: false, status(c) { this.code = c; return this; }, set() {}, setHeader() {}, append() {}, send() { resolve(this.code); }, on() {} };
        site({ childSite: { site_id: id }, ip: '1.1.1.1', app: { get: () => false }, headers: {}, get: () => undefined }, res, () => resolve(200));
      });
      const got = [];
      for (let i = 0; i < 6; i += 1) got.push(await run('x'));
      expect(got).toEqual([200, 200, 200, 200, 200, 429]);
      expect(await run('y')).toBe(200); // another website has its own allowance
    } finally {
      delete process.env.RATE_LIMIT_IN_TESTS;
    }
  });
});

describe('1. registration', () => {
  test('complete data and photos go to the existing tables; pending, no plan', async () => {
    const data = registration('R1', {
      user_locations: { user_country: 'India', user_state: 'Odisha', user_city: 'Puri' },
      user_family: { user_family_type: 'Joint Family', user_no_of_married_sister: 1 },
      user_physical_details: { user_height: 162, user_body_type: 'Slim' },
      user_about: { user_about: 'Hello <script>alert(1)</script>there' },
      user_diet_hobbies: { user_diet: 'Full Vegetarian' },
      user_education_occupations: { user_highest_education: 'MBA', user_occupation: 'Not Working', user_anual_income: 5 },
      user_horoscope: { user_mangalik: 'No' },
      user_partnerpreference: { json_data: { user_ID: 'original', user_min_height: '150', user_religion: ['Hindu'] } },
      photos: [{ photoId: '901' }, { photoId: '902' }],
    });
    const res = await call('post', '/users/register').field('payload', JSON.stringify(data)).attach('photos', await image(1), 'a.jpg').attach('photos', await image(90), 'b.jpg');
    expect([res.status, res.body.error]).toEqual([201, undefined]);
    expect(res.body).toMatchObject({ success: true, result: 'applied', userId: data.userId, choiceMarriageUserId: data.userId, userStatus: 'pending', passwordStatus: 'synced' });
    const id = data.userId;
    const u = await one('SELECT * FROM user_info WHERE user_id = ?', [id]);
    expect(u).toMatchObject({
      user_status: 'Pending', user_membership_plan_active: 0, user_membership_plan_type: null, status: 1, deleted: 1, user_full_name: 'Test MemberR1', user_dob: '1998-02-03',
      data_come_from: `${SITE.a}.example.com`, user_profile_image: 'no_profile_picture_found.jpg', user_all_table_complited: 1,
    });
    expect(await one('SELECT auth_email, auth_password, password_created_by_admin FROM auth_user WHERE auth_ID = ?', [id])).toEqual({ auth_email: data.auth_user.auth_email, auth_password: md5('secret-1'), password_created_by_admin: null });
    expect((await one('SELECT user_about FROM user_about WHERE user_ID = ?', [id])).user_about).toBe('Hello alert(1)there');
    expect(await one('SELECT user_employed_In, user_anual_income, completed FROM user_education_occupations WHERE user_ID = ?', [id])).toEqual({ user_employed_In: 'NA', user_anual_income: null, completed: 1 });
    expect(JSON.parse((await one('SELECT json_data FROM user_partnerpreference WHERE user_ID = ?', [id])).json_data)).toEqual({ user_ID: id, user_min_height: '150', user_religion: ['Hindu'] });
    const photos = await db.query('SELECT status, user_profile_images AS f FROM user_profile_images WHERE user_ID = ?', [id]);
    expect(photos.map((p) => p.status)).toEqual(['pending', 'pending']);
    for (const p of photos) expect(storage.existsSync(p.f)).toBe(true);
    for (const t of MEMBERSHIP) expect((await membershipOf(id))[t] || []).toEqual([]);
  });
  test('missing and invalid fields are named; nothing is stored', async () => {
    const res = await call('post', '/users/register').send({ ...registration('R2'), user_info: { user_fname: 'A', user_dob: '2015-01-01', user_gender: 'X' } });
    expect([res.status, res.body.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['user_info.user_lname', 'user_info.user_dob', 'user_info.user_gender', 'user_info.user_marital_status']));
    expect(await one('SELECT 1 AS x FROM user_info WHERE user_id = ?', [`${tag}R2`])).toBeUndefined();
  });
  test('membership, status and id columns are refused by name', async () => {
    const r = registration('R3');
    const res = await call('post', '/users/register').send({ ...r, user_info: { ...r.user_info, user_membership_plan_type: 'Diamond', user_status: 'Approved' }, user_plan_deatils: { user_plan_type: 'Gold' } });
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['user_info.user_membership_plan_type', 'user_info.user_status', 'user_plan_deatils']);
  });
  test('plaintext passwords and unknown hashes are refused; without a hash the member must reset', async () => {
    const r = registration('R4');
    const plain = await call('post', '/users/register').send({ ...r, auth_user: { ...r.auth_user, password: 'secret-1' } });
    expect(plain.body.error.code).toBe('PLAINTEXT_PASSWORD_REFUSED');
    const bcrypt = await call('post', '/users/register').send({ ...r, auth_user: { ...r.auth_user, auth_password: '$2b$10$abcdefghijklmnopqrstuv' } });
    expect(Object.keys(bcrypt.body.error.fields)).toEqual(['auth_user.auth_password']);
    delete r.auth_user.auth_password;
    const ok = await call('post', '/users/register').send(r);
    expect(ok.body).toMatchObject({ success: true, passwordStatus: 'reset_required' });
    expect((await login(r.auth_user.auth_email, 'secret-1')).body.success).toBe(false);
    // "Forgot password" finds the account
    expect(await require('../../src/services/passwordResetService').findAccount(r.auth_user.auth_email)).toBe(r.userId);
    const stored = JSON.stringify(await db.query('SELECT * FROM sync_inbox WHERE site_id = ?', [SITE.a]));
    expect(stored).not.toContain('secret-1');
  });
  test('consent to share the profile is required', async () => {
    const res = await call('post', '/users/register').send({ ...registration('R5'), consent: { profileSharing: false, acceptedAt: '2026-12-20T10:00:00Z' } });
    expect([res.status, res.body.error.code]).toEqual([403, 'CONSENT_REQUIRED']);
    expect((await call('post', '/users/register').send({ ...registration('R5'), consent: undefined })).status).toBe(422);
  });
  test('registering twice, and an e-mail or mobile in use, never merge or change accounts', async () => {
    const m = await register('R6');
    expect((await call('post', '/users/register').send(registration('R6'))).body.error.code).toBe('USER_ALREADY_REGISTERED');
    const mail = registration('R7');
    mail.auth_user.auth_email = m.auth_user.auth_email;
    const tel = registration('R7');
    tel.auth_user.auth_phone_no = m.auth_user.auth_phone_no;
    for (const b of [mail, tel]) {
      const res = await call('post', '/users/register', { site: 'b' }).send(b);
      expect([res.status, res.body.error.code]).toEqual([409, 'ACCOUNT_CONFLICT']);
      expect(JSON.stringify(res.body)).not.toContain(m.central); // no parent data in the answer
    }
  });
  test('the same original id on two websites gives two members', async () => {
    const a = await register('R8');
    const b = await register('R8', { site: 'b', auth_user: { auth_email: `${tag.toLowerCase()}r8b@example.test`, auth_phone_no: phone() } });
    expect(a.central).toBe(a.id);
    expect(b.central).not.toBe(a.id);
    await call('put', `/users/${a.id}/profile`, { site: 'b' }).send({ user_about: { user_about: 'from b' } });
    expect(await one('SELECT user_about FROM user_about WHERE user_ID = ?', [a.central])).toBeUndefined();
    expect((await one('SELECT user_about FROM user_about WHERE user_ID = ?', [b.central])).user_about).toBe('from b');
  });
  test('an id of digits only is replaced, so it cannot be mistaken for a mobile number', async () => {
    const r = { ...registration('R9'), userId: phone() };
    const res = await call('post', '/users/register').send(r);
    expect(res.body.choiceMarriageUserId).toMatch(/^CM/);
  });
  test('simultaneous registrations with one e-mail create one account', async () => {
    const [x, y] = [registration('R10'), registration('R11')];
    y.auth_user.auth_email = x.auth_user.auth_email;
    const res = await Promise.all([call('post', '/users/register').send(x), call('post', '/users/register', { site: 'b' }).send(y)]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(Number((await one('SELECT COUNT(*) AS n FROM auth_user WHERE auth_email = ?', [x.auth_user.auth_email])).n)).toBe(1);
  });
});

describe('duplicates, order and ownership', () => {
  test('a repeated event is answered again and applied once; the id cannot be reused', async () => {
    const m = await register('D1');
    const o = { event: crypto.randomUUID(), v: (version += 1) };
    const send = () => call('put', `/users/${m.id}/profile`, o).send({ user_about: { user_about: 'one' } });
    expect((await send()).body.result).toBe('applied');
    expect((await send()).body).toMatchObject({ success: true, result: 'duplicate', originalResult: 'applied' });
    const other = await call('put', `/users/${m.id}/profile`, o).send({ user_about: { user_about: 'two' } });
    expect([other.status, other.body.error.code]).toEqual([409, 'EVENT_ID_REUSED']);
    const log = await db.query('SELECT result, error_code FROM sync_inbox WHERE event_id = ?', [o.event]);
    expect(log).toEqual([{ result: 'applied', error_code: null }]);
  });
  test('the same event ten times at once is applied once', async () => {
    const m = await register('D2');
    const o = { event: crypto.randomUUID(), v: (version += 1) };
    const file = await image(33);
    const res = await Promise.all(Array.from({ length: 10 }, () => call('post', `/users/${m.id}/photos`, o).field('photoId', '920').attach('file', file, 'x.jpg')));
    expect(res.map((r) => r.body.result).sort()).toEqual(['applied', ...Array(9).fill('duplicate')]);
    expect(await db.query('SELECT id FROM user_profile_images WHERE user_ID = ?', [m.central])).toHaveLength(1);
  });
  test('an older version never overwrites a newer one', async () => {
    const m = await register('D3');
    await call('put', `/users/${m.id}/profile`, { v: 900000 }).send({ user_about: { user_about: 'new' } });
    const old = await call('put', `/users/${m.id}/profile`, { v: 899999 }).send({ user_about: { user_about: 'old' } });
    expect([old.status, old.body.error.code]).toEqual([409, 'STALE_VERSION']);
    expect((await one('SELECT user_about FROM user_about WHERE user_ID = ?', [m.central])).user_about).toBe('new');
  });
  test('a corrected request may reuse the event id of a refused one', async () => {
    const m = await register('D4');
    const o = { event: crypto.randomUUID(), v: (version += 1) };
    expect((await call('put', `/users/${m.id}/profile`, o).send({ user_info: { user_dob: 'x' } })).status).toBe(422);
    expect((await call('put', `/users/${m.id}/profile`, o).send({ user_info: { user_dob: '1990-01-01' } })).body.result).toBe('applied');
    expect(await one('SELECT result, error_code, attempts FROM sync_inbox WHERE event_id = ?', [o.event])).toEqual({ result: 'applied', error_code: null, attempts: 2 });
  });
  test('a website cannot reach another website\'s member through any endpoint', async () => {
    const m = await register('D5');
    const file = await image(44);
    const upload = (p, f) => call('post', `/users/${m.id}/${p}`, { site: 'b' }).field(f, '1').attach('file', file, 'x.jpg');
    const all = [
      call('put', `/users/${m.id}/profile`, { site: 'b' }).send({ user_about: { user_about: 'x' } }),
      upload('photos', 'photoId'), upload('id-proof', 'documentId'), upload('salary-slip', 'documentId'), upload('horoscope', 'documentId'),
      call('patch', `/users/${m.id}/initial-approval`, { site: 'b' }).send({ status: 'approved' }),
      call('patch', `/users/${m.id}/photos/1/approval`, { site: 'b' }).send({ status: 'approved' }),
      ...['id-proof', 'salary-slip', 'horoscope'].map((p) => call('patch', `/users/${m.id}/${p}/approval`, { site: 'b' }).send({ status: 'approved', documentId: '1' })),
      call('patch', `/users/${m.id}/account`, { site: 'b' }).send({ user_gender: 'Male' }),
      call('patch', `/users/${m.id}/credentials`, { site: 'b' }).send({ auth_password: md5('hacked') }),
    ];
    for (const res of await Promise.all(all)) expect([res.status, res.body.error.code]).toEqual([404, 'USER_NOT_REGISTERED']);
    expect(await one('SELECT user_status, user_gender FROM user_info WHERE user_id = ?', [m.central])).toEqual({ user_status: 'Pending', user_gender: 'Female' });
  });
  test('members that registered on ChoiceMarriage itself cannot be reached', async () => {
    const id = `${tag}LOCAL`;
    await db.query("INSERT INTO user_info (user_id, user_status, status, deleted) VALUES (?, 'Pending', 1, 1)", [id]);
    expect((await approve(id)).body.error.code).toBe('USER_NOT_REGISTERED');
  });
  test('a member removed on ChoiceMarriage is not created again', async () => {
    const m = await register('D6');
    await db.query('DELETE FROM user_info WHERE user_id = ?', [m.central]);
    await db.query('DELETE FROM auth_user WHERE auth_ID = ?', [m.central]);
    expect((await call('put', `/users/${m.id}/profile`).send({ user_about: { user_about: 'x' } })).body.error.code).toBe('USER_REMOVED');
    expect((await call('post', '/users/register').send(registration('D6'))).body.error.code).toBe('USER_ALREADY_REGISTERED');
  });
});

describe('2. profile update', () => {
  test('only the sent columns change', async () => {
    const m = await register('P1');
    const res = await call('put', `/users/${m.id}/profile`).send({ user_info: { user_lname: 'Changed' }, user_religion: { user_subcaste: 'Sub' }, user_physical_details: { user_height: 170 } });
    expect(res.body).toMatchObject({ result: 'applied', sections: ['user_info', 'user_religion', 'user_physical_details'] });
    expect(await one('SELECT user_full_name, user_marital_status FROM user_info WHERE user_id = ?', [m.central])).toEqual({ user_full_name: 'Test Changed', user_marital_status: 'Single' });
    expect(await one('SELECT user_religion, user_subcaste FROM user_religion WHERE user_ID = ?', [m.central])).toEqual({ user_religion: 'Hindu', user_subcaste: 'Sub' });
  });
  test('login, status and membership columns, and too long values, are refused', async () => {
    const m = await register('P2');
    const before = await membershipOf(m.central);
    const res = await call('put', `/users/${m.id}/profile`).send({ user_info: { user_email: 'x@y.zz', user_status: 'Approved', user_membership_plan_active: 1, user_fname: 'x'.repeat(46) }, membership_payment: {} });
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['membership_payment', 'user_info.user_email', 'user_info.user_fname', 'user_info.user_membership_plan_active', 'user_info.user_status']);
    expect(await membershipOf(m.central)).toEqual(before);
  });
  test('SQL in values is stored as text', async () => {
    const m = await register('P3');
    const evil = "x'; DROP TABLE user_info; -- ";
    await call('put', `/users/${m.id}/profile`).send({ user_about: { user_about: evil } });
    expect((await one('SELECT user_about FROM user_about WHERE user_ID = ?', [m.central])).user_about).toBe(evil.trim());
  });
});

describe('4. initial approval', () => {
  test('approval gives ChoiceMarriage\'s default plan, once', async () => {
    const m = await register('A1');
    expect((await approve(m.id)).body).toMatchObject({ result: 'applied', userStatus: 'approved' });
    const s = await membershipOf(m.central);
    expect(s.user_plan_deatils).toHaveLength(1);
    expect(s.user_plan_deatils[0].user_plan_type).toBe('Free');
    expect(s.flags).toEqual({ user_membership_plan_type: 'Free', user_membership_plan_active: 1, user_ready_for_active_account: 0 });
    expect((await approve(m.id)).body.result).toBe('unchanged');
    expect(await membershipOf(m.central)).toEqual(s);
    const late = await call('patch', `/users/${m.id}/initial-approval`).send({ status: 'rejected' });
    expect(late.body.error.code).toBe('ALREADY_APPROVED');
  });
  test('rejected, then approved after another review', async () => {
    const m = await register('A2');
    expect((await call('patch', `/users/${m.id}/initial-approval`).send({ status: 'rejected', reason: 'Incomplete' })).body.userStatus).toBe('rejected');
    expect((await one('SELECT user_status FROM user_info WHERE user_id = ?', [m.central])).user_status).toBe('Rejected');
    expect((await membershipOf(m.central)).user_plan_deatils).toEqual([]);
    expect((await login(m.id, 'secret-1')).body.success).toBe(false);
    const list = await admin('/admin/approvals', { kind: 'user', status: 'rejected', search: m.central });
    expect(list.rows.map((r) => r.user_id)).toEqual([m.central]);
    expect((await approve(m.id)).body.userStatus).toBe('approved');
  });
  test('a member suspended on ChoiceMarriage is not reactivated', async () => {
    const m = await register('A3');
    await db.query('UPDATE user_info SET status = 0 WHERE user_id = ?', [m.central]);
    expect((await approve(m.id)).body.error.code).toBe('USER_SUSPENDED');
  });
  test('the ChoiceMarriage admin can still approve a synchronized member', async () => {
    const m = await register('A4');
    expect(await admin('/userActivation', { id: m.central })).toMatchObject({ success: true });
    expect((await admin('/userActivation', { id: m.central })).success).toBe(false);
    expect((await approve(m.id)).body.result).toBe('unchanged');
  });
});

describe('3 + 5. profile photos', () => {
  const up = (id, photoId, buf, o) => call('post', `/users/${id}/photos`, o).field('photoId', photoId).attach('file', buf, 'p.jpg');
  const decide = (id, photoId, b) => call('patch', `/users/${id}/photos/${photoId}/approval`).send(b);
  const row = (id) => db.query('SELECT id, status, user_profile_images AS f, reviewed_by, review_note FROM user_profile_images WHERE user_ID = ? ORDER BY id', [id]);
  const picture = async (id) => (await one('SELECT user_profile_image AS p FROM user_info WHERE user_id = ?', [id])).p;

  test('upload, approve as profile photo, replace: the new picture waits and the old file is gone', async () => {
    const m = await register('F1');
    expect((await up(m.id, '1001', await image(50))).body).toMatchObject({ result: 'applied', photoId: '1001', status: 'pending' });
    expect(await picture(m.central)).toBe('no_profile_picture_found.jpg');
    expect((await decide(m.id, '1001', { status: 'approved', isProfilePhoto: true })).body.status).toBe('approved');
    const [p] = await row(m.central);
    expect(p).toMatchObject({ status: 'approved', reviewed_by: `site:${SITE.a}` });
    expect(await picture(m.central)).toBe(p.f);
    // photo approval approves nothing else
    expect((await one('SELECT user_status FROM user_info WHERE user_id = ?', [m.central])).user_status).toBe('Pending');
    expect((await up(m.id, '1001', await image(50))).body).toMatchObject({ result: 'unchanged', status: 'approved' });
    await up(m.id, '1001', await image(200));
    const [q] = await row(m.central);
    expect([q.id, q.status, q.f === p.f]).toEqual([p.id, 'pending', false]);
    expect([storage.existsSync(p.f), storage.existsSync(q.f)]).toEqual([false, true]);
    expect(await picture(m.central)).toBe('no_profile_picture_found.jpg');
  });
  test('the same file under another photoId is not stored twice', async () => {
    const m = await register('F2');
    await up(m.id, '1010', await image(60));
    expect((await up(m.id, '1011', await image(60))).body.error.code).toBe('DUPLICATE_FILE');
    expect(await row(m.central)).toHaveLength(1);
  });
  test('reject keeps the reason and removes it as profile photo', async () => {
    const m = await register('F3');
    await up(m.id, '1020', await image(70));
    await decide(m.id, '1020', { status: 'approved', isProfilePhoto: true });
    await decide(m.id, '1020', { status: 'rejected', reason: 'Not clear' });
    expect((await row(m.central))[0]).toMatchObject({ status: 'reject', review_note: 'Not clear' });
    expect(await picture(m.central)).toBe('no_profile_picture_found.jpg');
  });
  test('a decision of the ChoiceMarriage admin stays', async () => {
    const m = await register('F4');
    await up(m.id, '1030', await image(80));
    const [p] = await row(m.central);
    expect(await admin('/admin/reviewPhoto', { photoId: p.id, action: 'reject' })).toMatchObject({ success: true });
    expect((await decide(m.id, '1030', { status: 'approved' })).body.error.code).toBe('REVIEWED_ON_CHOICEMARRIAGE');
    expect((await row(m.central))[0].status).toBe('reject');
  });
  test('another member\'s photoId of the same website is refused', async () => {
    const [m, n] = [await register('F5'), await register('F6')];
    await up(m.id, '1040', await image(100));
    expect((await up(n.id, '1040', await image(101))).body.error.code).toBe('PHOTO_ID_IN_USE');
    expect((await decide(n.id, '1040', { status: 'approved' })).body.error.code).toBe('PHOTO_NOT_FOUND');
    expect((await row(m.central))[0].status).toBe('pending');
  });
  test('file rules: type by content, 5 MB, one file', async () => {
    const m = await register('F7');
    const php_ = Buffer.from('<?php system($_GET["c"]); ?>          ');
    expect((await up(m.id, '1', php_)).body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await up(m.id, '1', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), php_]))).body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await up(m.id, '1', PDF)).body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect((await up(m.id, '1', Buffer.alloc(5 * 1024 * 1024 + 1, 1))).status).toBe(413);
    expect((await up(m.id, '1', await image(1)).attach('file', await image(2), 'q.jpg')).body.error.code).toBe('FILE_REQUIRED');
    expect((await call('post', `/users/${m.id}/photos`).field('photoId', '1')).body.error.code).toBe('FILE_REQUIRED');
    expect((await up(m.id, '../../x', await image(1))).status).toBe(422);
    expect(await row(m.central)).toEqual([]);
  });
});

describe.each([
  ['6 + 7. ID proof', 'id-proof', 'use_id_upload', 'idproof', 'idProof'],
  ['8 + 9. salary slip', 'salary-slip', 'use_payment_slip_upload', 'paymentslip', 'paymentSlip'],
  ['10 + 11. horoscope', 'horoscope', 'use_horoscope_upload', 'horoscope', 'horoscope'],
])('%s', (title, path, table, folder, kind) => {
  const n = folder.slice(0, 2).toUpperCase();
  const up = (id, documentId, buf = PDF, fields = {}) => {
    const r = call('post', `/users/${id}/${path}`).field('documentId', documentId);
    for (const [k, v] of Object.entries(fields)) r.field(k, v);
    return r.attach('file', buf, 'd.pdf');
  };
  const decide = (id, documentId, status) => call('patch', `/users/${id}/${path}/approval`).send({ status, documentId });
  const rows = (id) => db.query(`SELECT id, ID_image AS f, status, review_status, reviewed_by FROM ${table} WHERE user_ID = ?`, [id]);

  test('upload, approve, replace, reject; private file', async () => {
    const m = await register(`${n}1`);
    expect((await up(m.id, '501')).body).toMatchObject({ result: 'applied', documentId: '501', status: 'pending' });
    let [r] = await rows(m.central);
    expect(r).toMatchObject({ status: 0, review_status: null });
    expect(r.f).toMatch(/\.pdf$/);
    expect(storage.existsSync(folder, r.f)).toBe(true);
    // nobody without a login, and no other member
    expect((await request(app).get(`/storage/${folder}/${r.f}`)).status).toBe(401);
    const other = await register(`${n}2`);
    expect((await request(app).get(`/storage/${folder}/${r.f}`).set('Authorization', `Bearer ${memberToken(other.central)}`)).status).toBe(403);
    expect((await request(app).get(`/storage/${folder}/${r.f}`).set('Authorization', `Bearer ${memberToken(m.central)}`)).status).toBe(200);

    expect((await decide(m.id, '501', 'approved')).body).toMatchObject({ result: 'applied', status: 'approved' });
    expect((await rows(m.central))[0]).toMatchObject({ status: 1, review_status: 'approved', reviewed_by: `site:${SITE.a}` });
    // this approval approves nothing else
    expect((await one('SELECT user_status FROM user_info WHERE user_id = ?', [m.central])).user_status).toBe('Pending');
    for (const t of ['use_id_upload', 'use_payment_slip_upload', 'use_horoscope_upload'].filter((x) => x !== table)) {
      expect(await db.query(`SELECT 1 FROM ${t} WHERE user_ID = ?`, [m.central])).toEqual([]);
    }
    const old = r.f;
    await up(m.id, '502', await image(120));
    [r] = await rows(m.central);
    expect(r).toMatchObject({ status: 0, review_status: null });
    expect([storage.existsSync(folder, old), storage.existsSync(folder, r.f)]).toEqual([false, true]);
    expect((await decide(m.id, '501', 'approved')).body.error.code).toBe('DOCUMENT_NOT_FOUND'); // an approval of the replaced file
    await decide(m.id, '502', 'rejected');
    expect((await rows(m.central))[0]).toMatchObject({ status: 0, review_status: 'rejected' });
    expect(await rows(m.central)).toHaveLength(1);
  });
  test('consent, a local decision and a local upload are respected', async () => {
    const m = await register(`${n}3`, { consent: { profileSharing: true, documentSharing: false, acceptedAt: '2026-12-20T10:00:00Z' } });
    expect((await up(m.id, '510')).body.error.code).toBe('CONSENT_REQUIRED');
    expect((await up(m.id, '510', PDF, { documentConsent: 'true', consentAcceptedAt: '2026-12-21T10:00:00Z' })).body.result).toBe('applied');
    const [r] = await rows(m.central);
    expect(await admin('/admin/approvals/reject', { kind: kind === 'paymentSlip' ? 'sal' : kind, id: r.id, reason: 'Not readable' })).toMatchObject({ success: true });
    expect((await decide(m.id, '510', 'approved')).body.error.code).toBe('REVIEWED_ON_CHOICEMARRIAGE');
    const l = await register(`${n}4`);
    await db.query(`INSERT INTO ${table} (user_ID, ID_image) VALUES (?, 'own.pdf')`, [l.central]);
    expect((await up(l.id, '520')).body.error.code).toBe('LOCAL_DOCUMENT_EXISTS');
    expect((await rows(l.central))[0].f).toBe('own.pdf');
  });
});

describe('12. account update', () => {
  test('login and contact change together; uniqueness; membership untouched', async () => {
    const [m, n] = [await register('C1'), await register('C2')];
    await approve(m.id);
    const before = await membershipOf(m.central);
    const p = phone();
    const res = await call('patch', `/users/${m.id}/account`).send({ auth_email: `new-${m.auth_user.auth_email}`, auth_phone_no: `+91 ${p}`, user_whatsapp_no: '9000000000', whats_app_c_code: '+91', user_gender: 'Male' });
    expect(res.body.result).toBe('applied');
    expect(await one('SELECT user_email, user_phone_no, user_whatsapp_no, user_gender FROM user_info WHERE user_id = ?', [m.central])).toEqual({ user_email: `new-${m.auth_user.auth_email}`, user_phone_no: p, user_whatsapp_no: '9000000000', user_gender: 'Male' });
    expect((await login(p, 'secret-1')).body.success).toBe(true);
    expect((await call('patch', `/users/${m.id}/account`).send({ auth_email: n.auth_user.auth_email })).body.error.code).toBe('ACCOUNT_CONFLICT');
    expect((await call('patch', `/users/${m.id}/account`).send({ auth_email: '' })).status).toBe(422);
    expect((await call('patch', `/users/${m.id}/account`).send({ auth_password: md5('x') })).status).toBe(422);
    expect(await membershipOf(m.central)).toEqual(before);
  });
});

describe('13. password update and login', () => {
  test('user id, e-mail and mobile log in; a new password replaces the old one', async () => {
    const m = await register('L1');
    await approve(m.id);
    for (const u of [m.id, m.auth_user.auth_email, m.auth_user.auth_phone_no]) expect((await login(u, 'secret-1')).body).toMatchObject({ success: true, id: m.central });
    expect((await call('patch', `/users/${m.id}/credentials`).send({ auth_password: md5('secret-2') })).body).toMatchObject({ result: 'applied', passwordStatus: 'synced' });
    expect((await login(m.id, 'secret-1')).body.success).toBe(false);
    expect((await login(m.id, 'secret-2')).body.success).toBe(true);
    expect((await call('patch', `/users/${m.id}/credentials`).send({ password: 'secret-3' })).body.error.code).toBe('PLAINTEXT_PASSWORD_REFUSED');
    expect((await call('patch', `/users/${m.id}/credentials`).send({ auth_password: 'secret-3' })).status).toBe(422);
  });
  test('md5 of a password with non-English letters matches', async () => {
    const m = await register('L2');
    await call('patch', `/users/${m.id}/credentials`).send({ auth_password: crypto.createHash('md5').update('ପାସୱାର୍ଡ', 'utf8').digest('hex') });
    expect((await login(m.id, 'ପାସୱାର୍ଡ')).body.success).toBe(true);
  });
  test('a password set on ChoiceMarriage stays', async () => {
    const m = await register('L3');
    await db.query('UPDATE auth_user SET auth_password = ? WHERE auth_ID = ?', [md5('own'), m.central]);
    expect((await call('patch', `/users/${m.id}/credentials`).send({ auth_password: md5('child') })).body.error.code).toBe('PASSWORD_CHANGED_ON_CHOICEMARRIAGE');
    expect((await login(m.id, 'own')).body.success).toBe(true);
  });
});

describe('document states, requests and stories that wait for a review', () => {
  const states = (idProof, reasons) => ({ idProof, salarySlip: 'none', horoscope: 'none', ...(reasons ? { reasons } : {}) });
  test('a document state never replaces a document of ChoiceMarriage; without a file nobody can review it here', async () => {
    const m = await register('Q1');
    const send = (body) => call('patch', `/users/${m.id}/verification`).send(body);
    const doc = () => one('SELECT id, ID_image, CAST(status AS UNSIGNED) AS s, review_status AS r, review_note AS n, reviewed_by AS b FROM use_id_upload WHERE user_ID = ?', [m.central]);
    await send(states('rejected', { idProof: 'Name does not match' }));
    expect(await doc()).toMatchObject({ s: 0, r: 'rejected', n: 'Name does not match', b: `site:${SITE.a}`, ID_image: null });
    expect(await admin('/admin/reviewDocument', { kind: 'idProof', docId: (await doc()).id, action: 'approve' })).toMatchObject({ success: false, message: 'There is no file to review for this record.' });
    expect((await admin('/admin/approvals', { kind: 'idProof', status: 'rejected', search: m.central })).rows).toEqual([expect.objectContaining({ review_note: 'Name does not match', reviewed_by: SITE.a })]);
    await send(states('none'));
    expect(await doc()).toBeUndefined();
    // the member's own upload on ChoiceMarriage
    await db.query("INSERT INTO use_id_upload (user_ID, ID_image) VALUES (?, 'own.jpg')", [m.central]);
    for (const s of ['approved', 'none']) await send(states(s));
    expect(await doc()).toMatchObject({ ID_image: 'own.jpg', s: 0, r: null });
    expect((await send(states('rejected', { idProof: 5 }))).body.error.code).toBe('VALIDATION_FAILED');
    expect((await send({ ...states('rejected'), reasons: { other: 'x' } })).body.error.code).toBe('VALIDATION_FAILED');
  });

  test('delete request: order, repetition, validation, tenant', async () => {
    const m = await register('Q2');
    await approve(m.id);
    const put = (rid, body, o) => call('put', `/users/${m.id}/delete-requests/${rid}`, o).send(body);
    const rows = () => db.query('SELECT CAST(states AS UNSIGNED) AS s, review_status AS r, user_cause AS w FROM user_delete_request WHERE user_id = ?', [m.central]);
    const v = (version += 10);
    const event = crypto.randomUUID();
    expect((await put(7, { status: 'pending', cause: 'x' }, { v, event })).body.result).toBe('applied');
    expect((await put(7, { status: 'pending', cause: 'x' }, { v, event })).body.result).toBe('duplicate');
    expect((await put(7, { status: 'rejected', cause: 'x', reason: 'Not now' })).body.result).toBe('applied');
    expect((await put(7, { status: 'pending', cause: 'x' }, { v: v - 1 })).body.error.code).toBe('STALE_VERSION');
    expect(await rows()).toEqual([{ s: 0, r: 'rejected', w: 'x' }]);
    for (const bad of [{}, { status: 'approved' }, { status: 'pending', other: 1 }, { status: 'pending', requestedAt: 'soon' }]) expect((await put(7, bad)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await put(7, { status: 'pending' }, { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
    const other = await register('Q3');
    expect((await call('put', `/users/${other.id}/delete-requests/7`).send({ status: 'pending' })).body.error.code).toBe('REQUEST_ID_IN_USE');
    expect((await one('SELECT user_status AS u FROM user_info WHERE user_id = ?', [m.central])).u).toBe('Approved');
  });

  test('account change request: never touches the profile', async () => {
    const m = await register('Q4');
    const put = (body, o) => call('put', `/users/${m.id}/change-requests/9`, o).send(body);
    const before = await one('SELECT user_email, user_gender, user_phone_no FROM user_info WHERE user_id = ?', [m.central]);
    for (const status of ['pending', 'rejected', 'approved']) expect((await put({ kind: 'email', status, requested: 'other@example.test' })).body).toMatchObject({ result: 'applied', status });
    // the same number of another kind is another request
    expect((await put({ kind: 'gender', status: 'pending', previous: 'Female', requested: 'Male' })).body.result).toBe('applied');
    expect(await one('SELECT user_email, user_gender, user_phone_no FROM user_info WHERE user_id = ?', [m.central])).toEqual(before);
    for (const [bad, field] of [[{ kind: 'name', status: 'pending', requested: 'x' }, 'kind'], [{ kind: 'email', status: 'pending', requested: 'no mail' }, 'requested'], [{ kind: 'email', status: 'pending' }, 'requested'], [{ kind: 'gender', status: 'pending', requested: 'Male', countryCode: '91' }, 'countryCode']]) {
      const e = (await put(bad)).body.error;
      expect([e.code, Object.keys(e.fields)]).toEqual(['VALIDATION_FAILED', [field]]);
    }
    expect((await put({ kind: 'email', status: 'pending', requested: 'a@example.test' }, { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
  });

  test('success story: only approved and published is public; ownership; the decision of ChoiceMarriage stays', async () => {
    const m = await register('Q5');
    await approve(m.id);
    const put = (body, o) => call('put', `/users/${m.id}/success-stories/4`, o).send(body);
    const story = { login_name: 'Asha', partner_name: 'Ravi', marriage_date: '2026-11-20', how_we_met: '<b>Here</b>' };
    const row = () => one('SELECT id, CAST(status AS UNSIGNED) AS s, review_status AS r, wedding_photo AS f, how_we_met AS t FROM success_story_by_user WHERE login_id = ?', [m.central]);
    const withPhoto = (await image(90)).toString('base64');
    const res = await call('put', `/users/${m.id}/success-stories/4`).field('payload', JSON.stringify({ status: 'pending', story })).attach('photo', Buffer.from(withPhoto, 'base64'), 'w.jpg');
    expect([res.status, res.body.published]).toEqual([201, false]);
    const first = await row();
    expect(first).toMatchObject({ s: 0, r: null, f: expect.stringMatching(/\.jpe?g$/) });
    expect((await put({ status: 'pending', story })).body.result).toBe('unchanged'); // without a photo the earlier one stays
    expect((await put({ status: 'pending', published: true, story })).body.error.code).toBe('VALIDATION_FAILED');
    expect((await put({ status: 'approved', published: true, story })).body).toMatchObject({ result: 'applied', published: true });
    expect(await row()).toMatchObject({ id: first.id, s: 1, r: 'approved', f: first.f });
    expect((await put({ status: 'approved', story }, { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
    const other = await register('Q6');
    expect((await call('put', `/users/${other.id}/success-stories/4`).send({ status: 'pending', story })).body.error.code).toBe('STORY_ID_IN_USE');
    expect((await call('delete', `/users/${other.id}/success-stories/4`)).body.error.code).toBe('STORY_NOT_FOUND');
    expect(await admin('/admin/successStories/review', { storyId: first.id, action: 'unpublish' })).toMatchObject({ success: true });
    expect((await put({ status: 'approved', published: true, story: { ...story, how_we_met: 'New text' } })).body).toMatchObject({ result: 'applied', published: false });
    expect(await row()).toMatchObject({ s: 0, t: 'New text' });
    const v = (version += 10);
    expect((await call('delete', `/users/${m.id}/success-stories/4`, { v })).body.result).toBe('applied');
    expect((await put({ status: 'approved', published: true, story }, { v: v - 1 })).body.error.code).toBe('STALE_VERSION');
    expect(await row()).toBeUndefined();
    expect((await call('delete', `/users/${m.id}/success-stories/4`)).body.result).toBe('unchanged');
  });

  test('a deletion closes what was open: request approved, waiting photo and requests removed, story hidden', async () => {
    const m = await register('Q7');
    await approve(m.id);
    await call('post', `/users/${m.id}/photos`).field('photoId', `${tag}7`).attach('file', await image(77), 'p.jpg');
    await call('put', `/users/${m.id}/delete-requests/77`).send({ status: 'pending', cause: 'Married' });
    await call('put', `/users/${m.id}/change-requests/77`).send({ kind: 'gender', status: 'pending', requested: 'Male' });
    await call('put', `/users/${m.id}/success-stories/77`).send({ status: 'approved', published: true, story: { login_name: 'A', partner_name: 'B' } });
    expect((await call('delete', `/users/${m.id}`)).body.result).toBe('applied');
    expect(await one('SELECT CAST(states AS UNSIGNED) AS s, review_status AS r FROM user_delete_request WHERE user_id = ?', [m.central])).toEqual({ s: 1, r: 'approved' });
    expect(await db.query('SELECT 1 FROM user_profile_images WHERE user_ID = ? UNION SELECT 1 FROM gender_update WHERE user_id = ?', [m.central, m.central])).toEqual([]);
    expect(await one('SELECT CAST(status AS UNSIGNED) AS s FROM success_story_by_user WHERE login_id = ?', [m.central])).toEqual({ s: 0 });
    expect((await call('put', `/users/${m.id}/success-stories/77`).send({ status: 'approved', published: true, story: { login_name: 'A', partner_name: 'B' } })).body.error.code).toBe('USER_REMOVED');
  });
});

describe('verification status, defaults and health', () => {
  const states = (idProof, salarySlip, horoscope) => ({ idProof, salarySlip, horoscope });
  test('only the status is stored; order, validation and ownership are kept', async () => {
    const m = await register('V1');
    const send = (body, o) => call('patch', `/users/${m.id}/verification`, o).send(body);
    const stored = () => one('SELECT id_proof_status AS i, salary_slip_status AS s, horoscope_status AS h FROM sync_member_map WHERE central_member_id = ?', [m.central]);
    const v = (version += 10);
    expect((await send(states('approved', 'pending', 'none'), { v })).body).toMatchObject({ result: 'applied', verification: states('approved', 'pending', 'none') });
    expect(await stored()).toEqual({ i: 'approved', s: 'pending', h: 'none' });
    expect((await send(states('none', 'none', 'none'), { v: v - 5 })).body.error.code).toBe('STALE_VERSION');
    expect((await send(states('approved', 'pending', 'none'))).body.result).toBe('unchanged');
    for (const bad of [{}, { idProof: 'approved' }, states('yes', 'none', 'none'), { ...states('none', 'none', 'none'), file: 'x' }]) expect((await send(bad)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await send(states('none', 'none', 'none'), { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
    expect(await stored()).toEqual({ i: 'approved', s: 'pending', h: 'none' });
    const rows = async (t) => db.query(`SELECT CAST(status AS UNSIGNED) AS s, ID_image FROM ${t} WHERE user_ID = ?`, [m.central]);
    expect([await rows('use_id_upload'), await rows('use_payment_slip_upload'), await rows('use_horoscope_upload')]).toEqual([[{ s: 1, ID_image: null }], [{ s: 0, ID_image: null }], []]);
    expect((await call('get', `/users/${m.id}`)).body.user.verification).toEqual(states('approved', 'pending', 'none'));
    const list = await admin('/admin/integration/members', { search: m.id, status: 'pending', caste: 'Patara' });
    expect(list.rows).toEqual([expect.objectContaining({ caste: 'Patara', visibility: 'active', approvals: expect.objectContaining({ idProof: 'approved', salarySlip: 'pending', horoscope: null }) })]);
    expect((await admin('/admin/integration/members', { search: m.id, status: 'approved' })).total).toBe(0);
    expect((await admin('/admin/integration/members', { search: m.id, caste: 'Other' })).total).toBe(0);
    expect((await admin('/admin/integration/sites')).castes).toContain('Patara');
  });
  test('what is closed by default: raw documents and password hashes', async () => {
    const before = { ...config.integration };
    Object.assign(config.integration, { acceptDocuments: false, acceptPasswords: false });
    try {
      const r = registration('V2');
      const res = await call('post', '/users/register').send(r);
      expect(res.body).toMatchObject({ result: 'applied', passwordStatus: 'reset_required' });
      expect((await one('SELECT auth_password AS p FROM auth_user WHERE auth_ID = ?', [res.body.choiceMarriageUserId])).p).not.toBe(r.auth_user.auth_password);
      for (const path of ['id-proof', 'salary-slip', 'horoscope']) {
        expect((await call('post', `/users/${r.userId}/${path}`).field('documentId', '1').attach('file', PDF, 'a.pdf')).body.error.code).toBe('ACTIVITY_NOT_ALLOWED');
      }
      expect((await call('patch', `/users/${r.userId}/credentials`).send({ auth_password: md5('x') })).body.error.code).toBe('ACTIVITY_NOT_ALLOWED');
    } finally {
      Object.assign(config.integration, before);
    }
  });
  test('health needs the key and says what is accepted', async () => {
    expect((await call('get', '/health')).body).toMatchObject({ success: true, status: 'ok', website: SITE.a, accepts: { registrations: true, documents: true, passwords: true } });
    expect((await call('get', '/health', { key: 'wrong' })).status).toBe(401);
  });
});

describe('search', () => {
  test('pending and rejected members are never in a search; approved ones are', async () => {
    const viewer = await register('S1', { user_info: { ...registration('S1').user_info, user_gender: 'Male' } });
    await approve(viewer.id);
    const [pending, rejected, approved] = [await register('S2'), await register('S3'), await register('S4')];
    await call('patch', `/users/${rejected.id}/initial-approval`).send({ status: 'rejected' });
    await approve(approved.id);
    const mine = [pending.central, rejected.central, approved.central];
    let checked = 0;
    for (const url of ['/matches', '/RecentlyJoinedMatches', '/byCastmatchesforindivisual', '/byCastRecentlyJoinedMatches', '/byOtherCastmatchesforindivisual', '/getOnlinedata', '/byCastFreeMatches']) {
      const res = await request(app).post(url).set('Authorization', `Bearer ${memberToken(viewer.central)}`).send({ id: viewer.central, user_id: viewer.central });
      const text = JSON.stringify(res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body);
      const found = mine.filter((id) => text.includes(`"${id}"`));
      if (url === '/matches' || url === '/RecentlyJoinedMatches') expect(found).toEqual([approved.central]);
      expect(found.filter((id) => id !== approved.central)).toEqual([]);
      checked += 1;
    }
    expect(checked).toBe(7);

    // deactivated by the website: gone from every list, also from the filled-up online list and the spotlight
    await db.query('UPDATE user_info SET spotlight = 1, user_all_table_complited = 1 WHERE user_id = ?', [approved.central]);
    const listed = async () => {
      const out = [];
      for (const url of ['/matches', '/RecentlyJoinedMatches', '/byCastmatchesforindivisual', '/getOnlinedata', '/spotlight', '/byCastFreeMatches']) {
        const res = await request(app).post(url).set('Authorization', `Bearer ${memberToken(viewer.central)}`).send({ id: viewer.central, user_id: viewer.central });
        if (JSON.stringify(res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body).includes(`"${approved.central}"`)) out.push(url);
      }
      return out;
    };
    expect(await listed()).toEqual(expect.arrayContaining(['/RecentlyJoinedMatches', '/getOnlinedata', '/spotlight']));
    await call('patch', `/users/${approved.id}/status`).send({ status: 'inactive' });
    expect(await listed()).toEqual([]);
  });
});

describe('admin', () => {
  test('websites, members and history; the key is shown once and stored as a checksum', async () => {
    const s = await admin('/admin/integration/sites');
    expect(s.sites.find((x) => x.siteId === SITE.a)).toMatchObject({ name: 'Child a', active: true, keyHint: keys.a.slice(-4) });
    expect(JSON.stringify(s)).not.toContain(keys.a);
    expect((await one('SELECT key_hash FROM sync_site WHERE site_id = ?', [SITE.a])).key_hash).toBe(crypto.createHash('sha256').update(keys.a).digest('hex'));
    const m = await register('Z1');
    await call('post', `/users/${m.id}/id-proof`).field('documentId', '700').attach('file', PDF, 'a.pdf');
    const list = await admin('/admin/integration/members', { site: SITE.a, search: m.id });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({ siteName: 'Child a', originalUserId: m.id, userId: m.central, syncState: 'synced', approvals: { member: 'pending', idProof: 'pending', salarySlip: null } });
    expect((await admin('/admin/integration/lookup', { ids: [m.central, 'none'] })).items[m.central].siteName).toBe('Child a');
    const h = await admin('/admin/integration/history', { site: SITE.a, member: m.id });
    expect(h.rows.map((r) => r.activity).sort()).toEqual(['ID_PROOF_UPLOAD', 'USER_REGISTER']);
    expect((await admin('/admin/integration/history', { site: SITE.a, result: 'failed' })).total).toBeGreaterThan(5);
  });
  test('credentials are for the Super Admin; members have no access at all', async () => {
    for (const u of ['save', 'key', 'status']) expect((await admin(`/admin/integration/sites/${u}`, { siteId: SITE.b, name: 'x', isNew: true }, subAdmin)).http).toBe(403);
    expect((await admin('/admin/integration/history', {}, subAdmin)).success).toBe(true);
    for (const u of ['sites', 'members', 'history', 'lookup']) expect((await admin(`/admin/integration/${u}`, {}, memberToken('x'))).http).toBe(403);
  });
  test('the generic data endpoints cannot read or write the integration tables', async () => {
    const enc = (o) => cryptoJsAes.encrypt(o);
    const read = async (t) => {
      const res = await request(app).post('/fetch').set('Authorization', `Bearer ${t}`).send(enc({ table: 'sync_site', projection: ['*'] }));
      return JSON.stringify(res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body);
    };
    expect(await read(memberToken('x'))).not.toContain('key_hash');
    await request(app).post('/update').set('Authorization', `Bearer ${superAdmin}`).send(enc({ table: 'sync_site', data: { key_hash: 'x' }, whereConditions: { site_id: SITE.a } }));
    expect((await one('SELECT key_hash FROM sync_site WHERE site_id = ?', [SITE.a])).key_hash).toHaveLength(64);
  });
  test('disable, enable and a new key', async () => {
    const m = await register('Z2', { site: 'b' });
    const ping = (key) => call('put', `/users/${m.id}/profile`, { site: 'b', key }).send({ user_about: { user_about: 'x' } });
    await admin('/admin/integration/sites/status', { siteId: SITE.b, active: false });
    expect((await ping()).body.error.code).toBe('SITE_DISABLED');
    await admin('/admin/integration/sites/status', { siteId: SITE.b, active: true });
    expect((await ping()).status).toBe(200);
    const r = await admin('/admin/integration/sites/key', { siteId: SITE.b });
    expect((await ping()).status).toBe(401);
    expect((await ping(r.apiKey)).status).toBe(200);
    keys.b = r.apiKey;
  });
  test('nothing is queued for sending to another website', async () => {
    const t = await one("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('central_sync_outbox', 'member_sync_queue')");
    expect(Number(t.n)).toBe(0); // the sending side is not even installed here
    expect([config.centralSync.enabled, config.memberSync.enabled, config.centralSync.receiverEnabled]).toEqual([false, false, false]);
  });
});

describe('photo deletion, account status, profile deletion, lookup and bulk', () => {
  const info = (id) => one('SELECT user_status, CAST(status AS UNSIGNED) AS status, CAST(deleted AS UNSIGNED) AS deleted, user_profile_image FROM user_info WHERE user_id = ?', [id]);
  const get = (path, o) => call('get', path, o);

  test('a deleted photo leaves the profile, and an older upload cannot bring it back', async () => {
    const m = await register('LIFE1');
    const old = (version += 1);
    await call('post', `/users/${m.id}/photos`).field('photoId', '7001').attach('file', await image(201), 'a.jpg');
    await call('patch', `/users/${m.id}/photos/7001/approval`).send({ status: 'approved', isProfilePhoto: true });
    const file = (await info(m.central)).user_profile_image;
    expect(fs.existsSync(storage.safePath(file))).toBe(true);
    expect((await call('delete', `/users/${m.id}/photos/7001`, { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
    expect((await call('delete', `/users/${m.id}/photos/7001`)).body).toMatchObject({ result: 'applied', status: 'deleted' });
    expect((await info(m.central)).user_profile_image).toBe('no_profile_picture_found.jpg');
    expect(await one('SELECT COUNT(*) AS n FROM user_profile_images WHERE user_ID = ?', [m.central])).toMatchObject({ n: 0 });
    expect(fs.existsSync(storage.safePath(file))).toBe(false);
    expect((await call('delete', `/users/${m.id}/photos/7001`)).body.result).toBe('unchanged');
    expect((await call('post', `/users/${m.id}/photos`, { v: old }).field('photoId', '7001').attach('file', await image(202), 'a.jpg')).body.error.code).toBe('STALE_VERSION');
  });

  test('the website hides and shows its member; login is refused meanwhile and the plan is untouched', async () => {
    const m = await register('LIFE2');
    await approve(m.id);
    const plan = await membershipOf(m.central);
    const set = (status, o) => call('patch', `/users/${m.id}/status`, o).send({ status });
    expect((await set('inactive', { site: 'b' })).status).toBe(404);
    expect((await set('gone')).body.error.code).toBe('VALIDATION_FAILED');
    expect((await set('inactive')).body).toMatchObject({ result: 'applied', accountStatus: 'inactive' });
    expect(await info(m.central)).toMatchObject({ user_status: 'Approved', status: 0 });
    const refused = await login(m.central, 'secret-1');
    expect(JSON.stringify(refused.body.ct ? cryptoJsAes.decrypt(refused.body) : refused.body)).not.toContain('token');
    expect((await get(`/users/${m.id}`)).body.user).toMatchObject({ accountStatus: 'inactive', public: false });
    expect((await set('inactive')).body.result).toBe('unchanged');
    expect((await set('active')).body).toMatchObject({ result: 'applied', accountStatus: 'active' });
    expect(await info(m.central)).toMatchObject({ user_status: 'Approved', status: 1 });
    expect(await membershipOf(m.central)).toEqual(plan);
  });

  test('a suspension made on ChoiceMarriage is not lifted by the website', async () => {
    const m = await register('LIFE3');
    await approve(m.id);
    await db.query('UPDATE user_info SET status = 0 WHERE user_id = ?', [m.central]);
    for (const status of ['inactive', 'active']) await call('patch', `/users/${m.id}/status`).send({ status });
    expect((await info(m.central)).status).toBe(0);
    expect((await get(`/users/${m.id}`)).body.user.accountStatus).toBe('suspended');
  });

  test('deletion hides the member for good and only for the own website; the rows stay for the admin', async () => {
    const m = await register('LIFE4');
    await approve(m.id);
    expect((await call('delete', `/users/${m.id}`, { site: 'b' })).body.error.code).toBe('USER_NOT_REGISTERED');
    expect((await info(m.central)).status).toBe(1);
    expect((await call('delete', `/users/${m.id}`)).body).toMatchObject({ result: 'applied', userStatus: 'deleted' });
    expect(await info(m.central)).toMatchObject({ user_status: 'Deleted', status: 0, deleted: 0 });
    expect((await call('delete', `/users/${m.id}`)).body.result).toBe('unchanged');
    for (const r of [approve(m.id), call('patch', `/users/${m.id}/status`).send({ status: 'active' }), call('put', `/users/${m.id}/profile`).send({ user_about: { user_about: 'x' } })]) {
      expect((await r).body.error.code).toBe('USER_REMOVED');
    }
  });

  test('approval gives the free plan without contact views: no second allowance besides the own website', async () => {
    const m = await register('LIFE5');
    await approve(m.id);
    const plan = await one('SELECT * FROM membership_plan WHERE membership_plan_default = 1');
    expect(await one('SELECT contact_view, photoviwe FROM edited_plan_details WHERE user_id = ?', [m.central])).toEqual({ contact_view: 0, photoviwe: plan.membership_plan_no_of_photo });
  });

  test('lookup, list and events show the own members only, without profile data', async () => {
    const a = await register('LIFE6');
    const b = await register('LIFE7', { site: 'b' });
    expect((await get(`/users/${b.id}`)).body.error.code).toBe('USER_NOT_REGISTERED');
    const res = await get(`/users/${a.id}`);
    expect(res.body.user).toMatchObject({ choiceMarriageUserId: a.central, userStatus: 'pending', public: false });
    expect(JSON.stringify(res.body)).not.toMatch(/example\.test|auth_|plan|Odia/);
    const seen = [];
    let cursor = '0';
    while (cursor) {
      const page = (await get(`/users?limit=2&cursor=${cursor}`)).body;
      expect(page.users.length).toBeLessThanOrEqual(2);
      seen.push(...page.users.map((u) => u.userId));
      cursor = page.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toContain(a.id);
    expect(seen).not.toContain(b.id);
    const event = crypto.randomUUID();
    await call('put', `/users/${a.id}/profile`, { event }).send({ nope: 1 });
    expect((await get(`/events/${event}`)).body.event).toMatchObject({ result: 'refused', errorCode: 'VALIDATION_FAILED', retry: false });
    expect((await get(`/events/${event}`, { site: 'b' })).body.error.code).toBe('EVENT_NOT_FOUND');
    expect((await get(`/events?result=failed&userId=${a.id}`)).body.events.map((e) => e.eventId)).toEqual([event]);
  });

  test('a batch gives one result per event and applies each once', async () => {
    const r = registration('LIFE8');
    const event = (activity, body, extra = {}) => ({ eventId: crypto.randomUUID(), version: (version += 1), activity, body, userId: r.userId, ...extra });
    const events = [event('USER_REGISTER', r), event('INITIAL_APPROVAL', { status: 'approved' }), event('PROFILE_UPDATE', { membership_payment: {} }), event('PHOTO_UPLOAD', {}), event('ACCOUNT_STATUS', { status: 'inactive' })];
    const first = (await call('post', '/events/batch').send({ events })).body;
    expect(first.results.map((x) => [x.http, x.result])).toEqual([[201, 'applied'], [200, 'applied'], [422, 'refused'], [422, 'refused'], [200, 'applied']]);
    expect(first).toMatchObject({ total: 5, failed: 2 });
    const again = (await call('post', '/events/batch').send({ events })).body;
    expect(again.results.map((x) => x.result)).toEqual(['duplicate', 'duplicate', 'refused', 'refused', 'duplicate']);
    expect((await call('post', '/events/batch').send({ events: Array(51).fill(events[0]) })).status).toBe(422);
    expect((await call('post', '/events/batch', { key: 'wrong' }).send({ events })).status).toBe(401);
  });
});

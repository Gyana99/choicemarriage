'use strict';

/**
 * Second integration suite: document / site uploads, bulk actions and the
 * admin-only hardening. Runs against the TEST database; every row it creates is removed.
 * Mail runs in log mode (nothing is sent).
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const { createApp } = require('../../src/app');

const app = createApp();
const exp = () => Math.floor(Date.now() / 1000) + 3600;
const adminToken = jwt.sign({ user_id: 'admin', role: 'SUPER_ADMIN', exp: exp(), loginFrom: 'ADMIN' }, config.jwt.secret, { noTimestamp: true });
const tag = `x${Date.now().toString(36)}`;
const email = `${tag}@example.test`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000050001', 'hex');
const pngUri = `data:image/png;base64,${PNG.toString('base64')}`;
let profileId;
let userToken;
const incomeIds = [];

const post = (url, token) => {
  const r = request(app).post(url).set('Content-Type', 'application/json');
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

beforeAll(async () => {
  fs.mkdirSync(config.uploads.path, { recursive: true });
  const reg = await post('/addUserDataFirstApi').send({
    profiletype: 'myself', email, phone: `7${String(Date.now()).slice(-9)}`, password: 'Start#123', gender: 'Male', fname: 'Extra', lname: tag,
    dob: '1990-01-02', user_religion: 'Hindu', user_caste: 'Patara', user_mother_toungh: 'Odia', user_marital_status: 'Single',
  });
  profileId = reg.body.profileID;
  userToken = (await post('/auth').send({ userID: email, password: 'Start#123', login_date_time: '' })).body.token;
});

afterAll(async () => {
  if (profileId) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['use_horoscope_upload', 'user_ID'],
      ['use_payment_slip_upload', 'user_ID'], ['email_notification_logs', 'recipient_user_id']]) {
      // eslint-disable-next-line no-await-in-loop
      await db.query(`DELETE FROM ${t} WHERE ${c} = ?`, [profileId]);
    }
  }
  await db.query('DELETE FROM logo_table WHERE created_At = ?', [tag]);
  if (incomeIds.length) await db.query(`DELETE FROM annual_income WHERE id IN (${incomeIds.map(() => '?').join(',')})`, incomeIds);
  await db.close();
  fs.rmSync(config.uploads.path, { recursive: true, force: true });
});

describe('document uploads', () => {
  test.each([['/horoscopeUplode', 'horoscope', 'use_horoscope_upload'], ['/paymentSlipUplode', 'paymentslip', 'use_payment_slip_upload']])(
    '%s stores the file and replaces the previous one',
    async (url, folder, table) => {
      expect((await post(url, userToken).send({ user_Id: profileId, data: pngUri })).body).toEqual({ success: true, message: 'File Uploaded Successfully' });
      const [first] = await db.query(`SELECT ID_image FROM ${table} WHERE user_ID = ?`, [profileId]);
      expect((await post(url, userToken).send({ user_Id: profileId, data: pngUri })).body.success).toBe(true);
      const rows = await db.query(`SELECT ID_image FROM ${table} WHERE user_ID = ?`, [profileId]);
      expect(rows).toHaveLength(1);
      expect(fs.existsSync(path.join(config.uploads.path, folder, rows[0].ID_image))).toBe(true);
      expect(fs.existsSync(path.join(config.uploads.path, folder, first.ID_image))).toBe(false);
    }
  );

  test('site logo upload writes logo_table', async () => {
    const r = await post('/logoUplode', adminToken).send({ image: pngUri, date: tag });
    expect(r.body).toEqual({ success: true, message: 'File Uploaded Successfully' });
    const [row] = await db.query('SELECT image FROM logo_table WHERE created_At = ?', [tag]);
    expect(fs.existsSync(path.join(config.uploads.path, 'logo_image', row.image))).toBe(true);
    expect((await post('/logoUplode', adminToken).send({ image: 'data:text/html;base64,PGgxPg==', date: tag })).body).toEqual({ success: false, message: 'Please upload a valid image file (JPG, PNG, GIF or WEBP).' });
  });

  test('event image upload is admin only', async () => {
    expect((await post('/eventImageUplode', userToken).send({ data: pngUri })).status).toBe(401);
  });
});

describe('bulk actions on rows', () => {
  test('makeActinForMultipulData updates and makeActinForMultipuldeleteData deletes by id', async () => {
    for (const v of [880001.5, 880002.5]) {
      // eslint-disable-next-line no-await-in-loop
      const r = await db.query('INSERT INTO annual_income (annualincome, status, created_At) VALUES (?, 1, ?)', [v, tag]);
      incomeIds.push(r.insertId);
    }
    const upd = await post('/makeActinForMultipulData', adminToken).send({ table: 'annual_income', whereConditions: incomeIds, data: { status: 0 }, type: 'Deactivated' });
    expect(upd.body).toEqual({ status: true, success: true, message: 'Data Deactivated Successfully!' });
    const again = await post('/makeActinForMultipulData', adminToken).send({ table: 'annual_income', whereConditions: incomeIds, data: { status: 0 }, type: 'Deactivated' });
    expect(again.body).toEqual({ status: false, success: false, message: 'Data Not Deactivated Successfully!' });
    const missingData = await post('/makeActinForMultipulData', adminToken).send({ table: 'annual_income', whereConditions: incomeIds });
    expect(missingData.status).toBe(500); // PHP: Undefined array key "data"
    const del = await post('/makeActinForMultipuldeleteData', adminToken).send({ table: 'annual_income', whereConditions: incomeIds, type: 'Deleted' });
    expect(del.body).toEqual({ status: true, success: true, message: 'Data Deleted Successfully!' });
    expect(await db.query(`SELECT 1 FROM annual_income WHERE id IN (?, ?)`, incomeIds)).toHaveLength(0);
  });

  test('user tokens cannot bulk-update admin tables', async () => {
    const r = await post('/makeActinForMultipulData', userToken).send({ table: 'admin', whereConditions: [1], data: { password: 'x' } });
    expect(r.body).toMatchObject({ status: false, message: 'Unauthorized Access' });
  });
});

describe('admin gates and admin-only endpoints', () => {
  test('firstPass / secondPass compare against the configured values', async () => {
    expect((await post('/firstPass', adminToken).send({ first: 'wrong' })).body).toEqual({ status: false, success: false });
    expect((await post('/secondPass', adminToken).send({ second: 'wrong' })).body).toEqual({ status: false, success: false });
    if (config.adminGate.first) expect((await post('/firstPass', adminToken).send({ first: config.adminGate.first })).body).toEqual({ status: true, success: true });
    if (config.adminGate.second) expect((await post('/secondPass', adminToken).send({ second: config.adminGate.second })).body).toEqual({ status: true, success: true });
  });

  test.each(['/memberpaln', '/sendMailForChange', '/expiredMail', '/freeMail', '/feedbackAdminEntry'])('%s refuses callers without an admin token', async (url) => {
    expect((await post(url).send({ id: 1 })).status).toBe(401);
    expect((await post(url, userToken).send({ id: 1 })).status).toBe(401);
  });

  test('coloumUpdated and getUserBlockList refuse user tokens', async () => {
    expect((await post('/coloumUpdated', userToken).send({})).status).toBe(403);
    expect((await post('/getUserBlockList', userToken).send({})).status).toBe(500);
  });

  test('aboutus writes need an admin token, reads do not', async () => {
    expect((await post('/aboutus').send({ status: 26, data: { about: 'x' } })).status).toBe(401);
    expect((await post('/aboutus').send({ status: 25 })).status).toBe(200);
  });

  test('cron trigger endpoints: missing "match" -> 500 (as Lumen), other value -> empty 200 without running the job', async () => {
    expect((await request(app).get('/sendExpireMesagewhenpakageexpire')).status).toBe(500);
    for (const url of ['/sendExpireMesagewhenpakageexpire?match=no', '/SendMatchaes?match=no']) {
      // eslint-disable-next-line no-await-in-loop
      const r = await request(app).get(url);
      expect(r.status).toBe(200);
      expect(r.text).toBe('');
    }
  });
});

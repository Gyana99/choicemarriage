'use strict';

/**
 * End-to-end tests against the local TEST database copy (choicemarriage_node_test).
 * Every row created here is removed in afterAll. No e-mail is sent (MAIL_MAILER=log).
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const aes = require('../../src/utils/cryptoJsAes');
const mail = require('../../src/services/mailService');
const { createApp } = require('../../src/app');

const app = createApp();
const exp = () => Math.floor(Date.now() / 1000) + 3600;
const adminToken = jwt.sign({ user_id: 'admin', role: 'SUPER_ADMIN', exp: exp(), loginFrom: 'ADMIN' }, config.jwt.secret, { noTimestamp: true });
const tag = `t${Date.now().toString(36)}`;
const INCOME_A = 990000 + (Date.now() % 9000) + 0.25; // annual_income.annualincome is numeric
const INCOME_B = INCOME_A + 1;
const email = `${tag}@example.test`;
const phone = `9${String(Date.now()).slice(-9)}`;
let profileId;
let userToken;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000050001', 'hex');

const enc = (o) => JSON.stringify(aes.encrypt(o));
const dec = (res) => aes.decrypt(JSON.parse(res.text));
const post = (url, token) => {
  const r = request(app).post(url).set('Content-Type', 'application/json');
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

beforeAll(() => fs.mkdirSync(config.uploads.path, { recursive: true }));

afterAll(async () => {
  if (profileId) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['user_profile_images', 'user_ID'],
      ['use_id_upload', 'user_ID'], ['user_delete_request', 'user_id']]) {
      // eslint-disable-next-line no-await-in-loop
      await db.query(`DELETE FROM ${t} WHERE ${c} = ?`, [profileId]);
    }
  }
  await db.query('DELETE FROM annual_income WHERE annualincome IN (?, ?)', [INCOME_A, INCOME_B]);
  await db.close();
  fs.rmSync(config.uploads.path, { recursive: true, force: true });
});

describe('platform behaviour', () => {
  test('GET / returns the Lumen version string', async () => {
    const r = await request(app).get('/');
    expect(r.status).toBe(200);
    expect(r.text).toBe('Lumen (10.0.4) (Laravel Components ^10.0)');
  });

  test('CORS preflight mirrors allowed origins', async () => {
    const r = await request(app).options('/fetch').set('Origin', 'http://localhost:4200').set('Access-Control-Request-Method', 'POST');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ method: 'OPTIONS' });
    expect(r.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expect(r.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(app).get('/').set('Origin', 'http://evil.example');
    expect(other.headers['access-control-allow-origin']).toBe('*');
  });

  test('JWT middleware errors are identical to Lumen', async () => {
    expect((await post('/fetch').send('{}')).body).toEqual({ error: 'Token not provided' });
    const expired = jwt.sign({ user_id: 'x', exp: Math.floor(Date.now() / 1000) - 10 }, config.jwt.secret, { noTimestamp: true });
    const r1 = await post('/fetch', expired).send('{}');
    expect(r1.status).toBe(401);
    expect(r1.body).toEqual({ error: 'Token has expired' });
    const forged = jwt.sign({ user_id: 'x', exp: exp() }, 'other-secret', { noTimestamp: true });
    expect((await post('/fetch', forged).send('{}')).body).toEqual({ error: 'Invalid token signature' });
  });

  test('authToken cookie is accepted when no header is sent', async () => {
    const r = await request(app).post('/getLikeCount').set('Cookie', `authToken=${adminToken}`).send({});
    expect(r.status).toBe(200);
  });

  test('405 for a known path with the wrong method, 404 otherwise', async () => {
    expect((await request(app).get('/fetch')).status).toBe(405);
    expect((await request(app).post('/does-not-exist')).status).toBe(404);
  });
});

describe('registration, login and profile', () => {
  test('registers a user (public /addUserDataFirstApi)', async () => {
    const r = await post('/addUserDataFirstApi').send({
      profiletype: 'myself', email, phone, password: 'Secret#123', gender: 'Female', fname: 'Jest', lname: tag,
      dob: '1995-05-20', user_religion: 'Hindu', user_caste: 'Patara', user_mother_toungh: 'Odia', user_marital_status: 'Single', ccode: '91',
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: true, success: true, message: 'Congratulations! Your Registration Done' });
    profileId = r.body.profileID;
    expect(profileId).toMatch(/^CM[@A-Z]\d[@A-Z]\d[@A-Z]\d{4}$/);
    const [auth] = await db.query('SELECT auth_password FROM auth_user WHERE auth_ID = ?', [profileId]);
    expect(auth.auth_password).toBe(require('../../src/utils/php').md5('Secret#123'));
  });

  test('duplicate e-mail is refused', async () => {
    const r = await post('/addUserDataFirstApi').send({ email, phone: '1', password: 'x', gender: 'Male' });
    expect(r.body.message).toBe('Email or Phone number already exists!');
  });

  test('login with the MD5 password returns a 12h token and cookie', async () => {
    const r = await post('/auth').send({ userID: email, password: 'Secret#123', login_date_time: '' });
    expect(r.body).toMatchObject({ status: true, success: true, profile_id: profileId, message: 'Login Successfully !' });
    const decoded = jwt.verify(r.body.token, config.jwt.secret);
    expect(decoded).toMatchObject({ user_id: email, role: 'user', loginFrom: 'FontendApplication' });
    expect(decoded.password).toBeUndefined(); // no longer embedded
    expect(decoded.exp - Math.floor(Date.now() / 1000)).toBeGreaterThan(11 * 3600);
    expect(String(r.headers['set-cookie'])).toMatch(/authToken=.*HttpOnly/);
    userToken = r.body.token;
  });

  test('wrong password', async () => {
    const r = await post('/auth').send({ userID: email, password: 'nope', login_date_time: '' });
    expect(r.body).toEqual({ status: false, success: false, message: 'Password not match !' });
  });

  test('getprofile reports "Not Completed" for a fresh account', async () => {
    const r = await post('/getprofile', userToken).send({ userid: profileId });
    expect(r.body).toMatchObject({ status: true, user_profile_status: 'Not Completed', user_religion: { user_caste: 'Patara' } });
  });

  test('base64 ID proof upload is stored inside the upload dir', async () => {
    const r = await post('/idProofUplode', userToken).send({ user_Id: profileId, data: `data:image/png;base64,${PNG.toString('base64')}` });
    expect(r.body).toEqual({ success: true, message: 'File Uploaded Successfully' });
    const [row] = await db.query('SELECT ID_image FROM use_id_upload WHERE user_ID = ?', [profileId]);
    expect(fs.existsSync(path.join(config.uploads.path, 'idproof', row.ID_image))).toBe(true);
  });

  test('malicious uploads are refused', async () => {
    const php = Buffer.from('<?php system($_GET[1]);').toString('base64');
    const r1 = await post('/idProofUplode', userToken).send({ user_Id: profileId, data: `data:image/php;base64,${php}` });
    expect(r1.status).toBe(500);
    const r2 = await post('/idProofUplode', userToken).send({ user_Id: '../../evil', data: `data:image/png;base64,${PNG.toString('base64')}` });
    expect(r2.status).toBe(500);
  });

  test('multipart /upload stores a profile image', async () => {
    const r = await request(app).post('/upload').set('Authorization', `Bearer ${userToken}`).field('q', profileId)
      .attach('file', PNG, 'me.png');
    expect(r.body).toMatchObject({ success: true, message: 'File Uploaded Successfully', data: { user_ID: profileId } });
    expect(r.body.data.user_profile_images).toMatch(/^[0-9a-f]{32}\.jpg$/);
    const name = r.body.data.user_profile_images;
    expect(r.body.file_url).toMatch(new RegExp(`/storage/${name}$`));
    expect(r.body.file_path).toBeUndefined(); // server paths are for admins only
    const byAdmin = await request(app).post('/upload').set('Authorization', `Bearer ${adminToken}`).field('q', profileId)
      .attach('file', PNG, 'me.png');
    expect(byAdmin.body.folder).toBe(path.resolve(config.uploads.path));
    expect(fs.existsSync(byAdmin.body.file_path)).toBe(true);
  });

  test('private upload folders need a token', async () => {
    const [row] = await db.query('SELECT ID_image FROM use_id_upload WHERE user_ID = ?', [profileId]);
    expect((await request(app).get(`/storage/idproof/${row.ID_image}`)).status).toBe(401);
    expect((await request(app).get(`/storage/idproof/${row.ID_image}`).set('Authorization', `Bearer ${userToken}`)).status).toBe(200);
  });

  test('password change via /checkpass', async () => {
    const wrong = await post('/checkpass', userToken).send({ auth_ID: profileId, oldPassword: 'bad', newPassword: 'New#1' });
    expect(wrong.body.msg).toBe('Wrong password');
    const ok = await post('/checkpass', userToken).send({ auth_ID: profileId, oldPassword: 'Secret#123', newPassword: 'New#1234' });
    expect(ok.body).toEqual({ status: true, success: true, msg: 'Password changed successfully' });
  });
});

describe('generic encrypted CRUD', () => {
  test('save / update / delete round trip', async () => {
    const save = await post('/save', adminToken).send(enc({ table: 'annual_income', data: { annualincome: INCOME_A } }));
    expect(JSON.parse(save.text)).toEqual({ status: true, success: true, message: 'Save Successful' });

    const upd = await post('/update', adminToken).send(enc({ table: 'annual_income', whereConditions: { annualincome: INCOME_A }, data: { annualincome: INCOME_B } }));
    expect(JSON.parse(upd.text)).toEqual({ status: true, success: true, message: 'Update Successfully! ' });

    const same = await post('/update', adminToken).send(enc({ table: 'annual_income', whereConditions: { annualincome: INCOME_B }, data: { annualincome: INCOME_B } }));
    expect(JSON.parse(same.text)).toEqual({ status: false, success: false, error: 0, message: 'No Data Updated' });

    const fetched = dec(await post('/fetch', adminToken).send(enc({ table: 'annual_income', whereConditions: { annualincome: INCOME_B }, projection: ['*'] })));
    expect(fetched).toMatchObject({ status: true, count: 1, message: 'Total Fetch Data 1' });

    // DELETE /delete sends the envelope as text/plain, like Angular does
    const del = await request(app).delete('/delete').set('Authorization', `Bearer ${adminToken}`).set('Content-Type', 'text/plain')
      .send(enc({ table: 'annual_income', whereConditions: { annualincome: INCOME_B } }));
    expect(JSON.parse(del.text)).toEqual({ status: true, success: true, message: 'Delete Successfully!' });
  });

  test('invalid save payload -> 400', async () => {
    const r = await post('/save', adminToken).send(enc({ table: 'annual_income' }));
    expect(r.status).toBe(400);
    expect(r.body.message).toBe('Invalid request data');
  });

  test('SQL injection through identifiers is not executed', async () => {
    const r = dec(await post('/fetch', adminToken).send(enc({ table: 'user_info; DROP TABLE x', projection: ['*'] })));
    expect(r).toMatchObject({ count: 0, data: [] });
    const r2 = dec(await post('/fetch', adminToken).send(enc({ table: 'user_info', projection: ['*'], whereConditions: { "user_id' OR '1'='1": 1 } })));
    expect(r2.count).toBe(0);
  });

  test('non-admin tokens cannot read admin tables or password columns', async () => {
    const r = dec(await post('/fetch', userToken).send(enc({ table: 'admin', projection: ['*'] })));
    expect(r).toMatchObject({ status: false, message: 'Unauthorized Access' });
    const u = dec(await post('/fetch', userToken).send(enc({ table: 'auth_user', projection: ['*'], whereConditions: { auth_ID: profileId } })));
    expect(u.data[0]).not.toHaveProperty('auth_password');
    expect(u.data[0]).toHaveProperty('change_pass_count');
    const a = dec(await post('/fetch', adminToken).send(enc({ table: 'auth_user', projection: ['*'], whereConditions: { auth_ID: profileId } })));
    expect(a.data[0]).toHaveProperty('auth_password');
  });

  test('legacy public write aliases now need a token', async () => {
    expect((await post('/save10').send(enc({ table: 'annual_income', data: { annualincome: 'x' } }))).status).toBe(401);
  });
});

describe('admin-only hardening of legacy public / user endpoints', () => {
  test('passwordresetbyadmin refuses user tokens', async () => {
    const r = await post('/passwordresetbyadmin', userToken).send({ user_id: profileId, pass: 'x' });
    expect(r.status).toBe(403);
  });

  test('bulk mail endpoints need an admin token and never send in log mode', async () => {
    expect((await post('/sendCustmMail').send({ mailIds: [email], Subject: 'x', message: 'y' })).status).toBe(401);
    const before = mail.sentLog.length;
    const r = await post('/sendCustmMail', adminToken).send({ mailIds: [email], Subject: 'Hello', message: '<b>Hi</b>' });
    expect(r.status).toBe(200);
    await new Promise((res) => setTimeout(res, 300));
    expect(mail.sentLog.length).toBe(before + 1);
    expect(mail.sentLog[mail.sentLog.length - 1]).toMatchObject({ subject: 'Hello', view: 'mail.custmail' });
  });

  test('database backup endpoint is disabled by default', async () => {
    expect((await post('/dataBaseBackup', adminToken).send({})).status).toBe(403);
  });

  test('another user cannot delete this account', async () => {
    const other = jwt.sign({ user_id: 'someone@else.test', role: 'user', exp: exp(), loginFrom: 'FontendApplication' }, config.jwt.secret, { noTimestamp: true });
    expect((await post('/deleteRequest', other).send({ id: profileId })).status).toBe(403);
  });
});

describe('PDF export', () => {
  test('generate-pdf returns a PDF attachment', async () => {
    const r = await post('/generate-pdf').send({ user_id: profileId }).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toMatch(new RegExp(`attachment; filename="${profileId}`));
    expect(r.body.slice(0, 4).toString()).toBe('%PDF');
  });
});

describe('account deletion (own account)', () => {
  test('deleteRequest archives and deletes the profile', async () => {
    const r = await post('/deleteRequest', userToken).send({ id: profileId });
    expect(r.body).toEqual({ status: true, success: true, message: 'Deleted' });
    expect(await db.query('SELECT 1 FROM auth_user WHERE auth_ID = ?', [profileId])).toHaveLength(0);
    expect(await db.query('SELECT 1 FROM user_delete_request WHERE user_id = ?', [profileId])).toHaveLength(1);
  });
});

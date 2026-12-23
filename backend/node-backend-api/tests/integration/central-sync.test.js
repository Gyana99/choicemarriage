'use strict';

/**
 * Central ChoiceMarriage sync end to end, on two TEST databases:
 *   choicemarriage_node_test     this website (outbox: 20261223_central_sync_outbox.sql)
 *   choicemarriage_central_test  the central platform (schema copy + 20261223_central_sync_receiver.sql)
 * The same API process plays both sides over real HTTP: the worker posts to /central/sync/events,
 * whose receiver writes to the central test database. Websites are simulated by site ids and keys
 * only (no code per website). Every member, file and row created here is removed afterwards.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const storage = require('../../src/services/fileStorageService');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { resetColumnsCache } = require('../../src/helpers/optionalColumns');
const outbox = require('../../src/services/centralSync/outbox');
const worker = require('../../src/services/centralSync/worker');
const receiver = require('../../src/services/centralSync/receiver');
const syncCtl = require('../../src/controllers/centralSyncController');

const CENTRAL_DB = 'choicemarriage_central_test';
const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const adminToken = token({ user_id: 'central-sync-test-admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const tag = `CS${Date.now().toString(36).toUpperCase()}`;
const SITES = { a: `${tag.toLowerCase()}-a`, b: `${tag.toLowerCase()}-b`, off: `${tag.toLowerCase()}-off`, legacy: `${tag.toLowerCase()}-legacy` };
const keys = {};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PHONE_BASE = `8${String(Date.now()).slice(-7)}`;
/** 10-digit test phone numbers, unique per n (0-99). */
const ph = (n) => `${PHONE_BASE}${String(n).padStart(2, '0')}`;
const saved = { ...config.centralSync };
const localMembers = [];
let central;
let server;

const call = async (url, body, t = adminToken) => {
  const res = await request(app).post(url).set('Authorization', `Bearer ${t}`).send(body);
  return res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body;
};
const one = async (h, sql, p) => (await h.query(sql, p))[0];
/** "IN (?, ?, ...)" with one placeholder per value (array parameters are bound as JSON text). */
const inList = (values) => `(${values.map(() => '?').join(', ')})`;
const events = (userId) => db.query('SELECT * FROM central_sync_outbox WHERE user_id = ? ORDER BY id', [userId]);
const mapOf = (site, id) => one(central, 'SELECT * FROM sync_member_map WHERE site_id = ? AND source_member_id = ?', [site, id]);
const useSite = (site) => Object.assign(config.centralSync, { siteId: site, apiKey: keys[site] });
/** Sends what is due, again while events become due at once (registration queued first). */
const flush = async () => {
  for (let i = 0; i < 4; i += 1) await worker.processQueue();
};

/** A member of this website, inserted directly (as the migrated members are). */
async function localMember(n, extra = {}) {
  const id = `${tag}${n}`;
  const email = `${id.toLowerCase()}@example.test`;
  await db.query(
    `INSERT INTO user_info (user_id, user_fname, user_lname, user_full_name, user_gender, user_email, user_phone_no, country_code, user_status,
       user_whatsapp_no, whats_app_c_code, user_marital_status, user_creation_date_time)
     VALUES (?, 'Test', ?, ?, 'Female', ?, ?, '91', ?, ?, '91', 'Single', NOW())`,
    [id, `M${n}`, `Test M${n}`, email, ph(n), extra.status || 'Pending', ph(n)]
  );
  await db.query("INSERT INTO auth_user (auth_ID, auth_email, auth_phone_no, auth_password, auth_name, account_status) VALUES (?, ?, ?, 'hash-1', ?, 'active')", [id, email, ph(n), `Test M${n}`]);
  await db.query("INSERT INTO user_religion (user_ID, user_religion, user_caste, completed) VALUES (?, 'Hindu', 'Patara', 1)", [id]);
  localMembers.push(id);
  return { id, email, phone: ph(n) };
}

/** An event as another website's worker would send it. */
function eventFor(memberId, type, data, version, recordId = null) {
  return { id: crypto.randomUUID(), type, version, event_version: 1, occurred_at: '2026-12-20 10:00:00', source: { member_id: memberId, table: 'user_info', record_id: recordId }, data };
}
const registrationData = (email, phone, extra = {}) => ({
  account: { email, phone, password_hash: 'hash-x', name: 'Other Site' },
  contact: { gender: 'Male', email, phone, country_code: '91' },
  status: 'Pending',
  profile: { user_fname: 'Other', user_lname: 'Site', user_full_name: 'Other Site' },
  religion: { user_religion: 'Hindu' },
  ...extra,
});
const postEvent = (site, key, event) =>
  request(app).post('/central/sync/events').set('X-Sync-Site', site).set('Authorization', `Bearer ${key}`).send({ event });

beforeAll(async () => {
  resetColumnsCache();
  outbox.resetCache();
  central = db.createHandle(CENTRAL_DB);
  syncCtl.setReceiverHandle(central);
  keys[SITES.a] = await receiver.registerSite(central, { siteId: SITES.a, name: 'Site A (subdomain)', domain: 'a.example.test' });
  keys[SITES.b] = await receiver.registerSite(central, { siteId: SITES.b, name: 'Site B (custom domain)', domain: 'site-b.example' });
  keys[SITES.off] = await receiver.registerSite(central, { siteId: SITES.off, name: 'Site switched off' });
  await central.query('UPDATE sync_site SET sync_enabled = 0 WHERE site_id = ?', [SITES.off]);
  keys[SITES.legacy] = await receiver.registerSite(central, { siteId: SITES.legacy, name: 'Site with old copies', legacySources: 'https://old.example.test/' });
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  Object.assign(config.centralSync, {
    enabled: true, receiverEnabled: true, apiBaseUrl: `http://127.0.0.1:${server.address().port}/`, timeoutMs: 5000, maxRetries: 3, siteId: SITES.a, apiKey: keys[SITES.a],
  });
});

afterAll(async () => {
  await worker.stop();
  Object.assign(config.centralSync, saved);
  syncCtl.setReceiverHandle(null);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  if (localMembers.length) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['user_profile_images', 'user_ID'], ['use_id_upload', 'user_ID'], ['email_id_update', 'user_id'], ['user_education_occupations', 'user_ID'], ['central_sync_outbox', 'user_id'], ['user_delete_request', 'user_id'], ['plan_details', 'user_id'], ['edited_plan_details', 'user_id'], ['user_plan_deatils', 'user_id']]) {
      await db.query(`DELETE FROM ${t} WHERE ${c} IN ${inList(localMembers)}`, localMembers);
    }
  }
  await db.query('DELETE FROM central_sync_outbox WHERE user_id LIKE ?', [`${tag}%`]);
  // the central test database: everything these sites created
  const sites = Object.values(SITES);
  const ids = (await central.query(`SELECT central_member_id AS id FROM sync_member_map WHERE site_id IN ${inList(sites)}`, sites)).map((r) => r.id);
  for (const t of ['sync_inbox', 'sync_member_state', 'sync_record_map', 'sync_member_map', 'sync_site']) await central.query(`DELETE FROM ${t} WHERE site_id IN ${inList(sites)}`, sites);
  const all = [...new Set([...ids, ...(await central.query('SELECT user_id AS id FROM user_info WHERE user_id LIKE ?', [`${tag}%`])).map((r) => r.id)])];
  if (all.length) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['user_profile_images', 'user_ID'], ['use_id_upload', 'user_ID'], ['success_story_by_user', 'login_id'], ['user_education_occupations', 'user_ID']]) {
      await central.query(`DELETE FROM ${t} WHERE ${c} IN ${inList(all)}`, all);
    }
  }
  // master rows the education sync added to the (test-only) central database
  await central.query("DELETE FROM occupation WHERE occupation_name IN ('Not Working', 'Private')");
  await central.query("DELETE FROM employer_in WHERE Employer_in_name IN ('NA', 'Private Company Employee')");
  await central.query("DELETE FROM designation WHERE designation IN ('NA', 'Manager')");
  await central.close();
  fs.rmSync(storage.root(), { recursive: true, force: true });
  await db.close();
});

describe('configuration', () => {
  test('switched off: nothing is recorded and the local change still works', async () => {
    config.centralSync.enabled = false;
    const m = await localMember(1);
    expect(await outbox.record(db, { type: 'MEMBER_APPROVED', userId: m.id })).toBeNull();
    const r = await call('/userActivation', { id: m.id });
    expect(r.success).toBe(true);
    expect((await one(db, 'SELECT user_status FROM user_info WHERE user_id = ?', [m.id])).user_status).toBe('Approved');
    expect(await events(m.id)).toHaveLength(0);
    config.centralSync.enabled = true;
  });

  test('missing site id, address or key keeps the worker from starting and is reported to admins', async () => {
    const keep = { ...config.centralSync };
    Object.assign(config.centralSync, { siteId: 'Bad Site.com', apiBaseUrl: '', apiKey: '' });
    expect(worker.configProblems()).toHaveLength(3);
    expect(outbox.active()).toBe(false);
    Object.assign(config.centralSync, keep);
    const s = await call('/admin/centralSync/summary', {});
    expect(s).toMatchObject({ success: true, enabled: true, ready: true, siteId: SITES.a, installed: true });
  });

  test('the receiver answers 404 where it is not enabled', async () => {
    config.centralSync.receiverEnabled = false;
    const r = await postEvent(SITES.a, keys[SITES.a], eventFor('X', 'MEMBER_REGISTERED', {}, 1));
    expect(r.status).toBe(404);
    config.centralSync.receiverEnabled = true;
  });
});

describe('registration, approval and member mapping', () => {
  test('a registration creates one central profile and a mapping', async () => {
    const email = `${tag.toLowerCase()}reg@example.test`;
    const r = await request(app).post('/addUserDataFirstApi').send({
      profiletype: 'myself', email, phone: ph(29), password: 'Sync#123', gender: 'Female', fname: 'Reg', lname: tag,
      dob: '1996-03-04', user_religion: 'Hindu', user_caste: 'Patara', user_subcaste: 'Sub', user_mother_toungh: 'Odia',
      user_marital_status: 'Single', ccode: '91', wccode: '91', wno: '9000000000', userchild: 2,
    });
    expect(r.body.success).toBe(true);
    const id = r.body.profileID;
    localMembers.push(id);
    const [e] = await events(id);
    expect(e).toMatchObject({ event_type: 'MEMBER_REGISTERED', site_id: SITES.a, status: 'pending' });
    await flush();
    const [sent] = await events(id);
    expect(sent).toMatchObject({ status: 'sent', central_member_id: id });
    expect(await mapOf(SITES.a, id)).toMatchObject({ central_member_id: id, how: 'created' });
    const c = await one(central, 'SELECT a.auth_email, a.auth_password, u.user_status, u.data_come_from FROM auth_user a JOIN user_info u ON u.user_id = a.auth_ID WHERE a.auth_ID = ?', [id]);
    expect(c).toMatchObject({ auth_email: email, user_status: 'Pending', data_come_from: SITES.a });
    // the login hash travels, never the typed password
    expect(c.auth_password).not.toBe('Sync#123');
  });

  test('member approval: approved centrally, the same central profile', async () => {
    const m = await localMember(2);
    expect((await call('/userActivation', { id: m.id })).success).toBe(true);
    expect((await events(m.id)).map((e) => e.event_type)).toEqual(['MEMBER_APPROVED']);
    await flush();
    const map = await mapOf(SITES.a, m.id);
    expect(map).toBeTruthy();
    expect((await one(central, 'SELECT user_status FROM user_info WHERE user_id = ?', [map.central_member_id])).user_status).toBe('Approved');
    expect(await central.query('SELECT 1 FROM auth_user WHERE auth_email = ?', [m.email])).toHaveLength(1);
  });

  test('the same local member id on another website gets its own central profile', async () => {
    const m = await localMember(10);
    useSite(SITES.a);
    expect(await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id })).toBeTruthy();
    await flush();
    const a = await mapOf(SITES.a, m.id);
    // site B uses the same profile id for a different person
    const r = await postEvent(SITES.b, keys[SITES.b], eventFor(m.id, 'MEMBER_REGISTERED', registrationData(`${tag.toLowerCase()}b@example.test`, ph(97)), 1));
    expect(r.body.result).toBe('applied');
    const b = await mapOf(SITES.b, m.id);
    expect(b.central_member_id).not.toBe(a.central_member_id);
    expect((await one(central, 'SELECT auth_email FROM auth_user WHERE auth_ID = ?', [a.central_member_id])).auth_email).toBe(m.email);
    expect((await one(central, 'SELECT auth_email FROM auth_user WHERE auth_ID = ?', [b.central_member_id])).auth_email).toBe(`${tag.toLowerCase()}b@example.test`);
  });

  test('no merge on a matching e-mail or phone from another website: conflict, nothing created', async () => {
    const m = await localMember(3);
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    const r = await postEvent(SITES.b, keys[SITES.b], eventFor(`${tag}OTHER3`, 'MEMBER_REGISTERED', registrationData(m.email, ph(98)), 1));
    expect(r.body.result).toBe('conflict');
    expect(await mapOf(SITES.b, `${tag}OTHER3`)).toBeUndefined();
    expect(await central.query('SELECT 1 FROM auth_user WHERE auth_email = ?', [m.email])).toHaveLength(1);
  });

  test('a profile copied by the old registration sync is adopted, not duplicated', async () => {
    const id = `${tag}LEG`;
    const email = `${id.toLowerCase()}@example.test`;
    await central.query("INSERT INTO auth_user (auth_ID, auth_email, auth_phone_no, account_status) VALUES (?, ?, ?, 'active')", [id, email, ph(75)]);
    await central.query("INSERT INTO user_info (user_id, user_email, user_phone_no, data_come_from, user_status) VALUES (?, ?, ?, 'https://old.example.test/', 'Pending')", [id, email, ph(75)]);
    const r = await postEvent(SITES.legacy, keys[SITES.legacy], eventFor(id, 'MEMBER_APPROVED', registrationData(email, ph(75)), 1));
    expect(r.body).toMatchObject({ result: 'applied', central_member_id: id });
    expect(await mapOf(SITES.legacy, id)).toMatchObject({ how: 'adopted' });
    expect(await central.query('SELECT 1 FROM auth_user WHERE auth_email = ?', [email])).toHaveLength(1);
    expect((await one(central, 'SELECT user_status FROM user_info WHERE user_id = ?', [id])).user_status).toBe('Approved');
    // another website cannot adopt it: its own registration with that e-mail is a conflict
    expect((await postEvent(SITES.b, keys[SITES.b], eventFor(id, 'MEMBER_REGISTERED', registrationData(email, ph(75)), 1))).body.result).toBe('conflict');
  });

  test('an approval of a member not yet on the central platform sends the registration first', async () => {
    const m = await localMember(4);
    // e.g. registered before the sync was switched on: only the change event exists
    await db.query("INSERT INTO email_id_update (user_id, old_email_id, new_email_id, change_states, created_At) VALUES (?, ?, ?, 0, NOW())", [m.id, m.email, `${tag.toLowerCase()}new4@example.test`]);
    const reqId = (await one(db, 'SELECT id FROM email_id_update WHERE user_id = ?', [m.id])).id;
    expect((await call('/admin/reviewChangeRequest', { kind: 'email', requestId: reqId })).success).toBe(true);
    await flush();
    const list = await events(m.id);
    expect(list.map((e) => [e.event_type, e.status])).toEqual([['EMAIL_UPDATED', 'sent'], ['MEMBER_REGISTERED', 'sent']]);
    const map = await mapOf(SITES.a, m.id);
    expect((await one(central, 'SELECT auth_email FROM auth_user WHERE auth_ID = ?', [map.central_member_id])).auth_email).toBe(`${tag.toLowerCase()}new4@example.test`);
  });
});

describe('approved changes, idempotency and order', () => {
  let m;
  let cid;
  beforeAll(async () => {
    m = await localMember(5, { status: 'Approved' });
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    cid = (await mapOf(SITES.a, m.id)).central_member_id;
  });

  test('gender, mobile and WhatsApp approvals reach the central profile', async () => {
    for (const [table, cols, vals] of [
      ['gender_update', 'old_gender, new_gender', ['Female', 'Male']],
      ['mobile_no_update', 'old_mobile_no, new_mobile_no, c_code', [m.phone, ph(71), '91']],
      ['whatsapp_no_update', 'old_whatsapp_no, new_whatsapp_no, c_code', [m.phone, ph(72), '91']],
    ]) {
      await db.query(`INSERT INTO ${table} (user_id, ${cols}, change_states, created_At) VALUES (?, ${vals.map(() => '?').join(', ')}, 0, NOW())`, [m.id, ...vals]);
    }
    for (const [kind, table] of [['gender', 'gender_update'], ['mobile', 'mobile_no_update'], ['whatsapp', 'whatsapp_no_update']]) {
      const id = (await one(db, `SELECT id FROM ${table} WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [m.id])).id;
      expect((await call('/admin/reviewChangeRequest', { kind, requestId: id })).success).toBe(true);
    }
    await flush();
    const c = await one(central, 'SELECT u.user_gender, u.user_phone_no, u.user_whatsapp_no, a.auth_phone_no FROM user_info u JOIN auth_user a ON a.auth_ID = u.user_id WHERE u.user_id = ?', [cid]);
    expect(c).toEqual({ user_gender: 'Male', user_phone_no: ph(71), user_whatsapp_no: ph(72), auth_phone_no: ph(71) });
    for (const t of ['gender_update', 'mobile_no_update', 'whatsapp_no_update']) await db.query(`DELETE FROM ${t} WHERE user_id = ?`, [m.id]);
  });

  test('profile edits by the member and by an admin are sent; verified fields are not', async () => {
    const memberToken = token({ user_id: m.id, role: 'user', loginFrom: 'FontendApplication' });
    const r = await request(app).post('/update10').set('Authorization', `Bearer ${memberToken}`)
      .send(cryptoJsAes.encrypt({ table: 'user_info', data: { user_fname: 'Edited' }, whereConditions: { user_id: m.id } }));
    expect((r.body.ct ? cryptoJsAes.decrypt(r.body) : r.body).success).toBe(true);
    await new Promise((res) => setTimeout(res, 100)); // recorded after the answer
    await flush();
    const list = await events(m.id);
    expect(list[list.length - 1]).toMatchObject({ event_type: 'PROFILE_UPDATED', status: 'sent' });
    expect((await one(central, 'SELECT user_fname FROM user_info WHERE user_id = ?', [cid])).user_fname).toBe('Edited');
  });

  test('the same event twice is applied once', async () => {
    const ev = eventFor(m.id, 'GENDER_UPDATED', { gender: 'Female' }, 999000);
    expect((await postEvent(SITES.a, keys[SITES.a], ev)).body.result).toBe('applied');
    await central.query("UPDATE user_info SET user_gender = 'Male' WHERE user_id = ?", [cid]);
    expect((await postEvent(SITES.a, keys[SITES.a], ev)).body.result).toBe('duplicate');
    expect((await one(central, 'SELECT user_gender FROM user_info WHERE user_id = ?', [cid])).user_gender).toBe('Male');
  });

  test('an older event does not overwrite newer data', async () => {
    expect((await postEvent(SITES.a, keys[SITES.a], eventFor(m.id, 'GENDER_UPDATED', { gender: 'Female' }, 999001))).body.result).toBe('applied');
    const old = await postEvent(SITES.a, keys[SITES.a], eventFor(m.id, 'GENDER_UPDATED', { gender: 'Male' }, 998000));
    expect(old.body.result).toBe('stale');
    expect((await one(central, 'SELECT user_gender FROM user_info WHERE user_id = ?', [cid])).user_gender).toBe('Female');
  });
});

describe('education & occupation', () => {
  test('Not Working with NA and ₹0 income reaches the central profile; master values are added once', async () => {
    const m = await localMember(11, { status: 'Approved' });
    await db.query(
      "INSERT INTO user_education_occupations (user_ID, user_highest_education, user_additional_education, user_occupation, user_employed_In, user_deg, user_anual_income) VALUES (?, 'Graduate', NULL, 'Not Working', 'NA', 'NA', 0)",
      [m.id]
    );
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    const cid = (await mapOf(SITES.a, m.id)).central_member_id;
    const edu = await one(central, 'SELECT user_occupation, user_employed_In, user_deg, user_anual_income, user_additional_education FROM user_education_occupations WHERE user_ID = ?', [cid]);
    expect(edu).toEqual({ user_occupation: 'Not Working', user_employed_In: 'NA', user_deg: 'NA', user_anual_income: 0, user_additional_education: null });
    // a later profile update: working, income 2 lakh; the masters are not duplicated
    await db.query("UPDATE user_education_occupations SET user_occupation = 'Private', user_employed_In = 'Private Company Employee', user_deg = 'Manager', user_anual_income = 2 WHERE user_ID = ?", [m.id]);
    await outbox.record(db, { type: 'PROFILE_UPDATED', userId: m.id });
    await db.query("UPDATE user_education_occupations SET user_occupation = 'Not Working', user_employed_In = 'NA', user_deg = 'NA', user_anual_income = NULL WHERE user_ID = ?", [m.id]);
    await outbox.record(db, { type: 'PROFILE_UPDATED', userId: m.id });
    await flush();
    expect(await one(central, 'SELECT user_occupation, user_anual_income FROM user_education_occupations WHERE user_ID = ?', [cid])).toEqual({ user_occupation: 'Not Working', user_anual_income: null });
    expect(await central.query("SELECT 1 FROM occupation WHERE occupation_name = 'Not Working'")).toHaveLength(1);
    expect(await central.query("SELECT 1 FROM employer_in WHERE Employer_in_name = 'NA'")).toHaveLength(1);
    expect(await central.query("SELECT 1 FROM designation WHERE designation = 'NA'")).toHaveLength(1);
  });
});

describe('files', () => {
  let m;
  let cid;
  beforeAll(async () => {
    m = await localMember(6, { status: 'Approved' });
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    cid = (await mapOf(SITES.a, m.id)).central_member_id;
  });

  test('an approved photo is copied once, with its checksum; the profile photo follows', async () => {
    const file = `${m.id}_p1.png`;
    expect(await storage.writeFile('', file, PNG)).toBe(true);
    const ins = await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, status) VALUES (?, ?, 'pending')", [m.id, file]);
    expect((await call('/admin/reviewPhoto', { photoId: ins.insertId, action: 'approve' })).success).toBe(true);
    expect((await call('/admin/reviewPhoto', { photoId: ins.insertId, action: 'setProfile' })).success).toBe(true);
    await flush();
    const photos = await central.query('SELECT user_profile_images AS f, status FROM user_profile_images WHERE user_ID = ?', [cid]);
    expect(photos).toHaveLength(1);
    expect(photos[0].status).toBe('approved');
    expect(fs.readFileSync(storage.safePath(photos[0].f)).equals(PNG)).toBe(true);
    expect((await one(central, 'SELECT user_profile_image FROM user_info WHERE user_id = ?', [cid])).user_profile_image).toBe(photos[0].f);
    const st = await call('/admin/centralSync/status', { items: [{ table: 'user_profile_images', id: ins.insertId }] });
    expect(st.items[`user_profile_images:${ins.insertId}`]).toMatchObject({ state: 'synchronized', type: 'PHOTO_APPROVED' });
  });

  test('a verified ID proof stays in the private folder centrally', async () => {
    const file = `${m.id}_id.png`;
    expect(await storage.writeFile('idproof', file, PNG)).toBe(true);
    const ins = await db.query("INSERT INTO use_id_upload (user_ID, ID_image, status) VALUES (?, ?, 0)", [m.id, file]);
    expect((await call('/admin/reviewDocument', { kind: 'idProof', docId: ins.insertId, action: 'approve' })).success).toBe(true);
    await flush();
    const doc = await one(central, 'SELECT ID_image, CAST(status AS UNSIGNED) AS status FROM use_id_upload WHERE user_ID = ?', [cid]);
    expect(Number(doc.status)).toBe(1);
    expect(fs.existsSync(storage.safePath('idproof', doc.ID_image))).toBe(true);
    // the private folder is not served without a signed-in owner or admin
    expect((await request(app).get(`/storage/idproof/${doc.ID_image}`)).status).toBe(401);
  });

  test('a file missing on the website is reported, not sent as an empty record', async () => {
    const ins = await db.query("INSERT INTO user_profile_images (user_ID, user_profile_images, status) VALUES (?, 'missing-file.png', 'pending')", [m.id]);
    expect((await call('/admin/reviewPhoto', { photoId: ins.insertId, action: 'approve' })).success).toBe(true);
    await flush();
    const e = (await events(m.id)).pop();
    expect(e).toMatchObject({ event_type: 'PHOTO_APPROVED', status: 'refused' });
    expect(e.last_error).toMatch(/missing/);
    // only the photo of the previous test is there
    expect(await central.query('SELECT 1 FROM user_profile_images WHERE user_ID = ?', [cid])).toHaveLength(1);
  });
});

describe('failure, retry and admin', () => {
  test('central platform down: the approval stays, the event is retried, then failed; admin retry sends it', async () => {
    const m = await localMember(7);
    const keep = config.centralSync.apiBaseUrl;
    const closed = await new Promise((resolve) => {
      const s = require('http').createServer().listen(0, '127.0.0.1', () => {
        const port = s.address().port;
        s.close(() => resolve(`http://127.0.0.1:${port}/`));
      });
    });
    config.centralSync.apiBaseUrl = closed;
    expect((await call('/userActivation', { id: m.id })).success).toBe(true);
    await worker.processQueue();
    let [e] = await events(m.id);
    expect(e).toMatchObject({ status: 'pending', attempts: 1 });
    expect(e.last_error).toMatch(/not reachable/);
    expect((await one(db, 'SELECT user_status FROM user_info WHERE user_id = ?', [m.id])).user_status).toBe('Approved');
    for (let i = 0; i < 3; i += 1) {
      await db.query('UPDATE central_sync_outbox SET next_attempt_at = CURRENT_TIMESTAMP WHERE id = ?', [e.id]);
      await worker.processQueue();
    }
    [e] = await events(m.id);
    expect(e.status).toBe('failed');
    const list = await call('/admin/centralSync/events', { status: 'failed', memberId: m.id });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ state: 'failed', type: 'MEMBER_APPROVED' });
    config.centralSync.apiBaseUrl = keep;
    const retry = await call('/admin/centralSync/retry', { id: e.id });
    expect(retry.success).toBe(true);
    expect(retry.items[0].state).toBe('synchronized');
    expect(await mapOf(SITES.a, m.id)).toBeTruthy();
  });

  test('retry is admin-only', async () => {
    const memberToken = token({ user_id: `${tag}7`, role: 'user', loginFrom: 'FontendApplication' });
    const r = await request(app).post('/admin/centralSync/retry').set('Authorization', `Bearer ${memberToken}`).send({ id: 1 });
    expect(r.status === 403 || r.body.success === false || r.body.status === false).toBe(true);
  });
});

describe('website authorisation', () => {
  const ev = () => eventFor(`${tag}AUTH`, 'MEMBER_REGISTERED', registrationData(`${tag.toLowerCase()}auth@example.test`, ph(99)), 1);

  test('unknown website, wrong key, or another website\'s key: 401', async () => {
    expect((await postEvent(`${tag.toLowerCase()}-nope`, keys[SITES.a], ev())).status).toBe(401);
    expect((await postEvent(SITES.a, 'wrong-key', ev())).status).toBe(401);
    expect((await postEvent(SITES.b, keys[SITES.a], ev())).status).toBe(401);
    expect((await request(app).post('/central/sync/events').send({ event: ev() })).status).toBe(401);
  });

  test('the Origin header or a site id in the body changes nothing', async () => {
    const e = { ...ev(), site_id: SITES.b };
    const r = await request(app).post('/central/sync/events').set('Origin', 'https://site-b.example').set('X-Sync-Site', SITES.a).set('Authorization', `Bearer ${keys[SITES.a]}`).send({ event: e, site_id: SITES.b });
    expect(r.body.result).toBe('applied');
    expect(await mapOf(SITES.a, `${tag}AUTH`)).toBeTruthy();
    expect(await mapOf(SITES.b, `${tag}AUTH`)).toBeUndefined();
  });

  test('a website switched off or disabled is refused; an event type not allowed is refused', async () => {
    expect((await postEvent(SITES.off, keys[SITES.off], ev())).body.result).toBe('refused');
    await central.query("UPDATE sync_site SET allowed_events = 'MEMBER_APPROVED' WHERE site_id = ?", [SITES.b]);
    expect((await postEvent(SITES.b, keys[SITES.b], eventFor(`${tag}X`, 'MEMBER_REGISTERED', registrationData('x@example.test', '1234567'), 1))).body.result).toBe('refused');
    await central.query('UPDATE sync_site SET allowed_events = NULL WHERE site_id = ?', [SITES.b]);
    await central.query("UPDATE sync_site SET status = 'disabled' WHERE site_id = ?", [SITES.off]);
    expect((await postEvent(SITES.off, keys[SITES.off], ev())).status).toBe(403);
  });

  test('a changed domain needs no change: the site id and key still work', async () => {
    await central.query("UPDATE sync_site SET domain = 'new-domain.example' WHERE site_id = ?", [SITES.a]);
    const m = await localMember(8);
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    expect((await events(m.id))[0].status).toBe('sent');
  });

  test('a new website: registered with config only, its key works at once; a rotated key replaces the old one', async () => {
    const site = `${tag.toLowerCase()}-new`;
    SITES.fresh = site;
    keys[site] = await receiver.registerSite(central, { siteId: site, name: 'New test website' });
    const e = eventFor(`${tag}NEW`, 'MEMBER_REGISTERED', registrationData(`${tag.toLowerCase()}new@example.test`, ph(86)), 1);
    expect((await postEvent(site, keys[site], e)).body.result).toBe('applied');
    const old = keys[site];
    keys[site] = await receiver.rotateKey(central, site);
    expect((await postEvent(site, old, eventFor(`${tag}NEW`, 'GENDER_UPDATED', { gender: 'Male' }, 2))).status).toBe(401);
    expect((await postEvent(site, keys[site], eventFor(`${tag}NEW`, 'GENDER_UPDATED', { gender: 'Male' }, 2))).body.result).toBe('applied');
  });
});

describe('delete request accepted', () => {
  test('the central profile is deactivated, not removed', async () => {
    const m = await localMember(9, { status: 'Approved' });
    await outbox.record(db, { type: 'MEMBER_REGISTERED', userId: m.id });
    await flush();
    const cid = (await mapOf(SITES.a, m.id)).central_member_id;
    const ins = await db.query("INSERT INTO user_delete_request (user_id, user_cause, states) VALUES (?, 'Found a match', 0)", [m.id]);
    const r = await call('/admin/deleteRequests/approve', { requestId: ins.insertId });
    expect(r.success).toBe(true);
    await flush();
    const e = (await events(m.id)).pop();
    expect(e).toMatchObject({ event_type: 'DELETE_REQUEST_ACCEPTED', status: 'sent' });
    expect(await one(central, 'SELECT user_status FROM user_info WHERE user_id = ?', [cid])).toEqual({ user_status: 'Deleted' });
    expect((await one(central, 'SELECT account_status FROM auth_user WHERE auth_ID = ?', [cid])).account_status).toBe('deleted');
  });
});

'use strict';

/**
 * Admin member page, Edit Profile tab: what it reads (/getprofile) and how it writes
 * (/update, /save with isJsonData). Runs against the TEST database. Creates one member with a
 * row in every profile table (and one member with none), removes them in afterAll.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const adminToken = token({ user_id: 'edit-test-admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const tag = `ED${Date.now().toString(36).toUpperCase()}`;
const FULL = `${tag}F`;
const EMPTY = `${tag}E`;
const PHONE_BASE = `8${String(Date.now()).slice(-8)}`;
const phoneOf = (id) => `${PHONE_BASE}${id === FULL ? 1 : 2}`;

const call = async (url, body, sealed = false) => {
  const res = await request(app)
    .post(url)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(sealed ? cryptoJsAes.encrypt(body) : body);
  return res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body;
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const TABLES = [
  ['user_religion', 'user_ID'], ['user_education_occupations', 'user_ID'], ['user_about', 'user_ID'],
  ['user_diet_hobbies', 'user_ID'], ['user_family', 'user_ID'], ['user_locations', 'user_ID'],
  ['user_physical_details', 'user_ID'], ['user_horoscope', 'user_id'], ['user_partnerpreference', 'user_ID'],
];
const PREF = { user_ID: '', from_user_age: 24, to_user_age: 30, user_religion: ['Hindu'], user_cast: ['Teli'], user_state: [], user_mangalik: '' };

beforeAll(async () => {
  for (const id of [FULL, EMPTY]) {
    await db.query(
      "INSERT INTO user_info (user_id, user_fname, user_lname, user_full_name, user_gender, user_email, user_dob, user_marital_status, user_profileType, whats_app_c_code) VALUES (?, 'Edit', 'Test', 'Edit Test', 'Female', ?, '1999-01-31', 'Single', 'myself', '91')",
      [id, `${id.toLowerCase()}@example.test`]
    );
    await db.query("INSERT INTO auth_user (auth_ID, auth_email, auth_phone_no, account_status) VALUES (?, ?, ?, 'active')", [id, `${id.toLowerCase()}@example.test`, phoneOf(id)]);
  }
  await db.query("INSERT INTO user_religion (user_ID, user_religion, user_caste, user_subcaste, completed) VALUES (?, 'Hindu', 'Teli', 'Sub', 1)", [FULL]);
  await db.query("INSERT INTO user_education_occupations (user_ID, user_highest_education, user_anual_income, user_employed_In, user_occupation, completed) VALUES (?, 'BCA', 0, 'Private', 'Engineer', 1)", [FULL]);
  await db.query("INSERT INTO user_about (user_ID, user_about, completed) VALUES (?, 'About me', 1)", [FULL]);
  await db.query("INSERT INTO user_diet_hobbies (user_ID, user_diet, user_smoking, user_drinking, completed) VALUES (?, 'Eggiterian', 'Sometime', 'No', 1)", [FULL]);
  await db.query("INSERT INTO user_family (user_ID, user_family_type, user_father_name, user_no_of_married_brother, user_no_of_unmarried_sister, completed) VALUES (?, 'Joint Family', 'Father', 0, 2, 1)", [FULL]);
  await db.query("INSERT INTO user_locations (user_ID, user_country, user_state, user_city, user_Permanent_country, user_Permanent_state, user_Permanent_city, user_current_and_permanent_address_same, completed) VALUES (?, 'India', 'Odisha', 'Cuttack', 'India', 'Odisha', 'Puri', 'No', 1)", [FULL]);
  await db.query("INSERT INTO user_physical_details (user_ID, user_height, user_weight, user_body_type, completed) VALUES (?, 165, 58, 'Slim', 1)", [FULL]);
  await db.query("INSERT INTO user_horoscope (user_id, user_horoscope, user_mangalik, user_dateoftime, user_gotra, completed) VALUES (?, 'Don''t know', 'No', '10:15', 'Nagasya', 1)", [FULL]);
  await db.query('INSERT INTO user_partnerpreference (user_ID, json_data) VALUES (?, ?)', [FULL, JSON.stringify({ ...PREF, legacy_key: 'kept' })]);
});

afterAll(async () => {
  for (const id of [FULL, EMPTY]) {
    for (const [t, c] of TABLES) await db.query(`DELETE FROM ${t} WHERE ${c} = ?`, [id]);
    await db.query('DELETE FROM user_info WHERE user_id = ?', [id]);
    await db.query('DELETE FROM auth_user WHERE auth_ID = ?', [id]);
  }
  await db.close();
});

describe('/getprofile (what the Edit tab binds)', () => {
  test('returns every section with the column types the form expects', async () => {
    const r = await call('/getprofile', { userid: FULL });
    expect(r.success).toBe(true);
    expect(r.user_info).toMatchObject({ user_id: FULL, user_fname: 'Edit', user_dob: '1999-01-31', user_phone_no: phoneOf(FULL), whats_app_c_code: '91' });
    expect(r.user_info.user_otp).toBeUndefined();
    expect(r.user_religion).toMatchObject({ user_religion: 'Hindu', user_caste: 'Teli', user_subcaste: 'Sub' });
    // INT / DOUBLE columns come as numbers, a valid 0 stays 0
    expect(r.user_education_occupations.user_anual_income).toBe(0);
    expect(r.user_family.user_no_of_married_brother).toBe(0);
    expect(r.user_family.user_no_of_unmarried_sister).toBe(2);
    expect(r.user_physical_details).toMatchObject({ user_height: 165, user_weight: 58 });
    expect(r.user_diet_hobbies.user_smoking).toBe('Sometime');
    expect(r.user_locations).toMatchObject({ user_state: 'Odisha', user_Permanent_city: 'Puri' });
    expect(r.user_horoscope_deatils).toMatchObject({ user_horoscope: "Don't know", user_dateoftime: '10:15', user_gotra: 'Nagasya' });
    expect(JSON.parse(r.user_partnerpreference.json_data)).toMatchObject({ from_user_age: 24, user_cast: ['Teli'] });
  });

  test('a member with no section rows gets empty sections, not an error', async () => {
    const r = await call('/getprofile', { userid: EMPTY });
    expect(r.success).toBe(true);
    for (const k of ['user_education_occupations', 'user_family', 'user_locations', 'user_physical_details', 'user_about', 'user_diet_hobbies']) {
      expect(r[k]).toEqual([]);
    }
    expect(r.user_religion).toEqual({});
    expect(r.user_horoscope_deatils).toEqual({});
  });

  test('needs a signed-in user', async () => {
    const res = await request(app).post('/getprofile').send({ userid: FULL });
    expect(res.status).toBe(401);
  });
});

describe('saving one section', () => {
  test('an update with only the changed field leaves every other column as it was', async () => {
    const before = await one('SELECT * FROM user_family WHERE user_ID = ?', [FULL]);
    const r = await call('/update', { table: 'user_family', data: { user_father_name: 'Father Two', user_ID: FULL }, whereConditions: { user_ID: FULL } }, true);
    expect(r.success).toBe(true);
    const after = await one('SELECT * FROM user_family WHERE user_ID = ?', [FULL]);
    expect(after).toEqual({ ...before, user_father_name: 'Father Two' });
  });

  test('a number field emptied on purpose is stored as NULL', async () => {
    const r = await call('/update', { table: 'user_family', data: { user_no_of_unmarried_sister: null }, whereConditions: { user_ID: FULL } }, true);
    expect(r.success).toBe(true);
    expect((await one('SELECT user_no_of_unmarried_sister v FROM user_family WHERE user_ID = ?', [FULL])).v).toBeNull();
  });

  test("'' for a number column is refused by the strict database (why the page sends NULL)", async () => {
    const r = await call('/update', { table: 'user_physical_details', data: { user_height: '' }, whereConditions: { user_ID: FULL } }, true);
    expect(r.success).not.toBe(true);
    expect((await one('SELECT user_height v FROM user_physical_details WHERE user_ID = ?', [FULL])).v).toBe(165);
  });

  test('a section the member never filled is inserted', async () => {
    const r = await call('/save', { table: 'user_about', data: { user_ID: EMPTY, user_about: 'New', completed: 1 } }, true);
    expect(r.success).toBe(true);
    expect((await one('SELECT user_about v FROM user_about WHERE user_ID = ?', [EMPTY])).v).toBe('New');
  });

  test('partner preference is merged into json_data: keys the form does not send are kept', async () => {
    const r = await call('/save', {
      table: 'user_partnerpreference',
      data: { ...PREF, to_user_age: 32, user_state: ['Odisha'] },
      whereConditions: { user_ID: FULL },
      isJsonData: true,
      jsonDataID: { user_ID: FULL },
    }, true);
    expect(r.success).toBe(true);
    const saved = JSON.parse((await one('SELECT json_data FROM user_partnerpreference WHERE user_ID = ?', [FULL])).json_data);
    expect(saved).toMatchObject({ to_user_age: 32, from_user_age: 24, user_state: ['Odisha'], legacy_key: 'kept' });
    expect((await db.query('SELECT id FROM user_partnerpreference WHERE user_ID = ?', [FULL])).length).toBe(1);
  });
});

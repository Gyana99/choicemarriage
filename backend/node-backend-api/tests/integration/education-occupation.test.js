'use strict';

/**
 * Education & Occupation (TEST database, needs 20261224_not_working_occupation.sql):
 * annual income master in numeric order, "Not Working" / "NA" master rows, and the section rules
 * on the generic save / update (educationRules.js via memberWriteGuard). Rows it adds are removed.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { checkEducation } = require('../../src/services/educationRules');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const tag = `EO${Date.now().toString(36).toUpperCase()}`;
const A = `${tag}A`;
const B = `${tag}B`;
const tokenA = token({ user_id: A, role: 'user', loginFrom: 'FontendApplication' });
const adminToken = token({ user_id: 'education-test-admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });

const sealed = async (url, body, t) => {
  const res = await request(app).post(url).set('Authorization', `Bearer ${t}`).send(cryptoJsAes.encrypt(body));
  return res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body;
};
const row = async (id) => (await db.query('SELECT * FROM user_education_occupations WHERE user_ID = ?', [id]))[0];
const working = (extra = {}) => ({
  user_highest_education: 'Graduate', user_additional_education: '', user_occupation: 'Private', user_employed_In: 'Private Company Employee',
  user_deg: 'Manager', user_occupation_details: 'Accounts', user_occupation_location: 'Cuttack', user_anual_income: '5', ...extra,
});

beforeAll(async () => {
  for (const id of [A, B]) {
    await db.query("INSERT INTO user_info (user_id, user_fname, user_status, user_creation_date_time) VALUES (?, 'Edu', 'Approved', NOW())", [id]);
    await db.query("INSERT INTO auth_user (auth_ID, auth_email, account_status) VALUES (?, ?, 'active')", [id, `${id.toLowerCase()}@example.test`]);
  }
  await db.query("INSERT INTO user_education_occupations (user_ID, user_occupation, user_anual_income) VALUES (?, 'Business', 3)", [B]);
});

afterAll(async () => {
  for (const [t, c] of [['user_education_occupations', 'user_ID'], ['user_info', 'user_id'], ['auth_user', 'auth_ID']]) {
    await db.query(`DELETE FROM ${t} WHERE ${c} IN (?, ?)`, [A, B]);
  }
  await db.close();
});

describe('master data', () => {
  test('annual income comes low to high by amount: 0, thousands, lakhs (not by label or id)', async () => {
    const r = await sealed('/fetch', { table: 'annual_income', projection: ['*'], whereConditions: { status: 1 }, offset: 0, limit: 1000, order_by: '' }, tokenA);
    expect(r.success).toBe(true);
    const amounts = r.data.map((x) => Number(x.annualincome));
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
    expect(amounts[0]).toBe(0);
    const firstLakh = r.data.findIndex((x) => /lakh/i.test(x.annualincome_text || ''));
    const lastThousand = r.data.map((x) => /thousand/i.test(x.annualincome_text || '')).lastIndexOf(true);
    expect(lastThousand).toBeLessThan(firstLakh);
  });

  test('"Not Working", employer "NA" and designation "NA" exist once and are active', async () => {
    const [[o], [e], [d]] = await Promise.all([
      db.query("SELECT COUNT(*) n, MAX(CAST(status AS UNSIGNED)) s FROM occupation WHERE LOWER(TRIM(occupation_name)) = 'not working'"),
      db.query("SELECT COUNT(*) n, MAX(CAST(status AS UNSIGNED)) s FROM employer_in WHERE UPPER(TRIM(Employer_in_name)) = 'NA'"),
      db.query("SELECT COUNT(*) n, MAX(CAST(status AS UNSIGNED)) s FROM designation WHERE UPPER(TRIM(designation)) = 'NA'"),
    ]);
    for (const x of [o, e, d]) expect([Number(x.n), Number(x.s)]).toEqual([1, 1]);
  });

  test('"Preparing for job", "Study continue" and "Not Working" each exist once and are active', async () => {
    for (const name of ['preparing for job', 'study continue', 'not working']) {
      const [x] = await db.query('SELECT COUNT(*) n, MAX(CAST(status AS UNSIGNED)) s FROM occupation WHERE LOWER(TRIM(occupation_name)) = ?', [name]);
      expect([name, Number(x.n), Number(x.s)]).toEqual([name, 1, 1]);
    }
  });
});

describe('rules (unit)', () => {
  test('Not Working: NA defaults, blank income -> NULL, other fields optional', () => {
    const d = { user_highest_education: 'Graduate', user_occupation: 'Not Working', user_employed_In: '', user_deg: '', user_occupation_details: '', user_occupation_location: '', user_anual_income: '', user_additional_education: '' };
    expect(checkEducation(d)).toEqual({ ok: true });
    expect(d).toMatchObject({ user_employed_In: 'NA', user_deg: 'NA', user_anual_income: null });
  });
  test('other occupations: each of the five fields is required; 0 income is valid', () => {
    for (const f of ['user_employed_In', 'user_deg', 'user_occupation_details', 'user_occupation_location', 'user_anual_income']) {
      expect(checkEducation(working({ [f]: '' })).ok).toBe(false);
    }
    const zero = working({ user_anual_income: 0 });
    expect(checkEducation(zero)).toEqual({ ok: true });
    expect(zero.user_anual_income).toBe(0);
    expect(checkEducation(working({ user_anual_income: '0' })).ok).toBe(true);
    expect(checkEducation(working({ user_anual_income: 'abc' })).ok).toBe(false);
  });
  test('additional degree is optional for every occupation; highest education and occupation are not', () => {
    expect(checkEducation(working({ user_additional_education: null })).ok).toBe(true);
    expect(checkEducation({ user_occupation: 'Not Working', user_additional_education: '' }).ok).toBe(true);
    expect(checkEducation(working({ user_highest_education: '' })).ok).toBe(false);
    expect(checkEducation(working({ user_occupation: '' })).ok).toBe(false);
  });
  test('each no-job occupation: the five fields are cleared (NA / NULL) whatever is sent, never 0 income', () => {
    for (const occ of ['Preparing for job', 'Study continue', 'Not Working', '  study   CONTINUE ']) {
      const d = working({ user_occupation: occ, user_anual_income: '0' });
      expect(checkEducation(d)).toEqual({ ok: true });
      expect(d).toMatchObject({ user_employed_In: 'NA', user_deg: 'NA', user_occupation_details: null, user_occupation_location: null, user_anual_income: null });
      const only = { user_occupation: occ };
      expect(checkEducation(only)).toEqual({ ok: true });
      expect(only).toMatchObject({ user_employed_In: 'NA', user_deg: 'NA', user_occupation_details: null, user_occupation_location: null, user_anual_income: null });
    }
    // other occupations that only look similar keep the full rules
    expect(checkEducation(working({ user_occupation: 'Student Counsellor', user_deg: '' })).ok).toBe(false);
  });
  test('a partial update (no occupation in it) is not checked', () => {
    expect(checkEducation({ completed: 1 })).toEqual({ ok: true });
  });
});

describe('member saves (generic /save10, /update10)', () => {
  test('Not Working is saved with NA and no income, without employment details', async () => {
    const data = { user_ID: A, user_highest_education: 'Graduate', user_additional_education: '', user_occupation: 'Not Working', user_employed_In: '', user_deg: '', user_occupation_details: '', user_occupation_location: '', user_anual_income: '', completed: 1 };
    expect((await sealed('/save10', { table: 'user_education_occupations', data }, tokenA)).success).toBe(true);
    expect(await row(A)).toMatchObject({ user_occupation: 'Not Working', user_employed_In: 'NA', user_deg: 'NA', user_anual_income: null, user_additional_education: '' });
  });

  test('another occupation with a blank income is refused, with 0 it is saved as 0', async () => {
    const where = { user_ID: A };
    const blank = await sealed('/update10', { table: 'user_education_occupations', data: working({ user_anual_income: '' }), whereConditions: where }, tokenA);
    expect(blank).toMatchObject({ success: false, message: 'Annual income is required.' });
    expect((await row(A)).user_occupation).toBe('Not Working');
    const zero = await sealed('/update10', { table: 'user_education_occupations', data: working({ user_anual_income: '0' }), whereConditions: where }, tokenA);
    expect(zero.success).toBe(true);
    expect(await row(A)).toMatchObject({ user_occupation: 'Private', user_anual_income: 0, user_additional_education: '' });
  });

  test('switching from a job to "Preparing for job" / "Study continue" clears the old job details', async () => {
    const where = { user_ID: A };
    for (const occ of ['Preparing for job', 'Study continue']) {
      expect((await sealed('/update10', { table: 'user_education_occupations', data: working({ user_anual_income: '7' }), whereConditions: where }, tokenA)).success).toBe(true);
      // the form sends the hidden fields empty; only the occupation would do the same
      const r = await sealed('/update10', { table: 'user_education_occupations', data: { user_highest_education: 'Graduate', user_occupation: occ }, whereConditions: where }, tokenA);
      expect(r.success).toBe(true);
      expect(await row(A)).toMatchObject({ user_occupation: occ, user_employed_In: 'NA', user_deg: 'NA', user_occupation_details: null, user_occupation_location: null, user_anual_income: null });
    }
    // and back to a job: the five fields are required again
    const back = await sealed('/update10', { table: 'user_education_occupations', data: working({ user_occupation_details: '' }), whereConditions: where }, tokenA);
    expect(back).toMatchObject({ success: false, message: 'Details of occupation is required.' });
  });

  test('a member cannot write another member\'s section', async () => {
    const r = await sealed('/update10', { table: 'user_education_occupations', data: working(), whereConditions: { user_ID: B } }, tokenA);
    expect(r.success).toBe(false);
    expect((await row(B)).user_occupation).toBe('Business');
    const ins = await sealed('/save10', { table: 'user_education_occupations', data: { ...working(), user_ID: `${tag}X` } }, tokenA);
    expect(ins.success).toBe(false);
  });

  test('admin: not restricted, but a blank income is stored as NULL instead of failing', async () => {
    const r = await sealed('/update10', { table: 'user_education_occupations', data: { user_occupation: 'Business', user_anual_income: '' }, whereConditions: { user_ID: B } }, adminToken);
    expect(r.success).toBe(true);
    expect(await row(B)).toMatchObject({ user_occupation: 'Business', user_anual_income: null });
  });
});

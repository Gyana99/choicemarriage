'use strict';

/**
 * Port of addItemControler: status-code driven lookup/CMS endpoints
 * (/country, /state, /zodiacs, /nakshatra, /annual_income, /city, /privacypolicy, /contactus,
 *  /termandcondition, /aboutus, /socialMediaLink, /getsocialMediaLink).
 *
 * An unknown "status" left $user_arr undefined in PHP (HTTP 500); kept.
 * The insert / update actions were open to any caller (/aboutus even without a token); they now
 * require an admin token, which the admin app always sends. Reading is unchanged.
 */
const db = require('../config/database');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send } = require('../utils/response');
const { rawObj, need } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

const ok = (message) => ({ status: true, success: true, message });
const fail = (message) => ({ status: false, success: false, message });

function input(req) {
  const data = rawObj(req);
  const get = (k) => {
    if (!data || typeof data !== 'object') return '';
    const v = data[k];
    return v === undefined || v === null ? '' : v;
  };
  return { data, get, status: get('status') };
}

const is = (status, code) => php.looseEquals(status, code);
const like = (v) => `%${v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)}%`;

/** Answers 401 and returns true when a non-admin asks for an insert / update action. */
function refuseWrite(req, res) {
  if (isAdmin(req)) return false;
  send(res, { error: 'Token not provided' }, 401);
  return true;
}

function undefinedResult() {
  return new HttpError(500, 'Undefined variable $user_arr', { expose: false });
}

async function listOrEmpty(sql, params = []) {
  const rows = await db.query(sql, params);
  return rows.length > 0 ? ok(rows) : fail([]);
}

async function insertResult(sql, params, okMsg, failMsg) {
  const r = await db.query(sql, params);
  return r.affectedRows > 0 ? ok(okMsg) : fail(failMsg);
}

async function updateResult(sql, params, okMsg, failMsg) {
  const r = await db.query(sql, params);
  return r.changedRows > 0 ? ok(okMsg) : fail(failMsg);
}

async function socialMediaLink(req, res) {
  const { data, get } = input(req);
  let result;
  try {
    const fb = need(data || {}, 'fb');
    result = await updateResult(
      'UPDATE social_media_links SET facebook_link = ?, whatsapp_no = ?, twitter_link = ?, linkedin_link = ?, youtub_link = ?, application_link = ? WHERE id = 1',
      [php.looseEquals(fb, '') ? '' : fb, get('wh'), get('tw'), get('li'), get('yo'), get('ai')],
      'Updated Successfully !',
      'Data NOT Inserted !'
    );
  } catch (e) {
    if (e instanceof HttpError) throw e;
    result = fail('Exception Error');
  }
  return send(res, result);
}

async function getsocialMediaLink(req, res) {
  try {
    const rows = await db.query('SELECT * FROM social_media_links');
    if (rows.length === 1) return send(res, { status: true, success: true, message: 'data  found!', result: rows });
    return send(res, { status: false, success: false, message: 'data not found!', result: [] });
  } catch (e) {
    return send(res, { status: false, success: false, message: 'Exception', result: [] });
  }
}

async function country(req, res) {
  const { get, status } = input(req);
  if (is(status, 21) && refuseWrite(req, res)) return undefined;
  let result;
  if (is(status, 21)) result = await insertResult('INSERT INTO countries (country_name) VALUES (?)', [get('country')], 'Data Inserted Successfully !', 'Data not Inserted !');
  if (is(status, 211)) result = await listOrEmpty('SELECT * FROM countries ORDER BY name');
  if (is(status, 22)) result = await listOrEmpty('SELECT * FROM countries WHERE name LIKE ?', [like(get('country'))]);
  if (!result) throw undefinedResult();
  return send(res, result);
}

async function state(req, res) {
  const { get, status } = input(req);
  if (is(status, 21) && refuseWrite(req, res)) return undefined;
  let result;
  if (is(status, 21)) {
    result = await insertResult('INSERT INTO states (country_id, state_name) VALUES (?, ?)', [get('countryid'), get('state')], 'Data Inserted Successfully !', 'Data not Inserted !');
  }
  if (is(status, 211)) result = await listOrEmpty('SELECT * FROM states ORDER BY country_id');
  if (is(status, 22)) result = await listOrEmpty('SELECT * FROM states WHERE country_id = ?', [get('country')]);
  if (is(status, 23)) {
    const c = get('country');
    result = php.looseEquals(c, '')
      ? await listOrEmpty('SELECT * FROM states WHERE name LIKE ?', [like(get('state'))])
      : await listOrEmpty('SELECT * FROM states WHERE country_id = ? AND name LIKE ?', [c, like(get('state'))]);
  }
  if (!result) throw undefinedResult();
  return send(res, result);
}

async function zodiacs(req, res) {
  const { get, status } = input(req);
  let result;
  if (is(status, 23)) result = await listOrEmpty('SELECT * FROM zodiacs');
  if (is(status, 24)) result = await listOrEmpty('SELECT * FROM zodiacs WHERE name LIKE ?', [like(get('rasi'))]);
  if (!result) throw undefinedResult();
  return send(res, result);
}

async function nakshatra(req, res) {
  const { get, status } = input(req);
  let result;
  if (is(status, 23)) result = await listOrEmpty('SELECT * FROM nakshatra');
  if (is(status, 24)) result = await listOrEmpty('SELECT * FROM nakshatra WHERE nakshatra_name LIKE ?', [like(get('nakhetra'))]);
  if (!result) throw undefinedResult();
  return send(res, result);
}

async function annualIncome(req, res) {
  const { get, status } = input(req);
  if ((is(status, 25) || is(status, 26)) && refuseWrite(req, res)) return undefined;
  let result;
  if (is(status, 23)) result = await listOrEmpty('SELECT * FROM annual_income ORDER BY annualincome IS NULL, annualincome ASC, id ASC'); // low to high
  if (is(status, 24)) result = await listOrEmpty('SELECT * FROM annual_income WHERE annualincome LIKE ?', [like(get('annualincome'))]);
  if (is(status, 25)) result = await insertResult('INSERT INTO annual_income (annualincome) VALUES (?)', [get('annualincome')], 'Data Inserted Successfully!', 'Data Not Inserted!');
  if (is(status, 26)) {
    result = await updateResult('UPDATE annual_income SET annualincome = ? WHERE id = ?', [get('annualincome'), get('id')], 'Data Updated Successfully!', 'Data Not Updated!');
  }
  if (is(status, 27)) result = await listOrEmpty('SELECT * FROM annual_income WHERE id = ?', [get('id')]);
  if (!result) throw undefinedResult();
  return send(res, result);
}

async function city(req, res) {
  const { status } = input(req);
  if (!is(status, 25)) throw undefinedResult();
  return send(res, await listOrEmpty('SELECT * FROM cities'));
}

/** privacy_policy / contactus / termand_condition / about_us share one shape. */
function contentEndpoint(table, column, inputKey) {
  return async (req, res) => {
    const { get, status } = input(req);
    let result;
    if (is(status, 25)) {
      result = await listOrEmpty(`SELECT * FROM ${table}`);
    } else if (is(status, 26) || is(status, 27)) {
      if (refuseWrite(req, res)) return undefined;
      if (is(status, 26)) {
        result = await insertResult(`INSERT INTO ${table} (${column}) VALUES (?)`, [get(inputKey)], 'Data Insert Successfully!', 'Data Not Insert');
      } else {
        result = await updateResult(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [get(inputKey), get('id')], 'Data Updated Successfully!', 'Data Not Updated !');
      }
    }
    if (!result) throw undefinedResult();
    return send(res, result);
  };
}

module.exports = {
  socialMediaLink,
  getsocialMediaLink,
  country,
  state,
  zodiacs,
  nakshatra,
  annualIncome,
  city,
  privacypolicy: contentEndpoint('privacy_policy', 'privacy_policy_content', 'privacypolicy'),
  contactus: contentEndpoint('contactus', 'contact_us_content', 'contactus'),
  termandcondition: contentEndpoint('termand_condition', 'termand_condition_content', 'termandcondition'),
  aboutus: contentEndpoint('about_us', 'about_us_content', 'aboutus'),
};

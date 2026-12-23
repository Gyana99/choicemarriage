'use strict';

/**
 * Side-by-side parity check: sends identical requests to the Lumen API and to this Node API
 * (both pointed at the same *test* database copy) and compares status codes and JSON bodies.
 *
 *   LUMEN_URL=http://127.0.0.1:8099 NODE_URL=http://127.0.0.1:3099 node scripts/parity-compare.js [--write]
 *
 * Only read-only requests are sent (no inserts / updates / uploads / e-mails).
 * Encrypted responses ({ct, iv, s}) are decrypted before comparison.
 * Results: docs/parity-results.json when --write is given.
 */
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

process.env.CRYPTO_PASSPHRASE = process.env.CRYPTO_PASSPHRASE || '1E99412323A4ED2WAYWALASECRET_KEY';
const aes = require('../src/utils/cryptoJsAes');

const LUMEN = process.env.LUMEN_URL || 'http://127.0.0.1:8099';
const NODE = process.env.NODE_URL || 'http://127.0.0.1:3099';
const SECRET = process.env.JWT_SECRET || 'test';
const exp = Math.floor(Date.now() / 1000) + 3600;
const USER_TOKEN = jwt.sign({ user_id: 'CML0A0S4222', role: 'user', exp, loginFrom: 'FontendApplication' }, SECRET, { noTimestamp: true });
const ADMIN_TOKEN = jwt.sign({ user_id: 'admin', role: 'SUPER_ADMIN', exp, loginFrom: 'ADMIN' }, SECRET, { noTimestamp: true });

const USERS = (process.env.PARITY_USERS || 'CML0A0S4222,PataraBibaha4572,PataraBibaha4543,PataraBibaha557,PataraBibaha36,PataraBibaha282,CMW1H9S2683,NOPE_USER')
  .split(',');

/** Columns a non-admin no longer receives from Node (documented security change). */
const STRIPPED = ['auth_password', 'password_created_by_admin', 'Password', 'user_otp'];

const enc = (obj) => JSON.stringify(aes.encrypt(obj));

/** mode: exact | set (order-insensitive rows) | shape (status/message/count only) */
function cases() {
  const list = [
    { name: 'GET /', method: 'GET', path: '/' },
    { name: 'GET /setting', method: 'GET', path: '/setting' },
    { name: 'fetch: no token', path: '/fetch', body: '{}' },
    { name: 'fetch: bad token', path: '/fetch', body: '{}', token: 'abc.def.ghi' },
    { name: 'fetch religion', path: '/fetch', token: USER_TOKEN, raw: enc({ table: 'religion', projection: ['*'] }) },
    { name: 'fetch empty projection (legacy SQL error)', path: '/fetch', token: USER_TOKEN, raw: enc({ table: 'religion', projection: [] }) },
    { name: 'fetch user_info where', path: '/fetch', token: ADMIN_TOKEN, raw: enc({ table: 'user_info', whereConditions: { user_gender: 'Female' }, limit: 5, order_by: 'Id', projection: ['*'] }) },
    { name: 'fetch nested where + whereNot', path: '/fetch', token: ADMIN_TOKEN, raw: enc({ table: 'user_info', whereConditions: [['user_age', '>', 30]], whereNotConditions: { user_gender: 'Male' }, offset: 2, limit: 3, projection: ['user_id', 'user_age'] }) },
    { name: 'fetch empty table', path: '/fetch', token: USER_TOKEN, raw: enc({ projection: [] }) },
    { name: 'fetch unknown table', path: '/fetch', token: USER_TOKEN, raw: enc({ table: 'no_such_table' }), mode: 'shape' },
    { name: 'fetch membership_plan', path: '/fetch', token: USER_TOKEN, raw: enc({ table: 'membership_plan', projection: ['*'] }) },
    { name: 'getDataFormQuery select', path: '/getDataFormQuery', token: ADMIN_TOKEN, raw: enc({ query: 'SELECT user_id, user_age FROM user_info WHERE user_age > 40 ORDER BY Id LIMIT 5' }) },
    { name: 'getDataFormQuery blocked', path: '/getDataFormQuery', token: ADMIN_TOKEN, raw: enc({ query: 'DELETE FROM user_info' }) },
    { name: 'unsecuredFatchquary religion', path: '/unsecuredFatchquary', body: { table: 'religion', projection: ['*'] } },
    { name: 'unsecuredFatchquary where', path: '/unsecuredFatchquary', body: { table: 'city', whereConditions: { state_id: 1 }, projection: ['city_name'] } },
    { name: 'unsecuredFatchquary not allowed', path: '/unsecuredFatchquary', body: { table: 'admin' } },
    { name: 'dynaquayunsequary', path: '/dynaquayunsequary', raw: '(SELECT * FROM success_story_by_user WHERE id > 0) UNION (SELECT * FROM success_story_by_user WHERE id = 1)', mode: 'shape' },
    { name: 'getAllData', path: '/getAllData', body: {} },
    { name: 'getAllData id', path: '/getAllData', body: { id: 17 } },
    { name: 'adminLogin unknown', path: '/adminLogin', body: { userId: 'nobody', password: 'x' }, mode: 'shape' },
    { name: 'adminLogin wrong pw', path: '/adminLogin', body: { userId: 'admin', password: 'wrong' } },
    { name: 'auth empty', path: '/auth', body: { userID: '', password: '', login_date_time: '' } },
    { name: 'auth unknown', path: '/auth', body: { userID: 'nobody@example.com', password: 'x', login_date_time: '' } },
    { name: 'auth wrong pw', path: '/auth', body: { userID: 'CML0A0S4222', password: 'definitely-wrong', login_date_time: '' } },
    { name: 'reset validator no token', method: 'GET', path: '/reset_password_token_validator' },
    { name: 'suspended', path: '/suspended', body: { id: 'CML0A0S4222' } },
    { name: 'suspended empty', path: '/suspended', body: {} },
    { name: 'country 211', path: '/country', token: USER_TOKEN, body: { status: 211 }, mode: 'shape' },
    { name: 'zodiacs 23', path: '/zodiacs', token: USER_TOKEN, body: { status: 23 } },
    { name: 'zodiacs 24', path: '/zodiacs', token: USER_TOKEN, body: { status: 24, rasi: 'ar' } },
    { name: 'nakshatra 23', path: '/nakshatra', token: USER_TOKEN, body: { status: 23 } },
    { name: 'annual_income 23', path: '/annual_income', token: USER_TOKEN, body: { status: 23 } },
    { name: 'city 25', path: '/city', token: USER_TOKEN, body: { status: 25 }, mode: 'shape' },
    { name: 'privacypolicy 25', path: '/privacypolicy', token: USER_TOKEN, body: { status: 25 } },
    { name: 'contactus 25', path: '/contactus', token: USER_TOKEN, body: { status: 25 } },
    { name: 'termandcondition 25', path: '/termandcondition', token: USER_TOKEN, body: { status: 25 } },
    { name: 'aboutus 25', path: '/aboutus', body: { status: 25 } },
    { name: 'zodiacs unknown status', path: '/zodiacs', token: USER_TOKEN, body: { status: 99 }, mode: 'status' },
    { name: 'getsocialMediaLink', path: '/getsocialMediaLink', token: USER_TOKEN, body: {} },
    { name: 'getLoginCount', path: '/getLoginCount', token: ADMIN_TOKEN, body: {} },
    { name: 'getLikeCount', path: '/getLikeCount', token: ADMIN_TOKEN, body: {} },
    { name: 'countryState', path: '/countryState', body: {} },
    { name: 'getcityname', path: '/getcitynamefromlogitudeandlatitude', body: { latitude: 20.29, longitude: 85.82 } },
    { name: 'insertData', path: '/insertData', token: ADMIN_TOKEN, body: {}, mode: 'status' },
    { name: 'sendEmail', path: '/sendEmail', token: ADMIN_TOKEN, body: {}, mode: 'status' },
    { name: 'GET /fetch 405', method: 'GET', path: '/fetch', mode: 'status' },
    { name: 'unknown route 404', path: '/no-such-route', body: {}, mode: 'status' },
    { name: 'contactViewOveral missing', path: '/contactViewOveralCalculation', body: {} },
    { name: 'getsetdata', path: '/getsetdata', body: { id: 'x' } },
  ];
  for (const u of USERS) {
    const b = { user_id: u };
    list.push(
      { name: `getprofile ${u}`, path: '/getprofile', token: USER_TOKEN, body: { userid: u } },
      { name: `getAllDataById ${u}`, path: '/getAllDataById', token: ADMIN_TOKEN, body: { id: u } },
      { name: `getAllCount ${u}`, path: '/getAllCount', token: USER_TOKEN, body: { user_id: u } },
      { name: `getUserPlan ${u}`, path: '/getUserPlan', token: USER_TOKEN, body: { userId: u } },
      { name: `getplandata ${u}`, path: '/getplandata', token: USER_TOKEN, body: { loginuserid: u } },
      { name: `matchPersent ${u}`, path: '/matchPersent', token: USER_TOKEN, body: { loginuserid: u, preferenceuserid: USERS[0] } },
      { name: `matches ${u}`, path: '/matches', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `cast_matches ${u}`, path: '/cast_matches', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `recommend_matches ${u}`, path: '/recommend_matches', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `premium_matches ${u}`, path: '/premium_matches', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `filterData ${u}`, path: '/filterData', token: USER_TOKEN, body: b, mode: 'status' },
      { name: `Perfect_Match ${u}`, path: '/Perfect_Match', token: USER_TOKEN, body: b },
      { name: `spotlight ${u}`, path: '/spotlight', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `getOnlinedata ${u}`, path: '/getOnlinedata', token: USER_TOKEN, body: b, mode: 'shape' },
      { name: `RecentlyJoinedMatches ${u}`, path: '/RecentlyJoinedMatches', token: USER_TOKEN, body: b, mode: 'set' },
      { name: `byCastmatchesforindivisual ${u}`, path: '/byCastmatchesforindivisual', body: b, mode: 'set' }
    );
    for (const v of ['premimusMatches', 'getOnlinedata', 'getSpotlightdata', 'RecentlyJoinedMatches', 'FreeMatches']) {
      list.push({ name: `byCast${v} ${u}`, path: `/byCast${v}`, token: USER_TOKEN, body: b, mode: v === 'getOnlinedata' ? 'shape' : 'set' });
    }
    for (const v of ['FreeMatches', 'premimusMatches', 'getOnlinedata', 'getSpotlightdata', 'RecentlyJoinedMatches', 'matchesforindivisual']) {
      list.push({ name: `byOtherCast${v} ${u}`, path: `/byOtherCast${v}`, token: USER_TOKEN, body: b, mode: v === 'getOnlinedata' ? 'shape' : 'set' });
    }
  }
  list.push({ name: 'matches empty id', path: '/matches', token: USER_TOKEN, body: {} });
  list.push({ name: 'byCastgetOnlinedata empty id', path: '/byCastgetOnlinedata', token: USER_TOKEN, body: {}, mode: 'status' });
  return list;
}

async function call(base, c) {
  const headers = {};
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  let body;
  if (c.raw !== undefined) {
    body = c.raw;
    headers['Content-Type'] = 'application/json';
  } else if (c.body !== undefined) {
    body = typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + c.path, { method: c.method || 'POST', headers, body: c.method === 'GET' ? undefined : body });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
    if (typeof json === 'string' && json.startsWith('{"ct"')) json = JSON.parse(json);
    if (json && typeof json === 'object' && json.ct && json.iv && json.s) json = aes.decrypt(json);
  } catch (e) {
    json = undefined;
  }
  return { status: res.status, json, text };
}

function scrub(v) {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) {
      if (STRIPPED.includes(k)) continue;
      if (['token', 'exp', 'erroe', 'e', 'error1', 'ERROR', 'exception', 'detail'].includes(k)) continue;
      o[k] = scrub(v[k]);
    }
    return o;
  }
  return v;
}

const rowKey = (r) => JSON.stringify(r);

function compare(c, a, b) {
  if (a.status !== b.status) return `status ${a.status} vs ${b.status}`;
  const mode = c.mode || 'exact';
  if (mode === 'status') return null;
  if (a.json === undefined || b.json === undefined) {
    if (a.status >= 500 && b.status >= 500) return null; // both errors; bodies differ by design
    return a.text === b.text ? null : 'non-JSON body differs';
  }
  const A = scrub(a.json);
  const B = scrub(b.json);
  if (mode === 'shape') {
    const pick = (x) => (x && typeof x === 'object' ? { status: x.status, success: x.success, hasData: Array.isArray(x.data) || typeof x.data === 'object' } : x);
    return JSON.stringify(pick(A)) === JSON.stringify(pick(B)) ? null : `shape ${JSON.stringify(pick(A))} vs ${JSON.stringify(pick(B))}`;
  }
  if (mode === 'set' && A && B && Array.isArray(A.data) && Array.isArray(B.data)) {
    const sa = A.data.map(rowKey).sort();
    const sb = B.data.map(rowKey).sort();
    const restA = JSON.stringify({ ...A, data: null });
    const restB = JSON.stringify({ ...B, data: null });
    if (restA !== restB) return `envelope ${restA.slice(0, 160)} vs ${restB.slice(0, 160)}`;
    if (sa.length !== sb.length) return `row count ${sa.length} vs ${sb.length}`;
    const diff = sa.findIndex((k, i) => k !== sb[i]);
    return diff === -1 ? null : `row differs: ${sa[diff].slice(0, 200)} vs ${sb[diff].slice(0, 200)}`;
  }
  const ja = JSON.stringify(A);
  const jb = JSON.stringify(B);
  if (ja === jb) return null;
  let i = 0;
  while (i < ja.length && ja[i] === jb[i]) i += 1;
  return `body differs at ${i}: …${ja.slice(Math.max(0, i - 60), i + 100)}  VS  …${jb.slice(Math.max(0, i - 60), i + 100)}`;
}

(async () => {
  const results = [];
  let pass = 0;
  for (const c of cases()) {
    let note;
    let lumen;
    let node;
    try {
      // eslint-disable-next-line no-await-in-loop
      [lumen, node] = await Promise.all([call(LUMEN, c), call(NODE, c)]);
      note = compare(c, lumen, node);
    } catch (e) {
      note = `request failed: ${e.message}`;
    }
    if (!note) pass += 1;
    results.push({ name: c.name, path: c.path, mode: c.mode || 'exact', lumenStatus: lumen && lumen.status, nodeStatus: node && node.status, result: note ? 'DIFF' : 'MATCH', note: note || '' });
    console.log(`${note ? 'DIFF ' : 'MATCH'} ${c.name}${note ? `\n      ${note}` : ''}`);
  }
  console.log(`\n${pass}/${results.length} cases match`);
  if (process.argv.includes('--write')) {
    // local file-system paths (user names) never go into the committed report
    const json = JSON.stringify({ date: new Date().toISOString(), pass, total: results.length, results }, null, 2)
      .replace(/[A-Za-z]:(\\\\|\/)[^\s"']*/g, '<path>');
    fs.writeFileSync(path.join(__dirname, '..', 'docs', 'parity-results.json'), json);
  }
})();

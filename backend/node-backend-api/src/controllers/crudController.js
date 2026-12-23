'use strict';

/**
 * Port of dynamic_Crud_controller and dynaController.
 *
 * These generic endpoints are what both Angular apps use for most screens, so request and
 * response formats are unchanged (including the CryptoJS envelopes). Hardening:
 *  - identifiers validated against the schema, values parameterised (no SQL injection);
 *  - admin-only tables and password/OTP columns are off-limits to non-admin tokens;
 *  - raw SQL endpoints accept one read-only SELECT only.
 */
const db = require('../config/database');
const qb = require('../helpers/queryBuilder');
const { afterGenericUpdate, afterGenericSave } = require('../services/centralSync/hooks');
const policy = require('../services/accessPolicy');
const php = require('../utils/php');
const config = require('../config/environment');
const logger = require('../utils/logger');
const notifications = require('../services/emailNotificationService');
const { send, sendEncrypted } = require('../utils/response');
const { decryptedBody, opt } = require('../helpers/input');
const { isAdmin, isSuperAdmin } = require('../middleware/jwtAuth');
const { checkMemberWrite } = require('../services/memberWriteGuard');
const story = require('../services/successStoryService');

const UNAUTHORIZED = { status: false, success: false, message: 'Unauthorized Access' };

function phpCountLoose(v) {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === 'object') return Object.keys(v).length;
  // PHP 8: count() on a scalar is a TypeError -> 500
  const err = new Error('count(): Argument #1 must be of type Countable|array');
  err.status = 500;
  throw err;
}

/** Collect column names referenced by a where array, to keep sensitive columns out of filters. */
function whereColumns(w, out = []) {
  if (!w || typeof w !== 'object') return out;
  if (Array.isArray(w)) {
    if (typeof w[0] === 'string' && !w.some(Array.isArray)) out.push(w[0]);
    else w.forEach((c) => whereColumns(c, out));
  } else {
    for (const [k, v] of Object.entries(w)) {
      if (/^\d+$/.test(k) && Array.isArray(v)) whereColumns(v, out);
      else out.push(k);
    }
  }
  return out;
}

function touchesSensitive(req, table, ...colLists) {
  if (isAdmin(req) && (String(table).toLowerCase() !== 'admin' || isSuperAdmin(req))) return false;
  const sens = config.security.sensitiveColumns.map((c) => c.toLowerCase());
  return colLists.flat().some((c) => sens.includes(String(c).split('.').pop().toLowerCase()));
}

function tableAllowed(req, table) {
  return policy.canAccessTable(req, table);
}

function writeAllowed(req, table, op, data) {
  return policy.canWriteTable(req, table, { op, data });
}

/** PHP empty() */
const empty = (v) => php.phpEmpty(v);

// ------------------------------------------------------------------ /fetch

/**
 * Order of master lists when the caller asks for none. Annual income: by the amount in lakhs
 * (annual_income.annualincome: 0, 0.1 = 10 thousand, 1 = 1 lakh, 100 = 1 crore), never by the label
 * or the id; rows without an amount (e.g. "Not disclosed") last.
 */
const DEFAULT_ORDER = {
  annual_income: '`annualincome` IS NULL, `annualincome` ASC, `id` ASC',
};

async function fetch(req, res) {
  const errorBody = {
    status: true, success: true, totalCount: 0, count: 0, message: 'Total Fetch Data 0', data: [], erroe: {},
  };
  try {
    const d = decryptedBody(req) || {};
    const where = opt(d, 'whereConditions', []);
    const whereNot = opt(d, 'whereNotConditions', []);
    const table = opt(d, 'table', '');
    const projection = opt(d, 'projection', []);
    const offset = opt(d, 'offset', 0);
    const limit = opt(d, 'limit', 1000);
    const orderBy = opt(d, 'order_by', '');

    if (empty(table)) {
      return sendEncrypted(res, { status: false, success: false, message: 'You Provid Empty data', data: [], e: req.body || {} });
    }
    if (!tableAllowed(req, table)) return sendEncrypted(res, { ...UNAUTHORIZED, data: [] });
    if (touchesSensitive(req, table, whereColumns(where), whereColumns(whereNot))) return sendEncrypted(res, { ...UNAUTHORIZED, data: [] });

    // Laravel get([]) compiled "select  from ..." (SQL error) — callers must send a projection.
    if (Array.isArray(projection) && projection.length === 0) throw new Error('SQLSTATE[42000]: empty select list');
    await qb.assertTable(table);
    const params = [];
    const useWhere = phpCountLoose(where) !== 0 || phpCountLoose(whereNot) !== 0;
    let sql = `SELECT ${qb.projection(projection)} FROM ${db.escapeId(table)}`;
    if (useWhere) sql += qb.buildWhereClause(where, whereNot, params);
    if (!empty(orderBy)) sql += ` ORDER BY ${qb.quoteColumn(orderBy)} DESC`;
    else if (DEFAULT_ORDER[table]) sql += ` ORDER BY ${DEFAULT_ORDER[table]}`;
    const lim = parseInt(limit, 10);
    const off = parseInt(offset, 10);
    sql += ` LIMIT ${Number.isFinite(lim) && lim >= 0 ? lim : 1000} OFFSET ${Number.isFinite(off) && off >= 0 ? off : 0}`;

    const rows = policy.stripSensitive(req, await db.query(sql, params), table);
    const total = await db.query(`SELECT COUNT(1) AS total_count FROM ${db.escapeId(table)}`);
    return sendEncrypted(res, {
      status: true,
      success: true,
      totalCount: Number(total[0].total_count),
      count: rows.length,
      message: `Total Fetch Data ${rows.length}`,
      data: rows,
    });
  } catch (e) {
    logger.warn(`/fetch failed: ${e.message}`);
    return sendEncrypted(res, errorBody);
  }
}

// ------------------------------------------------------------------ /save (/save10)

async function save(req, res) {
  const d = decryptedBody(req);
  if (d === null || typeof d !== 'object' || !Object.prototype.hasOwnProperty.call(d, 'data')) {
    // PHP: $requestedData['data'] on null/missing -> warning, then empty($data) -> 400
  }
  const data = d && typeof d === 'object' ? d.data : undefined;
  const table = opt(d, 'table', '');
  const where = opt(d, 'whereConditions', []);
  const isJsonData = opt(d, 'isJsonData', false);

  if (empty(data) || empty(table)) {
    return send(res, { status: false, success: false, message: 'Invalid request data' }, 400);
  }
  if (!writeAllowed(req, table, 'insert', data)) return send(res, UNAUTHORIZED);
  if (!php.truthy(isJsonData)) {
    const guard = await checkMemberWrite(req, table, 'insert', data);
    if (!guard.ok) return send(res, { status: false, success: false, message: guard.message });
  }

  let response;
  let inserted = null;
  try {
    await qb.assertTable(table);
    if (php.truthy(isJsonData)) {
      if (touchesSensitive(req, table, whereColumns(where))) return send(res, UNAUTHORIZED);
      const params = [];
      const w = qb.buildWhereClause(where, [], params);
      const existing = await db.query(`SELECT * FROM ${db.escapeId(table)}${w} LIMIT 1`, params);
      if (existing.length) {
        let existingData = null;
        try {
          existingData = JSON.parse(existing[0].json_data);
        } catch (e) {
          existingData = null;
        }
        if (existingData === null || typeof existingData !== 'object' || typeof data !== 'object') {
          throw new Error('array_merge(): Argument #1 ($array) must be of type array, null given');
        }
        const merged = Array.isArray(existingData) && Array.isArray(data) ? [...existingData, ...data] : { ...existingData, ...data };
        const p2 = [JSON.stringify(merged)];
        const w2 = qb.buildWhereClause(where, [], p2);
        await db.query(`UPDATE ${db.escapeId(table)} SET json_data = ?${w2}`, p2);
        response = { status: true, success: true, message: 'Update Successful' };
      } else {
        const jsonDataID = opt(d, 'jsonDataID', []);
        const keys = jsonDataID && typeof jsonDataID === 'object' ? Object.keys(jsonDataID) : [];
        const row = { json_data: JSON.stringify(data) };
        if (keys.length) row[keys[0]] = jsonDataID[keys[0]];
        else row[''] = null; // PHP inserted a "" column -> SQL error
        if (touchesSensitive(req, table, Object.keys(row))) return send(res, UNAUTHORIZED);
        const { sql, params: p } = qb.compileInsert(table, row);
        await db.query(sql, p);
        response = { status: true, success: true, message: 'Save Successful' };
      }
    } else {
      const rows = Array.isArray(data) ? data : [data];
      if (touchesSensitive(req, table, rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))) return send(res, UNAUTHORIZED);
      const { sql, params } = qb.compileInsert(table, rows);
      const result = await db.query(sql, params);
      if (rows.length === 1) inserted = { row: rows[0], id: result.insertId };
      response = { status: true, success: true, message: 'Save Successful' };
    }
  } catch (e) {
    response = { status: false, success: false, message: `Error: ${publicDbMessage(e)}` };
  }
  send(res, response);
  // E-mail about a new like / message / profile view; runs after the answer and never throws.
  if (inserted) notifications.afterSave(req.auth, table, inserted.row, inserted.id);
  if (inserted) afterGenericSave(req, table, inserted.row); // central sync (never throws)
  return undefined;
}

/** Return the database error text Lumen exposed, without SQL text / bindings. */
function publicDbMessage(e) {
  if (e && e.sqlMessage) return `SQLSTATE[${e.sqlState || 'HY000'}]: ${e.sqlMessage}`;
  return e && e.message ? e.message : 'Unknown error';
}

// ------------------------------------------------------------------ /update (/update10)

async function update(req, res) {
  const d = decryptedBody(req);
  const where = opt(d, 'whereConditions', []);
  const table = opt(d, 'table', '');
  const data = opt(d, 'data', '');
  if (phpCountLoose(where) === 0 || php.looseEquals(table, '')) {
    return send(res, { status: false, success: false, message: 'You Provid Empty data' });
  }
  if (!writeAllowed(req, table, 'update', data)) return send(res, UNAUTHORIZED);
  if (data && typeof data === 'object' && touchesSensitive(req, table, whereColumns(where), Object.keys(data))) return send(res, UNAUTHORIZED);
  await qb.assertTable(table);
  const guard = await checkMemberWrite(req, table, 'update', data, where);
  if (!guard.ok) return send(res, { status: false, success: false, message: guard.message });
  const params = [];
  const set = qb.compileAssignments(data, params);
  const w = qb.buildWhereClause(where, [], params);
  const result = await db.query(`UPDATE ${db.escapeId(table)} SET ${set}${w}`, params);
  // Laravel returns the number of *changed* rows (PDO MYSQL_ATTR_FOUND_ROWS is off).
  const affected = result.changedRows !== undefined ? result.changedRows : result.affectedRows;
  if (affected > 0) {
    send(res, { status: true, success: true, message: 'Update Successfully! ' });
    notifications.afterUpdate(req.auth, table, data, where);
    afterGenericUpdate(req, table, data, where); // central sync (never throws)
    return undefined;
  }
  return send(res, { status: false, success: false, error: affected, message: 'No Data Updated' });
}

// ------------------------------------------------------------------ /delete

async function remove(req, res) {
  const d = decryptedBody(req);
  const where = opt(d, 'whereConditions', []);
  const table = opt(d, 'table', '');
  if (phpCountLoose(where) === 0 || php.looseEquals(table, '')) {
    return send(res, { status: false, success: false, message: 'You Provid Empty data' });
  }
  if (!writeAllowed(req, table, 'delete') || touchesSensitive(req, table, whereColumns(where))) return send(res, UNAUTHORIZED);
  await qb.assertTable(table);
  const guard = await checkMemberWrite(req, table, 'delete', null, where);
  if (!guard.ok) return send(res, { status: false, success: false, message: guard.message });
  const params = [];
  const w = qb.buildWhereClause(where, [], params);
  if (!w) return send(res, { status: false, success: false, message: 'Delete Unsuccessfully!' });
  const result = await db.query(`DELETE FROM ${db.escapeId(table)}${w}`, params);
  if (result.affectedRows > 0) return send(res, { status: true, success: true, message: 'Delete Successfully!' });
  return send(res, { status: false, success: false, message: 'Delete Unsuccessfully!' });
}

// ------------------------------------------------------------------ bulk actions

async function idColumn(table) {
  return (await qb.hasColumn(table, 'Id')) ? 'Id' : 'id';
}

async function makeActinForMultipulData(req, res) {
  const input = req.input;
  const where = opt(input, 'whereConditions', []);
  const table = opt(input, 'table', '');
  const type = opt(input, 'type', '');
  if (!Object.prototype.hasOwnProperty.call(input, 'data')) {
    const err = new Error('Undefined array key "data"');
    err.status = 500;
    throw err;
  }
  const data = input.data;
  if (phpCountLoose(where) === 0 || php.looseEquals(table, '')) {
    return send(res, { status: false, success: false, message: 'You Provid Empty data' });
  }
  if (!writeAllowed(req, table, 'update', data)) return send(res, UNAUTHORIZED);
  if (data && typeof data === 'object' && touchesSensitive(req, table, Object.keys(data))) return send(res, UNAUTHORIZED);
  await qb.assertTable(table);
  const col = await idColumn(table);
  const ids = Array.isArray(where) ? where : Object.values(where);
  const params = [];
  const set = qb.compileAssignments(data, params);
  params.push(...ids);
  const result = await db.query(
    `UPDATE ${db.escapeId(table)} SET ${set} WHERE ${db.escapeId(col)} IN (${ids.map(() => '?').join(', ')})`,
    params
  );
  const changed = result.changedRows !== undefined ? result.changedRows : result.affectedRows;
  const t = php.looseEquals(type, null) ? '' : String(type);
  if (changed > 0) return send(res, { status: true, success: true, message: `Data ${t} Successfully!` });
  return send(res, { status: false, success: false, message: `Data Not ${t} Successfully!` });
}

async function makeActinForMultipuldeleteData(req, res) {
  const input = req.input;
  const where = opt(input, 'whereConditions', []);
  const table = opt(input, 'table', '');
  const type = opt(input, 'type', '');
  if (phpCountLoose(where) === 0 || php.looseEquals(table, '')) {
    return send(res, { status: false, success: false, message: 'You Provid Empty data' });
  }
  if (!writeAllowed(req, table, 'delete')) return send(res, UNAUTHORIZED);
  await qb.assertTable(table);
  const col = await idColumn(table);
  let last = 0;
  for (const id of Array.isArray(where) ? where : Object.values(where)) {
    // eslint-disable-next-line no-await-in-loop
    const r = await db.query(`DELETE FROM ${db.escapeId(table)} WHERE ${db.escapeId(col)} = ?`, [id]);
    last = r.affectedRows;
  }
  const t = php.looseEquals(type, null) ? '' : String(type);
  if (last) return send(res, { status: true, success: true, message: `Data ${t} Successfully!` });
  return send(res, { status: false, success: false, message: `Data Not ${t} Successfully!` });
}

/** /insertData — the Lumen route points at a method that does not exist; Lumen answers 404. */
async function insertData(req, res) {
  return send(res, { message: 'Not Found' }, 404);
}

// ------------------------------------------------------------------ /unsecuredFatchquary (public)

const UNSECURED_TABLES = ['mother_tongue', 'city', 'about_us', 'social_media_links', 'success_story_by_user', 'religion', 'cast_table',
  'sub_cast', 'contactus', 'termand_condition', 'privacy_policy', 'advertisement', 'country'];

async function unsecuredFatchquary(req, res) {
  const input = req.input;
  const where = opt(input, 'whereConditions', []);
  const table = opt(input, 'table', '');
  const projection = opt(input, 'projection', []);
  if (typeof table !== 'string' || !UNSECURED_TABLES.includes(table)) {
    return send(res, { status: true, success: true, data: 'Do not act SMART' });
  }
  if (Array.isArray(projection) && projection.length === 0) {
    const err = new Error('SQLSTATE[42000]: empty select list (Laravel get([]))');
    err.status = 500;
    throw err;
  }
  await qb.assertTable(table);
  const params = [];
  let cols = projection;
  let filter = where;
  if (table === story.TABLE) {
    // the website may only read published stories, and only the columns it shows
    const asked = Array.isArray(projection) ? projection.filter((c) => story.PUBLIC_COLUMNS.includes(c)) : [];
    cols = asked.length ? asked : story.PUBLIC_COLUMNS;
    filter = { ...(where && typeof where === 'object' && !Array.isArray(where) ? where : {}), status: 1 };
  }
  let sql = `SELECT ${qb.projection(cols)} FROM ${db.escapeId(table)}`;
  if (phpCountLoose(filter) !== 0) sql += qb.buildWhereClause(filter, [], params);
  const rows = await db.query(sql, params);
  return send(res, { status: true, success: true, data: rows });
}

// ------------------------------------------------------------------ raw SQL endpoints

async function runRawSelect(sql, { publicOnly, admin, superAdmin = false }) {
  const knownTables = publicOnly ? await qb.tableNames() : [];
  const check = policy.checkRawSelect(sql, { publicOnly, admin, superAdmin, knownTables });
  if (!check.ok) {
    logger.warn(`Raw query refused (${check.reason})`);
    return { status: false, success: false, message: 'Unauthorized Access' };
  }
  try {
    const rows = await db.query(sql);
    return { status: true, success: true, data: Array.isArray(rows) ? rows : [] };
  } catch (e) {
    logger.warn(`Raw query failed: ${e.sqlMessage || e.message}`);
    return { status: false, success: false, data: [], message: { errorInfo: [e.sqlState || 'HY000', e.errno || 0, e.sqlMessage || 'Query failed'] } };
  }
}

/** /getDataFormQuery (JWT, encrypted) */
async function dynaQuay(req, res) {
  const d = decryptedBody(req);
  if (d === null) return sendEncrypted(res, { status: false, success: false, message: 'Unauthorized Access' });
  const query = opt(d, 'query', '');
  const out = await runRawSelect(query, { publicOnly: false, admin: isAdmin(req), superAdmin: isSuperAdmin(req) });
  if (out.data) out.data = policy.stripSensitive(req, out.data);
  return sendEncrypted(res, out);
}

/** /dynaquayunsequary (public, raw body is the SQL) */
async function dynaQuayUnsequary(req, res) {
  const out = await runRawSelect(req.rawBody || '', { publicOnly: true, admin: false });
  return send(res, out);
}

module.exports = {
  fetch,
  save,
  update,
  remove,
  makeActinForMultipulData,
  makeActinForMultipuldeleteData,
  insertData,
  unsecuredFatchquary,
  dynaQuay,
  dynaQuayUnsequary,
  _internal: { whereColumns, touchesSensitive },
};

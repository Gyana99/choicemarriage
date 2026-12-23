'use strict';

/**
 * Minimal, injection-safe equivalent of the parts of Laravel's query builder the Lumen
 * controllers used through untrusted request input (table names, column names, where arrays).
 *
 * - Identifiers are validated against the live schema (information_schema, cached) and
 *   always quoted with escapeId. Values are always bound as parameters.
 * - `where(array)` follows Laravel semantics:
 *     {col: val, ...}               -> col = ? AND ...
 *     [[col, val], [col, op, val]]  -> each nested condition AND-ed
 *     ["col", "val"] (flat list)    -> col = ?
 */
const db = require('../config/database');
const { HttpError } = require('../utils/httpError');

const ALLOWED_OPS = new Set(['=', '<', '>', '<=', '>=', '<>', '!=', '<=>', 'like', 'not like', 'in', 'not in', 'is', 'is not']);

let schemaCache = null;
let schemaLoadedAt = 0;
const SCHEMA_TTL_MS = 5 * 60 * 1000;

async function loadSchema(force = false) {
  if (!force && schemaCache && Date.now() - schemaLoadedAt < SCHEMA_TTL_MS) return schemaCache;
  const rows = await db.query(
    'SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()'
  );
  const map = new Map();
  for (const r of rows) {
    const key = r.t.toLowerCase();
    if (!map.has(key)) map.set(key, { name: r.t, columns: new Map() });
    map.get(key).columns.set(r.c.toLowerCase(), r.c);
  }
  schemaCache = map;
  schemaLoadedAt = Date.now();
  return map;
}

function invalidIdentifier(name) {
  return new HttpError(500, `SQLSTATE[42S02]: Base table or column not found: ${String(name).slice(0, 64)}`, { legacy: true });
}

async function tableExists(table) {
  if (typeof table !== 'string' || !/^[A-Za-z0-9_]+$/.test(table)) return false;
  const schema = await loadSchema();
  return schema.has(table.toLowerCase());
}

/** Lower-case names of every table in the database. */
async function tableNames() {
  return [...(await loadSchema()).keys()];
}

async function assertTable(table) {
  if (!(await tableExists(table))) throw invalidIdentifier(table);
  return table;
}

async function hasColumn(table, column) {
  const schema = await loadSchema();
  const t = schema.get(String(table).toLowerCase());
  return Boolean(t && t.columns.has(String(column).toLowerCase()));
}

/** Validate "col" or "table.col" (no functions, no spaces) and return the quoted form. */
function quoteColumn(col) {
  if (typeof col !== 'string' || !/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)?$/.test(col)) throw invalidIdentifier(col);
  return db.escapeId(col);
}

/** Projection list for get($projection): [] or ['*'] -> *, otherwise quoted columns. */
function projection(cols) {
  if (!Array.isArray(cols) || cols.length === 0) return '*';
  return cols.map((c) => (c === '*' ? '*' : /^[A-Za-z0-9_]+\.\*$/.test(c) ? `${db.escapeId(c.slice(0, -2))}.*` : quoteColumn(c))).join(', ');
}

function compileOne(col, op, val, params) {
  const qc = quoteColumn(col);
  const o = String(op).toLowerCase();
  if (!ALLOWED_OPS.has(o)) throw invalidIdentifier(op);
  if (o === 'in' || o === 'not in') {
    const arr = Array.isArray(val) ? val : [val];
    if (arr.length === 0) return o === 'in' ? '0 = 1' : '1 = 1';
    params.push(...arr);
    return `${qc} ${o.toUpperCase()} (${arr.map(() => '?').join(', ')})`;
  }
  if (val === null || val === undefined) {
    if (o === '=' || o === 'is') return `${qc} IS NULL`;
    if (o === '!=' || o === '<>' || o === 'is not') return `${qc} IS NOT NULL`;
  }
  params.push(normalizeValue(val));
  return `${qc} ${o === '!=' ? '!=' : o.toUpperCase()} ?`;
}

function normalizeValue(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

/** Compile a Laravel-style where array. Returns '' when there is nothing to add. */
function compileWhere(conditions, params) {
  if (conditions === null || conditions === undefined || conditions === '') return '';
  if (Array.isArray(conditions)) {
    if (conditions.length === 0) return '';
    // flat ['col', 'val'] or ['col', 'op', 'val']
    if (typeof conditions[0] === 'string' && !Array.isArray(conditions[0]) && conditions.length >= 2 && conditions.length <= 3 &&
        !conditions.some((c) => Array.isArray(c))) {
      return conditions.length === 2
        ? compileOne(conditions[0], '=', conditions[1], params)
        : compileOne(conditions[0], conditions[1], conditions[2], params);
    }
    const parts = [];
    for (const c of conditions) {
      if (Array.isArray(c)) {
        if (c.length === 2) parts.push(compileOne(c[0], '=', c[1], params));
        else if (c.length >= 3) parts.push(compileOne(c[0], c[1], c[2], params));
      } else if (c && typeof c === 'object') {
        const sub = compileWhere(c, params);
        if (sub) parts.push(`(${sub})`);
      }
    }
    return parts.join(' AND ');
  }
  if (typeof conditions === 'object') {
    const parts = [];
    for (const [k, v] of Object.entries(conditions)) {
      if (/^\d+$/.test(k) && Array.isArray(v)) {
        const sub = compileWhere([v], params);
        if (sub) parts.push(sub);
      } else if (Array.isArray(v)) {
        // Laravel: where('col', [a,b]) binds the first element with '='
        parts.push(compileOne(k, '=', v.length ? v[0] : null, params));
      } else {
        parts.push(compileOne(k, '=', v, params));
      }
    }
    return parts.join(' AND ');
  }
  return '';
}

/** Build "WHERE ..." from where + whereNot (Laravel whereNot(array) = NOT (...)). */
function buildWhereClause(where, whereNot, params) {
  const parts = [];
  const w = compileWhere(where, params);
  if (w) parts.push(w);
  const wn = compileWhere(whereNot, params);
  if (wn) parts.push(`NOT (${wn})`);
  return parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
}

/** Validate insert/update payload columns and return [setSql, params]. */
function compileAssignments(data, params) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(500, 'Invalid data payload', { legacy: true });
  const keys = Object.keys(data);
  if (keys.length === 0) throw new HttpError(500, 'Invalid data payload', { legacy: true });
  const sets = keys.map((k) => {
    params.push(normalizeValue(data[k]));
    return `${quoteColumn(k)} = ?`;
  });
  return sets.join(', ');
}

function compileInsert(table, rows) {
  const list = Array.isArray(rows) ? rows : [rows];
  if (list.length === 0 || typeof list[0] !== 'object' || list[0] === null) throw new HttpError(500, 'Invalid data payload', { legacy: true });
  const cols = Object.keys(list[0]);
  if (!cols.length) throw new HttpError(500, 'Invalid data payload', { legacy: true });
  const params = [];
  const values = list.map((row) => {
    cols.forEach((c) => params.push(normalizeValue(row[c])));
    return `(${cols.map(() => '?').join(', ')})`;
  });
  return { sql: `INSERT INTO ${db.escapeId(table)} (${cols.map(quoteColumn).join(', ')}) VALUES ${values.join(', ')}`, params };
}

module.exports = {
  loadSchema,
  tableExists,
  tableNames,
  assertTable,
  hasColumn,
  quoteColumn,
  projection,
  compileWhere,
  buildWhereClause,
  compileAssignments,
  compileInsert,
  normalizeValue,
};

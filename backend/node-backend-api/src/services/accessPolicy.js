'use strict';

/**
 * Data-access hardening for the generic endpoints the Angular apps rely on
 * (/fetch, /save, /update, /delete, /getDataFormQuery, /dynaquayunsequary, ...).
 *
 * The Lumen versions let any caller (any valid token, or no token at all for some routes)
 * read or write any table. To stay compatible with both frontends the endpoints still accept
 * arbitrary tables, but:
 *   - tables in ADMIN_ONLY_TABLES (admin, password_resets, apierror) require an admin token;
 *   - password / OTP columns are removed from results unless the token is an admin token;
 *   - raw SQL must be a single read-only SELECT without file / sleep / schema access;
 *   - the unauthenticated raw SQL route may only read public lookup tables;
 *   - the `admin` table is written by SUPER_ADMIN only, and its Password column is only sent to SUPER_ADMIN.
 */
const config = require('../config/environment');
const { isAdmin, isSuperAdmin } = require('../middleware/jwtAuth');

/**
 * Tables readable by the unauthenticated raw SQL route. success_story_by_user is not here: it holds
 * unpublished and rejected stories; the website reads published ones through unsecuredFatchquary.
 */
const PUBLIC_READ_TABLES = new Set([
  'mother_tongue', 'city', 'about_us', 'social_media_links', 'religion', 'cast_table',
  'sub_cast', 'contactus', 'termand_condition', 'privacy_policy', 'advertisement', 'country', 'state',
]);

/** Lumen dynaController keyword blacklist (kept verbatim). */
const LEGACY_WRITE_KEYWORDS = /\b(CREATE|DROP|UPDATE|DELETE|INSERT|TRUNCATE|ALTER)\b/i;

/** Additional constructs refused in raw SQL. */
const DANGEROUS_SQL = [
  /\binto\s+(out|dump)file\b/i,
  /\bload_file\s*\(/i,
  /\bsleep\s*\(/i,
  /\bbenchmark\s*\(/i,
  /\bget_lock\s*\(/i,
  /\b(information_schema|performance_schema|mysql|sys)\s*\./i,
  /\b(grant|revoke|replace|call|handler|lock|unlock|set|rename|load|prepare|execute|deallocate|kill|shutdown|flush|install|uninstall)\b\s/i,
  /;\s*\S/, // a second statement
];

function adminOnly(table) {
  return config.security.adminOnlyTables.map((t) => t.toLowerCase()).includes(String(table).toLowerCase());
}

function canAccessTable(req, table) {
  return !adminOnly(table) || isAdmin(req);
}

/**
 * Packages, balances and package-counted activity rows. Members change them only through the
 * membership endpoints (check + deduct + record in one transaction); through the generic
 * /save, /update or /delete a member could raise a balance or mark a contact as already paid.
 * Admin tokens keep full access (plan editing, payment approval, chat moderation).
 */
const MEMBER_READ_ONLY_TABLES = new Set([
  'membership_plan', 'user_plan_deatils', 'plan_details', 'edited_plan_details', 'left_plan',
  'user_activities_for_view_profile', 'user_activities_for_contact_details', 'user_activities_for_horoscope_details',
  'kundali_request', 'chat_connection_details',
  // Reviewed by the admin: members upload through /idProofUplode, /horoscopeUplode and
  // /paymentSlipUplode and ask for changes through /member/changeRequest. Through the generic
  // endpoints a member could mark their own document verified or a change request approved.
  'use_id_upload', 'use_horoscope_upload', 'use_payment_slip_upload',
  'gender_update', 'email_id_update', 'mobile_no_update', 'whatsapp_no_update',
]);
/** chat_messages: members only mark messages as read (sending goes through /membership/sendMessage). */
const MEMBER_UPDATE_COLUMNS = { chat_messages: new Set(['is_read']) };

/**
 * Account data of the admin panel itself: only SUPER_ADMIN may create, change or delete it.
 * @param {{op?: 'insert'|'update'|'delete', data?: object}} [o] what the call does
 */
function canWriteTable(req, table, { op, data } = {}) {
  const t = String(table).toLowerCase();
  if (t === 'admin') return isSuperAdmin(req);
  // integration credentials, mapping and history: only through /admin/integration/* and the API itself
  if (t.startsWith('sync_')) return false;
  if (!canAccessTable(req, table)) return false;
  if (isAdmin(req)) return true;
  if (MEMBER_READ_ONLY_TABLES.has(t)) return false;
  if (MEMBER_UPDATE_COLUMNS[t]) {
    if (op !== 'update' || !data || typeof data !== 'object' || Array.isArray(data)) return false;
    const cols = Object.keys(data);
    return cols.length > 0 && cols.every((c) => MEMBER_UPDATE_COLUMNS[t].has(c));
  }
  return true;
}

/** Remove password-like columns from row objects for non-admin callers (and admin passwords for sub-admins). */
function stripSensitive(req, rows, table = '') {
  if (!Array.isArray(rows)) return rows;
  const ownAccounts = String(table).toLowerCase() === 'admin';
  if (isAdmin(req) && (!ownAccounts || isSuperAdmin(req))) return rows;
  const cols = config.security.sensitiveColumns;
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    let copy = null;
    for (const c of cols) {
      if (Object.prototype.hasOwnProperty.call(row, c)) {
        copy = copy || { ...row };
        delete copy[c];
      }
    }
    return copy || row;
  });
}

const ADMIN_SCHEMA_VIEWS = /`?information_schema`?\s*\.\s*`?(tables|columns)`?(?![A-Za-z0-9_])/gi;

/** Table names referenced after FROM / JOIN (handles `quoted`, db.table and comma lists). */
function referencedTables(sql) {
  const tables = new Set();
  const re = /\b(from|join)\s+((?:`?[A-Za-z0-9_]+`?(?:\.`?[A-Za-z0-9_]+`?)?(?:\s+(?:as\s+)?[A-Za-z0-9_]+)?\s*,\s*)*`?[A-Za-z0-9_]+`?(?:\.`?[A-Za-z0-9_]+`?)?)/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    for (const part of m[2].split(',')) {
      const name = part.trim().split(/\s+/)[0].replace(/`/g, '');
      if (name && name !== '(') tables.add(name.toLowerCase());
    }
  }
  return tables;
}

/**
 * Text the checks run on: string literals are emptied, backticks removed and parentheses spaced, so
 * FROM`t`, FROM(t) and FROM t all look the same to the table check and a searched word such as
 * 'update' is not mistaken for a keyword. Returns null for comments and unterminated quotes, which
 * no screen sends and which could hide a table name.
 */
function normaliseSql(sql) {
  let out = '';
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      let name = '';
      for (; j < sql.length; j += 1) {
        if (sql[j] === '\\' && ch !== '`') {
          j += 1;
        } else if (sql[j] === ch) {
          if (sql[j + 1] !== ch) break;
          j += 1;
        } else {
          name += sql[j];
        }
      }
      if (j >= sql.length) return null;
      if (ch === '`') {
        if (!/^[A-Za-z0-9_$ ]+$/.test(name)) return null;
        out += ` ${name} `;
      } else {
        out += " '' ";
      }
      i = j;
    } else if (ch === '#' || (ch === '/' && sql[i + 1] === '*') || (ch === '-' && sql[i + 1] === '-')) {
      return null;
    } else if (ch === '(' || ch === ')') {
      out += ` ${ch} `;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Validate raw SQL for the query endpoints.
 * @param {Iterable<string>} [knownTables] lower-case names of all tables; required for publicOnly
 * @returns {{ok: true} | {ok: false, reason: string}}
 */
function checkRawSelect(rawSql, { publicOnly = false, admin = false, superAdmin = false, knownTables = [] } = {}) {
  if (typeof rawSql !== 'string' || rawSql.trim() === '') return { ok: false, reason: 'empty' };
  const sql = normaliseSql(rawSql);
  if (sql === null) return { ok: false, reason: 'comment-or-quote' };
  if (LEGACY_WRITE_KEYWORDS.test(sql)) return { ok: false, reason: 'legacy-blacklist' };
  // Every identifier is looked at, not only the word after FROM, so no spelling can hide a table.
  const words = new Set(sql.toLowerCase().match(/[a-z0-9_$]+/g) || []);
  if (publicOnly) {
    for (const t of knownTables) if (words.has(t) && !PUBLIC_READ_TABLES.has(t)) return { ok: false, reason: `table ${t} not public` };
  }
  if (!admin) {
    for (const t of config.security.adminOnlyTables) if (words.has(t.toLowerCase())) return { ok: false, reason: `table ${t} is admin only` };
    for (const c of config.security.sensitiveColumns) if (words.has(c.toLowerCase())) return { ok: false, reason: `column ${c} is admin only` };
    // UNION / WITH can rename the columns stripSensitive() looks for.
    if (words.has('auth_user') && (words.has('union') || words.has('with'))) return { ok: false, reason: 'auth_user in union' };
  } else if (!superAdmin && words.has('admin')) {
    return { ok: false, reason: 'table admin is super admin only' };
  }
  const stripped = sql.trim().replace(/^\(+\s*/, '');
  if (!/^(select|with)\b/i.test(stripped)) return { ok: false, reason: 'not-select' };
  // The admin panel's "Database backup" page lists table names from information_schema.tables.
  // Admins may read exactly information_schema.tables / .columns; every other schema stays blocked.
  const checked = admin ? sql.replace(ADMIN_SCHEMA_VIEWS, ' __schema_view ') : sql;
  if (DANGEROUS_SQL.some((re) => re.test(checked))) return { ok: false, reason: 'dangerous' };
  const tables = referencedTables(checked.replace(/\b(from|join)\s*(?:\(\s*)+/gi, '$1 '));
  tables.delete('select'); // FROM (SELECT ...)
  for (const t of tables) {
    if (t === '__schema_view') continue;
    if (t.includes('.')) return { ok: false, reason: 'cross-database' };
    if (publicOnly && !PUBLIC_READ_TABLES.has(t)) return { ok: false, reason: `table ${t} not public` };
    if (!admin && adminOnly(t)) return { ok: false, reason: `table ${t} is admin only` };
  }
  return { ok: true };
}

module.exports = { MEMBER_READ_ONLY_TABLES, PUBLIC_READ_TABLES, canAccessTable, canWriteTable, stripSensitive, normaliseSql, checkRawSelect, referencedTables, adminOnly };

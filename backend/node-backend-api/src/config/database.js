'use strict';

/**
 * MySQL / MariaDB connection pool (mysql2/promise).
 *
 * Result typing is chosen to match what Lumen (PDO, native prepares) returned, so JSON
 * responses keep the same shapes:
 *   - DATE / DATETIME / TIMESTAMP -> "YYYY-MM-DD HH:MM:SS" strings (dateStrings)
 *   - DECIMAL                     -> strings (PDO default)
 *   - BIT(n)                      -> integers (PDO native prepares return ints)
 *   - INT / BIGINT / DOUBLE       -> numbers
 * Each new connection gets the same session settings Lumen applied (strict sql_mode,
 * time_zone '+00:00', utf8mb4_unicode_ci).
 */
const mysql = require('mysql2/promise');
const config = require('./environment');
const logger = require('../utils/logger');

const STRICT_SQL_MODE =
  'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

function typeCast(field, next) {
  if (field.type === 'BIT') {
    const buf = field.buffer();
    if (buf === null) return null;
    let n = 0;
    for (const byte of buf) n = n * 256 + byte;
    return n;
  }
  return next();
}

let pool = null;

function createPool(database = config.db.database) {
  const p = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database,
    charset: config.db.charset.toUpperCase() === 'UTF8MB4' ? 'UTF8MB4_UNICODE_CI' : config.db.charset,
    connectionLimit: config.db.connectionLimit,
    waitForConnections: true,
    queueLimit: 0,
    dateStrings: true,
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: false,
    namedPlaceholders: false,
    typeCast,
    enableKeepAlive: true,
  });

  // Session settings identical to Lumen's MySqlConnector.
  p.pool.on('connection', (conn) => {
    const statements = [
      `SET NAMES ${config.db.charset} COLLATE ${config.db.collation}`,
      `SET time_zone = ${conn.escape(config.db.timezone)}`,
      config.db.strict ? `SET SESSION sql_mode='${STRICT_SQL_MODE}'` : "SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'",
    ];
    for (const sql of statements) {
      conn.query(sql, (err) => {
        if (err) logger.error(`DB session setup failed: ${err.message}`);
      });
    }
  });
  return p;
}

function getPool() {
  if (!pool) pool = createPool();
  return pool;
}

/** Run a statement and return rows (SELECT) or the result header (INSERT/UPDATE/DELETE). */
async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, safeParams(params));
  return rows;
}

/**
 * Bind values only as scalars: an array or object coming from request JSON would otherwise be
 * expanded by mysql2 into a list / "key = value" fragment. They are bound as JSON text instead.
 */
function safeParams(params) {
  if (!Array.isArray(params)) return params;
  return params.map((p) => {
    if (p === undefined) return null;
    if (p !== null && typeof p === 'object' && !Buffer.isBuffer(p) && !(p instanceof Date)) return JSON.stringify(p);
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/**
 * Run `fn(conn)` inside a transaction on a dedicated connection.
 * `conn.query` has the same signature as the module-level `query` helper.
 */
async function transaction(fn) {
  return transactionOn(getPool(), fn);
}

async function transactionOn(p, fn) {
  const conn = await p.getConnection();
  const scoped = {
    query: async (sql, params = []) => {
      const [rows] = await conn.query(sql, safeParams(params));
      return rows;
    },
    escape: (v) => conn.escape(v),
  };
  try {
    await conn.beginTransaction();
    const result = await fn(scoped);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      logger.error(`Rollback failed: ${rollbackErr.message}`);
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function ping() {
  const rows = await query('SELECT 1 AS ok');
  return rows[0].ok === 1;
}

async function close() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/**
 * A separate handle on another database of the same server, with the same settings and the same
 * { query, transaction, close } shape as this module (used where one process works on two
 * databases, e.g. the central sync receiver in tests).
 */
function createHandle(database) {
  const p = createPool(database);
  return {
    query: async (sql, params = []) => (await p.query(sql, safeParams(params)))[0],
    transaction: (fn) => transactionOn(p, fn),
    close: () => p.end(),
    escapeId: mysql.escapeId,
  };
}

module.exports = { getPool, query, transaction, ping, close, createHandle, escapeId: mysql.escapeId, escape: mysql.escape };

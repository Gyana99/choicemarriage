'use strict';

/**
 * Columns added by an optional migration: are they all there? Checked once per table/column set,
 * then again every 10 minutes, so running a migration takes effect without a restart.
 */
const db = require('../config/database');

const RECHECK_MS = 10 * 60 * 1000;
const cache = new Map();

async function columnsExist(table, columns) {
  const key = `${table}:${columns.join(',')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < RECHECK_MS) return hit.ok;
  let ok = false;
  try {
    const rows = await db.query(
      `SELECT COUNT(*) AS n FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ? AND column_name IN (${columns.map(() => '?').join(', ')})`,
      [table, ...columns]
    );
    ok = Number(rows[0].n) === columns.length;
  } catch (e) {
    ok = false;
  }
  cache.set(key, { ok, at: Date.now() });
  return ok;
}

function resetColumnsCache() {
  cache.clear();
}

module.exports = { columnsExist, resetColumnsCache };

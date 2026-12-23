'use strict';

/**
 * Central ChoiceMarriage sync – HTTP side.
 *
 *   POST /central/sync/events            central platform only (CENTRAL_RECEIVER_ENABLED=true);
 *                                        server-to-server, authorised by site id + API key
 *   POST /admin/centralSync/summary      admin: configuration state and event counts
 *   POST /admin/centralSync/events       admin: event list (filters: status, type, member)
 *   POST /admin/centralSync/status       admin: sync state of approval records [{table, id}]
 *   POST /admin/centralSync/retry        admin: send failed / refused / waiting events again
 */
const config = require('../config/environment');
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { audit } = require('../helpers/adminReview');
const outbox = require('../services/centralSync/outbox');
const worker = require('../services/centralSync/worker');
const receiver = require('../services/centralSync/receiver');
const { EVENTS } = require('../services/centralSync/events');

// ------------------------------------------------------------------ receiver

let receiverHandle = null;
/** The database the receiver writes to (the central database; tests point it at a second one). */
function setReceiverHandle(h) {
  receiverHandle = h;
}

async function receive(req, res) {
  if (!config.centralSync.receiverEnabled) return res.status(404).json({ message: 'Not Found' });
  const h = receiverHandle || db;
  try {
    const site = await receiver.authenticate(h, req.get('X-Sync-Site'), req.get('Authorization'));
    if (site instanceof receiver.Answer) {
      logger.warn(`[central-receiver] refused request for site "${String(req.get('X-Sync-Site') || '').slice(0, 64)}": ${site.result}`);
      return res.status(site.http || 403).json({ result: site.result, message: site.message });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const answer = await receiver.apply(h, site, body.event);
    const { http, ...out } = answer;
    if (answer.result !== 'applied' && answer.result !== 'duplicate') {
      logger.info(`[central-receiver] ${site.site_id} ${body.event && body.event.type} -> ${answer.result}`);
    }
    return res.status(http || 200).json(out);
  } catch (e) {
    logger.error(`[central-receiver] failed: ${e.code || e.message}`);
    return res.status(500).json({ result: 'error', message: 'The event could not be processed.' });
  }
}

// ------------------------------------------------------------------ admin

const STATE = {
  sent: 'synchronized',
  pending: 'pending',
  failed: 'failed',
  refused: 'failed',
  conflict: 'failed',
};

/** What the admin sees for one outbox row. */
function view(r) {
  return {
    id: Number(r.id),
    eventId: r.event_id,
    type: r.event_type,
    label: EVENTS[r.event_type] ? EVENTS[r.event_type].label : r.event_type,
    memberId: r.user_id,
    sourceTable: r.source_table,
    sourceId: r.source_id,
    status: r.status,
    state: STATE[r.status] || 'pending',
    attempts: Number(r.attempts),
    error: r.last_error || null,
    centralMemberId: r.central_member_id || null,
    createdAt: r.created_at,
    sentAt: r.sent_at || null,
    nextAttemptAt: r.status === 'pending' ? r.next_attempt_at : null,
    createdBy: r.created_by || null,
  };
}

function base() {
  const problems = worker.configProblems();
  return {
    enabled: config.centralSync.enabled,
    siteId: config.centralSync.siteId || null,
    ready: problems.length === 0,
    problems,
  };
}

async function summary(req, res) {
  const out = { ...base(), installed: await outbox.tableExists(), counts: { pending: 0, sent: 0, failed: 0, refused: 0, conflict: 0 } };
  if (out.installed) {
    const rows = await db.query(`SELECT status, COUNT(*) AS n FROM ${outbox.TABLE} GROUP BY status`);
    for (const r of rows) out.counts[r.status] = Number(r.n);
  }
  return send(res, { status: true, success: true, ...out });
}

async function events(req, res) {
  const input = req.input || {};
  if (!(await outbox.tableExists())) return send(res, { status: true, success: true, ...base(), installed: false, items: [], total: 0 });
  const where = [];
  const args = [];
  const status = String(input.status || '');
  if (status === 'failed') where.push("status IN ('failed', 'refused', 'conflict')");
  else if (['pending', 'sent', 'refused', 'conflict'].includes(status)) {
    where.push('status = ?');
    args.push(status);
  }
  if (input.type && EVENTS[input.type]) {
    where.push('event_type = ?');
    args.push(input.type);
  }
  const member = String(input.memberId || '').trim();
  if (member) {
    where.push('user_id = ?');
    args.push(member.slice(0, 100));
  }
  const page = Math.max(1, parseInt(input.page, 10) || 1);
  const size = Math.min(100, Math.max(5, parseInt(input.pageSize, 10) || 25));
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows, total] = await Promise.all([
    db.query(`SELECT * FROM ${outbox.TABLE} ${sqlWhere} ORDER BY id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, args),
    db.query(`SELECT COUNT(*) AS n FROM ${outbox.TABLE} ${sqlWhere}`, args),
  ]);
  return send(res, { status: true, success: true, ...base(), installed: true, items: rows.map(view), total: Number(total[0].n), page, pageSize: size });
}

/** Latest event per approval record: { "<table>:<id>": view | null }. */
async function status(req, res) {
  const items = Array.isArray((req.input || {}).items) ? req.input.items.slice(0, 200) : [];
  const out = {};
  if (!(await outbox.tableExists()) || !items.length) return send(res, { status: true, success: true, ...base(), items: out });
  const pairs = items
    .map((i) => [String((i && i.table) || '').slice(0, 64), String((i && i.id) || '').slice(0, 100)])
    .filter(([t, id]) => /^[a-z_]+$/.test(t) && id);
  if (pairs.length) {
    const rows = await db.query(
      `SELECT o.* FROM ${outbox.TABLE} o JOIN (SELECT source_table, source_id, MAX(id) AS id FROM ${outbox.TABLE}
          WHERE (source_table, source_id) IN (${pairs.map(() => '(?, ?)').join(', ')}) GROUP BY source_table, source_id) l ON l.id = o.id`,
      pairs.flat()
    );
    for (const r of rows) out[`${r.source_table}:${r.source_id}`] = view(r);
  }
  return send(res, { status: true, success: true, ...base(), items: out });
}

async function retry(req, res) {
  const input = req.input || {};
  const ids = (Array.isArray(input.ids) ? input.ids : [input.id]).map((v) => parseInt(v, 10)).filter((v) => v > 0).slice(0, 100);
  if (!ids.length) return send(res, { status: false, success: false, message: 'Choose the events to send again.' });
  const problems = worker.configProblems();
  if (problems.length) return send(res, { status: false, success: false, message: problems.join(' ') });
  if (!(await outbox.tableExists())) return send(res, { status: false, success: false, message: 'Central sync is not installed on this website.' });
  const r = await db.query(
    `UPDATE ${outbox.TABLE} SET status = 'pending', attempts = 0, next_attempt_at = CURRENT_TIMESTAMP, last_error = NULL
      WHERE id IN (${ids.map(() => '?').join(', ')}) AND status IN ('failed', 'refused', 'conflict', 'pending')`,
    ids
  );
  if (!r.affectedRows) return send(res, { status: false, success: false, message: 'These events were already synchronized.' });
  const members = await db.query(`SELECT DISTINCT user_id FROM ${outbox.TABLE} WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  for (const m of members) await audit(req, '/admin/centralSync/retry', 'Retry Central Sync', outbox.TABLE, m.user_id);
  await worker.processQueue();
  const rows = await db.query(`SELECT * FROM ${outbox.TABLE} WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  const items = rows.map(view);
  const done = items.filter((i) => i.state === 'synchronized').length;
  return send(res, {
    status: true,
    success: true,
    message: done === items.length ? 'Synchronized with the central platform.' : `${done} of ${items.length} synchronized; the rest will be retried automatically.`,
    items,
  });
}

module.exports = { receive, summary, events, status, retry, setReceiverHandle };

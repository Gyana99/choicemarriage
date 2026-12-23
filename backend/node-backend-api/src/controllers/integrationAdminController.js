'use strict';

/**
 * Admin -> Child Websites: the websites that may use the integration API, their members here and the
 * sync history. JWT + admin (routes/index.js ADMIN_ONLY); credentials are managed by SUPER_ADMIN only.
 * Everything stays on ChoiceMarriage: nothing here contacts a child website.
 *
 *   POST /admin/integration/sites          websites with their counts
 *   POST /admin/integration/sites/save     { siteId, name, domain, allowCreate, isNew }  new: returns the API key once
 *   POST /admin/integration/sites/key      { siteId }          new API key, the old one stops at once
 *   POST /admin/integration/sites/status   { siteId, active }
 *   POST /admin/integration/members        { site?, status?, caste?, search?, page?, pageSize? }
 *   POST /admin/integration/history        { site?, result?, activity?, member?, page?, pageSize? }
 *   POST /admin/integration/lookup         { ids: [ChoiceMarriage user ids] }  origin of members
 */
const db = require('../config/database');
const config = require('../config/environment');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { isSuperAdmin } = require('../middleware/jwtAuth');
const { columnsExist } = require('../helpers/optionalColumns');
const { audit } = require('../helpers/adminReview');
const receiver = require('../services/centralSync/receiver');
const { SITE_ID } = require('../services/centralSync/events');
const { ACTIVITIES } = require('../services/integration/service');

const ok = (res, extra = {}) => send(res, { status: true, success: true, ...extra });
const fail = (res, message, http = 200) => send(res, { status: false, success: false, message }, http);
const installed = () => columnsExist('sync_member_map', ['credential_ref', 'id_proof_status']);
const NOT_INSTALLED = 'Run the database updates 20261226_integration_api.sql and 20261228_integration_verification.sql first.';
const DOMAIN = /^(?=.{4,190}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const like = (v) => `%${String(v).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function paging(input) {
  const pageSize = [10, 25, 50, 100].includes(Number(opt(input, 'pageSize'))) ? Number(opt(input, 'pageSize')) : 25;
  return { page: Math.max(1, Math.floor(Number(opt(input, 'page', 1)) || 1)), pageSize };
}

/** The last outcome of a member as one word for the list. */
const STATE = { applied: 'synced', unchanged: 'synced', stale: 'synced', refused: 'failed', conflict: 'failed', failed: 'failed' };

async function sites(req, res) {
  if (!(await installed())) return ok(res, { installed: false, enabled: config.integration.enabled, message: NOT_INSTALLED, sites: [] });
  const [rows, members, events, castes] = await Promise.all([
    db.query('SELECT site_id, name, domain, status, sync_enabled, allow_create, key_hint, last_used_at, created_at FROM sync_site ORDER BY name'),
    db.query('SELECT site_id, COUNT(*) AS n FROM sync_member_map GROUP BY site_id'),
    db.query("SELECT site_id, MAX(COALESCE(updated_at, received_at)) AS last_event, SUM(result NOT IN ('applied', 'unchanged', 'stale')) AS failed FROM sync_inbox GROUP BY site_id"),
    db.query("SELECT DISTINCT r.user_caste AS caste FROM sync_member_map m JOIN user_religion r ON r.user_ID = m.central_member_id WHERE r.user_caste <> '' ORDER BY 1 LIMIT 500"),
  ]);
  const by = (list) => new Map(list.map((r) => [r.site_id, r]));
  const m = by(members);
  const e = by(events);
  return ok(res, {
    installed: true,
    enabled: config.integration.enabled,
    canManage: isSuperAdmin(req),
    activities: Object.entries(ACTIVITIES).map(([key, label]) => ({ key, label })),
    castes: castes.map((r) => r.caste),
    sites: rows.map((r) => ({
      siteId: r.site_id, name: r.name, domain: r.domain, active: r.status === 'active' && Number(r.sync_enabled) === 1, allowCreate: Number(r.allow_create) === 1,
      keyHint: r.key_hint, lastUsedAt: r.last_used_at, createdAt: r.created_at,
      members: Number((m.get(r.site_id) || {}).n || 0), failed: Number((e.get(r.site_id) || {}).failed || 0), lastEventAt: (e.get(r.site_id) || {}).last_event || null,
    })),
  });
}

/** Credentials: SUPER_ADMIN, migration installed, valid site id. Answers itself and returns null otherwise. */
async function manage(req, res) {
  if (!isSuperAdmin(req)) {
    fail(res, 'Only the Super Admin can manage child websites.', 403);
    return null;
  }
  if (!(await installed())) {
    fail(res, NOT_INSTALLED);
    return null;
  }
  const siteId = String(opt(req.input, 'siteId', '') || '').trim();
  if (!SITE_ID.test(siteId)) {
    fail(res, 'Website code: 2 to 63 lower-case letters, digits, - or _, starting with a letter or digit.');
    return null;
  }
  return siteId;
}
const saveHint = (siteId, key) => db.query('UPDATE sync_site SET key_hint = ? WHERE site_id = ?', [key.slice(-4), siteId]);

async function saveSite(req, res) {
  const siteId = await manage(req, res);
  if (!siteId) return undefined;
  const name = String(opt(req.input, 'name', '') || '').replace(/[<>]/g, '').trim();
  const domain = String(opt(req.input, 'domain', '') || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const allowCreate = opt(req.input, 'allowCreate', true) !== false;
  if (name.length < 2 || name.length > 100) return fail(res, 'Enter the website name (2 to 100 characters).');
  if (domain && !DOMAIN.test(domain)) return fail(res, 'Enter the domain without https://, for example example.com.');
  const exists = (await db.query('SELECT 1 FROM sync_site WHERE site_id = ? LIMIT 1', [siteId])).length > 0;
  let apiKey = null;
  if (opt(req.input, 'isNew') === true) {
    if (exists) return fail(res, 'This website code is already used.');
    apiKey = await receiver.registerSite(db, { siteId, name, domain: domain || null });
    await saveHint(siteId, apiKey);
  } else if (!exists) return fail(res, 'This website no longer exists.');
  await db.query('UPDATE sync_site SET name = ?, domain = ?, allow_create = ? WHERE site_id = ?', [name, domain || null, allowCreate ? 1 : 0, siteId]);
  await audit(req, '/admin/integration/sites/save', apiKey ? 'Add Child Website' : 'Edit Child Website', 'sync_site', siteId);
  return ok(res, { message: apiKey ? 'Website added.' : 'Website saved.', siteId, apiKey });
}

async function newKey(req, res) {
  const siteId = await manage(req, res);
  if (!siteId) return undefined;
  if (!(await db.query('SELECT 1 FROM sync_site WHERE site_id = ? LIMIT 1', [siteId])).length) return fail(res, 'This website no longer exists.');
  const apiKey = await receiver.rotateKey(db, siteId);
  await saveHint(siteId, apiKey);
  await audit(req, '/admin/integration/sites/key', 'New API Key', 'sync_site', siteId);
  return ok(res, { message: 'New API key created. The old key no longer works.', siteId, apiKey });
}

async function siteStatus(req, res) {
  const siteId = await manage(req, res);
  if (!siteId) return undefined;
  const active = opt(req.input, 'active') === true;
  const r = await db.query('UPDATE sync_site SET status = ?, sync_enabled = ? WHERE site_id = ?', [active ? 'active' : 'disabled', active ? 1 : 0, siteId]);
  if (!r.affectedRows) return fail(res, 'This website no longer exists.');
  await audit(req, '/admin/integration/sites/status', active ? 'Enable Child Website' : 'Disable Child Website', 'sync_site', siteId);
  return ok(res, { message: active ? 'Website enabled.' : 'Website disabled. Its requests are refused.' });
}

const reported = (s) => (s && s !== 'none' ? s : null);
const MEMBER_STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', deleted: 'Deleted' };

/** Origin, sync state and approval states of the members in `where`. */
async function memberRows(where, params, tail = '', tailParams = []) {
  const doc = (table) =>
    `(SELECT CASE WHEN CAST(x.status AS UNSIGNED) = 1 THEN 'approved' WHEN x.review_status = 'rejected' THEN 'rejected' ELSE 'pending' END FROM ${table} x WHERE x.user_ID = m.central_member_id ORDER BY x.id DESC LIMIT 1)`;
  const photos = (status) => `(SELECT COUNT(*) FROM user_profile_images p WHERE p.user_ID = m.central_member_id AND p.status = '${status}')`;
  const rows = await db.query(
    `SELECT m.site_id, s.name AS site_name, m.source_member_id, m.central_member_id, m.created_at, m.last_sync_at, m.credential_state, m.consent_documents,
        m.site_status, m.id_proof_status, m.salary_slip_status, m.horoscope_status,
        u.user_id, u.user_full_name AS name, u.user_status, CAST(u.status AS UNSIGNED) AS published,
        (SELECT r.user_caste FROM user_religion r WHERE r.user_ID = m.central_member_id LIMIT 1) AS caste,
        (SELECT i.result FROM sync_inbox i WHERE i.site_id = m.site_id AND i.source_member_id = m.source_member_id ORDER BY COALESCE(i.updated_at, i.received_at) DESC, i.version DESC LIMIT 1) AS last_result,
        (SELECT i.message FROM sync_inbox i WHERE i.site_id = m.site_id AND i.source_member_id = m.source_member_id ORDER BY COALESCE(i.updated_at, i.received_at) DESC, i.version DESC LIMIT 1) AS last_message,
        ${photos('approved')} AS photos_approved, ${photos('pending')} AS photos_pending, ${photos('reject')} AS photos_rejected,
        ${doc('use_id_upload')} AS id_proof, ${doc('use_payment_slip_upload')} AS salary_slip, ${doc('use_horoscope_upload')} AS horoscope
       FROM sync_member_map m JOIN sync_site s ON s.site_id = m.site_id LEFT JOIN user_info u ON u.user_id = m.central_member_id
      ${where} ORDER BY m.id DESC ${tail}`,
    [...params, ...tailParams]
  );
  return rows.map((r) => ({
    siteId: r.site_id, siteName: r.site_name, originalUserId: r.source_member_id, userId: r.central_member_id, name: r.name, caste: r.caste || null,
    visibility: r.site_status === 'deleted' ? 'deleted' : r.site_status === 'inactive' ? 'inactive' : Number(r.published) === 1 ? 'active' : 'suspended',
    exists: r.user_id !== null, registeredAt: r.created_at, lastSyncAt: r.last_sync_at,
    syncState: STATE[r.last_result] || 'synced', syncMessage: STATE[r.last_result] === 'failed' ? r.last_message : null,
    password: r.credential_state, documentConsent: Number(r.consent_documents) === 1,
    approvals: {
      member: r.user_status ? String(r.user_status).toLowerCase() : null,
      photos: { approved: Number(r.photos_approved), pending: Number(r.photos_pending), rejected: Number(r.photos_rejected) },
      // a document that is here counts; otherwise what the website reported
      idProof: r.id_proof || reported(r.id_proof_status), salarySlip: r.salary_slip || reported(r.salary_slip_status), horoscope: r.horoscope || reported(r.horoscope_status),
    },
  }));
}

async function members(req, res) {
  if (!(await installed())) return ok(res, { installed: false, rows: [], total: 0 });
  const { page, pageSize } = paging(req.input);
  const where = [];
  const params = [];
  const site = String(opt(req.input, 'site', '') || '');
  if (site) {
    where.push('m.site_id = ?');
    params.push(site);
  }
  const status = String(opt(req.input, 'status', '') || '');
  if (Object.prototype.hasOwnProperty.call(MEMBER_STATUS, status)) {
    where.push('u.user_status = ?');
    params.push(MEMBER_STATUS[status]);
  }
  const caste = String(opt(req.input, 'caste', '') || '').slice(0, 100);
  if (caste) {
    where.push('EXISTS (SELECT 1 FROM user_religion r WHERE r.user_ID = m.central_member_id AND r.user_caste = ?)');
    params.push(caste);
  }
  const search = String(opt(req.input, 'search', '') || '').trim().slice(0, 100);
  if (search) {
    where.push('(m.source_member_id LIKE ? OR m.central_member_id LIKE ? OR u.user_full_name LIKE ?)');
    params.push(like(search), like(search), like(search));
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows, total] = await Promise.all([
    memberRows(sql, params, 'LIMIT ? OFFSET ?', [pageSize, (page - 1) * pageSize]),
    db.query(`SELECT COUNT(*) AS n FROM sync_member_map m LEFT JOIN user_info u ON u.user_id = m.central_member_id ${sql}`, params),
  ]);
  return ok(res, { installed: true, rows, total: Number(total[0].n), page, pageSize });
}

async function lookup(req, res) {
  const ids = (Array.isArray(opt(req.input, 'ids')) ? opt(req.input, 'ids') : []).map((v) => String(v).slice(0, 45)).filter(Boolean).slice(0, 100);
  const items = {};
  if (ids.length && (await installed())) {
    for (const r of await memberRows(`WHERE m.central_member_id IN (${ids.map(() => '?').join(', ')})`, ids)) items[r.userId] = r;
  }
  return ok(res, { items });
}

async function history(req, res) {
  if (!(await installed())) return ok(res, { installed: false, rows: [], total: 0 });
  const { page, pageSize } = paging(req.input);
  const where = [];
  const params = [];
  const site = String(opt(req.input, 'site', '') || '');
  if (site) {
    where.push('i.site_id = ?');
    params.push(site);
  }
  const result = String(opt(req.input, 'result', '') || '');
  if (result === 'failed') where.push("i.result NOT IN ('applied', 'unchanged', 'stale')");
  else if (result === 'applied') where.push("i.result IN ('applied', 'unchanged')");
  else if (result === 'stale') where.push("i.result = 'stale'");
  const activity = String(opt(req.input, 'activity', '') || '');
  if (ACTIVITIES[activity]) {
    where.push('i.event_type = ?');
    params.push(activity);
  }
  const member = String(opt(req.input, 'member', '') || '').trim().slice(0, 100);
  if (member) {
    where.push('(i.source_member_id LIKE ? OR i.central_member_id LIKE ?)');
    params.push(like(member), like(member));
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows, total] = await Promise.all([
    db.query(
      `SELECT i.*, s.name AS site_name FROM sync_inbox i LEFT JOIN sync_site s ON s.site_id = i.site_id ${sql}
        ORDER BY i.received_at DESC, i.version DESC, i.event_id LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    ),
    db.query(`SELECT COUNT(*) AS n FROM sync_inbox i ${sql}`, params),
  ]);
  return ok(res, {
    installed: true,
    rows: rows.map((r) => ({
      eventId: r.event_id, siteId: r.site_id, siteName: r.site_name || r.site_id, activity: r.event_type, activityLabel: ACTIVITIES[r.event_type] || r.event_type,
      version: Number(r.version), originalUserId: r.source_member_id, userId: r.central_member_id, recordId: r.source_record_id, result: r.result,
      errorCode: r.error_code, message: r.message, attempts: Number(r.attempts), receivedAt: r.received_at, updatedAt: r.updated_at,
    })),
    total: Number(total[0].n),
    page,
    pageSize,
  });
}

module.exports = { sites, saveSite, newKey, siteStatus, members, lookup, history };

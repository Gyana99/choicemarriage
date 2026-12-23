'use strict';

/**
 * What a child website may read: the sync state of the members and events it sent itself. Every query
 * starts from the site id of the credentials. Ids and states only, never profile, membership or payment data.
 */
const db = require('../../config/database');
const { DOCUMENTS, UUID } = require('./service');

const iso = (v) => (v ? `${String(v).replace(' ', 'T')}Z` : null); // sync times are stored in UTC
const page = (q, max = 100) => Math.min(max, Math.max(1, Math.floor(Number(q.limit)) || 50));

function userView(r) {
  const visible = Number(r.status) === 1 && Number(r.deleted) === 1;
  let userStatus = String(r.user_status || 'pending').toLowerCase();
  if (r.site_status === 'deleted') userStatus = 'deleted';
  else if (!r.user_id) userStatus = 'removed';
  return {
    userId: r.source_member_id,
    choiceMarriageUserId: r.central_member_id,
    userStatus,
    accountStatus: r.site_status === 'active' && !visible ? 'suspended' : r.site_status,
    public: userStatus === 'approved' && visible,
    passwordStatus: r.credential_state,
    documentConsent: Number(r.consent_documents) === 1,
    verification: { idProof: r.id_proof_status || 'none', salarySlip: r.salary_slip_status || 'none', horoscope: r.horoscope_status || 'none' },
    lastSyncAt: iso(r.last_sync_at),
  };
}
const USERS = `SELECT m.id, m.source_member_id, m.central_member_id, m.site_status, m.credential_state, m.consent_documents, m.id_proof_status, m.salary_slip_status, m.horoscope_status,
    CAST(m.last_sync_at AS CHAR) AS last_sync_at, u.user_id, u.user_status, CAST(u.status AS UNSIGNED) AS status, CAST(u.deleted AS UNSIGNED) AS deleted, u.user_profile_image
  FROM sync_member_map m LEFT JOIN user_info u ON u.user_id = m.central_member_id WHERE m.site_id = ?`;

/** GET /users/:userId */
async function user(site, { userId }) {
  const r = (await db.query(`${USERS} AND m.source_member_id = ?`, [site.site_id, String(userId)]))[0];
  if (!r) return null;
  const photos = await db.query(
    `SELECT s.source_record_id AS id, p.status, p.user_profile_images AS file FROM sync_record_map s JOIN user_profile_images p ON p.id = s.central_record_id
      WHERE s.site_id = ? AND s.kind = 'photo' AND p.user_ID = ? ORDER BY p.id`,
    [site.site_id, r.central_member_id]
  );
  const documents = {};
  for (const [kind, name] of [['idproof', 'idProof'], ['salaryslip', 'salarySlip'], ['horoscope', 'horoscope']]) {
    // eslint-disable-next-line no-await-in-loop
    const d = (await db.query(
      `SELECT s.source_record_id AS id, CAST(x.status AS UNSIGNED) AS status, x.review_status FROM sync_record_map s JOIN ${DOCUMENTS[kind].table} x ON x.id = s.central_record_id AND x.ID_image = s.file_name
        WHERE s.site_id = ? AND s.kind = ? AND x.user_ID = ? LIMIT 1`,
      [site.site_id, kind, r.central_member_id]
    ))[0];
    documents[name] = d ? { documentId: d.id, status: Number(d.status) === 1 ? 'approved' : d.review_status === 'rejected' ? 'rejected' : 'pending' } : null;
  }
  return {
    user: {
      ...userView(r),
      photos: photos.map((p) => ({ photoId: p.id, status: p.status === 'reject' ? 'rejected' : p.status, isProfilePhoto: p.file === r.user_profile_image })),
      documents,
    },
  };
}

/** GET /users?limit=&cursor= : every member of the website, oldest first. */
async function users(site, params, q) {
  const limit = page(q);
  const rows = await db.query(`${USERS} AND m.id > ? ORDER BY m.id LIMIT ${limit + 1}`, [site.site_id, Math.max(0, Math.floor(Number(q.cursor)) || 0)]);
  const items = rows.slice(0, limit);
  return { users: items.map(userView), nextCursor: rows.length > limit ? String(items[items.length - 1].id) : null };
}

const EVENTS = `SELECT event_id, event_type, CAST(version AS CHAR) AS version, source_member_id, source_record_id, result, error_code, attempts,
    CAST(received_at AS CHAR) AS received_at, CAST(updated_at AS CHAR) AS updated_at FROM sync_inbox WHERE site_id = ?`;
const RETRY = new Set(['TEMPORARY_FAILURE']);
const eventView = (r) => ({
  eventId: r.event_id, activity: r.event_type, version: Number(r.version), userId: r.source_member_id, recordId: r.source_record_id, result: r.result,
  errorCode: r.error_code, retry: r.result === 'failed' || RETRY.has(r.error_code), attempts: Number(r.attempts), updatedAt: iso(r.updated_at || r.received_at),
});

/** GET /events/:eventId */
async function event(site, { eventId }) {
  if (!UUID.test(eventId)) return null;
  const r = (await db.query(`${EVENTS} AND event_id = ?`, [site.site_id, eventId.toLowerCase()]))[0];
  return r ? { event: eventView(r) } : null;
}

/** GET /events?result=failed&userId=&limit=&page= : newest first. */
async function events(site, params, q) {
  const limit = page(q);
  const n = Math.max(1, Math.floor(Number(q.page)) || 1);
  const where = [];
  const args = [site.site_id];
  if (q.result === 'failed') where.push("result NOT IN ('applied', 'unchanged', 'stale')");
  else if (q.result === 'applied') where.push("result IN ('applied', 'unchanged')");
  if (typeof q.userId === 'string' && q.userId) {
    where.push('source_member_id = ?');
    args.push(q.userId.slice(0, 100));
  }
  const rows = await db.query(`${EVENTS}${where.map((w) => ` AND ${w}`).join('')} ORDER BY received_at DESC, version DESC, event_id LIMIT ${limit + 1} OFFSET ${(n - 1) * limit}`, args);
  return { events: rows.slice(0, limit).map(eventView), page: n, hasMore: rows.length > limit };
}

module.exports = { user, users, event, events };

'use strict';

/**
 * Admin → Approve → Success Story (/approve/successstotyapprovel-page). JWT + admin only.
 *
 *   POST /admin/successStories          { search?, status?, from?, to?, sort?, dir?, offset?, limit? }
 *                                        → { data, total, summary, features }
 *   POST /admin/successStories/detail   { storyId } → { story, history, features }
 *   POST /admin/successStories/review   { storyId, action: approve | reject | publish | unpublish, reason? }
 *   POST /admin/successStories/save     { id?, login_name, partner_name, login_id?, partner_id?, marriage_date,
 *                                          ring_exchange_date?, how_we_met?, the_proposal?, our_wedding_day?,
 *                                          life_after_marriage?, wedding_photo? (data URL) }
 *   POST /admin/successStories/delete   { storyId }
 *
 * Rules (services/successStoryService.js has the status meanings):
 *   - approve publishes the story (as the old "View & Approve" did); reject needs a reason, keeps it
 *     off the website, and needs the review migration;
 *   - unpublish takes an approved story off the website, publish puts it back;
 *   - an admin edit keeps the story's approval and publication as they are; a new photo replaces the
 *     shown one (the old file is kept on disk), no photo keeps the current one;
 *   - delete removes the story row, exactly as the old Delete button did (the photo file is kept);
 *   - every change locks the row in a transaction and refuses a story that is already in the
 *     requested state, and writes one admin_activity_log row (target "story:<id>").
 */
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { logTableExists } = require('../middleware/adminAudit');
const svc = require('../services/successStoryService');
const centralOutbox = require('../services/centralSync/outbox');

const { TABLE } = svc;
const SORTS = { submitted: 'id', marriage: 'marriage_date', name: 'login_name', status: 'approval_status' };
const FILTERS = ['pending', 'approved', 'rejected', 'published', 'unpublished'];
const MAX_LIMIT = 100;
const REASON_MIN = 5;
const REASON_MAX = 500;

const ok = (res, message, extra = {}) => send(res, { status: true, success: true, message, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });

class Refused extends Error {}

const positiveInt = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const features = (review) => ({ reject: review, partnerId: review, separatePublish: review });

function baseSql(review, withText = false) {
  const texts = withText
    ? 's.how_we_met, s.the_proposal, s.our_wedding_day, s.life_after_marriage,'
    : `LEFT(COALESCE(NULLIF(TRIM(s.life_after_marriage), ''), NULLIF(TRIM(s.how_we_met), ''), NULLIF(TRIM(s.our_wedding_day), ''),
                     NULLIF(TRIM(s.the_proposal), '')), 180) AS preview,`;
  return `SELECT s.id, NULLIF(TRIM(s.login_id), '') AS login_id, ${review ? "NULLIF(TRIM(s.partner_id), '')" : 'NULL'} AS partner_id,
                 s.login_name, s.partner_name, s.marriage_date, s.ring_exchange_date, s.created_At, s.wedding_photo,
                 ${texts}
                 ${svc.approvalSql(review)} AS approval_status, CAST(s.status AS UNSIGNED) AS published,
                 ${review ? 's.review_note, s.reviewed_by, s.reviewed_at' : 'NULL AS review_note, NULL AS reviewed_by, NULL AS reviewed_at'},
                 lu.user_gender AS login_gender, lu.user_profile_image AS login_photo, (lu.user_id IS NOT NULL) AS login_exists,
                 pu.user_gender AS partner_gender, pu.user_profile_image AS partner_photo, (pu.user_id IS NOT NULL) AS partner_exists
            FROM ${TABLE} s
            LEFT JOIN user_info lu ON lu.user_id = NULLIF(TRIM(s.login_id), '')
            LEFT JOIN user_info pu ON pu.user_id = ${review ? "NULLIF(TRIM(s.partner_id), '')" : 'NULL'}`;
}

const g = (v) => String(v || '').trim().toLowerCase();

/** The two people of a story; bride / groom when a gender is known. */
function people(r) {
  const submitter = { role: 'submitter', name: r.login_name || null, id: r.login_id || null, gender: r.login_gender || null, photo: r.login_photo || null, exists: Number(r.login_exists) === 1 };
  const partner = { role: 'partner', name: r.partner_name || null, id: r.partner_id || null, gender: r.partner_gender || null, photo: r.partner_photo || null, exists: Number(r.partner_exists) === 1 };
  let bride = null;
  let groom = null;
  if (g(submitter.gender) === 'female' || g(partner.gender) === 'male') [bride, groom] = [submitter, partner];
  else if (g(submitter.gender) === 'male' || g(partner.gender) === 'female') [bride, groom] = [partner, submitter];
  return { submitter, partner, bride, groom };
}

const dateOnly = (v) => {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  return String(v).slice(0, 10);
};

function shape(r, withText = false) {
  const out = {
    id: Number(r.id),
    ...people(r),
    marriage_date: dateOnly(r.marriage_date),
    ring_exchange_date: dateOnly(r.ring_exchange_date),
    submitted_at: r.created_At || null,
    photo: r.wedding_photo || null,
    approval_status: r.approval_status,
    published: Number(r.published) === 1,
    review_note: r.review_note || null,
    reviewed_by: r.reviewed_by ? String(r.reviewed_by).replace(/^site:/, '') : null,
    reviewed_at: r.reviewed_at || null,
  };
  if (withText) for (const f of svc.TEXT_FIELDS) out[f] = r[f] || '';
  else out.preview = r.preview || '';
  return out;
}

async function summaryOf(review) {
  const rows = await db.query(
    `SELECT ${svc.approvalSql(review)} AS a, CAST(s.status AS UNSIGNED) AS p, COUNT(*) AS n FROM ${TABLE} s GROUP BY a, p`
  );
  const out = { total: 0, pending: 0, approved: 0, rejected: 0, published: 0, unpublished: 0 };
  for (const r of rows) {
    const n = Number(r.n);
    out.total += n;
    out[r.a] += n;
    if (Number(r.p) === 1) out.published += n;
    else if (r.a === 'approved') out.unpublished += n;
  }
  return out;
}

const DAY = (v) => svc.validDate(v);

// ------------------------------------------------------------------ list / detail

async function list(req, res) {
  const input = req.input || {};
  const review = await svc.reviewReady();
  const where = [];
  const params = [];

  const status = String(opt(input, 'status', 'all') || 'all');
  if (FILTERS.includes(status)) {
    if (status === 'published') where.push('t.published = 1');
    else if (status === 'unpublished') where.push("t.published = 0 AND t.approval_status = 'approved'");
    else {
      where.push('t.approval_status = ?');
      params.push(status);
    }
  }
  const search = String(opt(input, 'search', '') || '').trim().slice(0, 100);
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push('(t.login_name LIKE ? OR t.partner_name LIKE ? OR t.login_id LIKE ? OR t.partner_id LIKE ?)');
    params.push(like, like, like, like);
  }
  const from = DAY(opt(input, 'from'));
  const to = DAY(opt(input, 'to'));
  if (from) {
    where.push('t.created_At >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    where.push('t.created_At <= ?');
    params.push(`${to} 23:59:59`);
  }

  const sortCol = SORTS[String(opt(input, 'sort', 'submitted'))] || SORTS.submitted;
  const dir = String(opt(input, 'dir', 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(positiveInt(opt(input, 'limit')) || 10, MAX_LIMIT);
  const offset = Math.max(0, Number.parseInt(opt(input, 'offset', 0), 10) || 0);

  const from_ = `FROM (${baseSql(review)}) t ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
  const [rows, count, summary] = await Promise.all([
    db.query(`SELECT t.* ${from_} ORDER BY t.${sortCol} ${dir}, t.id DESC LIMIT ${limit} OFFSET ${offset}`, params),
    db.query(`SELECT COUNT(*) AS n ${from_}`, params),
    summaryOf(review),
  ]);
  return ok(res, 'OK', { data: rows.map((r) => shape(r)), total: Number(count[0].n), summary, features: features(review) });
}

async function detail(req, res) {
  const storyId = positiveInt(opt(req.input, 'storyId'));
  if (!storyId) return fail(res, 'Invalid story.');
  const review = await svc.reviewReady();
  const rows = await db.query(`SELECT t.* FROM (${baseSql(review, true)}) t WHERE t.id = ?`, [storyId]);
  if (!rows.length) return fail(res, 'This success story no longer exists. The list has been refreshed.');
  let history = [];
  if (await logTableExists()) {
    history = await db.query(
      'SELECT admin_user_id, action_type, created_at FROM admin_activity_log WHERE table_name = ? AND target_user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30',
      [TABLE, `story:${storyId}`]
    );
  }
  return ok(res, 'OK', { story: shape(rows[0], true), history, features: features(review) });
}

// ------------------------------------------------------------------ changes

async function audit(req, type, storyId) {
  try {
    if (!(await logTableExists())) return;
    await db.query(
      'INSERT INTO admin_activity_log (admin_user_id, admin_role, action, action_type, table_name, target_user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [adminId(req), req.auth.role ? String(req.auth.role).slice(0, 50) : null, '/admin/successStories', type, TABLE, `story:${storyId}`]
    );
  } catch (e) {
    logger.warn(`admin activity log not written: ${e.message}`);
  }
}

const adminId = (req) => String((req.auth && req.auth.user_id) || 'unknown').slice(0, 100);

async function run(res, fn) {
  try {
    return await db.transaction(fn);
  } catch (e) {
    if (e instanceof Refused) {
      fail(res, e.message);
      return null;
    }
    throw e;
  }
}

async function lock(tx, storyId, review) {
  const rows = await tx.query(
    `SELECT s.id, s.login_id, s.login_name, s.partner_name, CAST(s.status AS UNSIGNED) AS published, ${svc.approvalSql(review)} AS approval_status
       FROM ${TABLE} s WHERE s.id = ? FOR UPDATE`,
    [storyId]
  );
  if (!rows.length) throw new Refused('This success story no longer exists. The list has been refreshed.');
  return rows[0];
}

const ACTIONS = {
  approve: { label: 'Approve Story', done: 'Story approved and published on the website.' },
  reject: { label: 'Reject Story', done: 'Story rejected. It is not shown on the website.' },
  publish: { label: 'Publish Story', done: 'Story published on the website.' },
  unpublish: { label: 'Unpublish Story', done: 'Story removed from the website.' },
};

async function reviewStory(req, res) {
  const storyId = positiveInt(opt(req.input, 'storyId'));
  const action = String(opt(req.input, 'action', ''));
  if (!storyId || !ACTIONS[action]) return fail(res, 'Invalid story or action.');
  const review = await svc.reviewReady();
  const reason = svc.cleanText(opt(req.input, 'reason', ''), REASON_MAX + 1);
  if (action === 'reject') {
    if (!review) return fail(res, 'Rejecting needs the database update database/migrations/20261220_success_story_review.sql. Please ask the administrator to run it.');
    if (reason.length < REASON_MIN) return fail(res, `Please enter a rejection reason of at least ${REASON_MIN} characters.`);
    if (reason.length > REASON_MAX) return fail(res, `The rejection reason can be at most ${REASON_MAX} characters.`);
  }
  const who = adminId(req);

  const out = await run(res, async (tx) => {
    const s = await lock(tx, storyId, review);
    const published = Number(s.published) === 1;
    if (action === 'approve') {
      if (s.approval_status === 'approved') throw new Refused(published ? 'This story is already approved and published.' : 'This story is already approved. Use Publish to show it on the website again.');
      await tx.query(
        `UPDATE ${TABLE} SET status = 1${review ? ", review_status = 'approved', review_note = NULL, reviewed_by = ?, reviewed_at = NOW()" : ''} WHERE id = ?`,
        review ? [who, storyId] : [storyId]
      );
    } else if (action === 'reject') {
      if (s.approval_status !== 'pending') throw new Refused(`This story has already been ${s.approval_status}.`);
      await tx.query(`UPDATE ${TABLE} SET status = 0, review_status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`, [reason, who, storyId]);
    } else if (action === 'publish') {
      if (published) throw new Refused('This story is already published.');
      if (review && s.approval_status !== 'approved') throw new Refused('Only an approved story can be published. Approve it first.');
      await tx.query(`UPDATE ${TABLE} SET status = 1${review ? ', reviewed_by = ?, reviewed_at = NOW()' : ''} WHERE id = ?`, review ? [who, storyId] : [storyId]);
    } else {
      if (!published) throw new Refused('This story is not published.');
      // a story published before the migration keeps its approval when it is taken down
      await tx.query(`UPDATE ${TABLE} SET status = 0${review ? ", review_status = COALESCE(review_status, 'approved'), reviewed_by = ?, reviewed_at = NOW()" : ''} WHERE id = ?`, review ? [who, storyId] : [storyId]);
    }
    // approved story (and whether it is shown) is shared with the central platform
    if (action !== 'reject' && s.login_id) {
      await centralOutbox.record(tx, { type: 'SUCCESS_STORY_APPROVED', userId: s.login_id, sourceTable: TABLE, sourceId: storyId, req });
    }
    return s;
  });
  if (!out) return undefined;
  await audit(req, ACTIONS[action].label, storyId);
  return ok(res, ACTIONS[action].done, { id: storyId });
}

/** Validated values of the edit form, or { error }. */
async function readForm(input, review) {
  const v = {
    login_name: svc.cleanText(opt(input, 'login_name', ''), svc.NAME_MAX),
    partner_name: svc.cleanText(opt(input, 'partner_name', ''), svc.NAME_MAX),
    marriage_date: svc.validDate(opt(input, 'marriage_date')),
    ring_exchange_date: svc.validDate(opt(input, 'ring_exchange_date')),
  };
  for (const f of svc.TEXT_FIELDS) v[f] = svc.cleanText(opt(input, f, ''));
  if (!v.login_name || !v.partner_name) return { error: 'Please enter both names.' };
  if (!v.marriage_date) return { error: 'Please enter a valid marriage date.' };
  if (v.marriage_date > svc.today()) return { error: 'The marriage date cannot be in the future.' };
  if (opt(input, 'ring_exchange_date') && !v.ring_exchange_date) return { error: 'Please enter a valid ring exchange date.' };
  if (v.ring_exchange_date && v.ring_exchange_date > v.marriage_date) return { error: 'The ring exchange date cannot be after the marriage date.' };
  if (!svc.TEXT_FIELDS.some((f) => v[f])) return { error: 'Please enter the story.' };

  const ids = { login_id: svc.cleanText(opt(input, 'login_id', ''), 100) || null };
  if (review) ids.partner_id = svc.cleanText(opt(input, 'partner_id', ''), 100) || null;
  for (const [k, id] of Object.entries(ids)) {
    if (id && !(await svc.memberExists(id))) return { error: `No member has the profile ID ${id}.` };
    v[k] = id;
  }
  if (v.login_id && v.partner_id && v.login_id.toUpperCase() === v.partner_id.toUpperCase()) return { error: 'The two profile IDs must be different.' };
  return { v };
}

async function save(req, res) {
  const input = req.input || {};
  const review = await svc.reviewReady();
  const raw = opt(input, 'id');
  const id = raw === null || raw === undefined || raw === '' ? null : positiveInt(raw);
  if (raw !== null && raw !== undefined && raw !== '' && !id) return fail(res, 'Invalid story.');
  const form = await readForm(input, review);
  if (form.error) return fail(res, form.error);
  const values = form.v;

  const photoIn = opt(input, 'wedding_photo', '');
  let photo = null;
  if (typeof photoIn === 'string' && photoIn.startsWith('data:')) {
    const saved = await svc.savePhoto(photoIn);
    if (saved.error) return fail(res, saved.error);
    photo = saved.file;
  } else if (!id) {
    return fail(res, 'Please choose a wedding photo.');
  }
  if (photo) values.wedding_photo = photo;

  if (!id) {
    values.created_At = svc.nowText();
    const cols = Object.keys(values);
    const r = await db.query(`INSERT INTO ${TABLE} (${cols.join(', ')}, status) VALUES (${cols.map(() => '?').join(', ')}, 0)`, cols.map((c) => values[c]));
    await audit(req, 'Add Story', r.insertId);
    return ok(res, 'Story added. It is waiting for approval.', { id: r.insertId });
  }

  const out = await run(res, async (tx) => {
    await lock(tx, id, review);
    const cols = Object.keys(values);
    await tx.query(`UPDATE ${TABLE} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => values[c]), id]);
    return true;
  });
  if (!out) return undefined;
  await audit(req, 'Edit Story', id);
  return ok(res, 'Story updated.', { id });
}

async function remove(req, res) {
  const storyId = positiveInt(opt(req.input, 'storyId'));
  if (!storyId) return fail(res, 'Invalid story.');
  const review = await svc.reviewReady();
  const out = await run(res, async (tx) => {
    await lock(tx, storyId, review);
    await tx.query(`DELETE FROM ${TABLE} WHERE id = ?`, [storyId]);
    return true;
  });
  if (!out) return undefined;
  await audit(req, 'Delete Story', storyId);
  return ok(res, 'Story deleted.', { id: storyId });
}

/** Total / pending / approved / rejected / published (admin home page). */
const counts = async () => summaryOf(await svc.reviewReady());

module.exports = { list, detail, reviewStory, save, remove, counts };

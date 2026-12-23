'use strict';

/**
 * Port of successStoryConlroller::successStory.
 * Members submit stories (id empty -> insert, unpublished, needs a sign-in). Editing an existing
 * story (id > 0) also publishes it (status = 1), so that branch needs an admin token.
 * Photos and text are checked in services/successStoryService.js.
 */
const db = require('../config/database');
const php = require('../utils/php');
const { send } = require('../utils/response');
const { rawObj } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');
const svc = require('../services/successStoryService');

const FIELDS = ['life_after_marriage', 'login_name', 'marriage_date', 'our_wedding_day', 'partner_name', 'ring_exchange_date', 'the_proposal', 'how_we_met'];

/** PHP 8 `$id > 0` */
function greaterThanZero(id) {
  if (typeof id === 'number') return id > 0;
  if (typeof id === 'boolean') return id;
  if (php.isNumericString(String(id))) return Number(id) > 0;
  return String(id) > '0';
}

async function insertStory(values, extra = {}) {
  const row = { ...values, ...extra };
  const cols = Object.keys(row);
  const r = await db.query(
    `INSERT INTO success_story_by_user (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((c) => row[c])
  );
  return r.affectedRows > 0;
}

async function updateStory(id, values, extra) {
  const row = { ...values, ...extra };
  const cols = Object.keys(row);
  const r = await db.query(`UPDATE success_story_by_user SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => row[c]), id]);
  return r.changedRows > 0;
}

/** Profile id of the signed-in member (the token holds the profile id, e-mail or phone). */
async function memberProfileId(req) {
  const login = req.auth ? req.auth.user_id : undefined;
  if (login === undefined || login === null || login === '') return null;
  const rows = await db.query('SELECT auth_ID FROM auth_user WHERE auth_ID = ? OR auth_email = ? OR auth_phone_no = ? LIMIT 1', [login, login, login]);
  return rows.length ? rows[0].auth_ID : null;
}

/**
 * New story from /add_success_story (or an admin). Saved unpublished (status 0) for review.
 * The submitter comes from the token, never from the body; the partner profile ID (`dta` on the
 * member form) is stored when the review migration is in place.
 */
async function submitStory(req, res, data, get) {
  if (!req.auth) return send(res, { success: false, message: 'Please sign in to share your story.' }, 401);
  const admin = isAdmin(req);
  const loginId = admin ? svc.cleanText(get('login_id'), 100) || null : await memberProfileId(req);
  if (!admin && !loginId) return send(res, { success: false, message: 'Unauthorized Access' }, 403);
  const review = await svc.reviewReady();

  if (loginId) {
    const open = await db.query(
      `SELECT 1 FROM ${svc.TABLE} WHERE login_id = ? AND status = 0${review ? ' AND review_status IS NULL' : ''} LIMIT 1`,
      [loginId]
    );
    if (open.length) return send(res, { success: false, message: 'Your success story is already waiting for review. We will publish it once it is approved.' });
  }

  const values = {
    login_name: svc.cleanText(get('login_name'), svc.NAME_MAX),
    partner_name: svc.cleanText(get('partner_name'), svc.NAME_MAX),
    marriage_date: svc.validDate(get('marriage_date')),
    ring_exchange_date: svc.validDate(get('ring_exchange_date')),
    how_we_met: svc.cleanText(get('how_we_met')),
    the_proposal: svc.cleanText(get('the_proposal')),
    our_wedding_day: svc.cleanText(get('our_wedding_day') || get('our_edding_day')),
    life_after_marriage: svc.cleanText(get('life_after_marriage')),
  };
  if (!values.login_name || !values.partner_name) return send(res, { success: false, message: 'Please enter both names.' });
  if (!values.marriage_date || values.marriage_date > svc.today()) return send(res, { success: false, message: 'Please enter a valid marriage date.' });
  if (values.ring_exchange_date && values.ring_exchange_date > values.marriage_date) {
    return send(res, { success: false, message: 'The ring exchange date cannot be after the marriage date.' });
  }
  if (!svc.TEXT_FIELDS.some((f) => values[f])) return send(res, { success: false, message: 'Please write your story.' });

  const extra = { login_id: loginId || '', created_At: svc.nowText() };
  if (review) {
    const partnerId = svc.cleanText(get('partner_id') || get('dta'), 100);
    if (partnerId) {
      if (loginId && partnerId.toUpperCase() === String(loginId).toUpperCase()) return send(res, { success: false, message: 'Please enter your partner\'s profile ID, not your own.' });
      if (!(await svc.memberExists(partnerId))) return send(res, { success: false, message: `No member has the profile ID ${partnerId}.` });
      extra.partner_id = partnerId;
    }
  }
  const saved = await svc.savePhoto(get('wedding_photo'));
  if (saved.error) return send(res, { success: false, message: saved.error });
  const ok = await insertStory(values, { ...extra, wedding_photo: saved.file });
  return send(res, ok ? { success: true, message: 'Data inserted successfully' } : { success: false, message: 'Data not inserted successfully' });
}

async function successStory(req, res) {
  const data = rawObj(req);
  const get = (k) => (data && typeof data === 'object' && data[k] !== undefined && data[k] !== null ? data[k] : '');
  const id = get('id');

  // no id (or id <= 0): a new story, always reviewed before it is shown
  if (php.looseEquals(id, '') || !greaterThanZero(id)) return submitStory(req, res, data, get);

  // id > 0: the old admin edit, which also publishes the story (kept for older admin builds;
  // the admin page now uses /admin/successStories/save)
  if (!isAdmin(req)) return send(res, { error: 'Token not provided' }, 401);
  const values = {
    life_after_marriage: svc.cleanText(get('life_after_marriage')),
    login_name: svc.cleanText(get('login_name'), svc.NAME_MAX),
    marriage_date: get('marriage_date'),
    our_wedding_day: svc.cleanText(get('our_wedding_day') || get('our_edding_day')),
    partner_name: svc.cleanText(get('partner_name'), svc.NAME_MAX),
    ring_exchange_date: get('ring_exchange_date'),
    the_proposal: svc.cleanText(get('the_proposal')),
    how_we_met: svc.cleanText(get('how_we_met')),
  };
  const photo = get('wedding_photo');
  const hasExistingFile = typeof photo === 'string' && photo.includes('.') && !photo.startsWith('data:');
  if (hasExistingFile) {
    const ok = await updateStory(id, values, { status: 1 });
    return send(res, ok ? { success: true, message: 'Data Updated successfully' } : { success: false, message: 'Data not inserted successfully' });
  }
  const saved = await svc.savePhoto(photo);
  if (saved.error) return send(res, { success: false, message: saved.error });
  const ok = await updateStory(id, values, { wedding_photo: saved.file, status: 1 });
  return send(res, ok ? { success: true, message: 'Data inserted successfully' } : { success: false, message: 'Data not inserted successfully' });
}

module.exports = { successStory, FIELDS };

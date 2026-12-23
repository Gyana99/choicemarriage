'use strict';

/**
 * Shared rules for success stories (table success_story_by_user), used by the member submission
 * (POST /successStory), the admin page (/admin/successStories*) and the public read.
 *
 * Meaning of the columns:
 *   status = 1     the story is published: the website shows it (/success_story, home page)
 *   review_status  'approved' | 'rejected' | NULL (waiting); needs 20261220_success_story_review.sql
 *   partner_id     partner profile ID chosen on the member form; same migration
 *
 * Approval status shown to the admin:
 *   rejected = review_status 'rejected'
 *   approved = review_status 'approved', or published (stories published before the migration)
 *   pending  = anything else
 */
const db = require('../config/database');
const storage = require('./fileStorageService');
const php = require('../utils/php');
const { columnsExist } = require('../helpers/optionalColumns');

const TABLE = 'success_story_by_user';
const REVIEW_COLUMNS = ['partner_id', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at'];
const PHOTO_FOLDER = 'successstory';
const PHOTO_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const NAME_MAX = 100;
const TEXT_MAX = 5000;

/** Columns the public website may read. */
const PUBLIC_COLUMNS = [
  'id', 'login_name', 'partner_name', 'ring_exchange_date', 'marriage_date', 'how_we_met',
  'the_proposal', 'our_wedding_day', 'life_after_marriage', 'wedding_photo', 'created_At', 'status',
];

const TEXT_FIELDS = ['how_we_met', 'the_proposal', 'our_wedding_day', 'life_after_marriage'];

async function reviewReady() {
  return columnsExist(TABLE, REVIEW_COLUMNS);
}

/** SQL for the approval status of story alias `s`. */
function approvalSql(review) {
  return review
    ? "CASE WHEN s.review_status = 'rejected' THEN 'rejected' WHEN s.review_status = 'approved' OR CAST(s.status AS UNSIGNED) = 1 THEN 'approved' ELSE 'pending' END"
    : "CASE WHEN CAST(s.status AS UNSIGNED) = 1 THEN 'approved' ELSE 'pending' END";
}

/** WHERE condition (no alias) for "waiting for the admin", used by the dashboard. */
async function pendingCondition() {
  return (await reviewReady()) ? 'status = 0 AND review_status IS NULL' : 'status = 0';
}

/**
 * Plain text for the database: no HTML tags, no control characters (newlines kept), trimmed and
 * cut to `max`. Angular escapes on display as well; this keeps the stored text clean everywhere
 * (e-mails, exports, other clients).
 */
function cleanText(v, max = TEXT_MAX) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/<[^>]*>?/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, max);
}

/** 'YYYY-MM-DD' that is a real calendar date, else null. */
function validDate(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

const today = () => new Date().toISOString().slice(0, 10);

/** MySQL DATETIME text for created_At (a VARCHAR column). */
function nowText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Checks and stores a photo sent as a data URL. Returns { file } or { error } (a message for the
 * user). Only JPG, PNG and WebP up to 5 MB whose bytes really are that image type.
 */
async function savePhoto(dataUri) {
  if (typeof dataUri !== 'string' || !dataUri.startsWith('data:')) return { error: 'Please choose a wedding photo.' };
  const type = String(dataUri.slice(5, dataUri.indexOf(';')).split('/')[1] || '').toLowerCase();
  if (!PHOTO_TYPES.has(type)) return { error: 'The photo must be a JPG, PNG or WebP image.' };
  const parsed = storage.parseDataUri(dataUri);
  if (!parsed) return { error: 'The photo could not be read. Please choose another JPG, PNG or WebP image.' };
  if (parsed.buffer.length > MAX_PHOTO_BYTES) return { error: 'The photo is larger than 5 MB. Please choose a smaller one.' };
  const name = `${php.uniqid()}.${type === 'jpeg' ? 'jpeg' : type}`;
  if (!(await storage.writeFile(PHOTO_FOLDER, name, parsed.buffer))) return { error: 'The photo could not be saved. Please try again.' };
  return { file: name };
}

/** Does a member profile with this id exist? */
async function memberExists(id) {
  if (!id) return false;
  const rows = await db.query('SELECT 1 FROM user_info WHERE user_id = ? LIMIT 1', [id]);
  return rows.length > 0;
}

module.exports = {
  TABLE,
  PHOTO_FOLDER,
  PUBLIC_COLUMNS,
  TEXT_FIELDS,
  NAME_MAX,
  TEXT_MAX,
  reviewReady,
  approvalSql,
  pendingCondition,
  cleanText,
  validDate,
  today,
  nowText,
  savePhoto,
  memberExists,
};

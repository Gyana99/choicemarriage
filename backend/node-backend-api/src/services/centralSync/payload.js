'use strict';

/**
 * Builds the data of an outbox event from this website's database when it is sent (a retry always
 * sends the current approved data; the receiver's version check keeps older events from
 * overwriting newer ones). Only approved data is read: a photo or document that is no longer
 * approved, or a story that is no longer approved, is not sent (Skip).
 *
 * Files travel inside the event (base64 + SHA-256), read from this website's own storage
 * (UPLOAD_PATH), so no file has to be public for the central platform to fetch it.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config/environment');
const db = require('../../config/database');
const storage = require('../fileStorageService');
const { PROFILE_FIELDS, RELIGION_FIELDS, EDUCATION_FIELDS } = require('./events');

class Skip extends Error {}

const one = async (sql, params) => (await db.query(sql, params))[0] || null;
const text = (v) => (v === null || v === undefined ? null : String(v));

/** Columns of a local table that exist (the receiver ignores columns the central side lacks). */
async function pick(row, fields) {
  const out = {};
  if (!row) return out;
  for (const f of fields) if (Object.prototype.hasOwnProperty.call(row, f)) out[f] = row[f] === undefined ? null : row[f];
  return out;
}

/** A stored file as { name, ext, sha256, size, data } or { name, missing: true }. */
function fileOf(folder, name) {
  const base = path.basename(String(name || ''));
  if (!base) return null;
  let full;
  try {
    full = folder ? storage.safePath(folder, base) : storage.safePath(base);
  } catch (e) {
    return { name: base, missing: true };
  }
  if (!fs.existsSync(full)) return { name: base, missing: true };
  const buf = fs.readFileSync(full);
  if (buf.length > config.centralSync.maxFileBytes) return { name: base, missing: true, tooLarge: true, size: buf.length };
  return {
    name: base,
    ext: path.extname(base).slice(1).toLowerCase(),
    size: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    data: buf.toString('base64'),
  };
}

async function member(userId) {
  const [auth, info, religion, education] = await Promise.all([
    one('SELECT auth_email, auth_phone_no, auth_password, auth_name FROM auth_user WHERE auth_ID = ? LIMIT 1', [userId]),
    one('SELECT * FROM user_info WHERE user_id = ? LIMIT 1', [userId]),
    one('SELECT * FROM user_religion WHERE user_ID = ? LIMIT 1', [userId]),
    one('SELECT * FROM user_education_occupations WHERE user_ID = ? LIMIT 1', [userId]),
  ]);
  if (!auth || !info) throw new Skip('the member no longer exists on this website');
  return { auth, info, religion, education };
}

/** Everything a new central profile needs (registration / first approved event). */
async function registration(userId) {
  const { auth, info, religion, education } = await member(userId);
  return {
    account: {
      email: text(auth.auth_email),
      phone: text(auth.auth_phone_no),
      // the stored login hash (never the typed password) so the member can sign in centrally
      password_hash: text(auth.auth_password),
      name: text(auth.auth_name),
    },
    contact: {
      gender: text(info.user_gender),
      email: text(info.user_email),
      phone: text(info.user_phone_no),
      country_code: text(info.country_code),
      whatsapp: text(info.user_whatsapp_no),
      whatsapp_code: text(info.whats_app_c_code),
    },
    status: info.user_status === 'Approved' ? 'Approved' : 'Pending',
    profile: await pick(info, PROFILE_FIELDS),
    religion: await pick(religion, RELIGION_FIELDS),
    education: education ? await pick(education, EDUCATION_FIELDS) : null,
  };
}

const BUILDERS = {
  MEMBER_REGISTERED: (e) => registration(e.user_id),
  MEMBER_APPROVED: (e) => registration(e.user_id),
  PROFILE_UPDATED: async (e) => {
    const { info, religion, education } = await member(e.user_id);
    return {
      profile: await pick(info, PROFILE_FIELDS),
      religion: await pick(religion, RELIGION_FIELDS),
      education: education ? await pick(education, EDUCATION_FIELDS) : null,
    };
  },
  ACCOUNT_INFORMATION_UPDATED: (e) => BUILDERS.PROFILE_UPDATED(e),
  GENDER_UPDATED: async (e) => ({ gender: text((await member(e.user_id)).info.user_gender) }),
  EMAIL_UPDATED: async (e) => {
    const { auth, info } = await member(e.user_id);
    return { email: text(info.user_email || auth.auth_email) };
  },
  MOBILE_UPDATED: async (e) => {
    const { auth, info } = await member(e.user_id);
    return { phone: text(auth.auth_phone_no || info.user_phone_no), country_code: text(info.country_code) };
  },
  WHATSAPP_UPDATED: async (e) => {
    const { info } = await member(e.user_id);
    return { whatsapp: text(info.user_whatsapp_no), whatsapp_code: text(info.whats_app_c_code) };
  },
  PHOTO_APPROVED: async (e) => {
    const photo = await one("SELECT id, user_ID, user_profile_images AS file, status FROM user_profile_images WHERE id = ? LIMIT 1", [e.source_id]);
    if (!photo || String(photo.user_ID) !== e.user_id) throw new Skip('the photo no longer exists');
    if (String(photo.status) !== 'approved') throw new Skip('the photo is no longer approved');
    const info = await one('SELECT user_profile_image FROM user_info WHERE user_id = ? LIMIT 1', [e.user_id]);
    const base = path.basename(String(photo.file || ''));
    return { photo_id: String(photo.id), is_profile: !!info && path.basename(String(info.user_profile_image || '')) === base, file: fileOf('', base) };
  },
  ID_PROOF_APPROVED: (e) => document(e, 'use_id_upload', 'idproof'),
  HOROSCOPE_APPROVED: (e) => document(e, 'use_horoscope_upload', 'horoscope'),
  SUCCESS_STORY_APPROVED: async (e) => {
    const s = await one('SELECT * FROM success_story_by_user WHERE id = ? LIMIT 1', [e.source_id]);
    if (!s) throw new Skip('the story no longer exists');
    if (s.review_status === 'rejected' || (s.review_status !== 'approved' && Number(s.status) !== 1)) throw new Skip('the story is not approved');
    const fields = ['login_name', 'partner_name', 'ring_exchange_date', 'how_we_met', 'marriage_date', 'the_proposal', 'our_wedding_day', 'life_after_marriage'];
    return {
      story_id: String(s.id),
      published: Number(s.status) === 1,
      story: await pick(s, fields),
      partner_id: text(s.partner_id),
      file: s.wedding_photo ? fileOf('successstory', s.wedding_photo) : null,
    };
  },
  // the profile is removed locally when the request is accepted: what is needed was captured then
  DELETE_REQUEST_ACCEPTED: async (e) => ({ ...(e.snapshot ? JSON.parse(e.snapshot) : {}), deleted: true }),
};

async function document(e, table, folder) {
  const d = await one(`SELECT id, user_ID, ID_image, CAST(status AS UNSIGNED) AS status FROM ${table} WHERE id = ? LIMIT 1`, [e.source_id]);
  if (!d || String(d.user_ID) !== e.user_id) throw new Skip('the document no longer exists');
  if (Number(d.status) !== 1) throw new Skip('the document is no longer verified');
  return { document_id: String(d.id), file: fileOf(folder, d.ID_image) };
}

async function build(e) {
  const fn = BUILDERS[e.event_type];
  if (!fn) throw new Skip(`unknown event ${e.event_type}`);
  return fn(e);
}

module.exports = { build, Skip, fileOf };

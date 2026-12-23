'use strict';

/**
 * One-way integration API: child matrimonial websites -> ChoiceMarriage (docs/integration/).
 *
 * Every request is one event of one of the ACTIVITIES, applied in one transaction:
 *   - website:   site id + API key (sync_site); a website reaches only the members it registered,
 *                because every lookup starts from (site_id, original user id) in sync_member_map;
 *   - duplicate: (site_id, event id) in sync_inbox; a repeated event answers the first result again;
 *   - order:     the record version is compared per member and kind of data (sync_member_state), so a
 *                late, older request never overwrites newer data;
 *   - history:   sync_inbox keeps the outcome of every event, refused ones included.
 *
 * Nothing is ever sent back to a child website except the acknowledgement of its own request.
 * Membership, payment, message and activity tables are not written; the one exception is the
 * default free plan ChoiceMarriage itself gives to every member it approves (memberActivationService).
 *
 * Decisions taken on ChoiceMarriage stay: a photo or document reviewed by a ChoiceMarriage admin, a
 * suspended or removed member and a password changed here are not overruled by a child website.
 */
const crypto = require('crypto');
const path = require('path');
const config = require('../../config/environment');
const db = require('../../config/database');
const logger = require('../../utils/logger');
const php = require('../../utils/php');
const storage = require('../fileStorageService');
const watermark = require('../watermarkService');
const activation = require('../memberActivationService');
const stories = require('../successStoryService');
const { columnsExist } = require('../../helpers/optionalColumns');
const { SECTIONS, ACCOUNT, checkSections, checkColumns, plaintextField, ageOn, clean, plain, blank } = require('./fields');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Original user id: the same characters ChoiceMarriage profile ids and file names allow. */
const USER_ID = /^[A-Za-z0-9_@-]{1,45}$/;
const RECORD_ID = /^[A-Za-z0-9_-]{1,50}$/;
const MD5 = /^[0-9a-f]{32}$/i;
const NO_PHOTO = 'no_profile_picture_found.jpg';

const ACTIVITIES = {
  USER_REGISTER: 'Registration',
  PROFILE_UPDATE: 'Profile update',
  PHOTO_UPLOAD: 'Profile photo upload',
  INITIAL_APPROVAL: 'Initial approval',
  PHOTO_APPROVAL: 'Profile photo approval',
  ID_PROOF_UPLOAD: 'ID proof upload',
  ID_PROOF_APPROVAL: 'ID proof approval',
  SALARY_SLIP_UPLOAD: 'Salary slip upload',
  SALARY_SLIP_APPROVAL: 'Salary slip approval',
  HOROSCOPE_UPLOAD: 'Horoscope upload',
  HOROSCOPE_APPROVAL: 'Horoscope approval',
  VERIFICATION_UPDATE: 'Verification status',
  ACCOUNT_UPDATE: 'Account update',
  CREDENTIAL_UPDATE: 'Password update',
  PHOTO_DELETE: 'Photo deletion',
  ACCOUNT_STATUS: 'Activation or deactivation',
  USER_DELETE: 'Profile deletion',
  DELETE_REQUEST: 'Delete request',
  CHANGE_REQUEST: 'Account change request',
  SUCCESS_STORY: 'Success story',
  SUCCESS_STORY_DELETE: 'Success story deletion',
};

const DOCUMENTS = {
  idproof: { table: 'use_id_upload', folder: 'idproof', name: 'ID proof' },
  salaryslip: { table: 'use_payment_slip_upload', folder: 'paymentslip', name: 'Salary slip' },
  horoscope: { table: 'use_horoscope_upload', folder: 'horoscope', name: 'Horoscope' },
};

/** Activities that carry raw documents or password hashes: closed unless this server accepts them. */
const OPTIONAL = { CREDENTIAL_UPDATE: 'acceptPasswords' };
for (const kind of ['ID_PROOF', 'SALARY_SLIP', 'HOROSCOPE']) for (const step of ['UPLOAD', 'APPROVAL']) OPTIONAL[`${kind}_${step}`] = 'acceptDocuments';

/** A refusal: HTTP status, stable code, message for the child website and, optionally, one for our own log. */
class Refusal extends Error {
  constructor(http, code, message, { fields, log, result } = {}) {
    super(message);
    Object.assign(this, { http, code, fields, log, result: result || (http === 409 ? 'conflict' : 'refused') });
  }
}
const invalid = (fields) => new Refusal(422, 'VALIDATION_FAILED', 'Some fields are not valid.', { fields, log: `Not valid: ${Object.keys(fields).join(', ')}` });

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const reviewer = (site) => `site:${site.site_id}`;
/** Reviewed by a ChoiceMarriage admin (not by a child website). */
const reviewedHere = (row) => Boolean(row.reviewed_by) && !String(row.reviewed_by).startsWith('site:');

// ------------------------------------------------------------------ files

const starts = (buf, ...bytes) => bytes.every((b, i) => buf[i] === b);
/** The type by content; the file name and the declared type are never trusted. */
function typeOf(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (starts(buf, 0xff, 0xd8, 0xff)) return 'jpg';
  if (starts(buf, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (starts(buf, 0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (starts(buf, 0x52, 0x49, 0x46, 0x46) && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (starts(buf, 0x42, 0x4d)) return 'bmp';
  if (starts(buf, 0x25, 0x50, 0x44, 0x46)) return 'pdf';
  return null;
}

let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch (e) {
  sharp = null; // the signature check still applies
}

/** Same rule as the website: images only for photos, images or PDF for documents, at most UPLOAD_MAX_FILE_SIZE_MB. */
async function checkFile(file, { pdf = false } = {}) {
  if (!file || !file.buffer || !file.buffer.length) throw new Refusal(422, 'FILE_REQUIRED', 'The file is missing.');
  const type = typeOf(file.buffer);
  if (!type || (type === 'pdf' && !pdf)) {
    throw new Refusal(415, 'FILE_TYPE_NOT_ALLOWED', pdf ? 'Only JPG, PNG, GIF, WEBP, BMP or PDF files are allowed.' : 'Only JPG, PNG, GIF, WEBP or BMP images are allowed.');
  }
  if (sharp && ['jpg', 'png', 'gif', 'webp'].includes(type)) {
    try {
      const m = await sharp(file.buffer).metadata();
      if (!m.width || !m.height) throw new Error('no size');
    } catch (e) {
      throw new Refusal(415, 'FILE_TYPE_NOT_ALLOWED', 'The file is not a readable image.');
    }
  }
  return { type, sha256: sha256(file.buffer), buffer: file.buffer };
}

async function store(ctx, folder, name, buffer) {
  ctx.written.push([folder, name]); // removed again when the transaction fails
  if (!(await storage.writeFile(folder || '.', name, buffer))) throw new Error('The file could not be stored.');
}

const photoName = (cid) => `${php.md5(`${cid}_${Date.now()}${crypto.randomUUID()}`)}.jpg`; // like /upload
const documentName = (cid, type) => `${cid}${php.uniqid()}${crypto.randomBytes(4).toString('hex')}.${type}`;

// ------------------------------------------------------------------ helpers on one transaction

const first = async (tx, sql, params) => (await tx.query(sql, params))[0] || null;
const columnsOf = (row) => Object.keys(row).map((c) => `\`${c}\``).join(', ');
const insert = (tx, table, row) =>
  tx.query(`INSERT INTO ${table} (${columnsOf(row)}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
const update = (tx, table, key, id, row) =>
  tx.query(`UPDATE ${table} SET ${Object.keys(row).map((c) => `\`${c}\` = ?`).join(', ')} WHERE \`${key}\` = ?`, [...Object.values(row), id]);

const recordOf = (tx, site, kind, id) =>
  first(tx, 'SELECT central_record_id, file_name, file_sha256 FROM sync_record_map WHERE site_id = ? AND kind = ? AND source_record_id = ? FOR UPDATE', [site.site_id, kind, id]);
const mapRecord = (tx, site, kind, sourceId, centralId, name, sha) =>
  tx.query(
    `INSERT INTO sync_record_map (site_id, kind, source_record_id, central_record_id, file_name, file_sha256) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE central_record_id = VALUES(central_record_id), file_name = VALUES(file_name), file_sha256 = VALUES(file_sha256)`,
    [site.site_id, kind, sourceId, String(centralId), name, sha]
  );

/** Refuses a version that is not newer than the last one applied to the same data. */
async function takeVersion(tx, ctx, group) {
  const row = await first(tx, 'SELECT last_version FROM sync_member_state WHERE site_id = ? AND source_member_id = ? AND data_group = ? FOR UPDATE', [ctx.site.site_id, ctx.userId, group]);
  if (row && Number(row.last_version) >= ctx.version) {
    throw new Refusal(409, 'STALE_VERSION', 'The same or a newer version of this record was already applied.', { result: 'stale' });
  }
  await setVersion(tx, ctx, group);
}
const setVersion = (tx, ctx, group) =>
  tx.query(
    `INSERT INTO sync_member_state (site_id, source_member_id, data_group, last_version) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_version = VALUES(last_version)`,
    [ctx.site.site_id, ctx.userId, group, ctx.version]
  );

/** The member this website registered under this id; the map and the profile row are locked. */
async function member(tx, ctx) {
  const map = await first(tx, 'SELECT * FROM sync_member_map WHERE site_id = ? AND source_member_id = ? FOR UPDATE', [ctx.site.site_id, ctx.userId]);
  if (!map) throw new Refusal(404, 'USER_NOT_REGISTERED', 'This user was not registered by your website. Send the registration first.');
  const info = await first(
    tx,
    'SELECT user_id, user_status, CAST(status AS UNSIGNED) AS status, CAST(deleted AS UNSIGNED) AS deleted, user_fname, user_lname, user_profile_image FROM user_info WHERE user_id = ? FOR UPDATE',
    [map.central_member_id]
  );
  ctx.centralId = map.central_member_id;
  if (!info || map.site_status === 'deleted') throw new Refusal(410, 'USER_REMOVED', 'This user no longer exists on ChoiceMarriage.');
  return { id: map.central_member_id, map, info };
}

/** Is this e-mail or mobile number used by any other ChoiceMarriage account? */
async function usedBy(tx, { email, phone }, exceptId = '') {
  if (email) {
    const r = await first(
      tx,
      'SELECT auth_ID AS id FROM auth_user WHERE auth_email = ? AND auth_ID <> ? UNION SELECT user_id FROM user_info WHERE user_email = ? AND user_id <> ? LIMIT 1',
      [email, exceptId, email, exceptId]
    );
    if (r) return { what: 'e-mail', id: r.id };
  }
  if (phone) {
    // a mobile number that equals somebody's profile id would make the login ambiguous too
    const r = await first(
      tx,
      'SELECT auth_ID AS id FROM auth_user WHERE (auth_phone_no = ? OR auth_ID = ?) AND auth_ID <> ? UNION SELECT user_id FROM user_info WHERE user_phone_no = ? AND user_id <> ? LIMIT 1',
      [phone, phone, exceptId, phone, exceptId]
    );
    if (r) return { what: 'mobile number', id: r.id };
  }
  return null;
}
const accountConflict = (used) =>
  new Refusal(409, 'ACCOUNT_CONFLICT', 'The e-mail address or mobile number already belongs to another ChoiceMarriage account. Accounts are never merged automatically.', {
    log: `The ${used.what} already belongs to ${used.id}.`,
  });

/**
 * The original user id when it is free here, otherwise a new one (another website may use the same id).
 * An id of digits only could be mistaken for a mobile number at login, so it is always replaced.
 */
async function allocateId(tx, site, sourceId) {
  const free = async (id) =>
    !(await tx.query('SELECT 1 FROM auth_user WHERE auth_ID = ? OR auth_phone_no = ? OR auth_email = ? LIMIT 1', [id, id, id])).length &&
    !(await tx.query('SELECT 1 FROM user_info WHERE user_id = ? LIMIT 1', [id])).length &&
    !(await tx.query('SELECT 1 FROM sync_member_map WHERE central_member_id = ? LIMIT 1', [id])).length;
  if (!/^\d+$/.test(sourceId) && (await free(sourceId))) return sourceId;
  const prefix = `CM${site.site_id.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase()}`;
  for (let i = 0; i < 20; i += 1) {
    const id = `${prefix}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    // eslint-disable-next-line no-await-in-loop
    if (await free(id)) return id;
  }
  throw new Error('Could not allocate a profile id.');
}

/** Writes profile sections: update what was sent, or add the row. */
async function writeSections(tx, id, sections, info) {
  for (const [table, data] of Object.entries(sections)) {
    const section = SECTIONS[table];
    if (table === 'user_info') {
      const row = { ...data };
      if (row.user_dob) row.user_age = ageOn(row.user_dob);
      if ('user_fname' in row || 'user_lname' in row) {
        const name = `${row.user_fname ?? info.user_fname ?? ''} ${row.user_lname ?? info.user_lname ?? ''}`.trim();
        row.user_full_name = name.slice(0, 100);
        await tx.query('UPDATE auth_user SET auth_name = ? WHERE auth_ID = ?', [name.slice(0, 45), id]);
      }
      row.updateon = php.phpDate('Y-m-d H:i:s', new Date(), 'UTC');
      await update(tx, table, section.key, id, row);
      continue;
    }
    const row = table === 'user_partnerpreference' ? { json_data: JSON.stringify({ user_ID: id, ...data.json_data }) } : { ...data };
    if (!section.noCompleted) row.completed = 1;
    if (await first(tx, `SELECT 1 AS x FROM ${table} WHERE \`${section.key}\` = ? LIMIT 1 FOR UPDATE`, [id])) {
      await update(tx, table, section.key, id, row);
    } else {
      for (const c of section.insertRequired || []) if (blank(row[c])) throw invalid({ [`${table}.${c}`]: 'is required the first time this section is sent' });
      await insert(tx, table, { ...(section.insertDefaults || {}), ...row, [section.key]: id });
    }
  }
  // the website's own "all steps done" flag, once every section is there
  const others = Object.entries(SECTIONS).filter(([t]) => t !== 'user_info');
  const all = await first(tx, `SELECT ${others.map(([t, s]) => `EXISTS(SELECT 1 FROM ${t} WHERE \`${s.key}\` = ?)`).join(' AND ')} AS ok`, others.map(() => id));
  if (Number(all.ok) === 1) await tx.query('UPDATE user_info SET user_all_table_complited = 1 WHERE user_id = ?', [id]);
}

// ------------------------------------------------------------------ consent and credentials

function consentOf(c, errors) {
  if (!plain(c)) {
    errors.consent = 'is required: { "profileSharing": true, "documentSharing": true|false, "acceptedAt": "<ISO date>" }';
    return null;
  }
  const at = new Date(typeof c.acceptedAt === 'string' ? c.acceptedAt : NaN);
  if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 5 * 60000) errors['consent.acceptedAt'] = 'must be the date and time the member agreed (ISO 8601)';
  if (typeof c.profileSharing !== 'boolean') errors['consent.profileSharing'] = 'must be true or false';
  if (c.documentSharing !== undefined && typeof c.documentSharing !== 'boolean') errors['consent.documentSharing'] = 'must be true or false';
  return { profile: c.profileSharing === true, documents: c.documentSharing === true, at };
}
const sqlDate = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

/**
 * Both backends store md5(password) in auth_user.auth_password and compare it at login, so that hash
 * works here as it is. Any other scheme cannot be checked by this website: such a member is registered
 * without a hash and sets a password through "Forgot password".
 */
function checkHash(v, errors, name) {
  if (typeof v === 'string' && MD5.test(v)) return v.toLowerCase();
  errors[name] = 'must be the 32-character MD5 value stored in auth_user.auth_password. Never send the password itself; leave the field out at registration when your website uses another hash';
  return null;
}
/** A value no password can match: md5() of 32 random bytes. */
const unusableHash = () => crypto.randomBytes(16).toString('hex');

// ------------------------------------------------------------------ photos

async function savePhoto(tx, ctx, id, { photoId, file }, info) {
  const { site } = ctx;
  await takeVersion(tx, ctx, `photo:${photoId}`);
  const map = await recordOf(tx, site, 'photo', photoId);
  let row = null;
  if (map) {
    row = await first(tx, 'SELECT id, user_ID, user_profile_images AS file FROM user_profile_images WHERE id = ? FOR UPDATE', [map.central_record_id]);
    // the id was used for another member of the same website: never touch that member's photo
    if (row && String(row.user_ID) !== id) throw new Refusal(409, 'PHOTO_ID_IN_USE', 'This photoId belongs to another user of your website.');
    if (row && map.file_sha256 === file.sha256) return { result: 'unchanged' };
  }
  const same = await first(
    tx,
    `SELECT r.source_record_id FROM sync_record_map r JOIN user_profile_images p ON p.id = r.central_record_id
      WHERE r.site_id = ? AND r.kind = 'photo' AND r.file_sha256 = ? AND r.source_record_id <> ? AND p.user_ID = ? AND p.status <> 'reject' LIMIT 1`,
    [site.site_id, file.sha256, photoId, id]
  );
  if (same) throw new Refusal(409, 'DUPLICATE_FILE', 'The same photo was already received for this user under another photoId.', { log: `Same file as photo ${same.source_record_id}.` });

  const name = photoName(id);
  await store(ctx, '', name, file.buffer);
  let centralId;
  if (row) {
    centralId = row.id;
    await tx.query(
      `UPDATE user_profile_images SET user_feature_images = ?, user_profile_images = ?, completed = 1, user_profile_images_for_approval = 0, status = 'pending',
          review_status = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?`,
      [name, name, centralId]
    );
    // the new picture waits for approval, so the profile must not keep showing it or a removed file
    if (info && info.user_profile_image === row.file) await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [NO_PHOTO, id]);
    if (map.file_name && map.file_name === row.file) ctx.obsolete.push(['', row.file], [watermark.ORIGINALS, row.file]);
  } else {
    const r = await tx.query("INSERT INTO user_profile_images (completed, user_ID, user_feature_images, user_profile_images, status) VALUES (1, ?, ?, ?, 'pending')", [id, name, name]);
    centralId = r.insertId;
  }
  await mapRecord(tx, site, 'photo', photoId, centralId, name, file.sha256);
  ctx.photos.push(name);
  return { result: 'applied' };
}

// ------------------------------------------------------------------ activities

function reasonOf(v, errors, name = 'reason') {
  if (blank(v)) return null;
  const reason = typeof v === 'string' ? clean(v).replace(/\s+/g, ' ') : '';
  if (!reason || reason.length > 500) errors[name] = 'must be text of at most 500 characters';
  return reason;
}

/** What an approval request may contain. */
function decision(body, extra = []) {
  const errors = {};
  for (const k of Object.keys(body)) if (!['status', 'reason', ...extra].includes(k)) errors[k] = 'is not accepted by this endpoint';
  if (!['approved', 'rejected'].includes(body.status)) errors.status = 'must be "approved" or "rejected"';
  return { errors, approved: body.status === 'approved', reason: reasonOf(body.reason, errors) };
}
const idField = (v, name, errors) => {
  const s = typeof v === 'number' ? String(v) : v;
  if (typeof s === 'string' && RECORD_ID.test(s)) return s;
  errors[name] = 'is required: the id of the file on your website (letters, digits, - and _, at most 50)';
  return null;
};
const fail = (errors) => {
  if (Object.keys(errors).length) throw invalid(errors);
};

/** POST /users/register */
async function prepareRegister(ctx, body, files) {
  const errors = {};
  const allowed = new Set(['userId', 'consent', 'auth_user', 'photos', ...Object.keys(SECTIONS)]);
  for (const k of Object.keys(body)) if (!allowed.has(k)) errors[k] = 'is not accepted by this endpoint';
  if (typeof body.userId !== 'string' || !USER_ID.test(body.userId)) errors.userId = 'is required: the public user id on your website (letters, digits, _ @ -, at most 45)';
  const consent = consentOf(body.consent, errors);

  const auth = plain(body.auth_user) ? { ...body.auth_user } : {};
  if (!plain(body.auth_user)) errors.auth_user = 'is required';
  if (!config.integration.acceptPasswords) delete auth.auth_password; // never read, never stored
  const hash = blank(auth.auth_password) ? null : checkHash(auth.auth_password, errors, 'auth_user.auth_password');
  delete auth.auth_password;
  const { user_gender: gender, country_code: cc, user_whatsapp_no: wa, whats_app_c_code: wacc, ...infoBody } = plain(body.user_info) ? body.user_info : {};
  const account = {
    ...checkColumns(auth, { auth_email: ACCOUNT.auth_email, auth_phone_no: ACCOUNT.auth_phone_no }, 'auth_user.', errors),
    ...checkColumns(
      Object.fromEntries(Object.entries({ user_gender: gender, country_code: cc, user_whatsapp_no: wa, whats_app_c_code: wacc }).filter(([, v]) => !blank(v))),
      ACCOUNT,
      'user_info.',
      errors
    ),
  };
  const sections = checkSections({ ...body, ...(plain(body.user_info) ? { user_info: infoBody } : {}) }, errors, { complete: true });
  // the fields the website's own registration form requires
  for (const [k, v] of [['auth_user.auth_email', account.auth_email], ['auth_user.auth_phone_no', account.auth_phone_no], ['user_info.user_gender', account.user_gender],
    ...['user_fname', 'user_lname', 'user_dob', 'user_marital_status'].map((c) => [`user_info.${c}`, (sections.user_info || {})[c]]),
    ...['user_religion', 'user_caste'].map((c) => [`user_religion.${c}`, (sections.user_religion || {})[c]])]) {
    if (blank(v) && !errors[k]) errors[k] = 'is required';
  }

  const list = body.photos === undefined ? [] : body.photos;
  const photos = [];
  if (!Array.isArray(list) || list.length !== files.length) {
    errors.photos = 'must list one { "photoId": "..." } per uploaded photos file, in the same order';
  } else {
    list.forEach((p, i) => photos.push({ photoId: idField(p && p.photoId, `photos[${i}].photoId`, errors), file: files[i] }));
    if (new Set(photos.map((p) => p.photoId)).size !== photos.length) errors.photos = 'contains the same photoId twice';
  }
  fail(errors);
  if (!consent.profile) throw new Refusal(403, 'CONSENT_REQUIRED', 'The member has not agreed to share the profile with ChoiceMarriage.');
  for (const p of photos) p.file = await checkFile(p.file); // eslint-disable-line no-await-in-loop
  ctx.userId = body.userId;

  return async (tx) => {
    const { site } = ctx;
    if (!Number(site.allow_create)) throw new Refusal(403, 'REGISTRATION_NOT_ALLOWED', 'Your website may not register users.');
    const known = await first(tx, 'SELECT central_member_id FROM sync_member_map WHERE site_id = ? AND source_member_id = ? FOR UPDATE', [site.site_id, ctx.userId]);
    if (known) {
      ctx.centralId = known.central_member_id;
      throw new Refusal(409, 'USER_ALREADY_REGISTERED', 'This user is already registered. Use the update endpoints.');
    }
    const used = await usedBy(tx, { email: account.auth_email, phone: account.auth_phone_no });
    if (used) throw accountConflict(used);

    const id = await allocateId(tx, site, ctx.userId);
    const { user_info: info, ...rest } = sections;
    const name = `${info.user_fname} ${info.user_lname}`;
    const stored = hash || unusableHash();
    await insert(tx, 'auth_user', {
      auth_ID: id, auth_email: account.auth_email, auth_phone_no: account.auth_phone_no, auth_password: stored, auth_name: name.slice(0, 45), account_status: 'active',
    });
    // the same start values as a registration on this website: pending, no plan, not in any search
    await insert(tx, 'user_info', {
      ...info, user_id: id, user_email: account.auth_email, user_phone_no: account.auth_phone_no, country_code: account.country_code || null,
      user_gender: account.user_gender, user_whatsapp_no: account.user_whatsapp_no || null, whats_app_c_code: account.whats_app_c_code || null,
      user_full_name: name.slice(0, 100), user_age: ageOn(info.user_dob), status: 1, deleted: 1, user_has_complete_profile: 1, user_status: 'Pending',
      data_come_from: String(site.domain || site.name).slice(0, 100),
    });
    await tx.query(
      `INSERT INTO sync_member_map (site_id, source_member_id, central_member_id, how, consent_profile, consent_documents, consent_at, credential_ref, credential_state)
       VALUES (?, ?, ?, 'created', 1, ?, ?, ?, ?)`,
      [site.site_id, ctx.userId, id, consent.documents ? 1 : 0, sqlDate(consent.at), sha256(stored), hash ? 'synced' : 'reset_required']
    );
    ctx.centralId = id;
    await writeSections(tx, id, rest, info);
    for (const group of ['profile', 'account', 'credentials']) await setVersion(tx, ctx, group); // eslint-disable-line no-await-in-loop
    for (const p of photos) await savePhoto(tx, ctx, id, p, null); // eslint-disable-line no-await-in-loop
    return {
      http: 201,
      data: { choiceMarriageUserId: id, userStatus: 'pending', passwordStatus: hash ? 'synced' : 'reset_required', photos: photos.map((p) => ({ photoId: p.photoId, status: 'pending' })) },
    };
  };
}

/** PUT /users/:userId/profile */
function prepareProfile(ctx, body) {
  const errors = {};
  for (const k of Object.keys(body)) if (!SECTIONS[k]) errors[k] = 'is not accepted by this endpoint';
  const sections = checkSections(body, errors);
  fail(errors);
  if (!Object.keys(sections).length) throw invalid({ body: 'contains no profile fields' });
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'profile');
    await writeSections(tx, m.id, sections, m.info);
    return { data: { sections: Object.keys(sections) } };
  };
}

/** POST /users/:userId/photos */
async function preparePhoto(ctx, body, files) {
  const errors = {};
  for (const k of Object.keys(body)) if (k !== 'photoId') errors[k] = 'is not accepted by this endpoint';
  const photoId = idField(body.photoId, 'photoId', errors);
  ctx.recordId = photoId;
  fail(errors);
  const file = await checkFile(files[0]);
  return async (tx) => {
    const m = await member(tx, ctx);
    const r = await savePhoto(tx, ctx, m.id, { photoId, file }, m.info);
    const now = await first(tx, "SELECT p.status FROM user_profile_images p JOIN sync_record_map r ON r.central_record_id = p.id AND r.kind = 'photo' WHERE r.site_id = ? AND r.source_record_id = ?", [ctx.site.site_id, photoId]);
    return { result: r.result, http: r.result === 'applied' ? 201 : 200, data: { photoId, status: now.status === 'reject' ? 'rejected' : now.status } };
  };
}

/** PATCH /users/:userId/initial-approval */
function prepareApproval(ctx, body) {
  const d = decision(body);
  fail(d.errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'status');
    const data = { userStatus: d.approved ? 'approved' : 'rejected' };
    if (Number(m.info.status) !== 1 || Number(m.info.deleted) !== 1) {
      throw new Refusal(409, 'USER_SUSPENDED', 'This account is suspended on ChoiceMarriage; the approval was not applied.');
    }
    if (m.info.user_status === 'Approved') {
      if (d.approved) return { result: 'unchanged', data };
      throw new Refusal(409, 'ALREADY_APPROVED', 'This user is already approved on ChoiceMarriage. Only the initial decision is synchronized.');
    }
    if (!d.approved) {
      if (m.info.user_status === 'Rejected') return { result: 'unchanged', data };
      await tx.query("UPDATE user_info SET user_status = 'Rejected' WHERE user_id = ?", [m.id]);
      return { data, note: d.reason };
    }
    // the member already has the contact views of the plan on the own website: no second free allowance here
    const r = await activation.activate(tx, m.id, ctx.plan, { contactViews: 0 });
    if (!r.success) throw new Refusal(409, 'APPROVAL_NOT_POSSIBLE', 'The approval conditions of ChoiceMarriage are not met.', { log: r.message });
    return { data };
  };
}

const REVIEW = (site, d) => [d.approved ? 'approved' : 'rejected', d.approved ? null : d.reason || `Rejected on ${site.name}`, reviewer(site)];
const LOCAL = () => new Refusal(409, 'REVIEWED_ON_CHOICEMARRIAGE', 'A ChoiceMarriage administrator already decided on this file; that decision stays until a new file is uploaded.');

/** PATCH /users/:userId/photos/:photoId/approval */
function preparePhotoApproval(ctx, body) {
  const photoId = ctx.recordId;
  const d = decision(body, ['isProfilePhoto']);
  if (!RECORD_ID.test(photoId)) d.errors.photoId = 'is not a valid photo id';
  if (body.isProfilePhoto !== undefined && typeof body.isProfilePhoto !== 'boolean') d.errors.isProfilePhoto = 'must be true or false';
  if (body.isProfilePhoto === true && !d.approved) d.errors.isProfilePhoto = 'can only be true for an approved photo';
  fail(d.errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    const map = await recordOf(tx, ctx.site, 'photo', photoId);
    const row = map && (await first(tx, 'SELECT id, user_ID, user_profile_images AS file, status, reviewed_by FROM user_profile_images WHERE id = ? FOR UPDATE', [map.central_record_id]));
    if (!row || String(row.user_ID) !== m.id) throw new Refusal(404, 'PHOTO_NOT_FOUND', 'This photo was not uploaded for this user.');
    await takeVersion(tx, ctx, `photo:${photoId}`);
    const target = d.approved ? 'approved' : 'reject';
    const current = m.info.user_profile_image === row.file;
    const changes = row.status !== target;
    if (changes && reviewedHere(row)) throw LOCAL();
    if (changes) {
      await tx.query(
        'UPDATE user_profile_images SET status = ?, user_profile_images_for_approval = ?, review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
        [target, d.approved ? 1 : 0, ...REVIEW(ctx.site, d), row.id]
      );
    }
    let picture = null;
    if (body.isProfilePhoto === true && !current) picture = row.file;
    if (!d.approved && current) picture = NO_PHOTO;
    if (picture) await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [picture, m.id]);
    return { result: changes || picture ? 'applied' : 'unchanged', data: { photoId, status: d.approved ? 'approved' : 'rejected' } };
  };
}

/** POST /users/:userId/{id-proof,salary-slip,horoscope} */
async function prepareDocument(kind, ctx, body, files) {
  const doc = DOCUMENTS[kind];
  const errors = {};
  for (const k of Object.keys(body)) if (!['documentId', 'documentConsent', 'consentAcceptedAt'].includes(k)) errors[k] = 'is not accepted by this endpoint';
  const documentId = idField(body.documentId, 'documentId', errors);
  ctx.recordId = documentId;
  let consent = null;
  if (body.documentConsent !== undefined) {
    if (String(body.documentConsent) !== 'true') errors.documentConsent = 'can only be true';
    consent = consentOf({ profileSharing: true, documentSharing: true, acceptedAt: body.consentAcceptedAt }, errors);
    if (errors['consent.acceptedAt']) {
      errors.consentAcceptedAt = errors['consent.acceptedAt'];
      delete errors['consent.acceptedAt'];
    }
  }
  fail(errors);
  const file = await checkFile(files[0], { pdf: true });

  return async (tx) => {
    const { site } = ctx;
    const m = await member(tx, ctx);
    if (!consent && !Number(m.map.consent_documents)) {
      throw new Refusal(403, 'CONSENT_REQUIRED', 'The member has not agreed to share documents with ChoiceMarriage. Send documentConsent=true and consentAcceptedAt once the member has agreed.');
    }
    await takeVersion(tx, ctx, kind);
    if (consent && !Number(m.map.consent_documents)) await tx.query('UPDATE sync_member_map SET consent_documents = 1, consent_at = ? WHERE id = ?', [sqlDate(consent.at), m.map.id]);
    const map = await recordOf(tx, site, kind, documentId);
    // the website keeps one document of each kind per member
    const row = await first(tx, `SELECT id, ID_image, CAST(status AS UNSIGNED) AS status, review_status FROM ${doc.table} WHERE user_ID = ? ORDER BY id LIMIT 1 FOR UPDATE`, [m.id]);
    if (map) {
      const owner = await first(tx, `SELECT user_ID FROM ${doc.table} WHERE id = ?`, [map.central_record_id]);
      if (owner && String(owner.user_ID) !== m.id) throw new Refusal(409, 'DOCUMENT_ID_IN_USE', 'This documentId belongs to another user of your website.');
    }
    if (row && row.ID_image) {
      const ours = await first(tx, 'SELECT source_record_id, file_sha256 FROM sync_record_map WHERE site_id = ? AND kind = ? AND central_record_id = ? AND file_name = ?', [site.site_id, kind, String(row.id), row.ID_image]);
      if (!ours) throw new Refusal(409, 'LOCAL_DOCUMENT_EXISTS', `The member uploaded a ${doc.name.toLowerCase()} on ChoiceMarriage itself; it is not replaced.`);
      if (ours.source_record_id === documentId && ours.file_sha256 === file.sha256) {
        return { result: 'unchanged', data: { documentId, status: Number(row.status) === 1 ? 'approved' : row.review_status === 'rejected' ? 'rejected' : 'pending' } };
      }
    }
    const name = documentName(m.id, file.type);
    await store(ctx, doc.folder, name, file.buffer);
    let id;
    if (row) {
      id = row.id;
      await tx.query(
        `UPDATE ${doc.table} SET ID_image = ?, status = 0, review_status = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL, created_At = NOW() WHERE id = ? AND user_ID = ?`,
        [name, id, m.id]
      );
      if (row.ID_image) ctx.obsolete.push([doc.folder, row.ID_image]);
      await tx.query('DELETE FROM sync_record_map WHERE site_id = ? AND kind = ? AND central_record_id = ?', [site.site_id, kind, String(id)]);
    } else {
      id = (await tx.query(`INSERT INTO ${doc.table} (user_ID, ID_image) VALUES (?, ?)`, [m.id, name])).insertId;
    }
    await mapRecord(tx, site, kind, documentId, id, name, file.sha256);
    return { http: 201, data: { documentId, status: 'pending' } };
  };
}

/** PATCH /users/:userId/{id-proof,salary-slip,horoscope}/approval */
function prepareDocumentApproval(kind, ctx, body) {
  const doc = DOCUMENTS[kind];
  const d = decision(body, ['documentId']);
  const documentId = idField(body.documentId, 'documentId', d.errors);
  ctx.recordId = documentId;
  fail(d.errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    const map = await recordOf(tx, ctx.site, kind, documentId);
    const row = map && (await first(tx, `SELECT id, user_ID, ID_image, CAST(status AS UNSIGNED) AS status, review_status, reviewed_by FROM ${doc.table} WHERE id = ? FOR UPDATE`, [map.central_record_id]));
    if (!row || String(row.user_ID) !== m.id || row.ID_image !== map.file_name) {
      throw new Refusal(404, 'DOCUMENT_NOT_FOUND', 'This document was not uploaded for this user, or it was replaced by a newer one.');
    }
    await takeVersion(tx, ctx, kind);
    const data = { documentId, status: d.approved ? 'approved' : 'rejected' };
    const now = Number(row.status) === 1 ? 'approved' : row.review_status === 'rejected' ? 'rejected' : 'pending';
    if (now === data.status) return { result: 'unchanged', data };
    if (reviewedHere(row)) throw LOCAL();
    await tx.query(`UPDATE ${doc.table} SET status = ?, review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND user_ID = ?`, [
      d.approved ? 1 : 0, ...REVIEW(ctx.site, d), row.id, m.id,
    ]);
    return { data };
  };
}

const VERIFICATION = { idProof: 'id_proof_status', salarySlip: 'salary_slip_status', horoscope: 'horoscope_status' };
const VERIFICATION_STATES = ['none', 'pending', 'approved', 'rejected'];

const VERIFICATION_DOCUMENT = { idProof: 'idproof', salarySlip: 'salaryslip', horoscope: 'horoscope' };

/**
 * The reported state in the document table the admin pages read: a row without a file. A document the
 * member uploaded on ChoiceMarriage, or one reviewed here, stays as it is. A file this website sent
 * earlier goes when it is no longer verified there (rejected, or replaced by a new one).
 */
async function writeDocumentState(tx, ctx, id, kind, state, reason) {
  const doc = DOCUMENTS[kind];
  const row = await first(tx, `SELECT id, ID_image, CAST(status AS UNSIGNED) AS status, review_status, review_note, reviewed_by FROM ${doc.table} WHERE user_ID = ? ORDER BY id LIMIT 1 FOR UPDATE`, [id]);
  if (row && row.ID_image) {
    const ours = await first(tx, 'SELECT 1 AS x FROM sync_record_map WHERE site_id = ? AND kind = ? AND central_record_id = ? AND file_name = ?', [ctx.site.site_id, kind, String(row.id), row.ID_image]);
    if (!ours || state === 'approved' || reviewedHere(row)) return false;
    ctx.obsolete.push([doc.folder, row.ID_image]);
    await tx.query('DELETE FROM sync_record_map WHERE site_id = ? AND kind = ? AND central_record_id = ?', [ctx.site.site_id, kind, String(row.id)]);
  }
  if (state === 'none') {
    if (row) await tx.query(`DELETE FROM ${doc.table} WHERE id = ? AND user_ID = ?`, [row.id, id]);
    return Boolean(row);
  }
  const now = row && (Number(row.status) === 1 ? 'approved' : row.review_status === 'rejected' ? 'rejected' : 'pending');
  const review = state === 'pending' ? [null, null, null] : REVIEW(ctx.site, { approved: state === 'approved', reason });
  if (now === state && !row.ID_image && (row.review_note || null) === review[1]) return false;
  const values = [state === 'approved' ? 1 : 0, ...review, state === 'pending' ? null : php.phpDate('Y-m-d H:i:s')];
  if (row) await tx.query(`UPDATE ${doc.table} SET ID_image = NULL, status = ?, review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND user_ID = ?`, [...values, row.id, id]);
  else await tx.query(`INSERT INTO ${doc.table} (user_ID, status, review_status, review_note, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?, ?, ?)`, [id, ...values]);
  return true;
}

/**
 * PATCH /users/:userId/verification
 * What the website found out about the member's documents, without the documents. All three states come
 * together, so one record version orders them. Kept in sync_member_map and shown on the usual admin pages.
 */
function prepareVerification(ctx, body) {
  const errors = {};
  for (const k of Object.keys(body)) if (!VERIFICATION[k] && k !== 'reasons') errors[k] = 'is not accepted by this endpoint';
  for (const k of Object.keys(VERIFICATION)) if (!VERIFICATION_STATES.includes(body[k])) errors[k] = `must be one of ${VERIFICATION_STATES.join(', ')}`;
  const reasons = {};
  if (body.reasons !== undefined && !plain(body.reasons)) errors.reasons = 'must be an object';
  else for (const [k, v] of Object.entries(body.reasons || {})) {
    if (!VERIFICATION[k]) errors[`reasons.${k}`] = 'is not accepted by this endpoint';
    else reasons[k] = reasonOf(v, errors, `reasons.${k}`);
  }
  fail(errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'verification');
    const data = { verification: Object.fromEntries(Object.keys(VERIFICATION).map((k) => [k, body[k]])) };
    let changed = Object.entries(VERIFICATION).some(([k, column]) => m.map[column] !== body[k]);
    // eslint-disable-next-line no-await-in-loop
    for (const [k, kind] of Object.entries(VERIFICATION_DOCUMENT)) changed = (await writeDocumentState(tx, ctx, m.id, kind, body[k], reasons[k])) || changed;
    if (!changed) return { result: 'unchanged', data };
    await update(tx, 'sync_member_map', 'id', m.map.id, Object.fromEntries(Object.entries(VERIFICATION).map(([k, column]) => [column, body[k]])));
    return { data };
  };
}

/** PATCH /users/:userId/account */
function prepareAccount(ctx, body) {
  const errors = {};
  const a = checkColumns(body, ACCOUNT, '', errors);
  fail(errors);
  if (!Object.keys(a).length) throw invalid({ body: 'contains no account fields' });
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'account');
    const used = await usedBy(tx, { email: a.auth_email, phone: a.auth_phone_no }, m.id);
    if (used) throw accountConflict(used);
    const { auth_email: email, auth_phone_no: phone, ...info } = a;
    const login = { ...(email ? { auth_email: email } : {}), ...(phone ? { auth_phone_no: phone } : {}) };
    if (Object.keys(login).length) await update(tx, 'auth_user', 'auth_ID', m.id, login);
    await update(tx, 'user_info', 'user_id', m.id, { ...info, ...(email ? { user_email: email } : {}), ...(phone ? { user_phone_no: phone } : {}) });
    return { data: { fields: Object.keys(a) } };
  };
}

/**
 * PATCH /users/:userId/credentials
 * Conflict policy: the last password hash written by the sync is remembered (as a checksum). When the
 * stored hash is no longer that one, the member set a password on ChoiceMarriage, and that password stays.
 */
function prepareCredentials(ctx, body) {
  const errors = {};
  for (const k of Object.keys(body)) if (k !== 'auth_password') errors[k] = 'is not accepted by this endpoint';
  const hash = checkHash(body.auth_password, errors, 'auth_password');
  fail(errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'credentials');
    const login = await first(tx, 'SELECT auth_password FROM auth_user WHERE auth_ID = ? FOR UPDATE', [m.id]);
    if (!login) throw new Refusal(410, 'USER_REMOVED', 'This user no longer exists on ChoiceMarriage.');
    if (login.auth_password === hash) return { result: 'unchanged', data: { passwordStatus: 'synced' } };
    if (sha256(String(login.auth_password)) !== m.map.credential_ref) {
      throw new Refusal(409, 'PASSWORD_CHANGED_ON_CHOICEMARRIAGE', 'The member set a password on ChoiceMarriage; it is not replaced.');
    }
    await tx.query('UPDATE auth_user SET auth_password = ?, password_created_by_admin = NULL, change_pass_count = 0 WHERE auth_ID = ?', [hash, m.id]);
    await tx.query("UPDATE sync_member_map SET credential_ref = ?, credential_state = 'synced' WHERE id = ?", [sha256(hash), m.map.id]);
    return { data: { passwordStatus: 'synced' } };
  };
}

/** DELETE /users/:userId/photos/:photoId: the member or the website removed the photo. */
function preparePhotoDelete(ctx) {
  const photoId = ctx.recordId;
  if (!RECORD_ID.test(photoId)) throw invalid({ photoId: 'is not a valid photo id' });
  return async (tx) => {
    const { site } = ctx;
    const m = await member(tx, ctx);
    const map = await recordOf(tx, site, 'photo', photoId);
    const row = map && (await first(tx, 'SELECT id, user_ID, user_profile_images AS file FROM user_profile_images WHERE id = ? FOR UPDATE', [map.central_record_id]));
    if (row && String(row.user_ID) !== m.id) throw new Refusal(404, 'PHOTO_NOT_FOUND', 'This photo was not uploaded for this user.');
    // also without a photo: an upload that is still on its way must not bring it back
    await takeVersion(tx, ctx, `photo:${photoId}`);
    const data = { photoId, status: 'deleted' };
    if (map) await tx.query("DELETE FROM sync_record_map WHERE site_id = ? AND kind = 'photo' AND source_record_id = ?", [site.site_id, photoId]);
    if (!row) return { result: 'unchanged', data };
    await tx.query('DELETE FROM user_profile_images WHERE id = ?', [row.id]);
    if (m.info.user_profile_image === row.file) await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [NO_PHOTO, m.id]);
    if (map.file_name && map.file_name === row.file) ctx.obsolete.push(['', row.file], [watermark.ORIGINALS, row.file]);
    return { data };
  };
}

/**
 * PATCH /users/:userId/status
 * The website hides or shows its own member. site_hidden remembers that it was the website, so it can
 * never lift a suspension made on ChoiceMarriage.
 */
function prepareStatus(ctx, body) {
  const errors = {};
  for (const k of Object.keys(body)) if (!['status', 'reason'].includes(k)) errors[k] = 'is not accepted by this endpoint';
  if (!['active', 'inactive'].includes(body.status)) errors.status = 'must be "active" or "inactive"';
  if (!blank(body.reason) && (typeof body.reason !== 'string' || body.reason.length > 250)) errors.reason = 'must be text of at most 250 characters';
  fail(errors);
  const active = body.status === 'active';
  return async (tx) => {
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, 'account_status');
    const visible = Number(m.info.status) === 1 && Number(m.info.deleted) === 1;
    const hidden = Number(m.map.site_hidden) === 1;
    let changed = m.map.site_status !== body.status;
    if (!active && visible) {
      await tx.query('UPDATE user_info SET status = 0, online_status = 0 WHERE user_id = ?', [m.id]);
      changed = true;
    } else if (active && hidden) await tx.query('UPDATE user_info SET status = 1 WHERE user_id = ?', [m.id]);
    await tx.query('UPDATE sync_member_map SET site_status = ?, site_hidden = ? WHERE id = ?', [body.status, active ? 0 : visible || hidden ? 1 : 0, m.map.id]);
    const suspended = active && !visible && !(hidden && Number(m.info.deleted) === 1);
    return { result: changed ? 'applied' : 'unchanged', note: blank(body.reason) ? null : clean(body.reason), data: { accountStatus: suspended ? 'suspended' : body.status } };
  };
}

/**
 * DELETE /users/:userId: the profile was deleted on the website. Here it is hidden, cannot sign in and
 * accepts no more events; the rows stay for the ChoiceMarriage admin (Suspended Users removes them for good).
 */
function prepareUserDelete(ctx) {
  return async (tx) => {
    const map = await first(tx, 'SELECT * FROM sync_member_map WHERE site_id = ? AND source_member_id = ? FOR UPDATE', [ctx.site.site_id, ctx.userId]);
    if (!map) throw new Refusal(404, 'USER_NOT_REGISTERED', 'This user was not registered by your website. Send the registration first.');
    ctx.centralId = map.central_member_id;
    const data = { userStatus: 'deleted' };
    if (map.site_status === 'deleted') return { result: 'unchanged', data };
    await tx.query("UPDATE user_info SET user_status = 'Deleted', status = 0, deleted = 0, online_status = 0 WHERE user_id = ?", [ctx.centralId]);
    await tx.query("UPDATE auth_user SET account_status = 'deleted' WHERE auth_ID = ?", [ctx.centralId]);
    await tx.query("UPDATE sync_member_map SET site_status = 'deleted', site_hidden = 1 WHERE id = ?", [map.id]);
    await closeRequests(tx, ctx);
    return { data };
  };
}

/** A deleted member: the delete request is approved, nothing of the member waits for a review, no story stays public. */
async function closeRequests(tx, ctx) {
  const mapped = (kind) => tx.query('SELECT central_record_id AS id FROM sync_record_map WHERE site_id = ? AND kind = ?', [ctx.site.site_id, kind]);
  const u = await first(tx, 'SELECT user_full_name, user_email, user_phone_no, country_code, user_whatsapp_no, whats_app_c_code FROM user_info WHERE user_id = ?', [ctx.centralId]);
  const s = (v) => (v === null || v === undefined ? '' : String(v));
  // the same archive values the approval on this website stores
  if (u && (await deleteReview())) {
    await tx.query(
      `UPDATE user_delete_request SET user_name = ?, user_mailid = ?, user_phone_number = ?, user_whatsapp_number = ?, states = 1, review_status = 'approved', reviewed_by = ?, reviewed_at = NOW()
        WHERE user_id = ? AND states = 0 AND (review_status IS NULL OR review_status <> 'rejected')`,
      [u.user_full_name, u.user_email, `${s(u.country_code)} ${s(u.user_phone_no)}`, `${s(u.whats_app_c_code)} ${s(u.user_whatsapp_no)}`, reviewer(ctx.site), ctx.centralId]
    );
  }
  /* eslint-disable no-await-in-loop */
  for (const p of await tx.query(
    `SELECT p.id, p.user_profile_images AS file FROM user_profile_images p JOIN sync_record_map r ON r.central_record_id = p.id AND r.kind = 'photo'
      WHERE r.site_id = ? AND p.user_ID = ? AND p.status = 'pending'`,
    [ctx.site.site_id, ctx.centralId]
  )) {
    await tx.query('DELETE FROM user_profile_images WHERE id = ?', [p.id]);
    ctx.obsolete.push(['', p.file], [watermark.ORIGINALS, p.file]);
  }
  for (const doc of Object.values(DOCUMENTS)) await tx.query(`DELETE FROM ${doc.table} WHERE user_ID = ? AND COALESCE(ID_image, '') = '' AND status = 0 AND review_status IS NULL`, [ctx.centralId]);
  for (const [kind, c] of Object.entries(CHANGES)) {
    const ids = (await mapped(`change-${kind}`)).map((r) => r.id);
    if (ids.length) await tx.query(`DELETE FROM ${c.table} WHERE user_id = ? AND change_states = 0 AND id IN (${ids.map(() => '?').join(', ')})`, [ctx.centralId, ...ids]);
  }
  const shown = (await mapped('story')).map((r) => r.id);
  if (shown.length) await tx.query(`UPDATE ${stories.TABLE} SET status = 0 WHERE login_id = ? AND id IN (${shown.map(() => '?').join(', ')})`, [ctx.centralId, ...shown]);
  /* eslint-enable no-await-in-loop */
}

// ------------------------------------------------------------------ requests that wait for a review

const deleteReview = () => columnsExist('user_delete_request', ['review_status', 'review_note', 'reviewed_by', 'reviewed_at']);
const REQUEST_STATES = ['pending', 'approved', 'rejected'];
/** A missing optional column on this server: repeated later, nothing the child website can correct. */
const needsUpdate = (file) => Object.assign(new Error(`database/migrations/${file} is missing`), { code: `run ${file}` });

/** 'YYYY-MM-DD hh:mm:ss' of an ISO date, or null. */
function dateOf(v, errors, name) {
  if (blank(v)) return null;
  const d = new Date(typeof v === 'string' ? v : NaN);
  if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 24 * 3600000) {
    errors[name] = 'must be a date and time (ISO 8601)';
    return null;
  }
  return sqlDate(d);
}
const onlyFields = (body, allowed, errors) => {
  for (const k of Object.keys(body)) if (!allowed.includes(k)) errors[k] = 'is not accepted by this endpoint';
};
const checkRecordId = (id) => {
  if (!RECORD_ID.test(String(id))) throw invalid({ requestId: 'is not a valid id' });
};

/** PUT /users/:userId/delete-requests/:requestId. The accepted request is DELETE /users/:userId. */
function prepareDeleteRequest(ctx, body) {
  const errors = {};
  checkRecordId(ctx.recordId);
  onlyFields(body, ['status', 'cause', 'reason', 'requestedAt'], errors);
  if (!['pending', 'rejected'].includes(body.status)) errors.status = 'must be "pending" or "rejected"; an accepted request is DELETE /users/{userId}';
  if (!blank(body.cause) && (typeof body.cause !== 'string' || body.cause.length > 2000)) errors.cause = 'must be text of at most 2000 characters';
  const reason = reasonOf(body.reason, errors);
  const at = dateOf(body.requestedAt, errors, 'requestedAt');
  fail(errors);
  return async (tx) => {
    if (!(await deleteReview())) throw needsUpdate('20261220_delete_request_review.sql');
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, `delete:${ctx.recordId}`);
    const map = await recordOf(tx, ctx.site, 'delete', ctx.recordId);
    const row = map && (await first(tx, 'SELECT request_id, user_id, CAST(states AS UNSIGNED) AS states, user_cause, review_status, review_note, reviewed_by FROM user_delete_request WHERE request_id = ? FOR UPDATE', [map.central_record_id]));
    if (row && String(row.user_id) !== m.id) throw new Refusal(409, 'REQUEST_ID_IN_USE', 'This request id belongs to another user of your website.');
    const rejected = body.status === 'rejected';
    const data = { requestId: ctx.recordId, status: body.status };
    const now = row && (Number(row.states) === 1 ? 'approved' : row.review_status === 'rejected' ? 'rejected' : 'pending');
    const cause = blank(body.cause) ? null : clean(body.cause);
    const review = rejected ? REVIEW(ctx.site, { approved: false, reason }) : [null, null, null];
    if (row && now === body.status && (row.user_cause || null) === cause && (row.review_note || null) === review[1]) return { result: 'unchanged', data };
    if (row && now !== body.status && reviewedHere(row)) throw LOCAL();
    const values = { user_cause: cause, states: 0, review_status: review[0], review_note: review[1], reviewed_by: review[2], reviewed_at: rejected ? php.phpDate('Y-m-d H:i:s') : null, ...(at ? { created_At: at } : {}) };
    if (row) await update(tx, 'user_delete_request', 'request_id', row.request_id, values);
    else await mapRecord(tx, ctx.site, 'delete', ctx.recordId, (await insert(tx, 'user_delete_request', { user_id: m.id, ...values })).insertId, null, null);
    return { data };
  };
}

const CHANGES = {
  email: { table: 'email_id_update', from: 'old_email_id', to: 'new_email_id', check: 'auth_email' },
  mobile: { table: 'mobile_no_update', from: 'old_mobile_no', to: 'new_mobile_no', check: 'auth_phone_no', code: true },
  whatsapp: { table: 'whatsapp_no_update', from: 'old_whatsapp_no', to: 'new_whatsapp_no', check: 'user_whatsapp_no', code: true },
  gender: { table: 'gender_update', from: 'old_gender', to: 'new_gender', check: 'user_gender' },
};

/**
 * PUT /users/:userId/change-requests/:requestId
 * The request and its decision only. The new value itself comes with PATCH /users/:userId/account after the
 * approval, so a waiting or rejected request never changes the profile.
 */
function prepareChangeRequest(ctx, body) {
  const errors = {};
  checkRecordId(ctx.recordId);
  const kind = Object.prototype.hasOwnProperty.call(CHANGES, String(body.kind)) ? CHANGES[body.kind] : null;
  onlyFields(body, ['kind', 'status', 'previous', 'requested', 'reason', 'requestedAt', ...(kind && kind.code ? ['countryCode'] : [])], errors);
  if (!kind) errors.kind = `must be one of ${Object.keys(CHANGES).join(', ')}`;
  if (!REQUEST_STATES.includes(body.status)) errors.status = `must be one of ${REQUEST_STATES.join(', ')}`;
  let requested = null;
  if (kind) requested = checkColumns({ [kind.check]: body.requested }, { [kind.check]: ACCOUNT[kind.check] }, 'requested:', errors)[kind.check];
  const wrong = Object.keys(errors).find((k) => k.startsWith('requested:'));
  if (wrong) {
    errors.requested = errors[wrong];
    delete errors[wrong];
  } else if (kind && blank(requested)) errors.requested = 'is required';
  if (!blank(body.previous) && (typeof body.previous !== 'string' || body.previous.length > 100)) errors.previous = 'must be text of at most 100 characters';
  if (!blank(body.countryCode) && !/^\+?\d{1,4}$/.test(String(body.countryCode))) errors.countryCode = 'must be 1 to 4 digits';
  const reason = reasonOf(body.reason, errors);
  const at = dateOf(body.requestedAt, errors, 'requestedAt');
  fail(errors);
  return async (tx) => {
    const m = await member(tx, ctx);
    const group = `change-${body.kind}`;
    await takeVersion(tx, ctx, `chg-${body.kind[0]}:${ctx.recordId}`); // data_group has 60 characters
    const map = await recordOf(tx, ctx.site, group, ctx.recordId);
    const row = map && (await first(tx, `SELECT id, user_id, CAST(change_states AS UNSIGNED) AS done, review_status, review_note, reviewed_by FROM ${kind.table} WHERE id = ? FOR UPDATE`, [map.central_record_id]));
    if (row && String(row.user_id) !== m.id) throw new Refusal(409, 'REQUEST_ID_IN_USE', 'This request id belongs to another user of your website.');
    const data = { requestId: ctx.recordId, kind: body.kind, status: body.status };
    const now = row && (!Number(row.done) ? 'pending' : row.review_status === 'rejected' ? 'rejected' : 'approved');
    const review = body.status === 'pending' ? [null, null, null] : REVIEW(ctx.site, { approved: body.status === 'approved', reason });
    if (row && now === body.status && (row.review_note || null) === review[1]) return { result: 'unchanged', data };
    if (row && now !== body.status && reviewedHere(row)) throw LOCAL();
    const values = {
      [kind.from]: blank(body.previous) ? '' : clean(body.previous), [kind.to]: String(requested), change_states: body.status === 'pending' ? 0 : 1,
      review_status: review[0], review_note: review[1], reviewed_by: review[2], reviewed_at: body.status === 'pending' ? null : php.phpDate('Y-m-d H:i:s'),
      ...(kind.code ? { c_code: blank(body.countryCode) ? null : String(body.countryCode).replace(/^\+/, '') } : {}), ...(at ? { created_At: at } : {}),
    };
    if (row) await update(tx, kind.table, 'id', row.id, values);
    else await mapRecord(tx, ctx.site, group, ctx.recordId, (await insert(tx, kind.table, { user_id: m.id, ...values })).insertId, null, null);
    return { data };
  };
}

// ------------------------------------------------------------------ success stories

/**
 * PUT /users/:userId/success-stories/:storyId
 * The whole story with its photo and state; a repeated request changes nothing. Only status "approved" together
 * with "published" shows it on the website. A story a ChoiceMarriage admin decided on keeps that decision.
 */
async function prepareStory(ctx, body, files) {
  const errors = {};
  if (!RECORD_ID.test(String(ctx.recordId))) throw invalid({ storyId: 'is not a valid id' });
  onlyFields(body, ['status', 'published', 'reason', 'submittedAt', 'partnerUserId', 'story'], errors);
  if (!REQUEST_STATES.includes(body.status)) errors.status = `must be one of ${REQUEST_STATES.join(', ')}`;
  if (body.published !== undefined && typeof body.published !== 'boolean') errors.published = 'must be true or false';
  if (body.published === true && body.status !== 'approved') errors.published = 'can only be true for an approved story';
  if (!blank(body.partnerUserId) && !USER_ID.test(String(body.partnerUserId))) errors.partnerUserId = 'is not a valid user id';
  const reason = reasonOf(body.reason, errors);
  const at = dateOf(body.submittedAt, errors, 'submittedAt');
  const input = plain(body.story) ? body.story : {};
  if (!plain(body.story)) errors.story = 'is required';
  const texts = ['login_name', 'partner_name', ...stories.TEXT_FIELDS];
  for (const k of Object.keys(input)) if (![...texts, 'marriage_date', 'ring_exchange_date'].includes(k)) errors[`story.${k}`] = 'is not accepted by this endpoint';
  const story = {};
  for (const k of texts) {
    const max = k.endsWith('_name') ? stories.NAME_MAX : stories.TEXT_MAX;
    if (!blank(input[k]) && (typeof input[k] !== 'string' || input[k].length > max)) errors[`story.${k}`] = `must be text of at most ${max} characters`;
    else story[k] = stories.cleanText(input[k], max);
  }
  for (const k of ['login_name', 'partner_name']) if (!story[k] && !errors[`story.${k}`]) errors[`story.${k}`] = 'is required';
  for (const k of ['marriage_date', 'ring_exchange_date']) {
    story[k] = stories.validDate(input[k]);
    if (!blank(input[k]) && !story[k]) errors[`story.${k}`] = 'must be a date (YYYY-MM-DD)';
  }
  fail(errors);
  const photo = files.length ? await checkFile(files[0]) : null;

  return async (tx) => {
    if (!(await stories.reviewReady())) throw needsUpdate('20261220_success_story_review.sql');
    const { site, recordId: storyId } = ctx;
    const m = await member(tx, ctx);
    await takeVersion(tx, ctx, `story:${storyId}`);
    const map = await recordOf(tx, site, 'story', storyId);
    const row = map && (await first(tx, `SELECT *, CAST(status AS UNSIGNED) AS shown FROM ${stories.TABLE} WHERE id = ? FOR UPDATE`, [map.central_record_id]));
    if (row && String(row.login_id) !== m.id) throw new Refusal(409, 'STORY_ID_IN_USE', 'This storyId belongs to another user of your website.');
    const partner = blank(body.partnerUserId) ? null : await first(tx, 'SELECT central_member_id AS id FROM sync_member_map WHERE site_id = ? AND source_member_id = ?', [site.site_id, String(body.partnerUserId)]);
    const next = { ...story, partner_id: partner ? partner.id : null };
    const kept = Boolean(row) && reviewedHere(row);
    if (!kept) {
      const review = body.status === 'pending' ? [null, null, null] : REVIEW(site, { approved: body.status === 'approved', reason });
      Object.assign(next, { status: body.published === true ? 1 : 0, review_status: review[0], review_note: review[1], reviewed_by: review[2] });
    }
    let name = map ? map.file_name : null;
    let sha = map ? map.file_sha256 : null;
    if (photo && (!row || photo.sha256 !== sha)) {
      if (row && row.wedding_photo && row.wedding_photo === name) ctx.obsolete.push([stories.PHOTO_FOLDER, name]);
      name = `${php.uniqid()}${crypto.randomBytes(4).toString('hex')}.${photo.type}`;
      sha = photo.sha256;
      await store(ctx, stories.PHOTO_FOLDER, name, photo.buffer);
      next.wedding_photo = name;
    }
    const same = (k) => {
      const old = k === 'status' ? row.shown : row[k] instanceof Date ? php.phpDate('Y-m-d', row[k]) : row[k];
      return String(old ?? '').slice(0, k.endsWith('_date') ? 10 : undefined) === String(next[k] ?? '');
    };
    const data = { storyId, status: kept ? row.review_status || 'pending' : body.status, published: kept ? Number(row.shown) === 1 : body.published === true };
    if (row && Object.keys(next).every(same)) return { result: 'unchanged', data };
    if (!kept) next.reviewed_at = body.status === 'pending' ? null : php.phpDate('Y-m-d H:i:s');
    let id = row && row.id;
    if (row) await update(tx, stories.TABLE, 'id', id, next);
    else id = (await insert(tx, stories.TABLE, { ...next, login_id: m.id, created_At: at || stories.nowText() })).insertId;
    await mapRecord(tx, site, 'story', storyId, id, name, sha);
    return { http: row ? 200 : 201, data, note: kept ? 'The decision of the ChoiceMarriage administrator was kept.' : null };
  };
}

/** DELETE /users/:userId/success-stories/:storyId */
function prepareStoryDelete(ctx) {
  if (!RECORD_ID.test(String(ctx.recordId))) throw invalid({ storyId: 'is not a valid id' });
  return async (tx) => {
    const m = await member(tx, ctx);
    const map = await recordOf(tx, ctx.site, 'story', ctx.recordId);
    const row = map && (await first(tx, `SELECT id, login_id, wedding_photo FROM ${stories.TABLE} WHERE id = ? FOR UPDATE`, [map.central_record_id]));
    if (row && String(row.login_id) !== m.id) throw new Refusal(404, 'STORY_NOT_FOUND', 'This story was not sent for this user.');
    await takeVersion(tx, ctx, `story:${ctx.recordId}`); // a late, older request must not bring it back
    const data = { storyId: ctx.recordId, status: 'deleted' };
    if (map) await tx.query("DELETE FROM sync_record_map WHERE site_id = ? AND kind = 'story' AND source_record_id = ?", [ctx.site.site_id, ctx.recordId]);
    if (!row) return { result: 'unchanged', data };
    await tx.query(`DELETE FROM ${stories.TABLE} WHERE id = ?`, [row.id]);
    if (map.file_name && map.file_name === row.wedding_photo) ctx.obsolete.push([stories.PHOTO_FOLDER, map.file_name]);
    return { data };
  };
}

const PREPARE = {
  DELETE_REQUEST: prepareDeleteRequest,
  CHANGE_REQUEST: prepareChangeRequest,
  SUCCESS_STORY: prepareStory,
  SUCCESS_STORY_DELETE: prepareStoryDelete,
  PHOTO_DELETE: preparePhotoDelete,
  ACCOUNT_STATUS: prepareStatus,
  USER_DELETE: prepareUserDelete,
  USER_REGISTER: prepareRegister,
  PROFILE_UPDATE: prepareProfile,
  PHOTO_UPLOAD: preparePhoto,
  INITIAL_APPROVAL: prepareApproval,
  PHOTO_APPROVAL: preparePhotoApproval,
  ID_PROOF_UPLOAD: (...a) => prepareDocument('idproof', ...a),
  ID_PROOF_APPROVAL: (...a) => prepareDocumentApproval('idproof', ...a),
  SALARY_SLIP_UPLOAD: (...a) => prepareDocument('salaryslip', ...a),
  SALARY_SLIP_APPROVAL: (...a) => prepareDocumentApproval('salaryslip', ...a),
  HOROSCOPE_UPLOAD: (...a) => prepareDocument('horoscope', ...a),
  HOROSCOPE_APPROVAL: (...a) => prepareDocumentApproval('horoscope', ...a),
  VERIFICATION_UPDATE: prepareVerification,
  ACCOUNT_UPDATE: prepareAccount,
  CREDENTIAL_UPDATE: prepareCredentials,
};

// ------------------------------------------------------------------ one event

const FINAL = "('applied', 'unchanged')";

/** Keeps the outcome of an event that was not applied (its transaction was rolled back). */
async function logFailure(ctx, activity, hash, e) {
  try {
    const row = [activity, ctx.version, String(ctx.userId || '-').slice(0, 100), ctx.centralId || null, e.result, String(e.log || e.message).slice(0, 255), ctx.recordId || null, hash, e.http, e.code];
    await db.query(
      `INSERT INTO sync_inbox (site_id, event_id, event_type, version, source_member_id, central_member_id, result, message, source_record_id, payload_hash, http_status, error_code, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE attempts = attempts + 1`,
      [ctx.site.site_id, ctx.eventId, ...row]
    );
    // a corrected retry may use the same event id; an applied event is never overwritten
    await db.query(
      `UPDATE sync_inbox SET event_type = ?, version = ?, source_member_id = ?, central_member_id = ?, result = ?, message = ?, source_record_id = ?, payload_hash = ?,
          http_status = ?, error_code = ?, updated_at = UTC_TIMESTAMP() WHERE site_id = ? AND event_id = ? AND result NOT IN ${FINAL}`,
      [...row, ctx.site.site_id, ctx.eventId]
    );
  } catch (err) {
    logger.error(`[integration] history not written: ${err.code || err.message}`);
  }
}

const cleanUp = async (files) => {
  for (const [folder, name] of files) await storage.removeFile(folder || '.', path.basename(name)); // eslint-disable-line no-await-in-loop
};

const REPLAY = Symbol('replay');

async function transact(ctx, activity, hash, work) {
  return db.transaction(async (tx) => {
    // Claims the event id: a simultaneous repeat waits here until this transaction has ended.
    await tx.query(
      `INSERT INTO sync_inbox (site_id, event_id, event_type, version, source_member_id, result, payload_hash) VALUES (?, ?, ?, ?, ?, 'processing', ?)
       ON DUPLICATE KEY UPDATE attempts = attempts + 1`,
      [ctx.site.site_id, ctx.eventId, activity, ctx.version, String(ctx.userId), hash]
    );
    const seen = await first(tx, `SELECT result, payload_hash, message FROM sync_inbox WHERE site_id = ? AND event_id = ? AND result IN ${FINAL}`, [ctx.site.site_id, ctx.eventId]);
    if (seen) {
      if (seen.payload_hash !== hash) throw new Refusal(409, 'EVENT_ID_REUSED', 'This X-Event-Id was already used for a different request.');
      return { [REPLAY]: true, result: 'duplicate', originalResult: seen.result };
    }
    const out = await work(tx);
    const result = out.result || 'applied';
    await tx.query(
      `UPDATE sync_inbox SET event_type = ?, version = ?, source_member_id = ?, central_member_id = ?, result = ?, message = ?, source_record_id = ?, payload_hash = ?,
          http_status = ?, error_code = NULL, updated_at = UTC_TIMESTAMP() WHERE site_id = ? AND event_id = ?`,
      [activity, ctx.version, ctx.userId, ctx.centralId, result, out.note ? String(out.note).slice(0, 255) : null, ctx.recordId || null, hash, out.http || 200, ctx.site.site_id, ctx.eventId]
    );
    await tx.query('UPDATE sync_member_map SET last_sync_at = UTC_TIMESTAMP() WHERE site_id = ? AND source_member_id = ?', [ctx.site.site_id, ctx.userId]);
    return { ...out, result };
  });
}

/** Database errors that mean "this data cannot be stored", not "try again". */
function dataError(e) {
  if (e.code === 'ER_DUP_ENTRY') {
    // two requests at the same moment: the unique keys decided
    if (/uq_sync_member_source/.test(e.sqlMessage || '')) return new Refusal(409, 'USER_ALREADY_REGISTERED', 'This user is already registered. Use the update endpoints.');
    return new Refusal(409, 'ACCOUNT_CONFLICT', 'The e-mail address or mobile number already belongs to another ChoiceMarriage account. Accounts are never merged automatically.');
  }
  if (/^(ER_DATA_TOO_LONG|ER_TRUNCATED_WRONG_VALUE.*|ER_BAD_NULL_ERROR|ER_NO_DEFAULT_FOR_FIELD|WARN_DATA_TRUNCATED|ER_WARN_DATA_OUT_OF_RANGE)$/.test(e.code || '')) {
    return new Refusal(422, 'VALIDATION_FAILED', 'ChoiceMarriage cannot store one of the values.', { log: e.code });
  }
  return null;
}
const RETRY = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

/**
 * @param {object} o { site, activity, eventId, version, userId, recordId?, body, files? }
 * @returns {Promise<{http: number, body: object}>}
 */
async function handle({ site, activity, eventId, version, userId, recordId = null, body, files = [] }) {
  const ctx = { site, eventId: String(eventId || '').toLowerCase(), version: Number(version), userId, recordId, centralId: null, written: [], obsolete: [], photos: [] };
  const answer = (http, extra) => ({ http, body: { ...extra, eventId: ctx.eventId, activity } });
  const refuse = (e) => answer(e.http, { success: false, result: e.result, error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } });

  if (!UUID.test(ctx.eventId)) return refuse(new Refusal(400, 'INVALID_EVENT_ID', 'The X-Event-Id header must be a UUID, new for every event.'));
  if (!/^\d{1,15}$/.test(String(version || '')) || ctx.version < 1) {
    return refuse(new Refusal(400, 'INVALID_RECORD_VERSION', 'The X-Record-Version header must be a positive whole number that grows with every change of the record.'));
  }
  const hash = sha256(JSON.stringify([activity, userId || null, recordId, body, files.map((f) => [f.fieldname, sha256(f.buffer)])]));

  try {
    const secret = plaintextField(body);
    if (secret) throw new Refusal(422, 'PLAINTEXT_PASSWORD_REFUSED', `The field ${secret} is never accepted. Do not send passwords, only the stored hash in auth_password.`);
    if (activity !== 'USER_REGISTER' && !USER_ID.test(String(userId))) throw invalid({ userId: 'is not a valid user id' });
    if (activity === 'USER_REGISTER' && typeof body.userId === 'string') ctx.userId = body.userId.slice(0, 100); // for the history
    const allowed = String(site.allowed_events || '').split(',').map((s) => s.trim()).filter((s) => ACTIVITIES[s]);
    if (!Number(site.sync_enabled) || (allowed.length && !allowed.includes(activity)) || (OPTIONAL[activity] && !config.integration[OPTIONAL[activity]])) throw new Refusal(403, 'ACTIVITY_NOT_ALLOWED', 'This activity is switched off for your website.');
    if (activity === 'INITIAL_APPROVAL') ctx.plan = await activation.defaultPlan();
    const work = await PREPARE[activity](ctx, body, files);

    let out;
    for (let attempt = 1; ; attempt += 1) {
      try {
        out = await transact(ctx, activity, hash, work); // eslint-disable-line no-await-in-loop
        break;
      } catch (e) {
        await cleanUp(ctx.written); // eslint-disable-line no-await-in-loop
        Object.assign(ctx, { written: [], obsolete: [], photos: [] });
        if (!RETRY.has(e.code) || attempt >= 3) throw e;
      }
    }
    // after the commit: old files go, new photos get the website's watermark like any upload
    await cleanUp(ctx.obsolete);
    for (const name of ctx.photos) await watermark.onPhotoUploaded(name); // eslint-disable-line no-await-in-loop
    if (out[REPLAY]) return answer(200, { success: true, result: 'duplicate', originalResult: out.originalResult, userId: ctx.userId });
    return answer(out.http || 200, { success: true, result: out.result, userId: ctx.userId, ...out.data });
  } catch (err) {
    const e = err instanceof Refusal ? err : dataError(err);
    if (e) {
      await logFailure(ctx, activity, hash, e);
      return refuse(e);
    }
    logger.error(`[integration] ${site.site_id} ${activity} ${ctx.eventId} failed: ${err.code || err.message}`);
    const failed = new Refusal(500, 'TEMPORARY_FAILURE', 'The event could not be processed. Send it again later with the same X-Event-Id.', { result: 'failed' });
    await logFailure(ctx, activity, hash, Object.assign(failed, { log: err.code || 'internal error' }));
    return refuse(failed);
  }
}

module.exports = { ACTIVITIES, DOCUMENTS, UUID, USER_ID, Refusal, handle, typeOf };

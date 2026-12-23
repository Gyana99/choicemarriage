'use strict';

/** Port of App\Http\Controllers\userController. */
const crypto = require('crypto');
const db = require('../config/database');
const storage = require('../services/fileStorageService');
const watermark = require('../services/watermarkService');
const memberSync = require('../services/memberSyncService');
const centralOutbox = require('../services/centralSync/outbox');
const notifications = require('../services/emailNotificationService');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send } = require('../utils/response');
const { need, opt, rawObj } = require('../helpers/input');
const config = require('../config/environment');
const logger = require('../utils/logger');
const { isAdmin } = require('../middleware/jwtAuth');

/** `$data->x ?? default` on json_decode(php://input) (null data -> default). */
function field(data, key, fallback) {
  if (!data || typeof data !== 'object') return fallback;
  const v = data[key];
  return v === undefined || v === null ? fallback : v;
}

/** new DateTime($dob) — invalid strings threw (HTTP 500); '' means "now". */
function ageFromDob(dob) {
  if (dob === '' || dob === null || dob === undefined) return 0;
  if (!php.parseDateTime(dob, 'UTC')) throw new HttpError(500, 'DateTime::__construct(): Failed to parse time string', { expose: false });
  return php.ageInYears(dob);
}

function generateProfileId(prefix) {
  const letter = () => String.fromCharCode(64 + php.rand(0, 26));
  return `${prefix}${letter()}${php.rand(0, 9)}${letter()}${php.rand(0, 9)}${letter()}${php.rand(1000, 9999)}`;
}

function registrationFields(data) {
  const password = field(data, 'password', undefined);
  return {
    profiletype: field(data, 'profiletype', 'myself'),
    email: field(data, 'email', ''),
    phone: field(data, 'phone', ''),
    password: password !== undefined ? php.md5(password) : '',
    passwordCreatedByAdmin: password !== undefined ? password : '',
    gender: field(data, 'gender', ''),
    religion: field(data, 'user_religion', ''),
    caste: field(data, 'user_caste', ''),
    subcaste: field(data, 'user_subcaste', ''),
    fname: field(data, 'fname', ''),
    lname: field(data, 'lname', ''),
    dob: field(data, 'dob', ''),
    motherTongue: field(data, 'user_mother_toungh', ''),
    marital: field(data, 'user_marital_status', ''),
    ccode: field(data, 'ccode', ''),
    weside: field(data, 'weside', null),
    wccode: field(data, 'wccode', null),
    wno: field(data, 'wno', null),
    userchild: field(data, 'userchild', null),
  };
}

const str = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

async function register(f, userId, age) {
  await db.transaction(async (tx) => {
    await tx.query(
      'INSERT INTO auth_user (auth_ID, auth_email, auth_password, auth_phone_no, auth_name, password_created_by_admin) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, f.email, f.password, f.phone, `${str(f.fname)} ${str(f.lname)}`, f.passwordCreatedByAdmin]
    );
    await tx.query(
      `INSERT INTO user_info (user_id, user_profileType, user_phone_no, country_code, user_gender, user_email, user_fname, user_lname, user_dob,
        status, deleted, user_mother_toungh, user_marital_status, user_age, user_full_name, data_come_from, whats_app_c_code, user_whatsapp_no,
        user_has_complete_profile, user_child)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [userId, f.profiletype, f.phone, f.ccode, f.gender, f.email, f.fname, f.lname, f.dob, f.motherTongue, f.marital, age,
        `${str(f.fname)} ${str(f.lname)}`, f.weside, f.wccode, f.wno, f.userchild]
    );
    await tx.query('INSERT INTO user_religion (user_ID, user_religion, user_caste, user_subcaste, completed) VALUES (?, ?, ?, ?, 1)', [
      userId, f.religion, f.caste, f.subcaste,
    ]);
    await centralOutbox.record(tx, { type: 'MEMBER_REGISTERED', userId, sourceTable: 'user_info', sourceId: userId });
  });
  await memberSync.enqueue(userId); // copy to the other site (MEMBER_SYNC_*); never throws
}

function dbErrorMessage(e) {
  if (e && e.sqlMessage) return `SQLSTATE[${e.sqlState || 'HY000'}]: ${e.sqlMessage}`;
  return e && e.message ? e.message : 'Error';
}

async function addUserDataFirstApi(req, res) {
  const f = registrationFields(rawObj(req));
  const prefix = await db.query('SELECT prefix_id_name FROM prefix_id');
  if (!prefix.length) throw new HttpError(500, 'Undefined array key 0', { expose: false });
  const userId = generateProfileId(str(prefix[0].prefix_id_name));
  const age = ageFromDob(f.dob);
  if ([f.profiletype, f.email, f.phone, f.password, f.gender].some(php.phpEmpty)) {
    return send(res, { status: false, success: false, message: 'Please Fill All Data' });
  }
  const exists = await db.query('SELECT COUNT(*) AS c FROM auth_user WHERE auth_email = ? OR auth_phone_no = ?', [f.email, f.phone]);
  if (Number(exists[0].c) !== 0) return send(res, { status: false, success: false, message: 'Email or Phone number already exists!' });
  try {
    await register(f, userId, age);
    notifications.sendRegistrationEmail(userId); // queued; never throws or delays the answer
    return send(res, { status: true, success: true, profileID: userId, message: 'Congratulations! Your Registration Done' });
  } catch (e) {
    return send(res, { status: false, success: false, message: dbErrorMessage(e) });
  }
}

/** Variant taking the profile id from the client (unused by the Angular apps). */
async function addUserDataFirstApi10(req, res) {
  const data = rawObj(req);
  const f = registrationFields(data);
  const userId = field(data, 'user_id', null);
  const age = ageFromDob(f.dob);
  if ([f.profiletype, f.email, f.phone, f.password, f.gender].some(php.phpEmpty)) {
    return send(res, { status: false, success: false, message: 'Please Fill All Data' });
  }
  const exists = await db.query('SELECT COUNT(*) AS c FROM auth_user WHERE auth_email = ? OR auth_phone_no = ?', [f.email, f.phone]);
  if (Number(exists[0].c) === 0) {
    try {
      await register(f, userId, age);
      notifications.sendRegistrationEmail(userId); // queued; never throws or delays the answer
      return send(res, { status: true, success: true, profileID: userId, message: 'Congratulations! Your Registration Done' });
    } catch (e) {
      return send(res, { status: false, success: false, message: dbErrorMessage(e) });
    }
  }
  // PHP: first(['user_id']) on auth_user — that column does not exist, so this always failed (HTTP 500).
  await db.query('SELECT user_id FROM auth_user WHERE auth_email = ? OR auth_phone_no = ? LIMIT 1', [f.email, f.phone]);
  return send(res, { status: false, success: false, message: 'Email or Phone number already exists!' });
}

async function getsetdata(req, res) {
  const id = field(rawObj(req), 'id', '');
  const rows = await db.query('SELECT 1 FROM apierror WHERE generatedId = ? LIMIT 1', [id]);
  const ok = rows.length > 0;
  return send(res, { status: ok, success: ok, message: 'Email or Phone number already exists!' });
}

async function addUserDataSecondApi(req, res) {
  const data = rawObj(req);
  const fname = field(data, 'fname', '');
  const lname = field(data, 'lname', '');
  const dob = field(data, 'dob', '');
  const profileID = field(data, 'profileID', '');
  const u = await db.query('UPDATE user_info SET user_fname = ?, user_lname = ?, user_dob = ? WHERE user_id = ?', [fname, lname, dob, profileID]);
  const a = await db.query('UPDATE auth_user SET auth_name = ? WHERE auth_ID = ?', [`${str(fname)} ${str(lname)}`, profileID]);
  if (u.changedRows > 0 && a.changedRows > 0) {
    await memberSync.enqueue(str(profileID), 'update'); // send the changed name / date of birth to the other site too
    await centralOutbox.record(db, { type: 'PROFILE_UPDATED', userId: str(profileID), sourceTable: 'user_info', sourceId: str(profileID) });
    return send(res, { status: true, success: true, message: 'Congratulation! your account setup done' });
  }
  return send(res, { status: false, success: false, message: 'Data not Inserted Successfully !' });
}

const first = async (sql, params) => {
  const rows = await db.query(sql, params);
  return rows.length ? rows[0] : null;
};

/** /getprofile */
async function fatchAllaDataByUserId(req, res) {
  const userid = opt(req.input, 'userid', '');
  try {
    const userInfo = await first('SELECT * FROM user_info WHERE user_id = ? LIMIT 1', [userid]);
    const authUser = await first('SELECT auth_phone_no FROM auth_user WHERE auth_ID = ? LIMIT 1', [userid]);
    if (!authUser) throw new Error('Attempt to read property "auth_phone_no" on null');
    if (!userInfo) throw new Error('Attempt to assign property "user_phone_no" on null');
    userInfo.user_phone_no = authUser.auth_phone_no;
    // This route is public: never send the login OTP (or any other configured secret column).
    for (const c of config.security.sensitiveColumns) delete userInfo[c];
    const edu = await first('SELECT * FROM user_education_occupations WHERE user_ID = ? LIMIT 1', [userid]);
    const religion = await first('SELECT * FROM user_religion WHERE user_ID = ? LIMIT 1', [userid]);
    const about = await first('SELECT * FROM user_about WHERE user_ID = ? LIMIT 1', [userid]);
    const diet = await first('SELECT * FROM user_diet_hobbies WHERE user_ID = ? LIMIT 1', [userid]);
    const family = await first('SELECT * FROM user_family WHERE user_ID = ? LIMIT 1', [userid]);
    const locations = await first('SELECT * FROM user_locations WHERE user_ID = ? LIMIT 1', [userid]);
    const physical = await first('SELECT * FROM user_physical_details WHERE user_ID = ? LIMIT 1', [userid]);
    const pref = await first('SELECT * FROM user_partnerpreference WHERE user_ID = ? LIMIT 1', [userid]);
    const images = await db.query('SELECT * FROM user_profile_images WHERE user_ID = ?', [userid]);
    const plans = await db.query('SELECT * FROM user_plan_deatils WHERE user_id = ?', [userid]);
    const horoscope = await first('SELECT * FROM user_horoscope WHERE user_id = ? LIMIT 1', [userid]);

    const done = (o) => Boolean(o) && php.looseEquals(o.completed, 1);
    const complete = php.looseEquals(userInfo.user_has_complete_profile, 1) && done(edu) && done(religion) && done(about) && done(diet) &&
      done(family) && done(locations) && done(physical) && done(images[0]) && done(horoscope) && pref !== null;

    return send(res, {
      status: true,
      success: true,
      user_info: userInfo,
      user_education_occupations: edu ?? [],
      user_religion: religion ?? {},
      user_about: about ?? [],
      user_diet_hobbies: diet ?? [],
      user_family: family ?? [],
      user_locations: locations ?? [],
      user_physical_details: physical ?? [],
      ...(complete
        ? { user_profile_images: images, user_partnerpreference: pref ?? [] }
        : { user_partnerpreference: pref ?? [], user_profile_images: images }),
      user_profile_status: complete ? 'Completed' : 'Not Completed',
      user_plan_deatils: plans,
      user_horoscope_deatils: horoscope ?? {},
    });
  } catch (e) {
    return send(res, { status: false, success: false, message: `ErrorErrorException: ${e.message}` });
  }
}

const IMAGE_SIGNATURES = [[0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47], [0x47, 0x49, 0x46, 0x38], [0x52, 0x49, 0x46, 0x46], [0x42, 0x4d]];

function isImage(buf) {
  return Buffer.isBuffer(buf) && IMAGE_SIGNATURES.some((sig) => sig.every((b, i) => buf[i] === b));
}

/**
 * /upload (multipart "file", profile id in "q"). Saved as <md5>.jpg in the upload root, as before.
 * The response also says where the photo is: `file_url` for everyone, and the real server folder
 * (`folder`, `file_path`) for admin tokens only, so members never see the server's directory layout.
 */
async function uploadImage(req, res) {
  const file = req.file;
  if (!file) return send(res, { success: false, message: 'No file uploaded' });
  if (!isImage(file.buffer)) return send(res, { success: false, message: 'Only image files are allowed' });
  const profileId = need(req.input, 'q');
  const generated = `${php.md5(`${str(profileId)}_${Math.floor(Date.now() / 1000)}${php.uniqid()}${crypto.randomInt(1e9)}`)}.jpg`;
  if (!(await storage.writeFile('.', generated, file.buffer))) {
    return send(res, { success: false, message: 'Unable to Store Data' });
  }
  const row = { completed: 1, user_ID: profileId, user_feature_images: generated, user_profile_images: generated };
  await db.query('INSERT INTO user_profile_images (completed, user_ID, user_feature_images, user_profile_images) VALUES (1, ?, ?, ?)', [
    profileId, generated, generated,
  ]);
  const filePath = storage.safePath('.', generated);
  logger.info(`Profile photo saved: ${filePath}`);
  // Keep the original aside and draw the website watermark on the public copy.
  await watermark.onPhotoUploaded(generated);
  const location = { file_url: `${config.appUrl.replace(/\/+$/, '')}/storage/${generated}` };
  if (isAdmin(req)) Object.assign(location, { folder: storage.safePath('.'), file_path: filePath });
  return send(res, { success: true, message: 'File Uploaded Successfully', data: row, ...location });
}

async function defaultPlan() {
  const plan = await db.query('SELECT * FROM membership_plan WHERE membership_plan_default = 1');
  if (!plan.length) throw new HttpError(500, 'Undefined array key 0', { expose: false });
  return plan[0];
}

/** date('Y-m-d h:i:s', strtotime(date('Y-m-d h:i:s') . ' +N days'))  — note the 12-hour clock. */
function planEndingDate(days) {
  const nowStr = php.phpDate('Y-m-d h:i:s');
  if (!php.isNumericString(String(days)) && typeof days !== 'number') return '1970-01-01 12:00:00';
  const base = php.parseDateTime(nowStr);
  return php.phpDate('Y-m-d h:i:s', php.addDays(base, Number(days)));
}

/**
 * Admin "Approve & Activate": approves the member and gives the default plan (counters + plan row).
 * One transaction, and the member row is locked first: an unknown member, or one that already has a
 * plan (second click, second admin), is refused before anything is written, so the plan counters
 * are never added twice.
 */
async function userActivation(req, res) {
  const id = String(opt(req.input, 'id', '') ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return send(res, { status: false, success: false, message: 'Invalid member ID' });
  const plan = await defaultPlan();
  const counters = [id, plan.membership_plan_no_of_photo, plan.membership_plan_of_send_message, plan.membership_plan_no_of_horscope,
    plan.membership_plan_no_of_contact, plan.membership_plan_show_contact_number_other, plan.membership_plan_chating, plan.membership_plan_visibility];
  const cols = '(user_id, photoviwe, sendmessage, horscope, contact_view, contact_view_other, chating, profile_viwe) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';

  const out = await db.transaction(async (tx) => {
    const user = await tx.query('SELECT user_id, user_email FROM user_info WHERE user_id = ? FOR UPDATE', [id]);
    if (!user.length) return { success: false, message: 'Member not found.' };
    const hasPlan = await tx.query('SELECT 1 FROM user_plan_deatils WHERE user_id = ? LIMIT 1', [id]);
    if (hasPlan.length) return { success: false, message: 'This member is already activated and has a membership plan.' };

    await tx.query(`INSERT INTO edited_plan_details ${cols}`, counters);
    await tx.query(`INSERT INTO plan_details ${cols}`, counters);
    await tx.query(
      "UPDATE user_info SET user_membership_plan_type = ?, user_ready_for_active_account = 0, user_membership_plan_active = 1, user_status = 'Approved' WHERE user_id = ?",
      [plan.membership_plan_type, id]
    );
    await tx.query(
      'INSERT INTO user_plan_deatils (user_id, user_email, user_plan_type, user_plan_id, plan_ending_date) VALUES (?, ?, ?, ?, ?)',
      [id, user[0].user_email, plan.membership_plan_type, plan.membership_plan_id, planEndingDate(plan.membership_plan_validity_date)]
    );
    await centralOutbox.record(tx, { type: 'MEMBER_APPROVED', userId: id, sourceTable: 'user_info', sourceId: id, req });
    return { success: true, message: 'Member approved and the default plan activated.' };
  });
  return send(res, { status: out.success, ...out });
}

async function profileValidation(req, res) {
  const id = opt(req.input, 'id', '');
  const images = await db.query('SELECT user_profile_images FROM user_profile_images WHERE user_ID = ?', [id]);
  if (!images.length) throw new HttpError(500, 'Undefined array key 0', { expose: false });
  const r = await db.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [images[0].user_profile_images, id]);
  if (r.changedRows > 0) return send(res, { success: true, message: 'Approvaled' });
  return send(res, { success: false, message: 'Not Approvaled' });
}

async function getAllDataById(req, res) {
  const id = opt(req.input, 'id', '');
  const rows = await db.query(
    `SELECT * FROM user_info
      LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
      LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
      LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
      LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
      LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
      LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
      LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
      LEFT JOIN auth_user ON user_info.user_id = auth_user.auth_ID
      LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
      WHERE user_info.user_id = ?`,
    [str(id)]
  );
  if (!rows.length) return send(res, { status: false, success: false, message: 'No Match Found' });
  // The join includes auth_user: strip passwords / OTPs for every caller, admins included
  // (no admin screen uses them, and a password hash has no business in the browser).
  const data = rows.map((row) => {
    const copy = { ...row };
    for (const c of config.security.sensitiveColumns) delete copy[c];
    return copy;
  });
  return send(res, { status: true, success: true, data, message: `${data.length} records Match` });
}

/** Admin base64 profile image upload into the upload root: <user_Id><uniqid>.<ext> */
async function uplodeimageadmin(req, res) {
  const input = req.input;
  const dataUri = need(input, 'data');
  const id = need(input, 'user_Id');
  const parsed = storage.parseDataUri(dataUri);
  if (!parsed || !storage.isSafeNamePart(str(id))) {
    return send(res, { success: false, message: 'File could not be saved.' }, 500);
  }
  const name = `${str(id)}${php.uniqid()}.${parsed.ext}`;
  if (!(await storage.writeFile('.', name, parsed.buffer))) return send(res, { success: false, message: 'File could not be saved.' }, 500);
  await watermark.onPhotoUploaded(name);
  await db.query(
    "INSERT INTO user_profile_images (user_ID, user_profile_images, user_feature_images, status, completed) VALUES (?, ?, ?, 'pending', 1)",
    [id, name, name]
  );
  return send(res, { success: true, message: 'File Uploaded Successfully' });
}

module.exports = {
  addUserDataFirstApi,
  addUserDataFirstApi10,
  getsetdata,
  addUserDataSecondApi,
  fatchAllaDataByUserId,
  uploadImage,
  userActivation,
  profileValidation,
  getAllDataById,
  uplodeimageadmin,
  _internal: { generateProfileId, planEndingDate, isImage, ageFromDob },
};

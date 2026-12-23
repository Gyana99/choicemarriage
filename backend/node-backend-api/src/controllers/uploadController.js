'use strict';

/**
 * Port of uplodeController: base64 "data:<mime>;base64,..." uploads into sub-folders of the
 * shared storage directory, plus the nearest-city lookup.
 *
 * Folder names, generated file names (<uniqid>.<ext> / <user><uniqid>.<ext>) and responses are
 * unchanged. Uploads are now restricted to real images / PDFs (content checked) and user ids
 * used in file names must be plain profile ids, which closes the path-traversal and
 * "upload a .php file" holes of the PHP version.
 */
const db = require('../config/database');
const storage = require('../services/fileStorageService');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send } = require('../utils/response');
const { need, opt } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

const NOT_AN_IMAGE = 'Please upload a valid image file (JPG, PNG, GIF or WEBP).';
const NOT_SAVED = 'The file could not be saved. Please try again.';

const { columnsExist } = require('../helpers/optionalColumns');
const { ownsProfile } = require('../helpers/memberIdentity');

const str = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Undefined $user_arr after a failed insert in PHP -> HTTP 500. */
function undefinedResult() {
  return new HttpError(500, 'Undefined variable $user_arr', { expose: false });
}

// ------------------------------------------------------------------ user documents

/** idproof / horoscope / paymentslip: replace the previous file of the user. */
function documentUpload(folder, table) {
  return async (req, res) => {
    const input = req.input;
    const dataUri = need(input, 'data');
    const id = need(input, 'user_Id');
    const parsed = storage.parseDataUri(dataUri);
    if (!parsed || !storage.isSafeNamePart(str(id))) {
      return send(res, { success: false, message: 'File could not be saved.' }, 500);
    }
    // members upload their own documents only (admins upload for any member)
    if (!(await ownsProfile(req, str(id)))) return send(res, { success: false, message: 'Unauthorized Access' }, 403);
    const fileName = `${str(id)}${php.uniqid()}.${parsed.ext}`;
    if (!(await storage.writeFile(folder, fileName, parsed.buffer))) {
      return send(res, { success: false, message: 'File could not be saved.' }, 500);
    }
    const existing = await db.query(`SELECT * FROM ${table} WHERE user_ID = ? LIMIT 1`, [id]);
    if (existing.length) {
      await storage.removeFile(folder, existing[0].ID_image);
      // a new file waits for review again (an earlier rejection and its reason no longer apply)
      const reviewed = await columnsExist(table, ['review_status', 'review_note', 'reviewed_by', 'reviewed_at', 'created_At']);
      await db.query(
        `UPDATE ${table} SET ID_image = ?, status = 0${reviewed ? ', review_status = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL, created_At = NOW()' : ''} WHERE user_ID = ?`,
        [fileName, id]
      );
    } else {
      await db.query(`INSERT INTO ${table} (user_ID, ID_image) VALUES (?, ?)`, [id, fileName]);
    }
    return send(res, { success: true, message: 'File Uploaded Successfully' });
  };
}

// ------------------------------------------------------------------ admin site images

/**
 * Generic "image + created_At" admin uploads.
 * @param {string} folder  storage sub-folder
 * @param {(input, file) => [string, object]} row  returns [table, columns]
 */
function siteImageUpload(folder, row) {
  return async (req, res) => {
    const input = req.input;
    const dataUri = need(input, 'image');
    const parsed = storage.parseDataUri(dataUri);
    if (!parsed) return send(res, { success: false, message: NOT_AN_IMAGE });
    const fileName = `${php.uniqid()}.${parsed.ext}`;
    const [table, columns] = row(input, fileName);
    if (!(await storage.writeFile(folder, fileName, parsed.buffer))) return send(res, { success: false, message: NOT_SAVED });
    const cols = Object.keys(columns);
    const r = await db.query(
      `INSERT INTO ${table} (${cols.map((c) => db.escapeId(c)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => columns[c])
    );
    if (!r.affectedRows) throw undefinedResult();
    return send(res, { success: true, message: 'File Uploaded Successfully' });
  };
}

const logoUplode = siteImageUpload('logo_image', (input, file) => ['logo_table', { image: file, created_At: need(input, 'date') }]);
const homeLogoUplode = siteImageUpload('logo_image', (input, file) => ['homepage_icon', { image: file, created_At: need(input, 'date') }]);
const bannerUplode = siteImageUpload('banner', (input, file) => [
  'banner_image', { image: file, created_At: need(input, 'date'), index: need(input, 'index') },
]);
const waterMark = siteImageUpload('watermark', (input, file) => ['watermark', { image: file, created_At: need(input, 'date') }]);
const barCode = siteImageUpload('barcode', (input, file) => [
  'barcode',
  { image: file, created_At: need(input, 'date'), name: need(input, 'name'), phoneno: need(input, 'phoneno'), upi: need(input, 'upi') },
]);
// /bannerAdv (advertisement banners) lives in advertisementController.js.

/** /eventImageUplode — public in Lumen; now admin-only (used by the admin custom-mail screen). */
async function eventImageUplode(req, res) {
  if (!isAdmin(req)) return send(res, { error: 'Token not provided' }, 401);
  const parsed = storage.parseDataUri(need(req.input, 'data'));
  if (!parsed) return send(res, { success: false, message: NOT_AN_IMAGE, 'File name': '' });
  const fileName = `${php.uniqid()}.${parsed.ext}`;
  if (!(await storage.writeFile('event_img', fileName, parsed.buffer))) {
    return send(res, { success: false, message: NOT_SAVED, 'File name': '' });
  }
  return send(res, { success: true, message: 'File Uploaded Successfully', Filename: fileName });
}

// ------------------------------------------------------------------ nearest city

async function getCityNameFromLongitudeAndLatitude(req, res) {
  const lat = opt(req.input, 'latitude', null);
  const lon = opt(req.input, 'longitude', null);
  const isNum = (v) => typeof v === 'number' || php.isNumericString(String(v));
  if (!isNum(lat) || !isNum(lon)) {
    throw new HttpError(500, 'SQLSTATE[42000]: Syntax error or access violation', { expose: false });
  }
  const rows = await db.query(
    `SELECT city_name, (6371 * acos(cos(radians(?)) * cos(radians(latitude)) * cos(radians(longitude) - radians(?)) + sin(radians(?)) * sin(radians(latitude)))) AS distance
       FROM city ORDER BY distance ASC LIMIT 4`,
    [Number(lat), Number(lon), Number(lat)]
  );
  return send(res, { city_name: rows, status: true });
}

module.exports = {
  idProofUplode: documentUpload('idproof', 'use_id_upload'),
  horoscopeUplode: documentUpload('horoscope', 'use_horoscope_upload'),
  paymentSlipUplode: documentUpload('paymentslip', 'use_payment_slip_upload'),
  logoUplode,
  homeLogoUplode,
  bannerUplode,
  waterMark,
  barCode,
  eventImageUplode,
  getCityNameFromLongitudeAndLatitude,
};

'use strict';

/**
 * Advertisement banners (table `advertisement`, images in <UPLOAD_PATH>/Advertisement/banner/).
 *
 * Positions (column `type`, unchanged from the Lumen / old Angular code):
 *   1 = "Top on Success story"  -> public home page, banner slider above "How it works"
 *   2 = "Top on Footer"         -> public home page, banner slider above the footer
 *   3 = "After Login"           -> member area (Find Matches page)
 *
 * Targeting: global = 1 shows everywhere; global = 0 shows only to visitors whose nearest
 * cities (from /getcitynamefromlogitudeandlatitude) are in the JSON `city` list.
 *
 * Public:  GET|POST /advertisements          active, started, unexpired banners; safe fields only
 * Admin:   POST /bannerAdv                    create (legacy route, now also title/redirect/order/start)
 *          POST /bannerAdvUpdate              edit any field, optionally replace the image
 *          POST /bannerAdvDelete              delete rows and their image files
 * Publish / unpublish keep using /makeActinForMultipulData (admin-only), as before.
 */
const db = require('../config/database');
const config = require('../config/environment');
const storage = require('../services/fileStorageService');
const php = require('../utils/php');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');

const FOLDER = 'Advertisement/banner';
const TYPES = [1, 2, 3];
const MAX_CITIES = 10;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ------------------------------------------------------------------ helpers

/** Today as YYYY-MM-DD in the app timezone (expiry and start dates are calendar days). */
function today() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: config.appTimezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date());
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Accept only absolute http(s) URLs or site-relative paths ("/membership").
 * Returns '' for empty input and null for anything else (javascript:, data:, //host, ...).
 */
function cleanRedirectUrl(v) {
  if (v === undefined || v === null) return '';
  const s = String(v).trim();
  if (s === '') return '';
  if (s.length > 500) return null;
  if (/^\/(?![\/\\])/.test(s) && !/[\s<>"']/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch (e) {
    /* invalid */
  }
  return null;
}

function cleanText(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
}

function cleanDate(v) {
  if (v === undefined || v === null || v === '') return '';
  const s = String(v).slice(0, 10);
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
}

function cleanCities(v) {
  let list = v;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch (e) {
      list = list.split(',');
    }
  }
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((c) => cleanText(typeof c === 'object' && c ? c.city_name : c, 80)).filter(Boolean))].slice(0, 200);
}

function toInt(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Validate the editable fields of an admin request.
 * @returns {{ errors: string[], row: object }} row holds only the columns that were sent.
 */
function readFields(input, { creating }) {
  const errors = [];
  const row = {};
  const has = (k) => input && Object.prototype.hasOwnProperty.call(input, k);

  if (creating || has('type')) {
    const type = toInt(opt(input, 'type'), NaN);
    if (!TYPES.includes(type)) errors.push('Please select a valid position.');
    else row.type = type;
  }
  if (has('title')) row.title = cleanText(input.title, 150) || null;
  if (has('redirect_url')) {
    const url = cleanRedirectUrl(input.redirect_url);
    if (url === null) errors.push('Redirect URL must start with http://, https:// or / (a page of this site).');
    else row.redirect_url = url || null;
  }
  if (has('sort_order')) {
    const n = toInt(input.sort_order, NaN);
    if (!Number.isFinite(n) || n < 0 || n > 9999) errors.push('Display order must be a number from 0 to 9999.');
    else row.sort_order = n;
  }
  if (creating || has('expirydate')) {
    const d = cleanDate(opt(input, 'expirydate'));
    if (!d) errors.push('Please select a valid expiry date.');
    else row.expirydate = d;
  }
  if (has('start_date')) {
    const d = cleanDate(input.start_date);
    if (d === null) errors.push('Please select a valid start date.');
    else row.start_date = d || null;
  }
  if (row.start_date && row.expirydate && row.start_date > row.expirydate) {
    errors.push('Start date must be on or before the expiry date.');
  }
  if (has('status')) row.status = toInt(input.status, 0) === 1 ? 1 : 0;

  if (creating || has('global')) {
    const global = toInt(opt(input, 'global', 0), 0) === 1 ? 1 : 0;
    row.global = global;
    if (global === 1) {
      row.country = null;
      row.state = null;
      row.city = JSON.stringify([]);
    } else {
      const cities = cleanCities(opt(input, 'city', []));
      if (!cities.length) errors.push('Select at least one city, or choose Global.');
      row.country = cleanText(opt(input, 'country', ''), 45) || null;
      row.state = cleanText(opt(input, 'state', ''), 45) || null;
      row.city = JSON.stringify(cities);
    }
  }
  return { errors, row };
}

async function insertRow(row) {
  const cols = Object.keys(row);
  const r = await db.query(
    `INSERT INTO advertisement (${cols.map((c) => db.escapeId(c)).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((c) => row[c])
  );
  return r.insertId;
}

function parseIds(v) {
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return [...new Set(list.map((x) => toInt(x, NaN)).filter((n) => Number.isFinite(n) && n > 0))];
}

// ------------------------------------------------------------------ public

/**
 * Active banners for the public site.
 * Input (query string or JSON body):
 *   type    "1" | "1,2" | [1,2]   positions wanted (default: all)
 *   cities  "A,B" | ["A","B"]     visitor's nearest cities (optional; max 10 used)
 * Output: { success, data: [{ id, type, title, image, redirect_url, sort_order }] }
 */
async function publicList(req, res) {
  const src = { ...(req.query || {}), ...(req.input && typeof req.input === 'object' ? req.input : {}) };
  const rawTypes = Array.isArray(src.type) ? src.type : String(src.type ?? '').split(',');
  let types = [...new Set(rawTypes.map((t) => toInt(t, NaN)).filter((t) => TYPES.includes(t)))];
  if (!types.length) types = TYPES;
  const cities = cleanCities(src.cities ?? src.city).slice(0, MAX_CITIES);

  const day = today();
  const params = [...types, day, day];
  let cityClause = '';
  if (cities.length) {
    // `city` holds a JSON list such as ["Bhubaneswar","Cuttack"]; match whole names, case-insensitive.
    cityClause = ' OR (global = 0 AND (' + cities.map(() => "city LIKE ? ESCAPE '\\\\'").join(' OR ') + '))';
    for (const c of cities) params.push(`%"${c.replace(/[\\%_"]/g, (m) => '\\' + m)}"%`);
  }
  const rows = await db.query(
    `SELECT id, type, title, image, redirect_url, sort_order
       FROM advertisement
      WHERE status = 1
        AND type IN (${types.map(() => '?').join(', ')})
        AND image IS NOT NULL AND image <> ''
        AND (expirydate IS NULL OR expirydate = '' OR LEFT(expirydate, 10) >= ?)
        AND (start_date IS NULL OR start_date = '' OR LEFT(start_date, 10) <= ?)
        AND (global = 1${cityClause})
      ORDER BY type ASC, sort_order ASC, id DESC`,
    params
  );
  const data = rows
    .filter((r) => storage.isSafeNamePart(String(r.image).replace(/\.[A-Za-z0-9]{2,5}$/, '')))
    .map((r) => ({
      id: r.id,
      type: Number(r.type),
      title: r.title || '',
      image: r.image,
      redirect_url: cleanRedirectUrl(r.redirect_url) || '',
      sort_order: Number(r.sort_order) || 0,
    }));
  res.set('Cache-Control', 'no-store');
  return send(res, { status: true, success: true, data });
}

// ------------------------------------------------------------------ admin

/** POST /bannerAdv — create. Accepts the legacy body ({ image, date, type, global, country, state, city, expirydate }). */
async function create(req, res) {
  const input = req.input || {};
  const parsed = storage.parseDataUri(opt(input, 'image'));
  if (!parsed) return send(res, { success: false, message: 'Please upload a valid image file (JPG, PNG, GIF or WEBP).' });
  const { errors, row } = readFields(input, { creating: true });
  if (errors.length) return send(res, { success: false, message: errors[0], errors });

  const fileName = `${php.uniqid()}.${parsed.ext}`;
  if (!(await storage.writeFile(FOLDER, fileName, parsed.buffer))) {
    return send(res, { success: false, message: 'The file could not be saved. Please try again.' });
  }
  const now = new Date().toISOString();
  const created = typeof input.date === 'string' && input.date.length <= 45 ? input.date : now;
  try {
    const id = await insertRow({ image: fileName, created_At: created, status: row.status ?? 0, sort_order: 0, ...row });
    return send(res, { success: true, message: 'File Uploaded Successfully', id });
  } catch (err) {
    await storage.removeFile(FOLDER, fileName);
    throw err;
  }
}

/** POST /bannerAdvUpdate — { id, ...fields, image?: dataUri }. */
async function update(req, res) {
  const input = req.input || {};
  const id = toInt(opt(input, 'id'), NaN);
  if (!Number.isFinite(id) || id <= 0) return send(res, { success: false, message: 'Advertisement not found.' }, 404);
  const existing = await db.query('SELECT * FROM advertisement WHERE id = ? LIMIT 1', [id]);
  if (!existing.length) return send(res, { success: false, message: 'Advertisement not found.' }, 404);

  const { errors, row } = readFields(input, { creating: false });
  const start = row.start_date !== undefined ? row.start_date : existing[0].start_date;
  const end = row.expirydate !== undefined ? row.expirydate : existing[0].expirydate;
  if (!errors.length && start && end && String(start).slice(0, 10) > String(end).slice(0, 10)) {
    errors.push('Start date must be on or before the expiry date.');
  }
  if (errors.length) return send(res, { success: false, message: errors[0], errors });

  let newFile = null;
  const img = opt(input, 'image');
  if (typeof img === 'string' && img.startsWith('data:')) {
    const parsed = storage.parseDataUri(img);
    if (!parsed) return send(res, { success: false, message: 'Please upload a valid image file (JPG, PNG, GIF or WEBP).' });
    newFile = `${php.uniqid()}.${parsed.ext}`;
    if (!(await storage.writeFile(FOLDER, newFile, parsed.buffer))) {
      return send(res, { success: false, message: 'The file could not be saved. Please try again.' });
    }
    row.image = newFile;
  }
  row.updated_At = new Date().toISOString();

  const cols = Object.keys(row);
  try {
    await db.query(
      `UPDATE advertisement SET ${cols.map((c) => `${db.escapeId(c)} = ?`).join(', ')} WHERE id = ?`,
      [...cols.map((c) => row[c]), id]
    );
  } catch (err) {
    if (newFile) await storage.removeFile(FOLDER, newFile);
    throw err;
  }
  if (newFile && existing[0].image && existing[0].image !== newFile) await storage.removeFile(FOLDER, existing[0].image);
  return send(res, { success: true, message: 'Advertisement updated successfully' });
}

/** POST /bannerAdvDelete — { whereConditions: [ids] } (same shape as the generic delete). Removes image files too. */
async function remove(req, res) {
  const ids = parseIds(opt(req.input, 'whereConditions', opt(req.input, 'ids', [])));
  if (!ids.length) return send(res, { success: false, message: 'Please select any record' });
  const rows = await db.query(`SELECT id, image FROM advertisement WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  if (!rows.length) return send(res, { success: false, message: 'Advertisement not found.' });
  await db.query(`DELETE FROM advertisement WHERE id IN (${rows.map(() => '?').join(', ')})`, rows.map((r) => r.id));
  for (const r of rows) {
    // eslint-disable-next-line no-await-in-loop
    await storage.removeFile(FOLDER, r.image);
  }
  return send(res, { success: true, message: `${rows.length} advertisement(s) deleted` });
}

module.exports = { publicList, create, update, remove, _internal: { cleanRedirectUrl, cleanCities, readFields, today } };

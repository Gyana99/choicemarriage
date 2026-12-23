'use strict';

/** Port of PdfGenerateController (/generate-pdf, /generatemergepdf). */
const db = require('../config/database');
const pdf = require('../services/pdfService');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { opt } = require('../helpers/input');

const blank = (v) => php.looseEquals(v, '');
const s = (v) => (v === null || v === undefined ? '' : String(v));

/** cm -> "5 ft 7 in" exactly as the PHP computed it (floor feet, ceil inches). */
function heightText(cm) {
  const feet = Number(cm) * 0.0328084;
  const inches = (feet - Math.floor(feet)) * 12;
  return `${Math.floor(feet)} ft ${Math.ceil(inches)} in`;
}

/** Income stored in lakh -> "N Lakh" / "N Thousand" / "0 (No Income)". */
function incomeText(v) {
  const d = Number(v) * 100000;
  if (Number.isNaN(d)) throw new HttpError(500, 'Unsupported operand types', { expose: false });
  if (d === 0) return '0 (No Income)';
  if (d >= 100000) return `${php.numberFormat0(d / 100000)} Lakh`;
  return `${php.numberFormat0(d / 1000)} Thousand`;
}

const mask = (v) => `XXXXXXX${s(v).slice(-3)}`;

function dobText(dob) {
  const d = php.parseDateTime(dob, 'UTC');
  return php.phpDate('d M Y', d || new Date(0), 'UTC');
}

async function first(sql, params) {
  const r = await db.query(sql, params);
  return r.length ? r[0] : null;
}

function sendPdf(res, buffer, filename) {
  res.status(200);
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="${filename.replace(/[^A-Za-z0-9_.@-]/g, '_')}"`);
  return res.send(buffer);
}

async function generatePDF(req, res) {
  const userid = opt(req.input, 'user_id', '');
  const info = await first(
    'SELECT user_dob, user_phone_no, country_code, user_whatsapp_no, whats_app_c_code, user_profile_image FROM user_info WHERE user_id = ? LIMIT 1',
    [userid]
  );
  if (!info) throw new HttpError(500, 'Attempt to read property "user_dob" on null', { expose: false });
  const edu = (await first(
    'SELECT user_highest_education, user_occupation, user_deg, user_anual_income, user_occupation_location FROM user_education_occupations WHERE user_id = ? LIMIT 1',
    [userid]
  )) || { user_highest_education: '', user_occupation: '', user_deg: '', user_anual_income: '', user_occupation_location: '' };
  const loc = (await first('SELECT user_city FROM user_locations WHERE user_id = ? LIMIT 1', [userid])) || { user_city: '' };
  const phys = (await first('SELECT user_complextion, user_height FROM user_physical_details WHERE user_id = ? LIMIT 1', [userid]))
    || { user_complextion: '', user_height: '' };
  const horo = (await first('SELECT user_zodiacs FROM user_horoscope WHERE user_id = ? LIMIT 1', [userid])) || { user_zodiacs: '' };
  const social = await first('SELECT phone_no FROM social_media_links WHERE id = 1 LIMIT 1', []);
  const religion = (await first('SELECT user_caste FROM user_religion WHERE user_id = ? LIMIT 1', [userid])) || { user_caste: '' };
  if (!social) throw new HttpError(500, 'Attempt to read property "phone_no" on null', { expose: false });

  const phone = mask(info.user_phone_no);
  const whats = mask(info.user_whatsapp_no);
  const data = {
    id: userid,
    profileImage: info.user_profile_image,
    dob: blank(info.user_dob) ? 'NA' : dobText(info.user_dob),
    phone: `+${blank(info.country_code) ? 'NA' : s(info.country_code)} ${phone === 'XXXXXXX' ? 'XXXXXXXNA' : phone}`,
    whats: `+${blank(info.whats_app_c_code) ? 'NA' : s(info.whats_app_c_code)} ${whats === 'XXXXXXX' ? 'XXXXXXXNA' : whats}`,
    userhighesteducation: blank(edu.user_highest_education) ? 'NA' : edu.user_highest_education,
    occupation: blank(edu.user_occupation) ? 'NA' : edu.user_occupation,
    deg: blank(edu.user_deg) ? 'NA' : edu.user_deg,
    joblocation: blank(edu.user_occupation_location) ? 'NA' : edu.user_occupation_location,
    income: blank(edu.user_anual_income) ? 'NA' : incomeText(edu.user_anual_income),
    hometown: blank(loc.user_city) ? 'NA' : loc.user_city,
    hieght: php.looseEquals(phys.user_height, 0) || blank(phys.user_height) ? 'NA' : heightText(phys.user_height),
    color: blank(phys.user_complextion) ? 'NA' : phys.user_complextion,
    rasi: blank(horo.user_zodiacs) ? 'NA' : horo.user_zodiacs,
    phoneadmin: social.phone_no,
    religiondata: blank(religion.user_caste) ? 'NA' : religion.user_caste,
  };
  const buffer = await pdf.render([data]);
  return sendPdf(res, buffer, `${s(userid)}${php.phpDate('d-M-Y').replace(/ /g, '')}.pdf`);
}

async function generateMergePDF(req, res) {
  const ids = opt(req.input, 'user_id', []);
  if (!Array.isArray(ids)) throw new HttpError(500, 'whereIn(): Argument must be of type array', { expose: false });
  const list = ids.length ? ids : [''];
  const ph = list.map(() => '?').join(', ');
  const by = (rows, key) => (id) => rows.find((r) => php.looseEquals(r[key], id)) || null;
  const info = by(await db.query(`SELECT user_id, user_dob, user_phone_no, country_code, user_whatsapp_no, whats_app_c_code, user_profile_image FROM user_info WHERE user_id IN (${ph})`, list), 'user_id');
  const edu = by(await db.query(`SELECT user_ID, user_highest_education, user_occupation, user_deg, user_anual_income, user_occupation_location FROM user_education_occupations WHERE user_ID IN (${ph})`, list), 'user_ID');
  const loc = by(await db.query(`SELECT user_ID, user_city FROM user_locations WHERE user_ID IN (${ph})`, list), 'user_ID');
  const phys = by(await db.query(`SELECT user_ID, user_complextion, user_height FROM user_physical_details WHERE user_ID IN (${ph})`, list), 'user_ID');
  const horo = by(await db.query(`SELECT user_id, user_zodiacs FROM user_horoscope WHERE user_id IN (${ph})`, list), 'user_id');
  const religion = by(await db.query(`SELECT user_caste, user_ID FROM user_religion WHERE user_ID IN (${ph})`, list), 'user_ID');
  const social = await first('SELECT phone_no FROM social_media_links WHERE id = 1 LIMIT 1', []);
  const nz = (v, d = 'NA') => (v === null || v === undefined ? d : v);

  const pages = ids.map((id) => {
    const i = info(id);
    const o = edu(id);
    const l = loc(id);
    const p = phys(id);
    const h = horo(id);
    const r = religion(id);
    return {
      id,
      profileImage: i ? i.user_profile_image : '',
      dob: i ? (i.user_dob !== null && i.user_dob !== undefined ? dobText(i.user_dob) : 'NA') : 'NA',
      phone: `+${nz(i && i.country_code)} ${i ? mask(i.user_phone_no) : 'NA'}`,
      whats: `+${nz(i && i.whats_app_c_code)} ${i ? mask(i.user_whatsapp_no) : 'NA'}`,
      userhighesteducation: nz(o && o.user_highest_education),
      occupation: nz(o && o.user_occupation),
      deg: nz(o && o.user_deg),
      joblocation: nz(o && o.user_occupation_location),
      // PHP: isset() is false for NULL
      income: !o || o.user_anual_income === null || o.user_anual_income === undefined ? 'NA' : incomeText(o.user_anual_income),
      hometown: nz(l && l.user_city),
      // PHP condition `!= 0 || != '' || != null` is always true when a row exists
      hieght: p ? heightText(p.user_height) : 'NA',
      color: nz(p && p.user_complextion),
      rasi: nz(h && h.user_zodiacs),
      phoneadmin: nz(social && social.phone_no),
      religiondata: nz(r && r.user_caste),
    };
  });
  const buffer = await pdf.render(pages);
  return sendPdf(res, buffer, `user_report_${php.phpDate('d-M-Y').replace(/ /g, '')}.pdf`);
}

module.exports = { generatePDF, generateMergePDF, _internal: { heightText, incomeText, mask } };

'use strict';

/**
 * POST /admin/memberProfile  { id }   (JWT + admin)
 *
 * Everything the admin "member profile" page (/user/:id) shows, read in one call: the profile
 * tables, photos, uploaded documents, partner preferences, membership usage and the last login.
 * Read-only. Values the tables keep as master codes (annual income, height in cm, rashi) also come
 * with their readable label, so the page never has to show a bare number.
 *
 * Secrets never leave the server: passwords and OTPs are removed whatever the caller's role.
 */
const db = require('../config/database');
const config = require('../config/environment');
const membership = require('../services/membershipService');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const php = require('../utils/php');
const { columnsExist } = require('../helpers/optionalColumns');

const MEMBER_ID = /^[A-Za-z0-9_@-]{1,64}$/; // generated ids can hold "@" (chr(64))

const first = async (sql, params) => {
  const rows = await db.query(sql, params);
  return rows.length ? rows[0] : null;
};

/** Copy of `row` without the configured sensitive columns (auth_password, user_otp, ...). */
function withoutSecrets(row) {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  for (const c of config.security.sensitiveColumns) delete copy[c];
  return copy;
}

/** "142" -> "4ft 8in (142 cm)". Empty / non-numeric -> null. */
function heightLabel(cm) {
  const n = Number(cm);
  if (cm === null || cm === undefined || cm === '' || !Number.isFinite(n) || n <= 0) return null;
  const inches = Math.round(n / 2.54);
  const ft = Math.floor(inches / 12);
  const inch = inches % 12;
  return `${ft}ft${inch ? ` ${inch}in` : ''} (${Math.round(n)} cm)`;
}

/** annual_income master: code (annualincome) -> "10 Lakh". 0 is "No Income", not missing. */
function incomeLabeler(rows) {
  const byCode = new Map(rows.map((r) => [String(r.annualincome), `${r.amount} ${r.annualincome_text || ''}`.trim()]));
  return (code) => {
    if (code === null || code === undefined || code === '') return null;
    if (Number(code) === 0) return 'No Income';
    return byCode.get(String(code)) || `${code} Lakh`;
  };
}

function parseJson(text) {
  if (!text || typeof text !== 'string') return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/** Uploaded documents of one kind (status 1 = approved by an admin, 0 = waiting / rejected). */
async function documents(table, userId) {
  const review = await columnsExist(table, ['review_status']);
  const rows = await db.query(
    `SELECT id, ID_image AS file, CAST(status AS UNSIGNED) AS status${review ? ', review_status' : ''} FROM ${table} WHERE user_ID = ? ORDER BY id DESC`,
    [userId]
  );
  return rows.map((r) => ({ id: r.id, file: r.file, approved: Number(r.status) === 1, rejected: Number(r.status) !== 1 && r.review_status === 'rejected' }));
}

async function memberProfile(req, res) {
  const id = String(opt(req.input, 'id', '') ?? '').trim();
  if (!MEMBER_ID.test(id)) return send(res, { status: false, success: false, found: false, message: 'Invalid member ID' });

  const info = await first('SELECT * FROM user_info WHERE user_id = ? LIMIT 1', [id]);
  if (!info) return send(res, { status: false, success: false, found: false, message: 'Member not found' });

  const [
    account, religion, location, family, physical, about, lifestyle, education, horoscope, preference,
    photos, horoscopeDocs, idProofs, paymentSlips, lastLogin, loginCount, incomes, zodiacs, plan,
  ] = await Promise.all([
    first('SELECT auth_email, auth_phone_no, account_status, created_date FROM auth_user WHERE auth_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_religion WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_locations WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_family WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_physical_details WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_about WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_diet_hobbies WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_education_occupations WHERE user_ID = ? LIMIT 1', [id]),
    first('SELECT * FROM user_horoscope WHERE user_id = ? LIMIT 1', [id]),
    first('SELECT json_data FROM user_partnerpreference WHERE user_ID = ? LIMIT 1', [id]),
    db.query(
      'SELECT id, user_profile_images AS file, status, created_At FROM user_profile_images WHERE user_ID = ? ORDER BY id DESC',
      [id]
    ),
    documents('use_horoscope_upload', id),
    documents('use_id_upload', id),
    documents('use_payment_slip_upload', id),
    first('SELECT login_date_time, logout_date_time FROM login_activity WHERE user_id = ? ORDER BY id DESC LIMIT 1', [id]),
    first('SELECT COUNT(*) AS n FROM login_activity WHERE user_id = ?', [id]),
    db.query('SELECT annualincome, amount, annualincome_text FROM annual_income'),
    db.query('SELECT name, odia_name FROM zodiacs'),
    membership.summary(id),
  ]);

  const income = incomeLabeler(incomes);
  const zodiacOdia = new Map(zodiacs.map((z) => [String(z.name), z.odia_name]));

  // Section completion: the same rule /getprofile uses for "Completed".
  const done = (o) => Boolean(o) && php.looseEquals(o.completed, 1);
  const sections = {
    basic: php.looseEquals(info.user_has_complete_profile, 1),
    religion: done(religion),
    education: done(education),
    family: done(family),
    location: done(location),
    physical: done(physical),
    about: done(about),
    lifestyle: done(lifestyle),
    horoscope: done(horoscope),
    photos: photos.length > 0,
    partnerPreference: preference !== null,
  };
  const keys = Object.keys(sections);
  const completed = keys.filter((k) => sections[k]).length;

  const pref = parseJson(preference && preference.json_data);
  if (pref) {
    pref.min_height_label = heightLabel(pref.user_min_height);
    pref.max_height_label = heightLabel(pref.user_max_height);
    pref.min_income_label = income(pref.user_min_anual_income);
    pref.max_income_label = income(pref.user_max_anual_income);
  }

  return send(res, {
    status: true,
    success: true,
    found: true,
    member: withoutSecrets(info),
    account: account
      ? { email: account.auth_email, phone: account.auth_phone_no, status: account.account_status, createdAt: account.created_date }
      : null,
    religion,
    location,
    family,
    physical: physical ? { ...physical, height_label: heightLabel(physical.user_height) } : null,
    about,
    lifestyle,
    education: education ? { ...education, annual_income_label: income(education.user_anual_income) } : null,
    horoscope: horoscope
      ? { ...horoscope, zodiac_label: horoscope.user_zodiacs ? [horoscope.user_zodiacs, zodiacOdia.get(String(horoscope.user_zodiacs))].filter(Boolean).join(' / ') : null }
      : null,
    partnerPreference: pref,
    photos: photos.map((p) => ({
      id: p.id,
      file: p.file,
      status: p.status || 'pending',
      uploadedAt: p.created_At,
      isProfilePhoto: p.file === info.user_profile_image,
    })),
    documents: { horoscope: horoscopeDocs, idProof: idProofs, paymentSlip: paymentSlips },
    activity: {
      lastLogin: lastLogin ? lastLogin.login_date_time : null,
      lastLogout: lastLogin ? lastLogin.logout_date_time : null,
      loginCount: loginCount ? Number(loginCount.n) : 0,
    },
    membership: plan,
    completion: { sections, completed, total: keys.length, percent: Math.round((completed / keys.length) * 100) },
  });
}

module.exports = { memberProfile, _internal: { heightLabel, incomeLabeler, withoutSecrets } };

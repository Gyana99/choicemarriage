'use strict';

/**
 * What a child website may send, table by table. The keys are the real table and column names (the
 * child websites have the same schema), the lengths are those of the columns. Anything that is not
 * listed is refused by name: ids, approval status, and above all membership and payment columns
 * can therefore never be written by the integration API.
 */
const { checkEducation } = require('../educationRules');

const T = (max, extra = {}) => ({ type: 'text', max, ...extra });
const I = (min, max) => ({ type: 'int', min, max });

/** Profile sections: { table: { key: member id column, columns } }. Used by register and profile update. */
const SECTIONS = {
  user_info: {
    key: 'user_id',
    columns: {
      user_profileType: T(30),
      user_fname: T(45, { notBlank: true }),
      user_lname: T(50, { notBlank: true }),
      user_dob: { type: 'dob' },
      user_mother_toungh: T(20, { notNull: true }),
      user_marital_status: T(20, { notBlank: true }),
      user_child: I(0, 20),
      user_privacy: { type: 'enum', values: ['public', 'private'] },
    },
  },
  user_religion: { key: 'user_ID', columns: { user_religion: T(50), user_caste: T(50), user_subcaste: T(50) } },
  user_locations: {
    key: 'user_ID',
    columns: {
      user_country: T(30), user_state: T(30), user_city: T(30),
      user_Permanent_city: T(50), user_Permanent_state: T(50), user_Permanent_country: T(50),
      user_Permanent_Address: T(1000), user_Address: T(1000),
      user_current_and_permanent_address_same: { type: 'enum', values: ['Yes', 'No'] },
    },
  },
  user_family: {
    key: 'user_ID',
    columns: {
      user_family_type: T(100), user_family_value: T(100), user_family_status: T(100),
      user_father_occupation: T(100), user_mothers_occupation: T(100), user_father_name: T(100), user_mother_name: T(100),
      user_no_of_unmarried_brother: I(0, 50), user_no_of_unmarried_sister: I(0, 50),
      user_no_of_married_sister: I(0, 50), user_no_of_married_brother: I(0, 50),
    },
  },
  user_physical_details: {
    key: 'user_ID',
    insertRequired: ['user_height'],
    columns: {
      user_height: { ...I(0, 300), notNull: true }, user_weight: I(0, 500),
      user_body_type: T(100), user_complextion: T(100), user_physical_status: T(100),
    },
  },
  user_about: { key: 'user_ID', columns: { user_about: T(5000) } },
  user_diet_hobbies: { key: 'user_ID', columns: { user_drinking: T(50), user_smoking: T(50), user_diet: T(50), user_like: T(100) } },
  user_education_occupations: {
    key: 'user_ID',
    columns: {
      user_highest_education: T(100), user_additional_education: T(100), user_anual_income: { type: 'number', min: 0, max: 1e9 },
      user_employed_In: T(100), user_occupation: T(100), user_occupation_details: T(100), user_occupation_location: T(100), user_deg: T(100),
    },
  },
  user_horoscope: {
    key: 'user_id',
    insertDefaults: { user_horoscope: '', user_mangalik: '' },
    columns: {
      user_horoscope: T(255, { notNull: true }), user_mangalik: T(255, { notNull: true }), user_dateoftime: T(255), user_dateofplace: T(255),
      user_gotra: T(255), user_zodiacs: T(255), user_nakhyatra: T(255),
    },
  },
  user_partnerpreference: { key: 'user_ID', noCompleted: true, columns: { json_data: { type: 'preferences' } } },
};

/** Login and contact details: only the account endpoint (and registration) writes these. */
const ACCOUNT = {
  auth_email: { type: 'email', max: 45 },
  auth_phone_no: { type: 'phone' },
  country_code: { type: 'dial' },
  user_whatsapp_no: { type: 'whatsapp' },
  whats_app_c_code: { type: 'dial' },
  user_gender: { type: 'enum', values: ['Male', 'Female'] },
};

/** Never accepted, in any request. The message says why. */
const PLAINTEXT = ['password', 'plain_password', 'password_created_by_admin', 'confirm_password', 'oldpassword', 'newpassword'];

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Tags and control characters have no place in a profile value (line breaks stay). */
function clean(v) {
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}

/** 'YYYY-M-D' -> 'YYYY-MM-DD', or null when it is not a real date. */
function normalDate(v) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v).trim());
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function ageOn(dob, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return age;
}

/** Mobile numbers are stored without the country code; user_phone_no holds 10 digits. */
function normalPhone(v) {
  let n = String(v).replace(/[\s()-]/g, '');
  if (/^\+?91\d{10}$/.test(n)) n = n.slice(-10);
  return /^\d{6,10}$/.test(n) ? n : null;
}

function preferences(v) {
  let o = v;
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o);
    } catch (e) {
      return { error: 'must be a JSON object' };
    }
  }
  if (!plain(o)) return { error: 'must be a JSON object' };
  const out = {};
  for (const [k, val] of Object.entries(o)) {
    if (k === 'user_ID') continue; // the original id; ChoiceMarriage writes its own
    if (!/^[a-z][A-Za-z_]{1,60}$/.test(k)) return { error: `has an invalid key "${String(k).slice(0, 40)}"` };
    const scalar = (x) => x === null || ['string', 'number', 'boolean'].includes(typeof x);
    if (Array.isArray(val) ? val.length > 200 || !val.every(scalar) : !scalar(val)) return { error: `has an invalid value for "${k}"` };
    const c = (x) => (typeof x === 'string' ? clean(x).slice(0, 200) : x);
    out[k] = Array.isArray(val) ? val.map(c) : c(val);
  }
  if (JSON.stringify(out).length > 20000) return { error: 'is too large' };
  return { value: out };
}

/** @returns {{value: any} | {error: string}} */
function check(rule, v) {
  if (blank(v)) {
    if (['dob', 'enum', 'email', 'phone', 'preferences'].includes(rule.type) || rule.notBlank) return { error: 'may not be empty' };
    if (rule.notNull) return rule.type === 'text' ? { value: '' } : { error: 'may not be empty' };
    return { value: null };
  }
  if (rule.type === 'preferences') return preferences(v);
  if (typeof v === 'object' || typeof v === 'boolean') return { error: 'must be text or a number' };
  switch (rule.type) {
    case 'text': {
      const s = clean(v);
      if (!s && rule.notBlank) return { error: 'may not be empty' };
      return s.length > rule.max ? { error: `is longer than ${rule.max} characters` } : { value: s };
    }
    case 'int':
    case 'number': {
      const n = Number(v);
      if (!Number.isFinite(n) || (rule.type === 'int' && !Number.isInteger(n))) return { error: rule.type === 'int' ? 'must be a whole number' : 'must be a number' };
      return n < rule.min || n > rule.max ? { error: `must be between ${rule.min} and ${rule.max}` } : { value: n };
    }
    case 'enum':
      return rule.values.includes(String(v)) ? { value: String(v) } : { error: `must be one of: ${rule.values.join(', ')}` };
    case 'dob': {
      const d = normalDate(v);
      if (!d) return { error: 'must be a real date, YYYY-MM-DD' };
      const age = ageOn(d);
      return age < 18 || age > 100 ? { error: 'must give an age between 18 and 100' } : { value: d };
    }
    case 'email': {
      const e = String(v).trim();
      return EMAIL.test(e) && e.length <= rule.max ? { value: e } : { error: `must be a valid e-mail address of at most ${rule.max} characters` };
    }
    case 'phone': {
      const p = normalPhone(v);
      return p ? { value: p } : { error: 'must be a mobile number of 6 to 10 digits, without the country code' };
    }
    case 'whatsapp': {
      const n = String(v).replace(/[\s()+-]/g, '');
      return /^\d{6,15}$/.test(n) ? { value: n } : { error: 'must be 6 to 15 digits' };
    }
    case 'dial': {
      const n = String(v).trim().replace(/^\+/, '');
      return /^\d{1,4}(-\d{1,4})?$/.test(n) ? { value: n } : { error: 'must be a country code such as 91' };
    }
    default:
      return { error: 'is not supported' };
  }
}

function plaintextField(obj, at = '') {
  if (!plain(obj)) return null;
  for (const [k, v] of Object.entries(obj)) {
    if (PLAINTEXT.includes(k.toLowerCase())) return `${at}${k}`;
    const deep = plain(v) ? plaintextField(v, `${at}${k}.`) : null;
    if (deep) return deep;
  }
  return null;
}

/** Checks `input` against `columns`; problems go to `errors` as { "prefix.column": message }. */
function checkColumns(input, columns, prefix, errors) {
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (!Object.prototype.hasOwnProperty.call(columns, k)) {
      errors[`${prefix}${k}`] = 'is not accepted by this endpoint';
      continue;
    }
    const r = check(columns[k], v);
    if (r.error) errors[`${prefix}${k}`] = r.error;
    else out[k] = r.value;
  }
  return out;
}

/**
 * Profile sections of a request body.
 * `complete` (registration): blank values are left out, so the column defaults apply.
 */
function checkSections(body, errors, { complete = false } = {}) {
  const out = {};
  for (const [table, section] of Object.entries(SECTIONS)) {
    if (!Object.prototype.hasOwnProperty.call(body, table)) continue;
    let data = body[table];
    if (!plain(data)) {
      errors[table] = 'must be an object of columns';
      continue;
    }
    if (complete) data = Object.fromEntries(Object.entries(data).filter(([k, v]) => !blank(v) || !section.columns[k]));
    const row = checkColumns(data, section.columns, `${table}.`, errors);
    if (table === 'user_education_occupations') {
      const r = checkEducation(row); // same rules as the website form
      if (!r.ok) errors[`${table}.${r.field}`] = r.message;
    }
    if (Object.keys(row).length) out[table] = row;
  }
  return out;
}

module.exports = { SECTIONS, ACCOUNT, PLAINTEXT, checkSections, checkColumns, plaintextField, ageOn, clean, plain, blank };

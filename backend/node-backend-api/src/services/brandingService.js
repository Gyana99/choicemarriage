'use strict';

/**
 * Website branding: the one place that knows the site name, logos, contact details, the
 * profile-photo watermark and the PDF / e-mail / SEO branding.
 *
 * Storage: table website_branding_settings (row id = 1), see
 * database/migrations/20261219_website_branding.sql. Until that table exists every reader gets
 * DEFAULTS, so the API keeps working before the migration has been run.
 *
 * Reading is cheap: the row is cached in memory for BRANDING_CACHE_SECONDS and the cache is
 * cleared on every save, so templates (e-mail, PDF) can call current() synchronously.
 *
 * Image values are paths relative to UPLOAD_PATH ("branding/logo-ab12.png",
 * "logo_image/6b21.png"). Clients turn them into URLs with their own storage base; the backend
 * uses assetUrl() / assetFile().
 */
const crypto = require('crypto');
const config = require('../config/environment');
const db = require('../config/database');
const logger = require('../utils/logger');
const storage = require('./fileStorageService');

const TABLE = 'website_branding_settings';

// --------------------------------------------------------------------------------- defaults

const DEFAULTS = Object.freeze({
  general: {
    websiteName: 'Patarabibaha',
    shortName: 'Patarabibaha',
    tagline: 'Find Your Perfect Life Partner',
    websiteUrl: 'https://patarabibaha.com',
    companyName: 'Patarabibaha',
    copyrightText: 'All rights reserved.',
    supportEmail: '',
    contactNumber: '',
    whatsappNumber: '',
    officeAddress: '',
    description:
      'Patarabibaha is a trusted matrimony platform. Create your profile, search compatible brides and grooms, and connect with your life partner built on trust, tradition and compatibility.',
  },
  logos: {
    main: '', mobile: '', admin: '', adminCollapsed: '', login: '', footer: '', email: '', pdf: '', favicon: '', defaultMale: '', defaultFemale: '',
  },
  watermark: {
    enabled: false,
    type: 'text', // text | logo | both
    text: 'Patarabibaha',
    logo: '',
    opacity: 0.35, // 0.05 – 1
    fontSize: 36, // px on a 1000 px wide photo, scaled with the photo
    fontColor: '#ffffff',
    logoSize: 22, // % of the photo width
    rotation: -30, // degrees, used by diagonal / repeated / centre
    position: 'bottom-right', // top-left | top-right | center | bottom-left | bottom-right | diagonal | repeated
  },
  pdf: {
    headerLogo: '',
    websiteName: '',
    companyName: '',
    headerText: 'Matrimonial Bio-data',
    footerText: '',
    watermarkType: 'none', // none | text | logo
    watermarkText: '',
    watermarkOpacity: 0.08,
    contactInfo: '',
    copyright: '',
    showPageNumbers: true,
  },
  email: {
    headerLogo: '',
    senderName: '',
    headerText: '',
    footerContent: '', // limited HTML, sanitised
    signature: '',
    supportEmail: '',
    websiteUrl: '',
    contactNumber: '',
    copyright: '',
    buttonColor: '#bd263c',
    showSocialLinks: true,
  },
  seo: {
    title: 'Patarabibaha – Find Your Perfect Life Partner',
    description:
      'Patarabibaha is a trusted matrimony platform. Create your profile, search compatible brides and grooms, and connect with your life partner built on trust, tradition and compatibility.',
    keywords: 'matrimony, matrimonial, marriage, bride, groom, Patarabibaha',
    ogTitle: '',
    ogDescription: '',
    ogImage: '',
  },
  social: { facebook: '', instagram: '', youtube: '', linkedin: '', twitter: '' },
});

const SECTIONS = ['general', 'logos', 'watermark', 'pdf', 'email', 'seo', 'social'];
const LOGO_SLOTS = Object.keys(DEFAULTS.logos);
const WATERMARK_POSITIONS = ['top-left', 'top-right', 'center', 'bottom-left', 'bottom-right', 'diagonal', 'repeated'];

// --------------------------------------------------------------------------------- validation

class ValidationError extends Error {
  constructor(errors) {
    super('Please correct the highlighted fields.');
    this.errors = errors;
  }
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Plain text: no tags, no control characters, trimmed, length-limited. */
function cleanText(v, max) {
  return String(v ?? '')
    .replace(CONTROL, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max);
}

function isHttpUrl(v) {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

const EMAIL_RE = /^[^\s@<>(),;:"\\[\]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const PHONE_RE = /^[+0-9][0-9 ()-]{4,24}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
/** Stored image path: folder/file inside UPLOAD_PATH, nothing that can climb out of it. */
const ASSET_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\/[A-Za-z0-9_.@-]+\.(png|jpe?g|webp|ico|svg|gif)$/i;

/**
 * Tiny allow-list HTML sanitiser for the e-mail footer: keeps b, strong, i, em, u, br, p, span,
 * small and a (http/https/mailto/tel href only); drops every other tag, every attribute, comments,
 * and the content of script/style/iframe/object elements.
 */
function sanitizeHtml(input, max = 2000) {
  let html = String(input ?? '').replace(CONTROL, '').slice(0, max * 2);
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '');
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)\b[^>]*>/gi, '');
  const allowed = new Set(['b', 'strong', 'i', 'em', 'u', 'br', 'p', 'span', 'small', 'a']);
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*)>/g, (m, slash, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    if (!allowed.has(tag)) return '';
    if (slash) return tag === 'br' ? '' : `</${tag}>`;
    if (tag === 'a') {
      const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const value = href ? (href[2] ?? href[3] ?? href[4] ?? '').trim() : '';
      if (/^(https?:\/\/|mailto:|tel:)/i.test(value) && !/["'<>`\s]/.test(value)) {
        return `<a href="${value.replace(/&(?!amp;)/g, '&amp;')}" style="color:inherit;">`;
      }
      return '<a>';
    }
    return tag === 'br' ? '<br>' : `<${tag}>`;
  });
  // Stray angle brackets left by malformed tags.
  html = html.replace(/<(?![a-z/])/gi, '&lt;');
  return html.trim().slice(0, max);
}

/**
 * Validate one section of user input against DEFAULTS. Unknown keys are ignored; missing keys
 * keep the current value. Returns the cleaned section or records errors.
 */
function cleanSection(section, input, current, errors) {
  const out = { ...current };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const err = (key, msg) => { errors[`${section}.${key}`] = msg; };
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  const text = (k, max, { required = false } = {}) => {
    if (!has(k)) return;
    const v = cleanText(input[k], max);
    if (required && !v) err(k, 'This field is required.');
    else out[k] = v;
  };
  const url = (k) => {
    if (!has(k)) return;
    const v = cleanText(input[k], 255);
    if (v && !isHttpUrl(v)) err(k, 'Enter a full web address starting with https://');
    else out[k] = v;
  };
  const email = (k) => {
    if (!has(k)) return;
    const v = cleanText(input[k], 150);
    if (v && !EMAIL_RE.test(v)) err(k, 'Enter a valid e-mail address.');
    else out[k] = v;
  };
  const phone = (k) => {
    if (!has(k)) return;
    const v = cleanText(input[k], 30);
    if (v && !PHONE_RE.test(v)) err(k, 'Enter a valid phone number (digits, spaces, +, - and brackets).');
    else out[k] = v;
  };
  const asset = (k) => {
    if (!has(k)) return;
    const v = String(input[k] ?? '').trim();
    if (v && (!ASSET_RE.test(v) || v.includes('..'))) err(k, 'Invalid image. Please upload it again.');
    else out[k] = v;
  };
  const num = (k, min, max, { integer = false } = {}) => {
    if (!has(k)) return;
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n < min || n > max) err(k, `Enter a number between ${min} and ${max}.`);
    else out[k] = integer ? Math.round(n) : Math.round(n * 100) / 100;
  };
  const bool = (k) => { if (has(k)) out[k] = input[k] === true || input[k] === 1 || input[k] === '1' || input[k] === 'true'; };
  const oneOf = (k, list) => {
    if (!has(k)) return;
    if (!list.includes(input[k])) err(k, 'Choose one of the listed options.');
    else out[k] = input[k];
  };
  const color = (k) => {
    if (!has(k)) return;
    const v = String(input[k] ?? '').trim();
    if (!COLOR_RE.test(v)) err(k, 'Choose a colour (#rrggbb).');
    else out[k] = v.toLowerCase();
  };

  switch (section) {
    case 'general':
      text('websiteName', 150, { required: true });
      text('shortName', 60, { required: true });
      text('tagline', 255);
      url('websiteUrl');
      text('companyName', 150);
      text('copyrightText', 255);
      email('supportEmail');
      phone('contactNumber');
      phone('whatsappNumber');
      text('officeAddress', 500);
      text('description', 1000);
      break;
    case 'logos':
      LOGO_SLOTS.forEach(asset);
      break;
    case 'watermark':
      bool('enabled');
      oneOf('type', ['text', 'logo', 'both']);
      text('text', 80);
      asset('logo');
      num('opacity', 0.05, 1);
      num('fontSize', 8, 200, { integer: true });
      color('fontColor');
      num('logoSize', 5, 80, { integer: true });
      num('rotation', -180, 180, { integer: true });
      oneOf('position', WATERMARK_POSITIONS);
      break;
    case 'pdf':
      asset('headerLogo');
      text('websiteName', 150);
      text('companyName', 150);
      text('headerText', 150);
      text('footerText', 255);
      oneOf('watermarkType', ['none', 'text', 'logo']);
      text('watermarkText', 80);
      num('watermarkOpacity', 0.02, 0.6);
      text('contactInfo', 255);
      text('copyright', 255);
      bool('showPageNumbers');
      break;
    case 'email':
      asset('headerLogo');
      text('senderName', 80);
      text('headerText', 150);
      if (has('footerContent')) out.footerContent = sanitizeHtml(input.footerContent, 2000);
      text('signature', 255);
      email('supportEmail');
      url('websiteUrl');
      phone('contactNumber');
      text('copyright', 255);
      color('buttonColor');
      bool('showSocialLinks');
      break;
    case 'seo':
      text('title', 120);
      text('description', 320);
      text('keywords', 500);
      text('ogTitle', 120);
      text('ogDescription', 320);
      asset('ogImage');
      break;
    case 'social':
      ['facebook', 'instagram', 'youtube', 'linkedin', 'twitter'].forEach(url);
      break;
    default:
      break;
  }
  return out;
}

/** Validate a (partial) settings object. Throws ValidationError with field messages. */
function validate(input, current) {
  const errors = {};
  const next = {};
  for (const s of SECTIONS) next[s] = cleanSection(s, input ? input[s] : undefined, current[s], errors);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return next;
}

// --------------------------------------------------------------------------------- storage

const clone = (o) => JSON.parse(JSON.stringify(o));

function parseJson(text) {
  try {
    const v = JSON.parse(text || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) {
    return {};
  }
}

/** Fill gaps with defaults so every reader always sees every key. */
function withDefaults(s) {
  const out = clone(DEFAULTS);
  for (const sec of SECTIONS) {
    const src = (s && s[sec]) || {};
    for (const k of Object.keys(out[sec])) if (src[k] !== undefined && src[k] !== null) out[sec][k] = src[k];
  }
  return out;
}

function rowToSettings(row) {
  return withDefaults({
    general: {
      websiteName: row.website_name,
      shortName: row.short_brand_name,
      tagline: row.tagline,
      websiteUrl: row.website_url,
      companyName: row.company_name,
      copyrightText: row.copyright_text,
      supportEmail: row.support_email,
      contactNumber: row.contact_number,
      whatsappNumber: row.whatsapp_number,
      officeAddress: row.office_address ?? '',
      description: row.website_description ?? '',
    },
    logos: parseJson(row.logos_json),
    watermark: parseJson(row.watermark_json),
    pdf: parseJson(row.pdf_json),
    email: parseJson(row.email_json),
    seo: parseJson(row.seo_json),
    social: parseJson(row.social_json),
  });
}

let cache = null; // { settings, meta, at }
let loading = null;
let tableReady = null;

async function tableExists() {
  if (tableReady) return true;
  try {
    const r = await db.query(
      'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
      [TABLE]
    );
    tableReady = r.length > 0;
  } catch (e) {
    tableReady = false;
  }
  return tableReady;
}

async function readRow() {
  if (!(await tableExists())) {
    return { settings: withDefaults({}), meta: { version: 0, updatedBy: null, updatedAt: null, tableReady: false } };
  }
  const rows = await db.query(`SELECT * FROM ${TABLE} WHERE id = 1 LIMIT 1`);
  if (!rows.length) {
    return { settings: withDefaults({}), meta: { version: 0, updatedBy: null, updatedAt: null, tableReady: true } };
  }
  const row = rows[0];
  return {
    settings: rowToSettings(row),
    meta: { version: Number(row.config_version) || 1, updatedBy: row.updated_by, updatedAt: row.updated_at, tableReady: true },
  };
}

/** Settings + meta, from the cache when fresh. Never throws: falls back to defaults. */
async function load({ fresh = false } = {}) {
  const ttl = Math.max(0, config.branding.cacheSeconds) * 1000;
  if (!fresh && cache && Date.now() - cache.at < ttl) return cache;
  if (!loading) {
    loading = readRow()
      .then((r) => {
        cache = { ...r, at: Date.now() };
        return cache;
      })
      .catch((e) => {
        logger.warn(`Branding settings could not be read, using ${cache ? 'cached' : 'default'} values: ${e.message}`);
        if (!cache) cache = { settings: withDefaults({}), meta: { version: 0, tableReady: false }, at: Date.now() - ttl + 5000 };
        return cache;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/**
 * Synchronous access for templates. Returns the cached settings (or defaults before the first
 * load) and refreshes the cache in the background when it is stale.
 */
function current() {
  const ttl = Math.max(0, config.branding.cacheSeconds) * 1000;
  if (!cache || Date.now() - cache.at >= ttl) load().catch(() => {});
  return cache ? cache.settings : withDefaults({});
}

function currentVersion() {
  return cache ? cache.meta.version : 0;
}

function clearCache() {
  cache = null;
}

function changedSections(before, after) {
  return SECTIONS.filter((s) => JSON.stringify(before[s]) !== JSON.stringify(after[s]));
}

/** Keep the older tables (used by the legacy e-mails and pages) in step with the branding. */
async function syncLegacyTables(s, adminId) {
  try {
    const rows = await db.query('SELECT id FROM social_media_links ORDER BY id LIMIT 1');
    if (!rows.length) return;
    await db.query(
      `UPDATE social_media_links SET facebook_link = ?, insta_id = ?, youtub_link = ?, linkedin_link = ?, twitter_link = ?,
              phone_no = ?, whatsapp_no = ?, gmail_id = ?, updatedon = ?, updated_by = ? WHERE id = ?`,
      [
        s.social.facebook, s.social.instagram, s.social.youtube, s.social.linkedin, s.social.twitter,
        s.general.contactNumber, s.general.whatsappNumber, s.general.supportEmail, new Date().toISOString(), String(adminId || '').slice(0, 100), rows[0].id,
      ]
    );
  } catch (e) {
    logger.warn(`social_media_links not updated from branding: ${e.message}`);
  }
}

async function writeHistory(version, action, sections, settings, adminId) {
  try {
    await db.query(
      'INSERT INTO website_branding_history (config_version, action, changed_sections, snapshot_json, changed_by) VALUES (?, ?, ?, ?, ?)',
      [version, action, sections.join(',').slice(0, 255) || null, JSON.stringify(settings), String(adminId || '').slice(0, 100)]
    );
  } catch (e) {
    logger.warn(`Branding history not written: ${e.message}`);
  }
}

/** Persist complete, validated settings. Returns the new { settings, meta }. */
async function persist(next, adminId, action) {
  if (!(await tableExists())) {
    const e = new Error('The branding tables do not exist yet. Run database/migrations/20261219_website_branding.sql first.');
    e.status = 503;
    throw e;
  }
  const before = (await load({ fresh: true })).settings;
  const sections = changedSections(before, next);
  const g = next.general;
  const json = (k) => JSON.stringify(next[k]);
  await db.query(
    `INSERT INTO ${TABLE} (id, website_name, short_brand_name, tagline, website_url, company_name, copyright_text, support_email,
        contact_number, whatsapp_number, office_address, website_description, logos_json, watermark_json, pdf_json, email_json,
        seo_json, social_json, config_version, updated_by)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
     ON DUPLICATE KEY UPDATE website_name = VALUES(website_name), short_brand_name = VALUES(short_brand_name), tagline = VALUES(tagline),
        website_url = VALUES(website_url), company_name = VALUES(company_name), copyright_text = VALUES(copyright_text),
        support_email = VALUES(support_email), contact_number = VALUES(contact_number), whatsapp_number = VALUES(whatsapp_number),
        office_address = VALUES(office_address), website_description = VALUES(website_description), logos_json = VALUES(logos_json),
        watermark_json = VALUES(watermark_json), pdf_json = VALUES(pdf_json), email_json = VALUES(email_json), seo_json = VALUES(seo_json),
        social_json = VALUES(social_json), config_version = config_version + 1, updated_by = VALUES(updated_by)`,
    [
      g.websiteName, g.shortName, g.tagline, g.websiteUrl, g.companyName, g.copyrightText, g.supportEmail, g.contactNumber,
      g.whatsappNumber, g.officeAddress, g.description, json('logos'), json('watermark'), json('pdf'), json('email'), json('seo'),
      json('social'), String(adminId || '').slice(0, 100),
    ]
  );
  clearCache();
  const fresh = await load({ fresh: true });
  await writeHistory(fresh.meta.version, action, sections, fresh.settings, adminId);
  if (sections.includes('social') || sections.includes('general')) await syncLegacyTables(fresh.settings, adminId);
  return { ...fresh, changedSections: sections };
}

async function update(input, adminId) {
  const { settings } = await load({ fresh: true });
  const next = validate(input, settings);
  return persist(next, adminId, 'update');
}

/** Reset one section, or everything when `section` is empty, to DEFAULTS. */
async function reset(section, adminId) {
  const { settings } = await load({ fresh: true });
  let next;
  if (section) {
    if (!SECTIONS.includes(section)) throw new ValidationError({ section: 'Unknown section.' });
    next = { ...clone(settings), [section]: clone(DEFAULTS[section]) };
  } else {
    next = clone(DEFAULTS);
  }
  return persist(next, adminId, 'reset');
}

async function history(limit = 20) {
  try {
    const rows = await db.query(
      'SELECT id, config_version, action, changed_sections, changed_by, created_at FROM website_branding_history ORDER BY id DESC LIMIT ?',
      [Math.min(Math.max(Number(limit) || 20, 1), 100)]
    );
    return rows.map((r) => ({
      id: r.id, version: r.config_version, action: r.action, sections: r.changed_sections ? r.changed_sections.split(',') : [], changedBy: r.changed_by, at: r.created_at,
    }));
  } catch (e) {
    return [];
  }
}

// --------------------------------------------------------------------------------- helpers

/** Absolute URL of a stored image (e-mails, social sharing). '' when not set. */
function assetUrl(rel) {
  if (!rel || !ASSET_RE.test(rel)) return '';
  const base = config.uploads.publicUrl.replace(/\/+$/, '');
  return `${base}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

/** Local file of a stored image, or null when it does not exist. */
function assetFile(rel) {
  if (!rel || !ASSET_RE.test(rel)) return null;
  try {
    const p = storage.safePath(...rel.split('/'));
    return storage.existsSync(...rel.split('/')) ? p : null;
  } catch (e) {
    return null;
  }
}

/** Website URL without trailing slash; falls back to FRONTEND_URL. */
function siteBase(s = current()) {
  return (s.general.websiteUrl || config.frontendUrl || '').replace(/\/+$/, '');
}

/** Hash of everything that changes how a watermarked photo looks. */
function watermarkHash(wm) {
  const relevant = wm.enabled ? { ...wm } : { enabled: false };
  if (wm.enabled && wm.type !== 'text' && wm.logo) {
    const f = assetFile(wm.logo);
    relevant.logoStamp = f ? require('fs').statSync(f).mtimeMs : 'missing'; // eslint-disable-line global-require
  }
  return crypto.createHash('sha1').update(JSON.stringify(relevant)).digest('hex');
}

/**
 * Settings that anyone may read (website, admin login page). Nothing here is secret, but the
 * e-mail / PDF internals and the editor's id stay on the admin API.
 */
function publicView({ settings: s, meta }) {
  return {
    version: meta.version,
    general: s.general,
    logos: s.logos,
    watermark: { enabled: Boolean(s.watermark.enabled) },
    seo: s.seo,
    social: s.social,
    storageUrl: config.uploads.publicUrl,
  };
}

function adminView({ settings, meta }) {
  return {
    settings,
    defaults: DEFAULTS,
    meta: {
      version: meta.version,
      updatedBy: meta.updatedBy || null,
      updatedAt: meta.updatedAt || null,
      tableReady: meta.tableReady !== false,
      storageUrl: config.uploads.publicUrl,
      watermarkHash: watermarkHash(settings.watermark),
    },
  };
}

module.exports = {
  DEFAULTS,
  SECTIONS,
  LOGO_SLOTS,
  WATERMARK_POSITIONS,
  ValidationError,
  load,
  current,
  currentVersion,
  clearCache,
  update,
  reset,
  history,
  validate,
  withDefaults,
  assetUrl,
  assetFile,
  siteBase,
  watermarkHash,
  publicView,
  adminView,
  sanitizeHtml,
  cleanText,
  _internal: { cleanSection, ASSET_RE },
};

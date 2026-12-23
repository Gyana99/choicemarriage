'use strict';

/**
 * Server-side profile-photo watermark (Sharp).
 *
 * Layout on disk (UPLOAD_PATH):
 *   <file>                 public copy that the website shows: watermarked when the watermark is on
 *   _originals/<file>      the member's original upload, never served to the public
 *
 * Every watermarked copy is drawn from the original, so a photo can never carry two watermarks,
 * and table profile_photo_watermark records which settings each photo was drawn with
 * (settings_hash) so unchanged photos are skipped. Switching the watermark off restores the
 * original into the public copy.
 *
 * Only profile photos are touched: file names come from user_profile_images / user_info, live
 * directly in UPLOAD_PATH and must look like an image name. ID proofs, payment slips, horoscopes
 * and every other sub-folder are never read or written here.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const db = require('../config/database');
const logger = require('../utils/logger');
const storage = require('./fileStorageService');
const branding = require('./brandingService');

let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
  sharp.cache(false); // files are rewritten in place: never serve a stale decoded copy
} catch (e) {
  logger.warn('sharp is not installed: profile-photo watermarks are disabled (npm install sharp).');
}

const ORIGINALS = '_originals';
const PHOTO_RE = /^[A-Za-z0-9_@.-]{1,200}\.(jpe?g|png|webp)$/i;
const TABLE = 'profile_photo_watermark';

const available = () => Boolean(sharp);

function isPhotoName(name) {
  return typeof name === 'string' && PHOTO_RE.test(name) && !name.startsWith('.') && !name.includes('..');
}

function escXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

/** The original upload of a photo, protected from the web server. */
async function ensureOriginalsFolder() {
  const dir = storage.safePath(ORIGINALS);
  await fsp.mkdir(dir, { recursive: true });
  const ht = path.join(dir, '.htaccess');
  if (!fs.existsSync(ht)) {
    // Apache (cPanel / XAMPP) must never serve the originals directly.
    await fsp.writeFile(ht, '# Original profile photos: never served directly.\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n');
  }
  return dir;
}

// --------------------------------------------------------------------------------- drawing

let logoCache = { key: '', buf: null };

/** The watermark logo, read once per change of the file. */
async function watermarkLogo(rel) {
  const file = branding.assetFile(rel);
  if (!file) return null;
  const key = `${file}:${fs.statSync(file).mtimeMs}`;
  if (logoCache.key === key) return logoCache.buf;
  try {
    const buf = await sharp(file).png().toBuffer();
    logoCache = { key, buf };
    return buf;
  } catch (e) {
    logger.warn(`Watermark logo ${rel} could not be read: ${e.message}`);
    return null;
  }
}

/**
 * One SVG overlay the size of the photo holding the text and/or the logo.
 * Sizes scale with the photo so small thumbnails and large photos look the same.
 */
async function buildOverlay(width, height, wm) {
  const scale = width / 1000;
  const fontSize = Math.max(10, Math.round((Number(wm.fontSize) || 36) * scale));
  const opacity = Math.min(1, Math.max(0.05, Number(wm.opacity) || 0.35));
  const rotation = Number(wm.rotation) || 0;
  const color = /^#[0-9a-f]{6}$/i.test(wm.fontColor) ? wm.fontColor : '#ffffff';
  const wantText = (wm.type === 'text' || wm.type === 'both') && String(wm.text || '').trim();
  const logoBuf = wm.type === 'logo' || wm.type === 'both' ? await watermarkLogo(wm.logo) : null;
  if (!wantText && !logoBuf) return null;

  let logoW = 0;
  let logoH = 0;
  let logoHref = '';
  if (logoBuf) {
    const meta = await sharp(logoBuf).metadata();
    logoW = Math.max(16, Math.round((width * (Number(wm.logoSize) || 22)) / 100));
    logoH = Math.round((logoW * (meta.height || 1)) / (meta.width || 1));
    const resized = await sharp(logoBuf).resize({ width: logoW, height: logoH, fit: 'inside' }).png().toBuffer();
    logoHref = `data:image/png;base64,${resized.toString('base64')}`;
  }

  const text = wantText ? escXml(String(wm.text).trim()) : '';
  const textW = text ? Math.round(fontSize * 0.58 * String(wm.text).trim().length) : 0;
  const gap = logoBuf && text ? Math.round(fontSize * 0.4) : 0;
  const blockW = Math.max(logoW, textW);
  const blockH = logoH + gap + (text ? Math.round(fontSize * 1.2) : 0);
  const shadow = `<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${Math.max(1, Math.round(fontSize / 18))}" stdDeviation="${Math.max(1, Math.round(fontSize / 14))}" flood-color="#000" flood-opacity="0.45"/></filter>`;

  /** The block (logo above text), its top-left corner at 0,0. */
  const block = () => {
    let out = '';
    if (logoHref) out += `<image href="${logoHref}" x="${Math.round((blockW - logoW) / 2)}" y="0" width="${logoW}" height="${logoH}"/>`;
    if (text) {
      out += `<text x="${Math.round(blockW / 2)}" y="${logoH + gap + Math.round(fontSize * 0.95)}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="${color}" text-anchor="middle" filter="url(#s)">${text}</text>`;
    }
    return out;
  };

  const margin = Math.round(Math.min(width, height) * 0.04);
  let body = '';
  const pos = wm.position || 'bottom-right';
  if (pos === 'repeated') {
    const stepX = blockW + Math.round(width * 0.12);
    const stepY = blockH + Math.round(height * 0.12);
    const cx = width / 2;
    const cy = height / 2;
    const reach = Math.hypot(width, height);
    let tiles = '';
    let row = 0;
    for (let y = -reach; y < reach; y += stepY, row += 1) {
      const shift = row % 2 === 0 ? 0 : Math.round(stepX / 2);
      for (let x = -reach; x < reach; x += stepX) tiles += `<g transform="translate(${Math.round(cx + x + shift)} ${Math.round(cy + y)})">${block()}</g>`;
    }
    body = `<g transform="rotate(${rotation} ${cx} ${cy})">${tiles}</g>`;
  } else if (pos === 'diagonal' || pos === 'center') {
    const angle = pos === 'diagonal' ? (rotation || -Math.round((Math.atan2(height, width) * 180) / Math.PI)) : rotation;
    // Diagonal: make the block span most of the photo.
    const k = pos === 'diagonal' && blockW ? Math.min(3, (Math.hypot(width, height) * 0.6) / blockW) : 1;
    body = `<g transform="translate(${width / 2} ${height / 2}) rotate(${angle}) scale(${k.toFixed(3)}) translate(${-blockW / 2} ${-blockH / 2})">${block()}</g>`;
  } else {
    const x = pos.endsWith('left') ? margin : width - margin - blockW;
    const y = pos.startsWith('top') ? margin : height - margin - blockH;
    body = `<g transform="translate(${Math.round(x)} ${Math.round(y)})">${block()}</g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${shadow}</defs><g opacity="${opacity}">${body}</g></svg>`;
  return Buffer.from(svg);
}

/** Watermark an image buffer. Keeps size, orientation and format (JPEG / PNG / WebP). */
async function applyWatermark(input, wm, { format } = {}) {
  if (!sharp) throw new Error('sharp is not installed');
  const base = sharp(input, { failOn: 'error' }).rotate(); // honour EXIF orientation, then drop EXIF
  const { data, info } = await base.toBuffer({ resolveWithObject: true });
  const overlay = await buildOverlay(info.width, info.height, wm);
  let img = sharp(data);
  if (overlay) img = img.composite([{ input: overlay, top: 0, left: 0 }]);
  const fmt = (format || info.format || 'jpeg').toLowerCase();
  if (fmt === 'png') return img.png({ compressionLevel: 9 }).toBuffer();
  if (fmt === 'webp') return img.webp({ quality: 85 }).toBuffer();
  return img.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
}

// --------------------------------------------------------------------------------- tracking

let tableReady = null;
async function trackingReady() {
  if (tableReady !== null) return tableReady;
  try {
    const r = await db.query('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1', [TABLE]);
    tableReady = r.length > 0;
  } catch (e) {
    tableReady = false;
  }
  return tableReady;
}

async function tracked(name) {
  const r = await db.query(`SELECT settings_hash, status FROM ${TABLE} WHERE file_name = ? LIMIT 1`, [name]);
  return r[0] || null;
}

async function track(name, hash, status, error = null) {
  await db.query(
    `INSERT INTO ${TABLE} (file_name, settings_hash, status, error) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE settings_hash = VALUES(settings_hash), status = VALUES(status), error = VALUES(error)`,
    [name, hash, status, error ? String(error).slice(0, 255) : null]
  );
}

/** Write atomically so the website never reads a half-written photo. */
async function replaceFile(target, buffer) {
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, buffer);
  await fsp.rename(tmp, target);
}

// --------------------------------------------------------------------------------- per photo

/**
 * Bring one profile photo up to date with the current watermark settings.
 * @returns {Promise<'done'|'plain'|'skipped'|'missing'|'unavailable'|'failed'>}
 */
async function processPhoto(name, { force = false, settings } = {}) {
  if (!sharp) return 'unavailable';
  if (!isPhotoName(name)) return 'skipped';
  if (!(await trackingReady())) return 'unavailable';
  const wm = (settings || (await branding.load()).settings).watermark;
  const hash = branding.watermarkHash(wm);
  const publicPath = storage.safePath(name);
  const originalPath = storage.safePath(ORIGINALS, name);
  try {
    const row = await tracked(name);
    if (!force && row && row.settings_hash === hash) return 'skipped';

    const hasOriginal = fs.existsSync(originalPath);
    if (!hasOriginal) {
      if (!fs.existsSync(publicPath)) return 'missing';
      // A tracked, watermarked photo without its original would be watermarked twice: leave it.
      if (row && row.status === 'done') {
        logger.warn(`Watermark: original of ${name} is missing; photo left unchanged`);
        return 'skipped';
      }
      await ensureOriginalsFolder();
      await fsp.copyFile(publicPath, originalPath); // first time: keep the member's original
    }

    if (!wm.enabled) {
      // Watermark off: the public copy is the original again.
      if (row && row.status === 'done') await replaceFile(publicPath, await fsp.readFile(originalPath));
      await track(name, hash, 'plain');
      return 'plain';
    }

    const out = await applyWatermark(await fsp.readFile(originalPath), wm);
    await replaceFile(publicPath, out);
    await track(name, hash, 'done');
    return 'done';
  } catch (e) {
    logger.warn(`Watermark of ${name} failed: ${e.message}`);
    try { await track(name, hash, 'failed', e.message); } catch (err) { /* ignore */ }
    return 'failed';
  }
}

/** Called right after a member / admin uploads a profile photo. Never throws. */
async function onPhotoUploaded(name) {
  try {
    const { settings } = await branding.load();
    if (!settings.watermark.enabled) {
      // Still keep the original aside, so turning the watermark on later never stacks marks.
      if (sharp && isPhotoName(name) && (await trackingReady())) {
        const pub = storage.safePath(name);
        const orig = storage.safePath(ORIGINALS, name);
        if (fs.existsSync(pub) && !fs.existsSync(orig)) {
          await ensureOriginalsFolder();
          await fsp.copyFile(pub, orig);
        }
      }
      return 'plain';
    }
    return await processPhoto(name, { force: true, settings });
  } catch (e) {
    logger.warn(`Watermark after upload of ${name} failed: ${e.message}`);
    return 'failed';
  }
}

// --------------------------------------------------------------------------------- batch

/** Every profile photo file name the database knows about. */
async function allPhotoNames() {
  const rows = await db.query(
    `SELECT user_profile_images AS f FROM user_profile_images WHERE user_profile_images IS NOT NULL AND user_profile_images <> ''
     UNION SELECT user_feature_images FROM user_profile_images WHERE user_feature_images IS NOT NULL AND user_feature_images <> ''
     UNION SELECT user_profile_image FROM user_info WHERE user_profile_image IS NOT NULL AND user_profile_image <> ''`
  );
  const names = new Set();
  for (const r of rows) {
    // Some rows hold a path or URL: only the file name directly in UPLOAD_PATH qualifies.
    const v = String(r.f || '').trim();
    if (isPhotoName(v)) names.add(v);
  }
  return [...names];
}

const job = {
  running: false, total: 0, processed: 0, done: 0, plain: 0, skipped: 0, missing: 0, failed: 0, startedAt: null, finishedAt: null, startedBy: null, force: false,
};

function jobStatus() {
  return { ...job, available: available() };
}

/**
 * Start (in the background) a pass over every profile photo. Unchanged photos are skipped
 * unless `force`. Only one pass runs at a time.
 */
async function startRegeneration({ force = false, adminId = null } = {}) {
  if (!sharp) {
    const e = new Error('Image processing is not available on this server (npm install sharp).');
    e.status = 503;
    throw e;
  }
  if (!(await trackingReady())) {
    const e = new Error('Run database/migrations/20261219_website_branding.sql first.');
    e.status = 503;
    throw e;
  }
  if (job.running) return jobStatus();
  const names = await allPhotoNames();
  Object.assign(job, {
    running: true, total: names.length, processed: 0, done: 0, plain: 0, skipped: 0, missing: 0, failed: 0,
    startedAt: new Date().toISOString(), finishedAt: null, startedBy: adminId, force,
  });
  const { settings } = await branding.load({ fresh: true });
  (async () => {
    const queue = [...names];
    const worker = async () => {
      while (queue.length) {
        const name = queue.shift();
        // eslint-disable-next-line no-await-in-loop
        const r = await processPhoto(name, { force, settings });
        job.processed += 1;
        if (job[r] !== undefined) job[r] += 1;
      }
    };
    await Promise.all([worker(), worker()]); // two at a time keeps a shared host responsive
  })()
    .catch((e) => logger.error(`Watermark regeneration stopped: ${e.message}`))
    .finally(() => {
      job.running = false;
      job.finishedAt = new Date().toISOString();
      logger.info(`Watermark regeneration finished: ${JSON.stringify(jobStatus())}`);
    });
  return jobStatus();
}

// --------------------------------------------------------------------------------- preview

/** A neutral sample portrait for the settings preview (no member photo is used). */
async function samplePhoto() {
  const w = 600;
  const h = 750;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7d9de"/><stop offset="1" stop-color="#c9a0a8"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${w / 2}" cy="300" r="120" fill="#ffffff" fill-opacity="0.75"/>
    <path d="M90 ${h} C 110 520, 490 520, 510 ${h} Z" fill="#ffffff" fill-opacity="0.75"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/** JPEG data URI of the sample photo with the given (unsaved) watermark settings. */
async function preview(wmInput) {
  if (!sharp) {
    const e = new Error('Image processing is not available on this server (npm install sharp).');
    e.status = 503;
    throw e;
  }
  const out = await applyWatermark(await samplePhoto(), { ...wmInput, enabled: true }, { format: 'jpeg' });
  return `data:image/jpeg;base64,${out.toString('base64')}`;
}

module.exports = {
  available,
  isPhotoName,
  applyWatermark,
  processPhoto,
  onPhotoUploaded,
  startRegeneration,
  jobStatus,
  preview,
  allPhotoNames,
  ORIGINALS,
};

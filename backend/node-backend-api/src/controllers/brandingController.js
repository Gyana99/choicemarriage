'use strict';

/**
 * Website branding API (Admin → Settings → Website Branding).
 *
 *   GET  /api/public/branding                       public-safe settings (website + admin login)
 *   GET  /api/admin/branding                        full settings, defaults, meta, history, job status
 *   PUT  /api/admin/branding                        save (partial) settings
 *   POST /api/admin/branding/upload                 upload one logo / image (multipart: file, slot)
 *   POST /api/admin/branding/preview-watermark      sample photo with unsaved watermark settings
 *   POST /api/admin/branding/preview-pdf            sample bio-data PDF with unsaved PDF settings
 *   POST /api/admin/branding/test-email             test e-mail through the configured SMTP account
 *   POST /api/admin/branding/reset                  reset one section or everything to defaults
 *   POST /api/admin/branding/regenerate-watermarks  redraw profile-photo watermarks (background)
 *   GET  /api/admin/branding/regenerate-watermarks  progress of that pass
 *
 * Every admin route needs an admin JWT with role SUPER_ADMIN (checked here and in routes).
 */
const multer = require('multer');
const config = require('../config/environment');
const logger = require('../utils/logger');
const php = require('../utils/php');
const storage = require('../services/fileStorageService');
const branding = require('../services/brandingService');
const watermark = require('../services/watermarkService');
const pdf = require('../services/pdfService');
const mail = require('../services/mailService');
const { renderEmail, siteUrl } = require('../templates/email/base.template');
const { send } = require('../utils/response');
const { isSuperAdmin } = require('../middleware/jwtAuth');

let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch (e) {
  sharp = null;
}

const fail = (res, status, message, extra = {}) => send(res, { status: false, success: false, message, ...extra }, status);
const ok = (res, body) => send(res, { status: true, success: true, ...body });

/** Route guard: only SUPER_ADMIN may read or change branding. */
function requireSuperAdmin(req, res, next) {
  if (!isSuperAdmin(req)) return fail(res, 403, 'Only the Super Admin can manage website branding.');
  return next();
}

function adminId(req) {
  return String((req.auth && req.auth.user_id) || 'admin').slice(0, 100);
}

function handleError(res, e, what) {
  if (e instanceof branding.ValidationError) return fail(res, 422, e.message, { errors: e.errors });
  if (e && e.status) return fail(res, e.status, e.message);
  logger.error(`Branding ${what} failed: ${e && e.stack ? e.stack : e}`);
  return fail(res, 500, `Could not ${what}. Please try again.`);
}

/** Request body as an object (JSON only; encrypted legacy bodies are not used here). */
function body(req) {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

// --------------------------------------------------------------------------------- public

async function publicBranding(req, res) {
  const data = await branding.load();
  const etag = `W/"branding-${data.meta.version}"`;
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.set('ETag', etag);
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  return send(res, { success: true, data: branding.publicView(data) });
}

// --------------------------------------------------------------------------------- admin

async function getAdmin(req, res) {
  try {
    const data = await branding.load({ fresh: true });
    return ok(res, { data: { ...branding.adminView(data), history: await branding.history(15), watermarkJob: watermark.jobStatus() } });
  } catch (e) {
    return handleError(res, e, 'load the branding settings');
  }
}

async function update(req, res) {
  try {
    const input = body(req).settings || body(req);
    const r = await branding.update(input, adminId(req));
    logger.info(`Branding updated to v${r.meta.version} by ${adminId(req)} (${r.changedSections.join(', ') || 'no changes'})`);
    return ok(res, {
      message: 'Branding settings saved.',
      data: { ...branding.adminView(r), history: await branding.history(15), changedSections: r.changedSections, watermarkJob: watermark.jobStatus() },
    });
  } catch (e) {
    return handleError(res, e, 'save the branding settings');
  }
}

async function reset(req, res) {
  try {
    const section = body(req).section ? String(body(req).section) : '';
    const r = await branding.reset(section, adminId(req));
    logger.info(`Branding ${section || 'all sections'} reset by ${adminId(req)}`);
    return ok(res, {
      message: section ? 'Section reset to default.' : 'All branding settings reset to default.',
      data: { ...branding.adminView(r), history: await branding.history(15), watermarkJob: watermark.jobStatus() },
    });
  } catch (e) {
    return handleError(res, e, 'reset the branding settings');
  }
}

// --------------------------------------------------------------------------------- upload

/** What each slot accepts, and how big an optimised copy may be (longest side, px). */
const SLOTS = {
  main: { max: 1200 }, mobile: { max: 800 }, admin: { max: 1200 }, adminCollapsed: { max: 400 }, login: { max: 1200 },
  footer: { max: 1200 }, email: { max: 600 }, pdf: { max: 1200 }, favicon: { max: 256, ico: true }, defaultMale: { max: 800 },
  defaultFemale: { max: 800 }, watermarkLogo: { max: 1200 }, ogImage: { max: 1200 }, pdfHeaderLogo: { max: 1200 }, emailHeaderLogo: { max: 600 },
};

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.branding.maxUploadKb * 1024, files: 1, fields: 5 },
});

function uploadMiddleware(req, res, next) {
  uploader.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `The image is larger than ${Math.round(config.branding.maxUploadKb / 1024 * 10) / 10} MB.` : 'The upload could not be read.';
      return fail(res, 400, msg);
    }
    return next();
  });
}

/** Kind of file by its first bytes (never by the name or the browser's type). */
function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'ico';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  return null;
}

/** SVG is accepted only when switched on, and only without scripts, events or external content. */
function safeSvg(buf) {
  const text = buf.toString('utf8');
  const bad = [
    /<script/i, /\son[a-z]+\s*=/i, /javascript:/i, /<foreignobject/i, /<iframe/i, /<embed/i, /<object/i, /<!entity/i, /<!doctype/i,
    /(xlink:)?href\s*=\s*["']\s*(?!#|data:image\/(png|jpe?g|gif|webp);)/i, /@import/i, /url\(\s*["']?\s*(?!#|data:image\/)/i,
  ];
  if (bad.some((re) => re.test(text))) return null;
  return Buffer.from(text.replace(/<\?xml[^>]*>/i, '').trim(), 'utf8');
}

async function upload(req, res) {
  try {
    const slot = String((req.body && req.body.slot) || '');
    const rule = SLOTS[slot];
    if (!rule) return fail(res, 400, 'Unknown image slot.');
    const file = req.file;
    if (!file || !file.buffer || !file.buffer.length) return fail(res, 400, 'Please choose an image.');
    const kind = sniff(file.buffer);
    if (!kind) return fail(res, 415, 'Only PNG, JPG, WebP or ICO images are allowed.');
    if (kind === 'ico' && !rule.ico) return fail(res, 415, 'ICO files can only be used as the favicon.');

    let out = file.buffer;
    let ext = kind;
    if (kind === 'svg') {
      if (!config.branding.allowSvg) return fail(res, 415, 'SVG images are switched off. Please upload PNG, JPG or WebP.');
      out = safeSvg(file.buffer);
      if (!out) return fail(res, 415, 'This SVG contains scripts or external content and was refused.');
    } else if (kind !== 'ico') {
      if (!sharp) return fail(res, 503, 'Image processing is not available on this server.');
      // Re-encode: drops metadata and anything hidden after the image data, keeps the aspect
      // ratio and never enlarges.
      const img = sharp(file.buffer, { failOn: 'error', limitInputPixels: 40e6 }).rotate();
      const meta = await img.metadata();
      if (!meta.width || !meta.height) return fail(res, 415, 'The image could not be read.');
      const resized = img.resize({ width: rule.max, height: rule.max, fit: 'inside', withoutEnlargement: true });
      if (kind === 'jpg') out = await resized.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
      else if (kind === 'webp') out = await resized.webp({ quality: 88 }).toBuffer();
      else out = await resized.png({ compressionLevel: 9 }).toBuffer();
      ext = kind;
    }
    const name = `${slot.replace(/[^A-Za-z]/g, '').toLowerCase()}-${php.uniqid()}.${ext}`;
    if (!(await storage.writeFile('branding', name, out))) return fail(res, 500, 'The image could not be saved.');
    let size = null;
    if (sharp && kind !== 'svg' && kind !== 'ico') {
      const m = await sharp(out).metadata();
      size = { width: m.width, height: m.height };
    }
    return ok(res, { message: 'Image uploaded. Save the settings to use it.', data: { path: `branding/${name}`, size, bytes: out.length } });
  } catch (e) {
    if (/unsupported image format|Input buffer|corrupt/i.test(String(e.message))) return fail(res, 415, 'The image is damaged or not a supported format.');
    return handleError(res, e, 'upload the image');
  }
}

// --------------------------------------------------------------------------------- previews

async function previewWatermark(req, res) {
  try {
    const { settings } = await branding.load();
    const input = body(req).watermark || {};
    const clean = branding.validate({ watermark: input }, settings).watermark;
    return ok(res, { data: { image: await watermark.preview(clean) } });
  } catch (e) {
    return handleError(res, e, 'draw the watermark preview');
  }
}

async function previewPdf(req, res) {
  try {
    const { settings } = await branding.load();
    const b = body(req);
    const clean = branding.validate({ general: b.general, logos: b.logos, pdf: b.pdf }, settings);
    const buf = await pdf.renderSample({ general: clean.general, logos: clean.logos, pdf: clean.pdf });
    res.status(200);
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `${b.download ? 'attachment' : 'inline'}; filename="branding-sample.pdf"`);
    res.set('Cache-Control', 'no-store');
    return res.send(buf);
  } catch (e) {
    return handleError(res, e, 'create the sample PDF');
  }
}

function sampleEmail(override) {
  return renderEmail({
    subject: 'Test e-mail – branding preview',
    title: 'This is a test e-mail',
    preheader: 'Your e-mail branding as members will see it.',
    name: 'Member',
    before: ['This message shows the current e-mail branding: logo, colours, signature, contact details and footer.'],
    highlight: { label: 'Sample Profile ID', value: 'SAMPLE001' },
    button: { label: 'Visit Website', url: siteUrl() },
    reason: 'You received this e-mail because a Super Admin sent a branding test.',
  }, override);
}

/** POST /api/admin/branding/test-email  {to, settings?, previewOnly?} */
async function testEmail(req, res) {
  try {
    const b = body(req);
    const { settings } = await branding.load();
    const override = b.settings ? branding.validate(b.settings, settings) : null;
    const message = sampleEmail(override);
    if (b.previewOnly) return ok(res, { data: { subject: message.subject, html: message.html } });
    const to = String(b.to || '').trim();
    if (!mail.isValidEmail(to)) return fail(res, 422, 'Enter a valid e-mail address.', { errors: { to: 'Enter a valid e-mail address.' } });
    await mail.sendEmail({ to, subject: message.subject, html: message.html, text: message.text, view: 'branding-test' });
    const note = config.mail.mailer !== 'smtp'
      ? ' (MAIL_DRIVER is not smtp: the message was only logged).'
      : config.mail.testMode ? ' (MAIL_TEST_MODE is on: it went to the test recipient).' : '.';
    return ok(res, { message: `Test e-mail sent${note}` });
  } catch (e) {
    if (e && e.code && /^E[A-Z]+$/.test(e.code)) {
      logger.warn(`Branding test e-mail failed: ${mail.describeMailError(e)}`);
      return fail(res, 502, 'The mail server did not accept the test e-mail. Check the SMTP settings in .env.');
    }
    return handleError(res, e, 'send the test e-mail');
  }
}

// --------------------------------------------------------------------------------- watermarks

async function regenerateWatermarks(req, res) {
  try {
    const force = body(req).force === true;
    const status = await watermark.startRegeneration({ force, adminId: adminId(req) });
    return ok(res, { message: status.running ? 'Watermark update started.' : 'Nothing to do.', data: status });
  } catch (e) {
    return handleError(res, e, 'start the watermark update');
  }
}

async function watermarkStatus(req, res) {
  return ok(res, { data: watermark.jobStatus() });
}

async function history(req, res) {
  return ok(res, { data: await branding.history(Number(req.query.limit) || 30) });
}

module.exports = {
  requireSuperAdmin,
  uploadMiddleware,
  publicBranding,
  getAdmin,
  update,
  reset,
  upload,
  previewWatermark,
  previewPdf,
  testEmail,
  regenerateWatermarks,
  watermarkStatus,
  history,
  _internal: { sniff, safeSvg, sampleEmail },
};

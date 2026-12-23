'use strict';

/**
 * Profile "bio-data" PDF (Lumen: Dompdf rendering resources/views/pdf/demo|mergePdf.blade.php).
 *
 * Same fields, labels, masking and formatting rules, one profile per A4 page.
 * Images are read from the local upload directory only (images.jpg, no_profile_picture_found.jpg,
 * <profile image>) — the PHP fetched them from a URL supplied by the caller ("filepath"), which
 * allowed server-side request forgery. Missing images are skipped.
 *
 * Branding (logo, website name, header / footer text, contact line, copyright, watermark and page
 * numbers) comes from Admin → Settings → Website Branding → PDF Branding (brandingService), so every
 * newly generated PDF uses the current branding. PDFs that were already downloaded are not touched.
 */
const fs = require('fs');
const PDFDocument = require('pdfkit');
const storage = require('./fileStorageService');
const branding = require('./brandingService');

let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch (e) {
  sharp = null;
}

function isJpgOrPng(buf) {
  return (buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && buf[1] === 0x50);
}

function readImage(name) {
  if (!name || typeof name !== 'string') return null;
  try {
    const p = storage.safePath(name);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return null;
    const buf = fs.readFileSync(p);
    return isJpgOrPng(buf) ? buf : null;
  } catch (e) {
    return null;
  }
}

/** A branding image as PNG/JPEG bytes PDFKit can draw (WebP / SVG / ICO converted with sharp). */
async function readBrandImage(rel) {
  const file = branding.assetFile(rel);
  if (!file) return null;
  try {
    const buf = fs.readFileSync(file);
    if (isJpgOrPng(buf)) return buf;
    if (!sharp) return null;
    return await sharp(buf).png().toBuffer();
  } catch (e) {
    return null;
  }
}

function drawImage(doc, buf, x, y, opts) {
  if (!buf) return;
  try {
    doc.image(buf, x, y, opts);
  } catch (e) {
    /* unsupported / corrupt image: leave the space empty */
  }
}

const GREEN = '#008000';
const RED = '#ff0000';
const MUTED = '#666666';

/**
 * Everything a PDF needs from the branding settings, with the general settings as fallbacks.
 * @param {object} [overrides] unsaved {general, logos, pdf} values (settings preview)
 */
async function resolveBranding(overrides = {}) {
  const { settings: s } = await branding.load();
  const general = { ...s.general, ...(overrides.general || {}) };
  const logos = { ...s.logos, ...(overrides.logos || {}) };
  const p = { ...s.pdf, ...(overrides.pdf || {}) };
  const site = (general.websiteUrl || '').replace(/\/+$/, '');
  let host = site;
  try {
    host = new URL(site).host;
  } catch (e) {
    /* keep as typed */
  }
  const logoRel = p.headerLogo || logos.pdf || logos.main;
  const year = new Date().getFullYear();
  return {
    logo: (await readBrandImage(logoRel)) || readImage('logo.jpg'),
    websiteName: p.websiteName || general.websiteName,
    companyName: p.companyName || general.companyName,
    headerText: p.headerText,
    footerText: p.footerText,
    contactInfo: p.contactInfo || [general.contactNumber, general.supportEmail].filter(Boolean).join('  |  '),
    copyright: p.copyright || `© ${year} ${general.companyName || general.websiteName}. ${general.copyrightText || ''}`.trim(),
    site,
    host: host ? `www.${host.replace(/^www\./, '')}` : '',
    phone: general.contactNumber,
    showPageNumbers: p.showPageNumbers !== false,
    watermark: {
      type: p.watermarkType || 'none',
      text: p.watermarkText || general.websiteName,
      opacity: Math.min(0.6, Math.max(0.02, Number(p.watermarkOpacity) || 0.08)),
      logo: p.watermarkType === 'logo' ? (await readBrandImage(logoRel)) || null : null,
    },
  };
}

function drawWatermark(doc, b) {
  const wm = b.watermark;
  if (wm.type === 'none') return;
  const cx = doc.page.width / 2;
  const cy = doc.page.height / 2;
  doc.save();
  doc.opacity(wm.opacity);
  if (wm.type === 'logo' && wm.logo) {
    drawImage(doc, wm.logo, cx - 160, cy - 160, { fit: [320, 320], align: 'center', valign: 'center' });
  } else if (wm.text) {
    doc.rotate(-35, { origin: [cx, cy] });
    doc.font('Helvetica-Bold').fontSize(64).fillColor('#999999')
      .text(wm.text, cx - 300, cy - 32, { width: 600, align: 'center', lineBreak: false });
  }
  doc.restore();
}

/** Header strip: logo, website name, header text. Returns the y where content may start. */
function drawHeader(doc, b) {
  const left = 60;
  drawImage(doc, b.logo, left, 52, { fit: [150, 64] });
  doc.font('Helvetica-Bold').fontSize(15).fillColor('#bd263c')
    .text(b.websiteName || '', left + 160, 58, { width: doc.page.width - left * 2 - 160 - 150, lineBreak: false, ellipsis: true });
  if (b.headerText) {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED)
      .text(b.headerText, left + 160, 78, { width: doc.page.width - left * 2 - 160 - 150, lineBreak: false, ellipsis: true });
  }
  return 130;
}

/** Footer on every page: footer text, contact, copyright, page number. */
function drawFooter(doc, b, index, total) {
  const left = 50;
  const width = doc.page.width - 100;
  const bottom = doc.page.height - 36;
  doc.save();
  // PDFKit adds a page when text is written below the bottom margin: write inside it.
  const margin = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(8).fillColor(MUTED);
  const lines = [b.footerText, b.contactInfo, b.copyright].filter(Boolean);
  let y = bottom - lines.length * 10;
  for (const line of lines) {
    doc.text(line, left, y, { width, align: 'center', lineBreak: false, ellipsis: true });
    y += 10;
  }
  if (b.showPageNumbers) doc.text(`Page ${index + 1} of ${total}`, left, bottom, { width, align: 'right', lineBreak: false });
  doc.page.margins.bottom = margin;
  doc.restore();
}

function drawProfilePage(doc, d, images, b) {
  const left = 60;
  const width = doc.page.width - 120;
  doc.save();
  doc.dash(6, { space: 4 }).lineWidth(2).strokeColor(GREEN).rect(40, 40, doc.page.width - 80, doc.page.height - 115).stroke();
  doc.undash().restore();

  drawHeader(doc, b);
  drawImage(doc, images.profile, doc.page.width - 60 - 140, 60, { fit: [140, 140] });

  doc.roundedRect(doc.page.width - 260, 210, 200, 26, 6).fill(GREEN);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12).text(`USER ID:${d.id}`, doc.page.width - 255, 217, { width: 190, align: 'center' });

  drawImage(doc, images.ganesh, doc.page.width - 60 - 130, 300, { fit: [130, 130] });

  const rows = [
    ['DOB:-', d.dob], ['Height:-', d.hieght], ['Colour:-', d.color], ['Rashi:-', d.rasi], ['Cast:-', d.religiondata],
    ['Qualification:-', d.userhighesteducation], ['Occupation:-', d.occupation], ['Designation:-', d.deg], ['Annual Income:-', d.income],
    ['Job Location:-', d.joblocation], ['Hometown:-', d.hometown], ['Contact:-', d.phone],
  ];
  let y = 250;
  doc.font('Helvetica').fontSize(16);
  for (const [label, value] of rows) {
    doc.fillColor(GREEN).text(label, left, y, { continued: true, underline: true }).fillColor(RED).text(` ${value ?? ''}`, { underline: true });
    y += 34;
  }

  const boxY = Math.min(y + 10, doc.page.height - 185);
  doc.roundedRect(left + 60, boxY, width - 120, 54, 8).fill('#ffff00');
  /** "Label value" centred in the yellow box, label and value in their own colours. */
  const line = (label, value, ty, color, link) => {
    doc.font('Helvetica').fontSize(13);
    const lw = doc.widthOfString(label);
    const vw = doc.widthOfString(value);
    const x0 = left + 60 + Math.max(4, (width - 120 - lw - vw) / 2);
    doc.fillColor(GREEN).text(label, x0, ty, { lineBreak: false });
    doc.fillColor(color).text(value, x0 + lw, ty, { lineBreak: false });
    if (link) doc.link(x0 + lw, ty, vw, 15, link);
  };
  line('Website:- ', String(b.host || b.site || ''), boxY + 8, '#0000ee', b.site || null);
  line('Contact:- ', String(b.phone || d.phoneadmin || ''), boxY + 30, RED, null);
}

/**
 * Lay out pages with `drawPage(doc, item, branding)`, then put watermark + footer on each page.
 * @returns {Promise<Buffer>}
 */
function renderDocument(items, drawPage, b, title) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margin: 40, autoFirstPage: false, bufferPages: true,
      info: { Title: title, Author: b.companyName || b.websiteName || '', Creator: b.websiteName || '' },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    if (items.length === 0) doc.addPage();
    for (const item of items) {
      doc.addPage();
      drawPage(doc, item, b);
    }
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      drawWatermark(doc, b);
      drawFooter(doc, b, i - range.start, range.count);
    }
    doc.end();
  });
}

/** @param {Array<object>} pages dynamicData items (one per profile) @returns {Promise<Buffer>} */
async function render(pages) {
  const b = await resolveBranding();
  const ganesh = readImage('images.jpg');
  const fallback = readImage('no_profile_picture_found.jpg');
  return renderDocument(
    pages,
    (doc, d) => drawProfilePage(doc, d, { ganesh, profile: readImage(d.profileImage) || fallback }, b),
    b,
    pages.length === 1 ? String(pages[0].id) : 'User report'
  );
}

/** Sample bio-data for the branding preview (no member data). */
async function renderSample(overrides = {}) {
  const b = await resolveBranding(overrides);
  const sample = {
    id: 'SAMPLE001', dob: '01 Jan 1995', hieght: '5 ft 6 in', color: 'Fair', rasi: 'Mesha', religiondata: 'Sample', userhighesteducation: 'Graduate',
    occupation: 'Engineer', deg: 'Software Engineer', income: '8 Lakh', joblocation: 'Bhubaneswar', hometown: 'Cuttack', phone: '+91 XXXXXXX123', phoneadmin: b.phone,
  };
  return renderDocument([sample], (doc, d) => drawProfilePage(doc, d, { ganesh: readImage('images.jpg'), profile: readImage('no_profile_picture_found.jpg') }, b), b, 'Sample bio-data');
}

module.exports = { render, renderSample, renderDocument, resolveBranding, readImage };

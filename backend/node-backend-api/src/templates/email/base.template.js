'use strict';

/**
 * Shared layout of the notification e-mails.
 *
 * Brand name, logo, website / support details, signature, footer, social links, copyright and the
 * button colour come from Admin → Settings → Website Branding → Email Branding (brandingService),
 * with the general website settings as fallbacks. Only the SMTP account stays in .env.
 *
 * Table layout with inline CSS (Gmail, Outlook, Yahoo, Android, iOS); the <style> block only adds
 * the small-screen tweaks and may be dropped by a client without breaking the message.
 * Callers pass plain text: every value is escaped here, so no template can inject HTML.
 */
const config = require('../../config/environment');
const branding = require('../../services/brandingService');

// Website theme (Patarabibaha/src/styles/_variables.scss)
const C = {
  primary: '#bd263c', primaryDark: '#a91e34', tint: '#fbeef0', gold: '#d88722', page: '#f1f1f1', surface: '#ffffff', ink: '#424747', muted: '#6b6f6f', line: '#e4e6e5',
};
const FONT = "'DM Sans','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

/** Only http(s) links may appear in an e-mail. */
function safeUrl(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Unsupported link in e-mail');
  return u.href;
}

/** Absolute link into the Angular site. */
function siteUrl(path = '') {
  return safeUrl(`${config.frontendUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`);
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Darker shade of a #rrggbb colour (heading colour). */
function darken(hex, f = 0.88) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * f)));
  return `#${[16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * E-mail branding with every fallback applied.
 * @param {object} [override] unsaved settings ({general, logos, email, social}) for the test e-mail
 */
function emailBrand(override) {
  const s = override ? branding.withDefaults(override) : branding.current();
  const g = s.general;
  const e = s.email;
  const logoRel = e.headerLogo || s.logos.email || s.logos.main;
  const website = (e.websiteUrl || g.websiteUrl || config.frontendUrl || '').replace(/\/+$/, '');
  const color = HEX.test(e.buttonColor) ? e.buttonColor : C.primary;
  const social = e.showSocialLinks
    ? [['Facebook', s.social.facebook], ['Instagram', s.social.instagram], ['YouTube', s.social.youtube], ['LinkedIn', s.social.linkedin], ['X', s.social.twitter]]
      .filter(([, u]) => u && /^https?:\/\//i.test(u))
    : [];
  return {
    name: g.websiteName || 'Our website',
    logoUrl: branding.assetUrl(logoRel) || config.mail.logoUrl,
    website,
    support: e.supportEmail || g.supportEmail || config.mail.supportEmail || '',
    phone: e.contactNumber || g.contactNumber || '',
    headerText: e.headerText || '',
    signature: e.signature || `Team ${g.websiteName}`,
    footerHtml: e.footerContent ? branding.sanitizeHtml(e.footerContent) : '',
    copyright: e.copyright || `${g.companyName || g.websiteName}. ${g.copyrightText || 'All rights reserved.'}`,
    color,
    colorDark: darken(color),
    social,
  };
}

/** Website name for subjects and body text. */
function brandName() {
  return emailBrand().name;
}

/** Names come from members: keep one line of readable length. */
function cleanName(name) {
  const n = String(name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return n || 'Member';
}

const para = (text, extra = '') => `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:25px;color:${C.ink};${extra}">${esc(text)}</p>`;

/**
 * @param {object} m
 * @param {string} m.subject
 * @param {string} m.title         heading inside the card
 * @param {string} m.preheader     inbox preview text
 * @param {string} m.name          recipient name
 * @param {string[]} m.before      paragraphs above the highlight / button
 * @param {{label:string, value:string}} [m.highlight]
 * @param {string[]} [m.after]     paragraphs between highlight and button
 * @param {{label:string, url:string}} m.button
 * @param {string[]} [m.closing]   paragraphs below the button
 * @param {boolean} [m.showLink]   also print the link as text (password reset)
 * @param {string} m.reason        why the member receives this message
 * @returns {{subject:string, html:string, text:string}}
 */
function renderEmail(m, brandOverride) {
  const b = emailBrand(brandOverride);
  const brand = b.name;
  const name = cleanName(m.name);
  const url = safeUrl(m.button.url);
  let home;
  try {
    home = safeUrl(b.website);
  } catch (e) {
    home = siteUrl();
  }
  const contact = siteUrl('contact-us');
  const year = new Date().getFullYear();
  const support = b.support;
  const P = b.color;
  const PD = b.colorDark;
  let logo = '';
  try {
    logo = safeUrl(b.logoUrl);
  } catch (e) {
    logo = '';
  }
  const socialHtml = b.social.length ? `
            <p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">${b.social.map(([label, u]) => `<a href="${esc(safeUrl(u))}" style="color:${P};">${esc(label)}</a>`).join(' &nbsp;&middot;&nbsp; ')}</p>` : '';
  const footerHtml = b.footerHtml ? `
            <p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">${b.footerHtml}</p>` : '';
  const phoneHtml = b.phone ? ` &nbsp;|&nbsp; <span style="color:${C.muted};">${esc(b.phone)}</span>` : '';
  const headerTextHtml = b.headerText ? `
            <p style="margin:10px 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted};">${esc(b.headerText)}</p>` : '';
  const after = m.after || [];
  const closing = m.closing || [];

  const highlight = m.highlight ? `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
                <tr><td align="center" bgcolor="${C.tint}" style="background-color:${C.tint};border-left:4px solid ${P};padding:16px 18px;">
                  <p style="margin:0 0 4px;font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted};">${esc(m.highlight.label)}</p>
                  <p style="margin:0;font-family:${FONT};font-size:20px;line-height:27px;font-weight:bold;color:${PD};word-break:break-all;">${esc(m.highlight.value)}</p>
                </td></tr>
              </table>` : '';
  const linkText = m.showLink ? `
              <p style="margin:0 0 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};">If the button does not work, copy this link into your browser:<br><a href="${esc(url)}" style="color:${P};word-break:break-all;">${esc(url)}</a></p>` : '';

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(m.subject)}</title>
<!--[if mso]><style>body,table,td,p,a,h1{font-family:Arial,sans-serif !important;}</style><![endif]-->
<style>
  @media only screen and (max-width:620px) {
    .pb-card { width:100% !important; }
    .pb-pad { padding-left:22px !important; padding-right:22px !important; }
    .pb-title { font-size:22px !important; line-height:29px !important; }
    .pb-btn, .pb-btn a { display:block !important; width:auto !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.page};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};">${esc(m.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background-color:${C.page};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" class="pb-card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.surface}" style="width:600px;max-width:600px;background-color:${C.surface};border-radius:14px;overflow:hidden;">
        <tr><td height="5" bgcolor="${P}" style="height:5px;line-height:5px;font-size:0;background-color:${P};">&nbsp;</td></tr>
        <tr>
          <td align="center" class="pb-pad" style="padding:24px 40px 18px;border-bottom:1px solid ${C.line};">
            <a href="${esc(home)}" style="text-decoration:none;">
              ${logo ? `<img src="${esc(logo)}" height="72" alt="${esc(brand)}" style="display:block;border:0;height:72px;width:auto;max-width:240px;font-family:${FONT};font-size:20px;font-weight:bold;color:${P};">` : `<span style="font-family:${FONT};font-size:24px;font-weight:bold;color:${P};">${esc(brand)}</span>`}
            </a>${headerTextHtml}
          </td>
        </tr>
        <tr>
          <td class="pb-pad" style="padding:30px 40px 14px;">
            <h1 class="pb-title" style="margin:0 0 20px;font-family:${FONT};font-size:25px;line-height:33px;font-weight:bold;color:${PD};">${esc(m.title)}</h1>
            ${para(`Dear ${name},`)}
            ${m.before.map((p) => para(p)).join('\n            ')}${highlight}
            ${after.map((p) => para(p)).join('\n            ')}
              <table role="presentation" class="pb-btn" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px;">
                <tr><td align="center" bgcolor="${P}" style="background-color:${P};border-radius:10px;">
                  <a href="${esc(url)}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(m.button.label)}</a>
                </td></tr>
              </table>
            ${closing.map((p) => para(p)).join('\n            ')}${linkText}
            <p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:25px;color:${C.ink};">Thank you,<br><strong>${esc(b.signature)}</strong></p>
          </td>
        </tr>
        <tr>
          <td align="center" class="pb-pad" bgcolor="#fafafa" style="padding:20px 40px 24px;background-color:#fafafa;border-top:1px solid ${C.line};">
            <p style="margin:0 0 8px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};"><a href="${esc(home)}" style="color:${P};font-weight:bold;">Visit our website</a> &nbsp;|&nbsp; <a href="${esc(contact)}" style="color:${P};font-weight:bold;">Contact support</a>${support ? ` &nbsp;|&nbsp; <a href="mailto:${esc(support)}" style="color:${P};font-weight:bold;">${esc(support)}</a>` : ''}${phoneHtml}</p>${socialHtml}${footerHtml}
            <p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">${esc(m.reason)} Please do not reply to this message.</p>
            <p style="margin:0;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">&copy; ${year} ${esc(b.copyright)}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    m.title, `Dear ${name},`, ...m.before, m.highlight ? `${m.highlight.label}: ${m.highlight.value}` : null, ...after,
    `${m.button.label}: ${url}`, ...closing, `Thank you,\n${b.signature}`,
    `--\nWebsite: ${home}\nSupport: ${contact}${support ? `\nE-mail: ${support}` : ''}${b.phone ? `\nPhone: ${b.phone}` : ''}\n${m.reason}\n(c) ${year} ${b.copyright}`,
  ].filter(Boolean).join('\n\n');

  return { subject: m.subject, html, text };
}

module.exports = { renderEmail, siteUrl, esc, cleanName, brandName, emailBrand };

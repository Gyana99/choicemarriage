'use strict';

/**
 * Mail delivery (Lumen Mail::send + SendEmailJob / sentevent queue jobs).
 *
 * - Templates: src/views/mail/*.ejs (converted 1:1 from the Blade views). The member notifications
 *   (registration, reset, like, message, view) use src/templates/email and emailNotificationService.
 * - Every message leaves through sendEmail(), the only place that talks to SMTP.
 * - MAIL_DRIVER=log (default outside production) renders and logs the message but never sends.
 * - MAIL_TEST_MODE=true (default outside production) replaces EVERY recipient with
 *   MAIL_TEST_RECIPIENT, so local runs on a copy of the live data cannot e-mail real users.
 * - Lumen used QUEUE_CONNECTION=sync, so a mail failure turned the whole request into a 500.
 *   Here failures are logged and the API response is unaffected (the DB work already happened).
 */
const path = require('path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');
const config = require('../config/environment');
const logger = require('../utils/logger');
const { zonedParts, parseDateTime } = require('../utils/php');
const branding = require('./brandingService');

/** Display name on outgoing mail: Email Branding sender name, else the website name, else .env. */
function fromName() {
  const s = branding.current();
  return String(s.email.senderName || s.general.websiteName || config.mail.fromName).replace(/[\r\n"<>]+/g, ' ').trim().slice(0, 80);
}

const VIEWS_DIR = path.resolve(__dirname, '..', 'views', 'mail');

/** Every variable any template references; missing ones render as ''. */
const TEMPLATE_DEFAULTS = {
  Subject: '', subject: '', name: '', messagedata: '', imagepath: '', imageurl: '', fb: '', in: '', x: '', yt: '', ld: '',
  foter: '', baner: '', date: '', membershipimg: '', profile_id: '', feedback: '', url: '', user_email: '',
  type: '', olddata: '', newdata: '', userid: '', mailid: '', image: '', logo: '', Alluser: [],
};

let transporter = null;
const sentLog = []; // last messages in "log" mode (used by tests)

function getTransporter() {
  if (transporter) return transporter;
  if (config.mail.mailer !== 'smtp') return null;
  transporter = nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure,
    requireTLS: !config.mail.secure && config.mail.encryption === 'tls',
    auth: config.mail.username ? { user: config.mail.username, pass: config.mail.password } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  return transporter;
}

/** One plain address: no display name, list, line break or other header trick. */
function isValidEmail(address) {
  return typeof address === 'string' && address.length <= 254 && /^[^\s@<>(),;:"\\[\]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(address);
}

function mailError(code, message) {
  return Object.assign(new Error(message), { code });
}

/**
 * Hand one message to the transport. Throws when it was not accepted.
 * @param {{to:string, toName?:string, subject:string, html:string, text?:string, headers?:object, messageId?:string, view?:string}} msg
 */
async function sendEmail(msg) {
  if (!config.mail.enabled) throw mailError('EMAILOFF', 'E-mail is switched off (MAIL_ENABLED=false)');
  let to = String(msg.to ?? '').trim();
  if (!isValidEmail(to)) throw mailError('EBADADDRESS', 'Invalid recipient address');
  if (config.mail.testMode) {
    if (!isValidEmail(config.mail.testRecipient)) {
      if (config.mail.mailer === 'smtp') throw mailError('ENOTESTRCPT', 'MAIL_TEST_MODE is on but MAIL_TEST_RECIPIENT is not set');
    } else {
      to = config.mail.testRecipient;
    }
  }
  const mail = {
    from: { name: fromName(), address: config.mail.fromAddress },
    to: msg.toName ? { name: String(msg.toName).replace(/[\r\n]+/g, ' '), address: to } : to,
    subject: String(msg.subject ?? ''),
    html: msg.html,
  };
  if (msg.text) mail.text = msg.text;
  if (msg.headers) mail.headers = msg.headers;
  if (msg.messageId) mail.messageId = msg.messageId;
  const t = getTransporter();
  if (!t) {
    sentLog.push({ ...mail, view: msg.view });
    if (sentLog.length > 50) sentLog.shift();
    logger.info(`[mail:log] "${mail.subject}" (${msg.view}) not sent (MAIL_DRIVER=${config.mail.mailer})`);
    return;
  }
  await t.sendMail(mail);
}

/** Log text of a mail failure: SMTP servers like to quote the address, which does not belong in logs. */
function describeMailError(err) {
  return [err.code, err.responseCode, err.command, String(err.message || '').replace(/[^\s<>]+@[^\s<>]+/g, '[address]')].filter(Boolean).join(' ');
}

function yearDiff(dob) {
  const d = parseDateTime(dob, 'UTC');
  const year = d ? d.getUTCFullYear() : 1970; // PHP: date('Y', strtotime(invalid)) === 1970
  return zonedParts().Y - year;
}

/** Branding for the older EJS templates (src/views/mail). */
function brandLocals() {
  const s = branding.current();
  const site = branding.siteBase(s) || config.mail.publicSiteUrl.replace(/\/+$/, '');
  const storageBase = config.uploads.publicUrl.replace(/\/+$/, '');
  return {
    teamName: s.general.websiteName || config.mail.teamName,
    publicSiteUrl: `${site}/`,
    brandName: s.general.websiteName,
    brandSiteUrl: site,
    brandHost: site.replace(/^https?:\/\//, ''),
    brandSignature: s.email.signature || `${s.general.websiteName} Team`,
    brandStorageUrl: storageBase,
  };
}

async function render(view, data) {
  const file = path.join(VIEWS_DIR, `${view.replace(/^mail\./, '')}.ejs`);
  const locals = {
    ...TEMPLATE_DEFAULTS,
    ...data,
    ...brandLocals(),
    yearDiff,
  };
  return ejs.renderFile(file, locals, { async: false, rmWhitespace: false });
}

/**
 * @param {{view:string, data:object, to:string, toName?:string, subject:string}} msg
 * @returns {Promise<boolean>} true when handed to the transport (or logged in log mode)
 */
async function send(msg) {
  try {
    const html = await render(msg.view, msg.data || {});
    await sendEmail({ to: msg.to, toName: msg.toName, subject: msg.subject, html, view: msg.view });
    return true;
  } catch (err) {
    logger.error(`Mail "${msg.subject}" (${msg.view}) failed: ${describeMailError(err)}`);
    return false;
  }
}

/** Fire-and-forget like Queue::push (response does not wait for SMTP). */
function queue(msg) {
  send(msg).catch(() => {});
}

module.exports = { sendEmail, isValidEmail, describeMailError, send, queue, render, sentLog, yearDiff };

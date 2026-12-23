'use strict';

/**
 * Port of mailcontroller. All of these send e-mail; in development/test MAIL_MAILER=log means
 * nothing is delivered. sendCustmMail / expiredMail / freeMail / sendMailForChange were public
 * in Lumen (an open mail relay); they are only called by the admin app and now need an admin token.
 */
const db = require('../config/database');
const mail = require('../services/mailService');
const php = require('../utils/php');
const { HttpError } = require('../utils/httpError');
const { send, sendEmpty } = require('../utils/response');
const { rawObj } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

const s = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const emptyOr = (input, key, fallback) => (input && !php.phpEmpty(input[key]) ? input[key] : fallback);

function fatal(msg) {
  return new HttpError(500, msg, { expose: false });
}

async function socialLinks() {
  const rows = await db.query('SELECT * FROM social_media_links LIMIT 1');
  if (!rows.length) throw fatal('Attempt to read property "facebook_link" on null');
  const l = rows[0];
  return { fb: l.facebook_link, in: l.insta_id, x: l.twitter_link, yt: l.youtub_link, ld: l.linkedin_link };
}

async function activeLogo() {
  const rows = await db.query('SELECT image FROM logo_table WHERE status = 1 LIMIT 1');
  // Mails still go out, just without a logo, when none is published.
  return rows.length ? rows[0].image : '';
}

function adminOnly(req, res) {
  if (isAdmin(req)) return false;
  send(res, { error: 'Token not provided' }, 401);
  return true;
}

/** /sendEmail — developer test endpoint: rendered a non-existent view, so Lumen always answered 500. */
async function sendEmail() {
  throw fatal('View [name] not found.');
}

/** /sendData (JWT) — mail a member a list of suggested profiles. */
async function sendData(req, res) {
  const input = rawObj(req);
  if (!input || typeof input !== 'object') throw fatal('Trying to access array offset on null');
  for (const k of ['ids', 'sendid', 'filePath']) if (!(k in input)) throw fatal(`Undefined array key "${k}"`);
  const sendid = php.looseEqualsNull(input.sendid) ? '' : input.sendid;
  const filePath = php.looseEqualsNull(input.filePath) ? '' : s(input.filePath);
  if (!Array.isArray(input.ids)) throw fatal('count(): Argument #1 ($value) must be of type Countable|array');
  const ids = input.ids.length > 0 ? input.ids.map(s) : [''];
  const all = await db.query(
    `SELECT * FROM user_info AS a LEFT JOIN user_education_occupations AS b ON a.user_id = b.user_ID
      LEFT JOIN user_locations AS c ON a.user_id = c.user_ID WHERE a.Id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  const links = await socialLinks();
  const target = await db.query('SELECT * FROM user_info WHERE user_id = ?', [sendid]);
  const icon = await db.query('SELECT * FROM logo_table WHERE status = 1');
  if (!target.length) throw fatal('Undefined array key 0');
  mail.queue({
    view: 'mail.sendmatchs',
    data: {
      ...links,
      name: target[0].user_fname,
      user_email: target[0].user_email,
      Alluser: all,
      Subject: 'Find Your Matches',
      imageurl: `${filePath}storage/logo_image/${icon[0]?.image ?? ''}`,
      logo: icon[0]?.image ?? '',
      date: php.phpDate('d M Y'),
      baner: `${filePath}storage/newm.jpg`,
      foter: `${filePath}storage/bg.jpg`,
    },
    subject: 'Find Your Matches',
    to: target[0].user_email,
    toName: target[0].user_fname,
  });
  return send(res, { message: 'Email sent successfully', code: 200 });
}

/** /sendMailForChange — "your e-mail / phone / ... was updated" notification (empty response). */
async function sendMailForChange(req, res) {
  if (adminOnly(req, res)) return undefined;
  const input = rawObj(req) || {};
  const userid = emptyOr(input, 'user_id', '');
  const type = emptyOr(input, 'type', '');
  const filepath = s(emptyOr(input, 'filepath', ''));
  const user = await db.query('SELECT user_email FROM user_info WHERE user_id = ? LIMIT 1', [userid]);
  const logo = await activeLogo();
  const links = await socialLinks();
  if (!user.length) throw fatal('Attempt to read property "user_email" on null');
  const data = {
    ...links,
    image: logo,
    userid,
    type,
    olddata: emptyOr(input, 'olddata', ''),
    newdata: emptyOr(input, 'newdata', ''),
    mailid: user[0].user_email,
    date: php.phpDate('d M Y'),
    Subject: `${s(type)} Change Request`,
    imageurl: `${filepath}storage/logo_image/${logo}`,
    baner: `${filepath}storage/update.jpg`,
    foter: `${filepath}storage/bg.jpg`,
  };
  await mail.send({ view: 'mail.updaterequest', data, subject: data.Subject, to: data.mailid });
  return sendEmpty(res);
}

function mailList(input) {
  const ids = emptyOr(input, 'mailIds', []);
  if (!Array.isArray(ids)) throw fatal('count(): Argument #1 ($value) must be of type Countable|array');
  return ids;
}

/** /sendCustmMail — admin bulk mail with custom HTML message. */
async function sendCustmMail(req, res) {
  if (adminOnly(req, res)) return undefined;
  const input = rawObj(req) || {};
  const subject = emptyOr(input, 'Subject', '');
  const ids = mailList(input);
  const filepath = s(emptyOr(input, 'filepath', ''));
  const links = await socialLinks();
  for (const to of ids) {
    // eslint-disable-next-line no-await-in-loop
    const u = await db.query('SELECT user_fname FROM user_info WHERE user_email = ? LIMIT 1', [to]);
    // An unknown address must not stop the rest of the batch.
    // eslint-disable-next-line no-continue
    if (!u.length) continue;
    mail.queue({
      view: 'mail.custmail',
      data: {
        ...links,
        messagedata: emptyOr(input, 'message', ''),
        imageurl: `${filepath}storage/cimgl.png`,
        Subject: subject,
        imagepath: emptyOr(input, 'imgpath', ''),
        name: u[0].user_fname,
        foter: `${filepath}storage/bg.jpg`,
      },
      subject: s(subject),
      to,
      toName: 'USER',
    });
  }
  return sendEmpty(res);
}

function membershipMail(view, subject) {
  return async (req, res) => {
    if (adminOnly(req, res)) return undefined;
    const input = rawObj(req) || {};
    const ids = mailList(input);
    const filepath = s(emptyOr(input, 'filepath', ''));
    const logo = await activeLogo();
    const links = await socialLinks();
    for (const to of ids) {
      mail.queue({
        view,
        data: {
          ...links,
          imageurl: `${filepath}storage/logo_image/${logo}`,
          foter: `${filepath}storage/bg.jpg`,
          baner: `${filepath}storage/mimg.jpg`,
          membershipimg: `${filepath}storage/mdata.jpg`,
        },
        subject,
        to,
        toName: 'USER',
      });
    }
    return sendEmpty(res);
  };
}

module.exports = {
  sendEmail,
  sendData,
  sendMailForChange,
  sendCustmMail,
  expiredMail: membershipMail('mail.expired', 'Membership Expired'),
  freeMail: membershipMail('mail.free', 'Free Membership'),
};

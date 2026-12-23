'use strict';

/** Port of App\Http\Controllers\planCalculationController (plan counters, expiry / match e-mails). */
const db = require('../config/database');
const config = require('../config/environment');
const mail = require('../services/mailService');
const matchService = require('../services/matchService');
const php = require('../utils/php');
const logger = require('../utils/logger');
const { HttpError } = require('../utils/httpError');
const { send, sendEmpty } = require('../utils/response');
const { opt } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

async function editedPlan(userid) {
  const rows = await db.query('SELECT * FROM edited_plan_details WHERE User_id = ? LIMIT 1', [userid]);
  if (!rows.length) throw new HttpError(500, 'Attempt to read property on null', { expose: false });
  return rows[0];
}

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));

/**
 * Decrement one counter of edited_plan_details when it is > 0.
 * Returns the legacy {status, success, message}.
 */
async function decrement(userid, column, { used = 'Used', notDone = 'Not Done' } = {}) {
  const plan = await editedPlan(userid);
  const current = plan[column];
  if (!(num(current) > 0)) return { status: false, success: false, message: used };
  const r = await db.query(`UPDATE edited_plan_details SET ${db.escapeId(column)} = ? WHERE User_id = ?`, [num(current) - 1, userid]);
  if (r.changedRows > 0) return { status: true, success: true, message: 'Done' };
  return { status: false, success: false, message: notDone };
}

const userid = (req) => opt(req.input, 'userid', '');

async function callCalculation(req, res) {
  return send(res, await decrement(userid(req), 'contact_view'));
}

async function sendMessageCalculation(req, res) {
  return send(res, await decrement(userid(req), 'sendmessage'));
}

async function horscopeCalculation(req, res) {
  // A member may only use their own horoscope views (any id was accepted before).
  if (!isAdmin(req)) {
    const me = await require('./memberAccessController').callerId(req);
    if (!me || String(me).toLowerCase() !== String(userid(req)).toLowerCase()) {
      return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
    }
  }
  return send(res, await decrement(userid(req), 'horscope', { used: 'Plan End', notDone: 'Not Done database issue' }));
}

async function contactViewOtherCalculation(req, res) {
  return send(res, await decrement(userid(req), 'contact_view_other', { used: 'Used Contact Admin' }));
}

async function contactViewCalculation(req, res) {
  const id = userid(req);
  if (php.looseEquals(id, '')) return send(res, { status: false, success: false, message: 'Contact Admin' });
  return send(res, await decrement(id, 'contact_view', { used: 'Used Contact Admin' }));
}

async function profileView(req, res) {
  const login = opt(req.input, 'loginuserid', '');
  const viewed = opt(req.input, 'viewuserid', '');
  const seen = await db.query(
    'SELECT 1 FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? LIMIT 1',
    [login, viewed]
  );
  if (seen.length) return send(res, { status: false, success: false, message: 'Used' });
  return send(res, await decrement(login, 'profile_viwe'));
}

/** /contactViewOveralCalculation — the PHP never set a result when both ids were given (HTTP 500). */
async function contactViewOveralCalculation(req, res) {
  const loginid = opt(req.input, 'loginid', null);
  const viewid = opt(req.input, 'viewid', null);
  if (php.looseEquals(loginid, '') || php.looseEquals(viewid, '')) {
    return send(res, { status: 300, success: false, message: 'Contact Admin' });
  }
  await db.query(
    'SELECT 1 FROM user_activities_for_contact_details WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? LIMIT 1',
    [loginid, viewid]
  );
  throw new HttpError(500, 'Undefined variable $user_arr', { expose: false });
}

// ------------------------------------------------------------------ e-mail jobs (also run by cron)

function jobKeyOk(req) {
  const key = process.env.JOB_TRIGGER_KEY;
  if (!key) return true;
  return opt(req.input, 'key', '') === key || req.headers['x-job-key'] === key;
}

async function socialLinks() {
  const rows = await db.query('SELECT * FROM social_media_links LIMIT 1');
  if (!rows.length) throw new Error('Attempt to read property "facebook_link" on null');
  return rows[0];
}

async function activeLogo() {
  const rows = await db.query('SELECT image FROM logo_table WHERE status = 1 LIMIT 1');
  return rows.length ? rows[0].image : '';
}

/** Send "Membership Expired" to every user whose active plan has ended. Returns the number queued. */
async function runExpiryMails() {
  const site = config.mail.publicSiteUrl;
  const plans = await db.query('SELECT * FROM user_plan_deatils WHERE active_status = 1');
  const now = Math.floor(Date.now() / 1000);
  let queued = 0;
  for (const plan of plans) {
    const end = php.parseDateTime(plan.plan_ending_date);
    const expiry = end ? Math.floor(end.getTime() / 1000) : 0; // strtotime(false-ish) -> 0
    if (now > expiry) {
      /* eslint-disable no-await-in-loop */
      const logo = await activeLogo();
      const links = await socialLinks();
      /* eslint-enable no-await-in-loop */
      mail.queue({
        view: 'mail.expired',
        data: {
          imageurl: `${site}storage/logo_image/${logo}`,
          fb: links.facebook_link,
          in: links.insta_id,
          x: links.twitter_link,
          yt: links.youtub_link,
          ld: links.linkedin_link,
          foter: `${site}storage/bg.jpg`,
          baner: `${site}storage/mimg.jpg`,
          membershipimg: `${site}storage/mdata.jpg`,
        },
        subject: 'Membership Expired',
        to: plan.user_email,
        toName: 'USER',
      });
      queued += 1;
    }
  }
  return queued;
}

/** E-mail 4 random users a selection of their matches. Returns the number of mails queued. */
async function runSendMatches() {
  const site = config.mail.publicSiteUrl;
  const users = await db.query(
    `SELECT user_info.user_id, user_info.user_email, user_info.user_fname FROM user_info
      INNER JOIN user_partnerpreference ON user_info.user_id = user_partnerpreference.user_ID ORDER BY RAND() LIMIT 4`
  );
  let queued = 0;
  for (const user of users) {
    // eslint-disable-next-line no-await-in-loop
    const result = await matchService.byCastMatchesForJob(user.user_id);
    const ids = result.status ? result.data.map((r) => r.usedid) : [];
    if (ids.length > 0) {
      /* eslint-disable no-await-in-loop */
      const all = await db.query(
        `SELECT * FROM user_info AS a LEFT JOIN user_education_occupations AS b ON a.user_id = b.user_ID
          LEFT JOIN user_locations AS c ON a.user_id = c.user_ID WHERE a.Id IN (${ids.map(() => '?').join(',')})`,
        ids.map((v) => String(v))
      );
      const links = await socialLinks();
      const icon = await db.query('SELECT * FROM logo_table WHERE status = 1');
      /* eslint-enable no-await-in-loop */
      mail.queue({
        view: 'mail.sendmatchs',
        data: {
          fb: links.facebook_link,
          in: links.insta_id,
          x: links.twitter_link,
          yt: links.youtub_link,
          ld: links.linkedin_link,
          name: user.user_fname,
          user_email: user.user_email,
          Alluser: all,
          Subject: 'Find Your Matches',
          imageurl: `${site}storage/logo_image/${icon[0]?.image ?? ''}`,
          logo: icon[0]?.image ?? '',
          date: php.phpDate('d M Y'),
          baner: `${site}storage/newm.jpg`,
          foter: `${site}storage/bg.jpg`,
        },
        subject: 'Find Your Matches',
        to: user.user_email,
        toName: user.user_fname,
      });
      queued += 1;
    }
  }
  return queued;
}

/** GET /sendExpireMesagewhenpakageexpire?match=cm  (empty 200 response, as before) */
async function sendExpireMesagewhenpakageexpire(req, res) {
  if (!jobKeyOk(req)) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
  if (!Object.prototype.hasOwnProperty.call(req.input, 'match')) throw new HttpError(500, 'Undefined array key "match"', { expose: false });
  if (php.looseEquals(req.input.match, 'cm')) {
    const n = await runExpiryMails();
    logger.info(`Expiry mail job queued ${n} message(s)`);
  }
  return sendEmpty(res);
}

/** GET /SendMatchaes?match=mc  (empty 200 response, as before) */
async function SendMatchaes(req, res) {
  if (!jobKeyOk(req)) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
  if (!Object.prototype.hasOwnProperty.call(req.input, 'match')) throw new HttpError(500, 'Undefined array key "match"', { expose: false });
  if (php.looseEquals(req.input.match, 'mc')) {
    const n = await runSendMatches();
    logger.info(`Send-matches job queued ${n} message(s)`);
  }
  return sendEmpty(res);
}

module.exports = {
  callCalculation,
  sendMessageCalculation,
  horscopeCalculation,
  contactViewOtherCalculation,
  contactViewCalculation,
  profileView,
  contactViewOveralCalculation,
  sendExpireMesagewhenpakageexpire,
  SendMatchaes,
  runExpiryMails,
  runSendMatches,
};

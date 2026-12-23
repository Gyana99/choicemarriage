'use strict';

/** Port of AppController and activityController. */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const db = require('../config/database');
const branding = require('../services/brandingService');
const config = require('../config/environment');
const mail = require('../services/mailService');
const php = require('../utils/php');
const logger = require('../utils/logger');
const { HttpError } = require('../utils/httpError');
const { send } = require('../utils/response');
const { need } = require('../helpers/input');
const { isAdmin } = require('../middleware/jwtAuth');

// ------------------------------------------------------------------ GET /setting

async function settings(req, res) {
  const queries = {
    logoList: 'SELECT * FROM logo_table WHERE status=1 ORDER BY id DESC',
    socialMediaList: 'SELECT * FROM social_media_links',
    bannerImageList: 'SELECT * FROM banner_image WHERE status=1',
    homePageContent: 'SELECT * FROM homepage_content',
    homePageMainImage: 'SELECT * FROM homepage_icon',
  };
  try {
    const out = {};
    for (const [key, sql] of Object.entries(queries)) {
      // eslint-disable-next-line no-await-in-loop
      const rows = await db.query(sql);
      if (rows.length > 0) out[key] = key === 'bannerImageList' ? rows : rows[0];
      else out[key] = '[]';
    }
    // Website branding travels with the settings the website already loads at start-up, so the
    // site needs no extra request (GET /api/public/branding serves the same block).
    out.branding = branding.publicView(await branding.load());
    return send(res, out);
  } catch (e) {
    return send(res, { error: {} }, 401);
  }
}

// ------------------------------------------------------------------ /getAllCount

const pad2 = (n) => (n < 10 ? `0${n}` : n);

async function getAllCount(req, res) {
  const userid = req.input.user_id === undefined ? null : req.input.user_id;
  if (php.looseEqualsNull(userid)) return send(res, { status: false, success: false, msg: 'id Not Given' });
  try {
    const count = async (sql, params) => Number((await db.query(sql, params))[0].c);
    const iviewedcontact = await count(
      'SELECT COUNT(*) AS c FROM user_activities_for_contact_details WHERE profile_view_by_profile_id = ? AND viewed_contact = 1', [userid]
    );
    const viewedMyContact = await count(
      'SELECT COUNT(*) AS c FROM user_activities_for_contact_details WHERE viewed_profile_id = ? AND viewed_contact = 1', [userid]
    );
    const iviewedprofile = await count('SELECT COUNT(*) AS c FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ?', [userid]);
    const viewedmyprofile = await count('SELECT COUNT(*) AS c FROM user_activities_for_view_profile WHERE viewed_profile_id = ?', [userid]);
    const shortlisted = await count('SELECT COUNT(*) AS c FROM user_activities_for_shortlisted_profile WHERE shortlist_user_id = ?', [userid]);
    const blocked = await db.query('SELECT user_block_list FROM user_activities WHERE user_id = ? LIMIT 1', [userid]);
    if (!blocked.length) throw new Error('Attempt to read property "user_block_list" on null');
    const blcount = php.explode(',', blocked[0].user_block_list).length;
    const likes = await count('SELECT COUNT(*) AS c FROM user_like WHERE liked_by_profile_id = ?', [userid]);
    return send(res, {
      status: true,
      success: true,
      iviewedcontact: pad2(iviewedcontact),
      ViewedMyContact: pad2(viewedMyContact),
      iviewedprofile: pad2(iviewedprofile),
      viewedmyprofile: pad2(viewedmyprofile),
      Shortlistedprofile: pad2(shortlisted),
      BlockedProfile: pad2(blcount),
      LikeProfile: pad2(likes),
    });
  } catch (e) {
    return send(res, { status: false, success: false, msg: {} });
  }
}

// ------------------------------------------------------------------ feedback

/** array_map('htmlspecialchars', $request->all()) — a nested array was a TypeError (HTTP 500). */
function sanitizeAll(input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (v !== null && typeof v === 'object') throw new HttpError(500, 'htmlspecialchars(): Argument #1 ($string) must be of type string, array given', { expose: false });
    out[k] = typeof v === 'boolean' ? (v ? '1' : '') : php.htmlspecialchars(v);
  }
  return out;
}

async function mailChrome() {
  const site = config.mail.publicSiteUrl;
  const logo = await db.query('SELECT image FROM logo_table WHERE status = 1 LIMIT 1');
  const links = await db.query('SELECT * FROM social_media_links LIMIT 1');
  if (!links.length) throw new HttpError(500, 'Attempt to read property on null', { expose: false });
  const l = links[0];
  return {
    imageurl: `${site}storage/logo_image/${logo.length ? logo[0].image : ''}`,
    fb: l.facebook_link,
    in: l.insta_id,
    x: l.twitter_link,
    yt: l.youtub_link,
    ld: l.linkedin_link,
    foter: `${site}storage/bg.jpg`,
    baner: `${site}storage/cimg.jpg`,
    date: php.phpDate('d M Y'),
  };
}

async function feedback(req, res) {
  const s = sanitizeAll(req.input);
  const cols = ['Name', 'Email', 'Contac_No', 'Subject', 'Feedback', 'ticket_no', 'created_At'];
  const values = cols.map((c) => need(s, c));
  const r = await db.query(`INSERT INTO enquir_feedback (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, values);
  const chrome = await mailChrome();
  mail.queue({
    view: 'mail.feedback',
    data: { ...chrome, user_email: s.Email, name: s.Name, profile_id: s.ticket_no, subject: 'Feedback' },
    subject: 'Feedback',
    to: s.Email,
    toName: s.Name,
  });
  if (r.affectedRows) return send(res, { status: true, success: true, msg: 'data inseted' });
  return send(res, { status: false, success: false, msg: 'error' });
}

async function feedbackAdminEntry(req, res) {
  if (!isAdmin(req)) return send(res, { error: 'Token not provided' }, 401);
  const s = sanitizeAll(req.input);
  const id = need(s, 'id');
  const r = await db.query('UPDATE enquir_feedback SET admin_message = ?, status = 1 WHERE id = ?', [need(s, 'admin_message'), id]);
  const rows = await db.query('SELECT * FROM enquir_feedback WHERE id = ? LIMIT 1', [id]);
  const chrome = await mailChrome();
  if (!rows.length) throw new HttpError(500, 'Attempt to read property "Email" on null', { expose: false });
  const rec = rows[0];
  mail.queue({
    view: 'mail.feedbackfromadmin',
    data: { ...chrome, user_email: rec.Email, name: rec.Name, feedback: rec.admin_message, profile_id: rec.ticket_no, subject: 'Feedback' },
    subject: 'Feedback',
    to: rec.Email,
    toName: rec.Name,
  });
  if (r.changedRows) return send(res, { status: true, success: true, msg: 'data inseted' });
  return send(res, { status: false, success: false, msg: 'error' });
}

// ------------------------------------------------------------------ /dataBaseBackup (disabled by default, admin only)

function timestamp() {
  return php.phpDate('YmdHis').replace(/(\d{8})(\d{6})/, '$1_$2');
}

function runMysqldump(target) {
  return new Promise((resolve) => {
    const args = [`--host=${config.db.host}`, `--port=${config.db.port}`, `--user=${config.db.user}`, '--single-transaction', '--routines',
      `--result-file=${target}`, config.db.database];
    const child = spawn(config.backup.mysqldumpPath, args, {
      env: { ...process.env, MYSQL_PWD: config.db.password },
      windowsHide: true,
    });
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code));
  });
}

async function dataBaseBackup(req, res) {
  if (!config.backup.enabled) return send(res, { success: false, message: 'Backup failed.' }, 403);
  if (!isAdmin(req)) return send(res, { error: 'Token not provided' }, 401);
  fs.mkdirSync(config.backup.dir, { recursive: true });
  const file = path.join(config.backup.dir, `${config.db.database}_${timestamp()}.sql`);
  if (fs.existsSync(file)) return send(res, { success: false, message: 'Backup failed.' });
  const code = await runMysqldump(file);
  if (code === 0) {
    logger.info(`Database backup written to ${file}`);
    return send(res, { success: true, message: 'Backup successful.', file_path: path.basename(file) });
  }
  return send(res, { success: false, message: 'Backup failed.' });
}

// ------------------------------------------------------------------ /countryState

async function countryState(req, res) {
  try {
    const state = await db.query('SELECT * FROM state');
    const city = await db.query('SELECT * FROM city');
    return send(res, { state, city });
  } catch (e) {
    return send(res, {});
  }
}

// ------------------------------------------------------------------ activityController

async function getLoginCount(req, res) {
  const rows = await db.query('SELECT user_id, count(*) as count FROM login_activity GROUP BY user_id');
  if (rows.length) return send(res, { status: true, success: true, data: rows, message: `${rows.length} records Match` });
  return send(res, { status: false, success: false, data: [], message: '0 records Match' });
}

async function getLikeCount(req, res) {
  const rows = await db.query('SELECT liked_by_profile_id, count(*) as count FROM user_like WHERE isLiked = 1 GROUP BY liked_by_profile_id');
  if (rows.length) return send(res, { status: true, success: true, data: rows, message: `${rows.length} records Match` });
  return send(res, { status: false, success: false, data: [], message: '0 records Match' });
}

/** The PHP called dd() (debug dump, HTTP 500). The dump is returned as JSON to admins only. */
async function getUserBlockList(req, res) {
  if (!isAdmin(req)) return send(res, { message: 'Server Error' }, 500);
  const rows = await db.query('SELECT * FROM user_activities');
  return send(res, rows, 500);
}

module.exports = {
  settings,
  getAllCount,
  feedback,
  feedbackAdminEntry,
  dataBaseBackup,
  countryState,
  getLoginCount,
  getLikeCount,
  getUserBlockList,
  sanitizeAll,
  mailChrome,
};

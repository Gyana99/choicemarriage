'use strict';

/** Port of App\Http\Controllers\AuthController. */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const config = require('../config/environment');
const db = require('../config/database');
const passwordReset = require('../services/passwordResetService');
const notifications = require('../services/emailNotificationService');
const cryptoJsAes = require('../utils/cryptoJsAes');
const logger = require('../utils/logger');
const php = require('../utils/php');
const { send } = require('../utils/response');
const { need, opt, rawObj } = require('../helpers/input');
const { bearerToken } = require('../middleware/jwtAuth');

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function sign(payload) {
  return jwt.sign(payload, config.jwt.secret, { algorithm: 'HS256', noTimestamp: true });
}

function setAuthCookie(res, token, exp) {
  res.cookie('authToken', token, {
    expires: new Date(exp * 1000),
    path: '/',
    secure: config.jwt.cookieSecure,
    httpOnly: true,
    sameSite: config.jwt.cookieSecure ? 'none' : 'lax',
  });
}

function loginPayload(userId, password, role, exp, loginFrom) {
  const payload = { user_id: userId };
  if (config.jwt.includePasswordClaim) payload.password = password;
  return { ...payload, role, exp, loginFrom };
}

/** Passwords are MD5 in the legacy DB; bcrypt hashes are accepted too (future migration path). */
async function passwordMatches(plain, stored) {
  if (typeof stored !== 'string' || stored === '') return false;
  if (/^\$2[aby]\$/.test(stored)) return bcrypt.compare(String(plain), stored);
  const a = Buffer.from(php.md5(plain));
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Admin passwords are stored as typed in the legacy table; bcrypt hashes are accepted too.
 * The PHP code used `==`, where `true == "any text"` holds, so {"password": true} logged in as anyone.
 */
async function adminPasswordMatches(plain, stored) {
  if (typeof plain !== 'string' || plain === '' || typeof stored !== 'string' || stored === '') return false;
  if (/^\$2[aby]\$/.test(stored)) return bcrypt.compare(plain, stored);
  const digest = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(digest(plain), digest(stored));
}

async function adminLogin(req, res) {
  let userArr;
  try {
    const data = rawObj(req);
    const user = need(data, 'userId');
    const password = need(data, 'password');
    // a numeric 0 would match every non-numeric UserId in MySQL
    if (typeof user !== 'string' || typeof password !== 'string') throw new Error('Credentials must be text');
    const rows = await db.query('SELECT * FROM admin WHERE UserId = ?', [user]);
    if (!rows.length) throw new Error('Undefined array key 0');
    const admin = rows[0];
    if (php.looseEquals(admin.published, 1)) {
      if (await adminPasswordMatches(password, admin.Password)) {
        const exp = nowSeconds() + config.jwt.expiresInHours * 3600;
        const token = sign(loginPayload(user, password, admin.role, exp, 'ADMIN'));
        userArr = {
          status: true, success: true, role: admin.role, id: admin.UserId, name: admin.name, exp, token, message: 'Login Successfully !',
        };
        setAuthCookie(res, token, exp);
      } else {
        userArr = { status: false, success: false, id: '', name: '', message: 'Password not match !' };
      }
    } else {
      userArr = { status: false, success: false, id: '', name: '', message: 'Contact to Super Admin' };
    }
  } catch (e) {
    // Driver errors carry a code (ECONNREFUSED, ER_...): the database failed, not the credentials.
    if (e.code) {
      logger.error(`Admin login failed, database error: ${e.code} ${e.message}`);
      return send(res, { status: false, success: false, message: 'Login is unavailable: the database cannot be reached.' }, 503);
    }
    return send(res, { error: 'Token not provided', error1: {} }, 401);
  }
  return send(res, userArr);
}

async function userLogin(req, res) {
  const input = req.input;
  const user = need(input, 'userID');
  const password = need(input, 'password');
  need(input, 'login_date_time');
  if (php.looseEquals(user, '') || php.looseEquals(user, null) || php.looseEquals(password, '') || php.looseEquals(password, null)) {
    return send(res, { status: false, success: false, id: '', name: '', message: 'Please Enter Your Credentials' }, 401);
  }
  const rows = await db.query('SELECT * FROM auth_user WHERE auth_ID = ? OR auth_email = ? OR auth_phone_no = ?', [user, user, user]);
  if (!rows.length) {
    return send(res, { status: false, success: false, id: '', name: '', message: 'User Id not match !' });
  }
  const login = rows[0];
  if (!(await passwordMatches(password, login.auth_password))) {
    return send(res, { status: false, success: false, message: 'Password not match !' });
  }
  const publish = await db.query('SELECT status, user_status FROM user_info WHERE user_id = ?', [login.auth_ID]);
  if (!publish.length) throw new Error('Undefined array key 0');
  if (!php.looseEquals(publish[0].status, 1)) {
    return send(res, {
      status: false,
      success: false,
      message: 'For some unavoidable circumstances your account is not accessible. On clicking WhatUp Icon you can contact Admin',
    });
  }
  // set only by the integration API, when the website the member registered on rejected the profile
  if (publish[0].user_status === 'Rejected') {
    return send(res, { status: false, success: false, message: 'Your profile was not approved. Please contact the Admin.' });
  }
  await db.query('UPDATE user_info SET online_status = 1 WHERE user_id = ? AND user_email = ?', [login.auth_ID, user]);
  const exp = nowSeconds() + config.jwt.expiresInHours * 3600;
  const token = sign(loginPayload(user, password, 'user', exp, 'FontendApplication'));
  setAuthCookie(res, token, exp);
  return send(res, {
    profile_id: login.auth_ID,
    profile_name: login.auth_name,
    profile_email: login.auth_email,
    profile_phone: login.auth_phone_no,
    status: true,
    success: true,
    id: login.auth_ID,
    name: login.auth_name,
    exp,
    token,
    message: 'Login Successfully !',
  });
}

/** The same answer whether or not the account exists, so the form cannot be used to look up members. */
const RESET_REQUESTED = {
  status: true,
  success: true,
  message: 'If an account matches these details, a password reset link has been sent to its registered email address.',
};
const RESET_LINK_INVALID = { status: false, success: false, message: 'This password reset link is invalid or has expired. Please request a new one.' };
/** Same minimum as the registration form. */
const MIN_PASSWORD_LENGTH = 4;

/**
 * `application_url` is still accepted but not used: the link is built from FRONTEND_URL, because an
 * address taken from the request would let anyone mail members a link to their own site.
 */
async function generateResetLink(req, res) {
  const userID = need(req.input, 'userID');
  if (!['string', 'number'].includes(typeof userID) || String(userID).trim() === '') {
    return send(res, { status: false, success: false, message: 'Please Enter Your Credentials' }, 401);
  }
  let profileId;
  try {
    profileId = await passwordReset.findAccount(userID);
    
  } catch (e) {
    logger.error(`Password reset request failed: ${e.code || e.message}`);
    return send(res, { status: false, success: false, message: 'Password reset is unavailable right now. Please try again later.' }, 503);
  }
  send(res, RESET_REQUESTED);
  // After the answer, so its timing does not tell either.
  if (profileId) notifications.sendForgotPasswordEmail(profileId);
  return undefined;
}

async function validateToken(req, res) {
  const token = bearerToken(req);
  if (!token) return send(res, { error: 'Token not provided' }, 401);
  const reset = await passwordReset.verify(token);
  if (!reset) return send(res, { error: 'Unauthorized access' }, 401);
  // cryptoJsAesEncrypt() returned a JSON *string*; Angular parses it.
  return send(res, {
    success: true, message: 'Token Validated Successfully!', encryptedAccessData: JSON.stringify(cryptoJsAes.encrypt({ profile_id: reset.profile_id })),
  });
}

async function resetPassword(req, res) {
  const token = bearerToken(req);
  const password = opt(req.input, 'password');
  const problem = (message) => send(res, { success: false, message }, 404);
  if (!(await passwordReset.verify(token))) return send(res, RESET_LINK_INVALID, 404);
  if (password !== opt(req.input, 'confrim_password')) return problem('Enter Password Mismatch');
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return problem(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (!(await passwordReset.consume(token, password))) return send(res, RESET_LINK_INVALID, 404);
  return send(res, { success: true, message: 'Password updated successfully' });
}

async function suspended(req, res) {
  const id = opt(req.input, 'id', '');
  const missing = { status: false, success: false, data: [], message: 'Please enter required parametes' };
  if (php.looseEquals(id, '')) return send(res, missing);
  const rows = await db.query(
    'SELECT deleted, status, user_id FROM user_info WHERE user_id = ? OR user_email = ? OR user_phone_no = ? LIMIT 1',
    [id, id, id]
  );
  if (!rows.length) return send(res, missing);
  return send(res, { status: true, success: true, data: rows[0], message: 'Please enter required parametes' });
}

module.exports = { adminPasswordMatches, adminLogin, userLogin, generateResetLink, validateToken, resetPassword, suspended, passwordMatches };

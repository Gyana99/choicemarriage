'use strict';

/**
 * Password reset tokens, stored in the existing `password_resets` table.
 *
 * The token is 256 random bits and exists only in the e-mail; the table gets its SHA-256. A token is
 * valid for MAIL_RESET_TOKEN_EXPIRY_MINUTES, once, and issuing a new one ends the previous one.
 * created_at is a wall-clock string in APP_TIMEZONE, the format the table has always used.
 */
const crypto = require('crypto');
const config = require('../config/environment');
const db = require('../config/database');
const php = require('../utils/php');

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const stamp = (ms = Date.now()) => php.phpDate('Y-m-d H:i:s', new Date(ms));
const oldestValid = () => stamp(Date.now() - config.mail.resetTokenExpiryMinutes * 60000);
const wellFormed = (token) => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

/** Member by profile id, e-mail or mobile number (the login page accepts the same three). */
async function findAccount(login) {
  const id = String(login ?? '').trim();
  if (id === '') return null;
  const rows = await db.query('SELECT auth_ID FROM auth_user WHERE auth_ID = ? OR auth_email = ? OR auth_phone_no = ? LIMIT 1', [id, id, id]);
  return rows.length ? rows[0].auth_ID : null;
}

/** Create a token for the account and end all earlier ones. Returns the raw token. */
async function issue(profileId, email) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.transaction(async (tx) => {
    await tx.query('UPDATE password_resets SET isTokenActive = 0 WHERE profile_id = ? AND isTokenActive = 1', [profileId]);
    await tx.query('INSERT INTO password_resets (email, profile_id, token, created_at, isTokenActive) VALUES (?, ?, ?, ?, 1)', [
      email, profileId, hash(token), stamp(),
    ]);
  });
  return token;
}

/** @returns {Promise<{profile_id:string}|null>} null when unknown, used or expired */
async function verify(token) {
  if (!wellFormed(token)) return null;
  const rows = await db.query(
    'SELECT profile_id FROM password_resets WHERE token = ? AND isTokenActive = 1 AND created_at >= ? LIMIT 1',
    [hash(token), oldestValid()]
  );
  return rows.length ? rows[0] : null;
}

/** Spend the token and store the password. False when the token is not valid (any more). */
async function consume(token, password) {
  if (!wellFormed(token)) return false;
  return db.transaction(async (tx) => {
    // The conditional update lets only one of several simultaneous requests through.
    const used = await tx.query('UPDATE password_resets SET isTokenActive = 0 WHERE token = ? AND isTokenActive = 1 AND created_at >= ?', [
      hash(token), oldestValid(),
    ]);
    if (used.affectedRows !== 1) return false;
    const [reset] = await tx.query('SELECT profile_id FROM password_resets WHERE token = ? LIMIT 1', [hash(token)]);
    const users = await tx.query('SELECT 1 FROM auth_user WHERE auth_ID = ? LIMIT 1', [reset.profile_id]);
    if (!users.length) return false;
    await tx.query('UPDATE auth_user SET auth_password = ? WHERE auth_ID = ?', [php.md5(password), reset.profile_id]);
    await tx.query('UPDATE password_resets SET isTokenActive = 0 WHERE profile_id = ? AND isTokenActive = 1', [reset.profile_id]);
    return true;
  });
}

module.exports = { findAccount, issue, verify, consume };

'use strict';

/**
 * The profile id (auth_user.auth_ID = user_info.user_id) of the member who sent a request.
 * Member tokens carry the login the member typed (profile id, e-mail or phone) in `user_id`,
 * so it is looked up once per request. Admin tokens have no member profile (null).
 */
const db = require('../config/database');
const { isAdmin } = require('../middleware/jwtAuth');

async function profileIdOf(req) {
  if (!req || !req.auth || isAdmin(req)) return null;
  if (req._profileId !== undefined) return req._profileId;
  const login = req.auth.user_id;
  let id = null;
  if (login !== undefined && login !== null && String(login) !== '') {
    const rows = await db.query(
      `SELECT auth_ID, CASE WHEN auth_ID = ? THEN 0 WHEN auth_email = ? THEN 1 ELSE 2 END AS rank_
         FROM auth_user WHERE auth_ID = ? OR auth_email = ? OR auth_phone_no = ? ORDER BY rank_ LIMIT 1`,
      [login, login, login, login, login]
    );
    id = rows.length ? String(rows[0].auth_ID) : null;
  }
  req._profileId = id;
  return id;
}

/** Admin, or the member whose profile this is. */
async function ownsProfile(req, profileId) {
  if (isAdmin(req)) return true;
  if (profileId === undefined || profileId === null || String(profileId) === '') return false;
  const own = await profileIdOf(req);
  return own !== null && own === String(profileId);
}

module.exports = { profileIdOf, ownsProfile };

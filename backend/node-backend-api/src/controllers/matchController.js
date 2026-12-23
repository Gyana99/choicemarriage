'use strict';

/**
 * Port of filterController endpoints. The query logic lives in services/matchService.js.
 * Every match result joins auth_user; password / OTP columns are removed for non-admin callers
 * (the Lumen API returned other members' MD5 and *plain-text* passwords to any caller).
 */
const db = require('../config/database');
const match = require('../services/matchService');
const policy = require('../services/accessPolicy');
const php = require('../utils/php');
const { send, sendEmpty } = require('../utils/response');
const { rawObj } = require('../helpers/input');

function userIdFrom(req) {
  const data = rawObj(req);
  return data && typeof data === 'object' && data.user_id !== undefined && data.user_id !== null ? data.user_id : '';
}

function strip(req, body) {
  if (!body || typeof body !== 'object' || !body.data || typeof body.data !== 'object') return body;
  if (Array.isArray(body.data)) return { ...body, data: policy.stripSensitive(req, body.data) };
  const keys = Object.keys(body.data);
  const stripped = policy.stripSensitive(req, keys.map((k) => body.data[k]));
  return { ...body, data: Object.fromEntries(keys.map((k, i) => [k, stripped[i]])) };
}

function respond(req, res, body) {
  if (body === undefined) return sendEmpty(res);
  return send(res, strip(req, body));
}

const handler = (fn) => async (req, res) => respond(req, res, await fn(userIdFrom(req), req));

const builder = (name) => handler((userId) => match.runBuilderVariant(name, userId));

async function matchPersent(req, res) {
  const data = rawObj(req) || {};
  const login = data.loginuserid !== undefined && data.loginuserid !== null ? data.loginuserid : '';
  const other = data.preferenceuserid !== undefined && data.preferenceuserid !== null ? data.preferenceuserid : '';
  return send(res, await match.matchPercent(login, other));
}

async function getplandata(req, res) {
  const data = rawObj(req);
  const fail = (message) => ({ status: false, success: false, message, data: [] });
  if (data === null || (Array.isArray(data) && data.length === 0)) return send(res, fail('Come with verifyde sorse'));
  if (typeof data !== 'object' || !('loginuserid' in data)) {
    const e = new Error('Undefined property: stdClass::$loginuserid');
    e.status = 500;
    throw e;
  }
  const id = data.loginuserid;
  if (php.looseEquals(id, '') || php.looseEquals(id, null)) return send(res, fail('Come with verifyde sorse'));
  const active = await db.query(
    'SELECT 1 FROM user_info WHERE user_id = ? AND user_membership_plan_active = 1 AND deleted = 1 AND status = 1 LIMIT 1',
    [id]
  );
  if (!active.length) return send(res, fail('Contact to admin'));
  const plans = await db.query('SELECT user_plan_id FROM user_plan_deatils WHERE user_id = ?', [id]);
  if (!plans.length) {
    const e = new Error('Undefined array key 0');
    e.status = 500;
    throw e;
  }
  const details = await db.query('SELECT * FROM membership_plan WHERE membership_plan_id = ?', [plans[0].user_plan_id]);
  return send(res, { status: true, success: true, message: 'Done', data: details });
}

module.exports = {
  matches: handler((id) => match.matches(id)),
  matchesforindivisual: builder('matchesforindivisual'),
  premimusMatches: builder('premimusMatches'),
  matchByCast: handler((id) => match.matchByCast(id)),
  filterData: handler((id) => match.filterData(id)),
  perfactMatch: handler((id) => match.perfactMatch(id)),
  getSpotlightdata: handler((id) => match.getSpotlightdata(id)),
  getOnlinedata: handler((id) => match.getOnlinedata(id)),
  RecentlyJoinedMatches: handler((id) => match.recentlyJoinedMatches(id)),
  byCastmatchesforindivisual: builder('byCastmatchesforindivisual'),
  byCastRecentlyJoinedMatches: builder('byCastRecentlyJoinedMatches'),
  byCastgetSpotlightdata: builder('byCastgetSpotlightdata'),
  byCastpremimusMatches: builder('byCastpremimusMatches'),
  byCastFreeMatches: builder('byCastFreeMatches'),
  byCastgetOnlinedata: builder('byCastgetOnlinedata'),
  byOtherCastmatchesforindivisual: builder('byOtherCastmatchesforindivisual'),
  byOtherCastRecentlyJoinedMatches: builder('byOtherCastRecentlyJoinedMatches'),
  byOtherCastgetSpotlightdata: builder('byOtherCastgetSpotlightdata'),
  byOtherCastpremimusMatches: builder('byOtherCastpremimusMatches'),
  byOtherCastFreeMatches: builder('byOtherCastFreeMatches'),
  byOtherCastgetOnlinedata: builder('byOtherCastgetOnlinedata'),
  matchPersent,
  getplandata,
};

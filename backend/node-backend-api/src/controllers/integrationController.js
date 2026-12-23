'use strict';

/**
 * HTTP side of the integration API for child websites (routes/integration.js). Server to server only:
 * site id + API key in the headers, HTTPS, no browser. Answers carry the acknowledgement of the
 * request and nothing else.
 */
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const config = require('../config/environment');
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const receiver = require('../services/centralSync/receiver');
const service = require('../services/integration/service');
const queries = require('../services/integration/queries');

/** Activities a batch may contain: everything that needs no file. */
const BATCH = new Set(['USER_REGISTER', 'PROFILE_UPDATE', 'INITIAL_APPROVAL', 'PHOTO_APPROVAL', 'PHOTO_DELETE', 'ID_PROOF_APPROVAL', 'SALARY_SLIP_APPROVAL', 'HOROSCOPE_APPROVAL',
  'VERIFICATION_UPDATE', 'ACCOUNT_UPDATE', 'CREDENTIAL_UPDATE', 'ACCOUNT_STATUS', 'USER_DELETE', 'DELETE_REQUEST', 'CHANGE_REQUEST', 'SUCCESS_STORY_DELETE']);

const problem = (res, http, code, message, extra = {}) => send(res, { success: false, result: 'refused', error: { code, message }, ...extra }, http);
const skip = () => config.isTest && process.env.RATE_LIMIT_IN_TESTS !== 'true';
const tooMany = (req, res) => problem(res, 429, 'RATE_LIMITED', 'Too many requests. Wait for the time in the Retry-After header.');

/** Off unless this is ChoiceMarriage; HTTPS; no browsers (an API key must never be in a web page). */
function gate(req, res, next) {
  if (!config.integration.enabled) return send(res, { message: 'Not Found' }, 404);
  res.set('Cache-Control', 'no-store');
  // Passenger and proxies on the same host announce the original protocol in X-Forwarded-Proto
  const forwarded = String(req.get('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase();
  if (config.integration.requireHttps && !req.secure && forwarded !== 'https') return problem(res, 403, 'HTTPS_REQUIRED', 'Use https://.');
  if (req.get('Origin')) return problem(res, 403, 'BROWSER_NOT_ALLOWED', 'This API is for servers only. Never put the API key into a web page.');
  return next();
}

/** Counts only the refused credentials of an address, so guessing is slow and normal use is not counted. */
const failedAuthLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.integration.failedAuthPerMinute,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  handler: tooMany,
});

const siteLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.integration.ratePerMinute,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip,
  keyGenerator: (req) => req.childSite.site_id,
  handler: tooMany,
});

async function authenticate(req, res, next) {
  const site = await receiver.authenticate(db, req.get('X-Sync-Site'), req.get('Authorization'));
  if (site instanceof receiver.Answer) {
    logger.warn(`[integration] refused credentials for site "${String(req.get('X-Sync-Site') || '').replace(/[^\w.-]/g, '?').slice(0, 64)}" from ${req.ip}`);
    if (site.http === 403) return problem(res, 403, 'SITE_DISABLED', 'This website is disabled on ChoiceMarriage.');
    return problem(res, 401, 'INVALID_CREDENTIALS', 'Missing or wrong X-Sync-Site or API key.');
  }
  req.childSite = site;
  db.query('UPDATE sync_site SET last_used_at = UTC_TIMESTAMP(), updated_at = updated_at WHERE site_id = ? AND (last_used_at IS NULL OR last_used_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE)', [site.site_id])
    .catch((e) => logger.warn(`[integration] last use not written: ${e.code || e.message}`));
  return next();
}

const isMultipart = (req) => /^multipart\/form-data/i.test(String(req.get('Content-Type') || ''));

/** Multipart parsing, only after the credentials were accepted. */
function files(field, max) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.uploads.maxFileSizeBytes, files: max, fields: 10, fieldSize: 1024 * 1024 },
  }).array(field, max);
  return (req, res, next) => {
    if (!isMultipart(req)) return next();
    return upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') return problem(res, 413, 'FILE_TOO_LARGE', `A file may have at most ${Math.round(config.uploads.maxFileSizeBytes / 1048576)} MB.`);
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return problem(res, 422, 'FILE_REQUIRED', `Send at most ${max} file(s), in the form field "${field}".`);
      return problem(res, 400, 'INVALID_REQUEST', 'The multipart request could not be read.');
    });
  };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {string} activity @param {'json'|'upload'|'both'|'none'} payload */
function endpoint(activity, payload = 'json') {
  return async (req, res) => {
    let body = null;
    if (payload === 'none') body = {};
    else if (isMultipart(req)) {
      if (payload === 'json') return problem(res, 415, 'JSON_REQUIRED', 'Send the request as application/json.');
      body = { ...(req.body || {}) };
      if (payload === 'both') {
        try {
          body = JSON.parse(body.payload);
        } catch (e) {
          body = null;
        }
      }
    } else {
      if (payload === 'upload') return problem(res, 415, 'MULTIPART_REQUIRED', 'Send the file as multipart/form-data.');
      if (!/^application\/json/i.test(String(req.get('Content-Type') || ''))) return problem(res, 415, 'JSON_REQUIRED', 'Send the request as application/json.');
      body = req.rawJson;
    }
    if (!isObject(body)) return problem(res, 400, 'INVALID_JSON', payload === 'both' ? 'The data is not a valid JSON object (multipart: form field "payload").' : 'The request body is not a valid JSON object.');
    const out = await service.handle({
      site: req.childSite,
      activity,
      eventId: req.get('X-Event-Id'),
      version: req.get('X-Record-Version'),
      userId: req.params.userId,
      recordId: req.params.photoId || req.params.recordId || null,
      body,
      files: req.files || [],
    });
    return send(res, out.body, out.http);
  };
}

/** POST /events/batch: several JSON events in one request, each with its own id, version and result. */
async function batch(req, res) {
  const list = req.rawJson && req.rawJson.events;
  const max = config.integration.maxBatchEvents;
  if (!Array.isArray(list) || !list.length || list.length > max) return problem(res, 422, 'VALIDATION_FAILED', `Send { "events": [...] } with 1 to ${max} events.`);
  const results = [];
  for (const e of list) {
    const event = isObject(e) ? e : {};
    if (!BATCH.has(event.activity) || !isObject(event.body === undefined ? {} : event.body)) {
      results.push({ http: 422, success: false, result: 'refused', error: { code: 'VALIDATION_FAILED', message: 'activity must be one of the activities without a file, body a JSON object.' }, eventId: String(event.eventId || '').slice(0, 36) });
      continue;
    }
    // in the given order: a member's later event may depend on an earlier one
    // eslint-disable-next-line no-await-in-loop
    const out = await service.handle({
      site: req.childSite, activity: event.activity, eventId: event.eventId, version: event.version,
      userId: event.activity === 'USER_REGISTER' ? undefined : event.userId, recordId: event.photoId === undefined ? (event.recordId === undefined ? null : String(event.recordId)) : String(event.photoId), body: event.body || {}, files: [],
    });
    results.push({ http: out.http, ...out.body });
  }
  return send(res, { success: true, total: results.length, failed: results.filter((r) => !r.success).length, results });
}

/** GET /health: the address answers, the database works and the key is accepted (all checked before this runs). */
const health = (req, res) =>
  send(res, {
    success: true, status: 'ok', website: req.childSite.site_id, time: new Date().toISOString(),
    accepts: { registrations: Number(req.childSite.allow_create) === 1, documents: config.integration.acceptDocuments, passwords: config.integration.acceptPasswords },
  });

const listing = (fn) => async (req, res) => {
  const out = await fn(req.childSite, req.params, req.query || {});
  if (out) return send(res, { success: true, ...out });
  return req.params.eventId
    ? problem(res, 404, 'EVENT_NOT_FOUND', 'Your website never sent this event.')
    : problem(res, 404, 'USER_NOT_REGISTERED', 'This user was not registered by your website. Send the registration first.');
};

module.exports = { batch, health, lookupUser: listing(queries.user), listUsers: listing(queries.users), eventStatus: listing(queries.event), listEvents: listing(queries.events), gate, failedAuthLimiter, authenticate, siteLimiter, files, endpoint, problem };

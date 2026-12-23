'use strict';

/**
 * CORS identical in effect to Lumen's CorsMiddleware:
 *  - allow-listed Origin is echoed back with credentials;
 *  - any other origin receives "*" (browsers then refuse credentialed requests);
 *  - OPTIONS preflight answers 200 {"method":"OPTIONS"}.
 * The allow-list is configurable through CORS_ORIGINS.
 */
const cors = require('cors');
const config = require('../config/environment');

const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

const corsMiddleware = cors({
  origin(origin, cb) {
    if (origin && config.cors.origins.includes(origin)) return cb(null, origin);
    if (origin && config.cors.allowLocalhost && LOCALHOST.test(origin)) return cb(null, origin);
    return cb(null, '*');
  },
  methods: 'POST, GET, OPTIONS, PUT, DELETE',
  allowedHeaders: 'Content-Type, Authorization, X-Requested-With',
  credentials: true,
  maxAge: 86400,
  preflightContinue: true,
});

function preflight(req, res, next) {
  if (req.method !== 'OPTIONS') return next();
  return res.status(200).json({ method: 'OPTIONS' });
}

module.exports = [corsMiddleware, preflight];

'use strict';

/**
 * Global error handling (Lumen App\Exceptions\Handler equivalent).
 *
 * Lumen answered uncaught exceptions with HTTP 500 and, for JSON clients,
 * {"message":"Server Error"} (plus exception details when APP_DEBUG=true).
 * Stack traces and SQL are only logged, never returned unless APP_DEBUG is on.
 */
const config = require('../config/environment');
const logger = require('../utils/logger');
const { send } = require('../utils/response');

function notFound(req, res) {
  return send(res, { message: 'Not Found' }, 404);
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err && err.type === 'entity.too.large') {
    return send(res, { success: false, message: 'Request body too large' }, 413);
  }
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return send(res, { success: false, message: 'File size exceeds the maximum allowed limit of 5 MB' }, 200);
  }
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  if (err && err.body !== undefined) return send(res, err.body, status);

  if (status >= 500) {
    logger.error(`${req.method} ${req.originalUrl} failed: ${err && err.message}`, { stack: err && err.stack, code: err && err.code });
  }
  if (status < 500 && err && err.expose) return send(res, { message: err.message }, status);

  const body = { message: 'Server Error' };
  if (config.debug && err) {
    body.exception = err.name;
    body.detail = err.message;
  }
  return send(res, body, status);
}

module.exports = { notFound, errorHandler };

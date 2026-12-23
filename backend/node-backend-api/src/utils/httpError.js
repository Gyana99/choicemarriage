'use strict';

/** Error carrying an HTTP status and an optional JSON body to send as-is. */
class HttpError extends Error {
  constructor(status, message, options = {}) {
    super(message);
    this.status = status;
    this.body = options.body;
    this.legacy = Boolean(options.legacy);
    this.expose = options.expose !== undefined ? options.expose : status < 500;
  }
}

module.exports = { HttpError };

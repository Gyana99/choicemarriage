'use strict';

/**
 * Winston logger. Secrets never reach the log: messages and metadata pass through
 * `redact`, which masks password / token / secret style keys and JWT-looking strings.
 */
const fs = require('fs');
const path = require('path');
const winston = require('winston');

// Read config lazily-safe: environment.js requires nothing from here.
const config = require('../config/environment');

const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|auth_password|otp|^ct$/i;
const JWT_LIKE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.replace(JWT_LIKE, '[redacted-jwt]');
  if (depth > 4 || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

const redactFormat = winston.format((info) => {
  info.message = redact(info.message);
  for (const key of Object.keys(info)) {
    if (key !== 'level' && key !== 'message' && typeof key === 'string') info[key] = redact(info[key]);
  }
  return info;
});

const transports = [
  new winston.transports.Console({
    silent: config.isTest && process.env.LOG_IN_TESTS !== 'true',
    format: winston.format.combine(winston.format.colorize(), winston.format.simple()),
  }),
];

if (config.log.toFile) {
  try {
    fs.mkdirSync(config.log.dir, { recursive: true });
    transports.push(
      new winston.transports.File({ filename: path.join(config.log.dir, 'error.log'), level: 'error', maxsize: 10 * 1024 * 1024, maxFiles: 5 }),
      new winston.transports.File({ filename: path.join(config.log.dir, 'app.log'), maxsize: 10 * 1024 * 1024, maxFiles: 5 })
    );
  } catch (e) {
    // Fall back to console only.
  }
}

const logger = winston.createLogger({
  level: config.log.level,
  format: winston.format.combine(redactFormat(), winston.format.timestamp(), winston.format.errors({ stack: true }), winston.format.json()),
  transports,
});

logger.redact = redact;
module.exports = logger;

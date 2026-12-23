'use strict';

const { rateLimit } = require('express-rate-limit');
const config = require('../config/environment');

const skipInTests = () => config.isTest && process.env.RATE_LIMIT_IN_TESTS !== 'true';

/** Brute-force protection for /auth, /adminLogin, /checkpass. */
const loginLimiter = rateLimit({
  windowMs: config.rateLimit.loginWindowMs,
  limit: config.rateLimit.loginMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTests,
  message: { status: false, success: false, message: 'Too many attempts. Please try again later.' },
});

/** Generous global limit to blunt scraping / abuse of the public endpoints. */
const apiLimiter = rateLimit({
  windowMs: config.rateLimit.apiWindowMs,
  limit: config.rateLimit.apiMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTests,
  message: { status: false, success: false, message: 'Too many requests. Please slow down.' },
});

/** Password reset has its own counters, so reset attempts never lock a member out of signing in. */
const resetLimiter = () => rateLimit({
  windowMs: config.rateLimit.loginWindowMs,
  limit: config.rateLimit.resetMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTests,
  message: { status: false, success: false, message: 'Too many attempts. Please try again later.' },
});
const resetRequestLimiter = resetLimiter();
const resetTokenLimiter = resetLimiter();

/** Branding endpoints that draw images / PDFs or upload files: a few per minute per address. */
const brandingHeavyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTests,
  message: { status: false, success: false, message: 'Too many requests. Please wait a minute and try again.' },
});

/** Branding test e-mails: protects the SMTP account. */
const brandingMailLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTests,
  message: { status: false, success: false, message: 'Too many test e-mails. Please try again in a few minutes.' },
});

module.exports = { loginLimiter, apiLimiter, resetRequestLimiter, resetTokenLimiter, brandingHeavyLimiter, brandingMailLimiter };

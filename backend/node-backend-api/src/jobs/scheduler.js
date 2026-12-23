'use strict';

/**
 * Optional in-process schedules for the two e-mail jobs that Lumen exposed as GET URLs
 * (/sendExpireMesagewhenpakageexpire?match=cm and /SendMatchaes?match=mc), normally hit by an
 * external cron. Disabled unless ENABLE_SCHEDULED_JOBS=true. The URLs keep working either way.
 */
const cron = require('node-cron');
const config = require('../config/environment');
const logger = require('../utils/logger');

const tasks = [];

function schedule(name, expr, fn) {
  if (!cron.validate(expr)) {
    logger.warn(`Invalid cron expression for ${name}: "${expr}" — job not scheduled`);
    return;
  }
  tasks.push(
    cron.schedule(expr, async () => {
      try {
        const n = await fn();
        logger.info(`[job] ${name}: queued ${n} e-mail(s)`);
      } catch (err) {
        logger.error(`[job] ${name} failed: ${err.message}`);
      }
    }, { timezone: config.appTimezone })
  );
}

function start() {
  if (!config.jobs.enabled) return;
  // Required lazily so the controllers are not loaded when jobs are off.
  // eslint-disable-next-line global-require
  const plan = require('../controllers/planController');
  schedule('expiry-mails', config.jobs.expiryCron, plan.runExpiryMails);
  schedule('send-matches', config.jobs.matchesCron, plan.runSendMatches);
  logger.info(`Scheduled jobs enabled (${tasks.length})`);
}

function stop() {
  while (tasks.length) tasks.pop().stop();
}

module.exports = { start, stop };

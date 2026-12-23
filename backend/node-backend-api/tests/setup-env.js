'use strict';

/**
 * Test environment: always the local test database copy, mail in log mode, temp upload dir.
 * Values can be overridden by real environment variables (e.g. in CI).
 */
const path = require('path');
const os = require('os');

const defaults = {
  NODE_ENV: 'test',
  DB_HOST: 'localhost',
  DB_PORT: '3306',
  DB_DATABASE: 'choicemarriage_node_test',
  DB_USERNAME: 'root',
  DB_PASSWORD: '',
  JWT_SECRET: 'test',
  CRYPTO_PASSPHRASE: '1E99412323A4ED2WAYWALASECRET_KEY',
  ADMIN_GATE_FIRST_PASS: 'first-gate-test',
  ADMIN_GATE_SECOND_PASS: 'second-gate-test',
  // one folder per Jest worker process: suites clean up their folder in afterAll
  UPLOAD_PATH: path.join(os.tmpdir(), `patrabibaha-node-test-uploads-${process.pid}`),
  MAIL_DRIVER: 'log',
  MAIL_TEST_MODE: 'false', // nothing is sent in log mode; the tests check the real recipient
  MAIL_REGISTRATION_ENABLED: 'true',
  MAIL_PROFILE_LIKE_ENABLED: 'true',
  MAIL_NEW_MESSAGE_ENABLED: 'true',
  MAIL_PROFILE_VIEW_ENABLED: 'true',
  LOG_TO_FILE: 'false',
  AUTH_COOKIE_SECURE: 'false',
};
for (const [k, v] of Object.entries(defaults)) {
  if (process.env[k] === undefined) process.env[k] = v;
}
if (!/test/i.test(process.env.DB_DATABASE)) {
  throw new Error(`Refusing to run tests against non-test database "${process.env.DB_DATABASE}"`);
}

'use strict';

/** /v1/integration: what a child website may send, and the sync state it may read (docs/integration/). */
const express = require('express');
const config = require('../config/environment');
const c = require('../controllers/integrationController');

const one = () => c.files('file', 1);

/** Events: [method, path, activity, payload, ...middleware] */
const INTEGRATION = [
  ['post', '/users/register', 'USER_REGISTER', 'both', () => c.files('photos', config.integration.maxRegistrationPhotos)],
  ['put', '/users/:userId/profile', 'PROFILE_UPDATE', 'json'],
  ['post', '/users/:userId/photos', 'PHOTO_UPLOAD', 'upload', one],
  ['patch', '/users/:userId/initial-approval', 'INITIAL_APPROVAL', 'json'],
  ['patch', '/users/:userId/photos/:photoId/approval', 'PHOTO_APPROVAL', 'json'],
  ['post', '/users/:userId/id-proof', 'ID_PROOF_UPLOAD', 'upload', one],
  ['patch', '/users/:userId/id-proof/approval', 'ID_PROOF_APPROVAL', 'json'],
  ['post', '/users/:userId/salary-slip', 'SALARY_SLIP_UPLOAD', 'upload', one],
  ['patch', '/users/:userId/salary-slip/approval', 'SALARY_SLIP_APPROVAL', 'json'],
  ['post', '/users/:userId/horoscope', 'HOROSCOPE_UPLOAD', 'upload', one],
  ['patch', '/users/:userId/horoscope/approval', 'HOROSCOPE_APPROVAL', 'json'],
  ['patch', '/users/:userId/verification', 'VERIFICATION_UPDATE', 'json'],
  ['patch', '/users/:userId/account', 'ACCOUNT_UPDATE', 'json'],
  ['patch', '/users/:userId/credentials', 'CREDENTIAL_UPDATE', 'json'],
  ['delete', '/users/:userId/photos/:photoId', 'PHOTO_DELETE', 'none'],
  ['patch', '/users/:userId/status', 'ACCOUNT_STATUS', 'json'],
  ['put', '/users/:userId/delete-requests/:recordId', 'DELETE_REQUEST', 'json'],
  ['put', '/users/:userId/change-requests/:recordId', 'CHANGE_REQUEST', 'json'],
  ['put', '/users/:userId/success-stories/:recordId', 'SUCCESS_STORY', 'both', () => c.files('photo', 1)],
  ['delete', '/users/:userId/success-stories/:recordId', 'SUCCESS_STORY_DELETE', 'none'],
  ['delete', '/users/:userId', 'USER_DELETE', 'none'],
];

/** Bulk and reading: [method, path, handler]. Only the website's own members and events. */
const SUPPORT = [
  ['get', '/health', c.health],
  ['post', '/events/batch', c.batch],
  ['get', '/users/:userId', c.lookupUser],
  ['get', '/users', c.listUsers],
  ['get', '/events/:eventId', c.eventStatus],
  ['get', '/events', c.listEvents],
];

function buildIntegrationRouter() {
  const router = express.Router({ caseSensitive: true });
  router.use(c.gate, c.failedAuthLimiter, c.authenticate, c.siteLimiter);
  const paths = new Map(); // path -> [[method, ...handlers]]
  const add = (method, path, ...handlers) => paths.set(path, [...(paths.get(path) || []), [method, ...handlers]]);
  for (const [method, path, activity, payload, middleware] of INTEGRATION) add(method, path, ...(middleware ? [middleware()] : []), c.endpoint(activity, payload));
  for (const [method, path, handler] of SUPPORT) add(method, path, handler);
  // one path at a time: /users/register is complete (405 included) before /users/:userId could match it
  for (const [path, routes] of paths) {
    for (const [method, ...handlers] of routes) router[method](path, ...handlers);
    const methods = routes.map(([m]) => m.toUpperCase());
    router.all(path, (req, res) => {
      res.set('Allow', methods.join(', '));
      return c.problem(res, 405, 'METHOD_NOT_ALLOWED', `Use ${methods.join(' or ')}.`);
    });
  }
  router.use((req, res) => c.problem(res, 404, 'UNKNOWN_ENDPOINT', 'There is no such endpoint.'));
  return router;
}

module.exports = { INTEGRATION, SUPPORT, buildIntegrationRouter };

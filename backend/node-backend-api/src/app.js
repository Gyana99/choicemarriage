'use strict';

/** Express application (no listening here, so tests can mount it with Supertest). */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config/environment');
const logger = require('./utils/logger');
const cors = require('./middleware/cors');
const { requestBody } = require('./middleware/requestBody');
const { apiLimiter } = require('./middleware/rateLimiters');
const { jwtAuth, isAdmin } = require('./middleware/jwtAuth');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { buildRouter } = require('./routes');
const { send } = require('./utils/response');
const db = require('./config/database');
const { profileIdOf } = require('./helpers/memberIdentity');

/** Table of each private folder: the file's owner is the row whose ID_image is the file. */
const PRIVATE_TABLES = { idproof: 'use_id_upload', horoscope: 'use_horoscope_upload', paymentslip: 'use_payment_slip_upload' };

/**
 * ID proofs and payment slips: the admin and the member who uploaded them. Horoscopes: also any
 * signed-in member once verified (the website's View Kundali shows verified horoscopes, counted
 * against the viewer's plan by /membership/*); an unverified one stays with its owner and the admin.
 * Payment receipts the admin attached (paymentslip/receipt_*) belong to no member: admin only.
 */
async function privateFileAllowed(req, folder, file) {
  if (isAdmin(req)) return true;
  const table = PRIVATE_TABLES[folder];
  if (!table || !file || file.includes('/')) return false;
  const rows = await db.query(`SELECT user_ID, CAST(status AS UNSIGNED) AS status FROM ${table} WHERE ID_image = ? LIMIT 5`, [file]);
  if (!rows.length) return false;
  if (folder === 'horoscope' && rows.some((r) => Number(r.status) === 1)) return true;
  const me = await profileIdOf(req);
  return me !== null && rows.some((r) => String(r.user_ID) === me);
}

function storageRouter() {
  const router = express.Router();
  const privateFolders = new Set(config.uploads.privateFolders.map((f) => f.toLowerCase()));
  // ID proofs, payment slips and horoscopes require a valid JWT (they were world-readable before).
  router.use((req, res, next) => {
    let parts;
    try {
      parts = decodeURIComponent(req.path).split('/').filter(Boolean);
    } catch (e) {
      return send(res, { error: 'Not Found' }, 404);
    }
    const first = (parts[0] || '').toLowerCase();
    // Original (un-watermarked) profile photos: admins only, never the public or members.
    if (first === '_originals') {
      return jwtAuth(req, res, () => (isAdmin(req) ? next() : send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403)));
    }
    if (privateFolders.has(first)) {
      return jwtAuth(req, res, () =>
        privateFileAllowed(req, first, parts.slice(1).join('/'))
          .then((allowed) => (allowed ? next() : send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403)))
          .catch(next)
      );
    }
    // Profile photos sit directly in the folder and are redrawn when the watermark changes:
    // let browsers keep them but check back (cheap 304) so a new watermark shows at once.
    if (parts.length === 1) res.locals.revalidate = true;
    return next();
  });
  router.use(express.static(config.uploads.path, {
    dotfiles: 'deny',
    index: false,
    fallthrough: true,
    maxAge: '1h',
    setHeaders: (res) => {
      if (res.locals.revalidate) res.set('Cache-Control', 'no-cache');
    },
  }));
  return router;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('case sensitive routing', true);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // images / PDFs are loaded by the Angular apps
      contentSecurityPolicy: false, // JSON API; Swagger UI needs inline assets
    })
  );
  app.use(compression());
  app.use(cors);
  app.use(cookieParser());

  const base = config.basePath || '';
  app.get(`${base}/health`, async (req, res) => {
    let database = 'down';
    try {
      database = (await db.ping()) ? 'up' : 'down';
    } catch (e) {
      database = 'down';
    }
    return send(res, { status: database === 'up' ? 'ok' : 'degraded', database, uptime: Math.round(process.uptime()) }, database === 'up' ? 200 : 503);
  });

  if (config.uploads.serveStatic) app.use(`${base}/storage`, storageRouter());

  if (!config.isProduction || process.env.ENABLE_API_DOCS === 'true') {
    try {
      // eslint-disable-next-line global-require
      const swaggerUi = require('swagger-ui-express');
      // eslint-disable-next-line global-require, import/no-dynamic-require
      const spec = require(path.join(config.rootDir, 'docs', 'openapi.json'));
      app.use(`${base}/api-docs`, swaggerUi.serve, swaggerUi.setup(spec));
    } catch (e) {
      logger.debug('OpenAPI spec not found; /api-docs disabled (run npm run docs:openapi)');
    }
  }

  app.use(apiLimiter);
  app.use(requestBody);
  app.use(base || '/', buildRouter());
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };

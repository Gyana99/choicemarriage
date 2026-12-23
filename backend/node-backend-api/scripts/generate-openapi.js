'use strict';

/**
 * Generates docs/openapi.json from the route table (src/routes/index.js), so the spec can never
 * drift from the routes that actually exist. Served at /api-docs (non-production).
 *
 *   npm run docs:openapi
 */
const fs = require('fs');
const path = require('path');

process.env.CRYPTO_PASSPHRASE = process.env.CRYPTO_PASSPHRASE || 'placeholder';
const { PUBLIC, PROTECTED, PUBLIC_OVERRIDES } = require('../src/routes');

const ENCRYPTED = new Set(['/fetch', '/save', '/update', '/delete', '/getDataFormQuery', '/save10', '/update10']);
const ADMIN = new Set(['/memberpaln', '/sendMailForChange', '/sendCustmMail', '/expiredMail', '/freeMail', '/eventImageUplode', '/feedbackAdminEntry',
  '/dataBaseBackup', '/passwordresetbyadmin', '/coloumUpdated']);

const TAGS = [
  [/^\/(auth|adminLogin|generate_reset_password|reset_password|reset_password_token_validator|suspended|checkpass|firstPass|secondPass|passwordresetbyadmin)$/, 'Auth'],
  [/^\/(fetch|save|save10|update|update10|delete|getDataFormQuery|makeActin.*|insertData|unsecuredFatchquary|dynaquayunsequary)$/, 'Generic data'],
  [/(match|Match|Cast|spotlight|Onlinedata|filterData|matchPersent|getplandata)/, 'Matches'],
  [/(Uplode|upload|waterMark|barCode|bannerAdv|uplodeimageadmin|getcityname)/i, 'Uploads'],
  [/(Mail|sendEmail|sendData|feedback|SendMatchaes|sendExpire)/, 'Mail'],
  [/(Plan|plan|Calculation|profileView|getAllData$|memberpaln)/, 'Membership'],
  [/(generate-pdf|generatemergepdf)/, 'PDF'],
];

function tagFor(p) {
  for (const [re, tag] of TAGS) if (re.test(p)) return tag;
  return 'Profile & lookups';
}

function operation(method, p, protectedRoute) {
  const tag = tagFor(p);
  const op = {
    tags: [tag],
    operationId: `${method}_${p.replace(/[^A-Za-z0-9]/g, '_')}`,
    summary: p.slice(1),
    responses: {
      200: { description: 'Legacy JSON envelope (status/success/message/data) — see docs/API_INVENTORY.md' },
      ...(protectedRoute ? { 401: { description: '{"error":"Token not provided" | "Token has expired" | "Invalid token signature" | "Invalid token"}' } } : {}),
      500: { description: '{"message":"Server Error"}' },
    },
  };
  if (protectedRoute) op.security = [{ bearerAuth: [] }, { cookieAuth: [] }];
  else if (ADMIN.has(p)) op.security = [{ bearerAuth: [] }];
  if (ADMIN.has(p)) op.description = 'Requires an admin token (loginFrom = ADMIN).';
  if (method !== 'get') {
    if (p === '/upload') {
      op.requestBody = { content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, q: { type: 'string', description: 'profile id' } } } } } };
    } else if (ENCRYPTED.has(p)) {
      op.requestBody = { content: { 'application/json': { schema: { $ref: '#/components/schemas/CryptoEnvelope' } } } };
      op.description = `${op.description ? `${op.description} ` : ''}Body is a CryptoJS AES envelope of the JSON request.`;
    } else if (p === '/dynaquayunsequary') {
      op.requestBody = { content: { 'text/plain': { schema: { type: 'string', example: 'SELECT * FROM advertisement WHERE type = 1' } } } };
    } else {
      op.requestBody = { content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } };
    }
  }
  if (p === '/fetch' || p === '/getDataFormQuery') {
    op.responses[200] = { description: 'Encrypted response', content: { 'application/json': { schema: { $ref: '#/components/schemas/CryptoEnvelope' } } } };
  }
  if (p === '/generate-pdf' || p === '/generatemergepdf') {
    op.responses[200] = { description: 'PDF file', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } };
  }
  return op;
}

const paths = {};
const add = (method, p, prot) => {
  paths[p] = paths[p] || {};
  paths[p][method] = operation(method, p, prot);
};
paths['/'] = { get: { tags: ['System'], summary: 'Version string', responses: { 200: { description: 'Lumen (10.0.4) (Laravel Components ^10.0)' } } } };
paths['/health'] = { get: { tags: ['System'], summary: 'Liveness + database check', responses: { 200: { description: 'ok' }, 503: { description: 'database down' } } } };
for (const [m, p] of PUBLIC) add(m, p, ['/save10', '/update10'].includes(p));
for (const [m, p] of PROTECTED) if (!PUBLIC_OVERRIDES.has(p)) add(m, p, true);

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Patrabibaha / ChoiceMarriage API (Node.js)',
    version: require('../package.json').version,
    description: 'Express port of the Lumen backend. Paths, methods and JSON shapes are unchanged.',
  },
  servers: [{ url: 'http://localhost:3000' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'authToken' },
    },
    schemas: {
      CryptoEnvelope: {
        type: 'object',
        required: ['ct', 'iv', 's'],
        properties: { ct: { type: 'string', description: 'base64 ciphertext' }, iv: { type: 'string', description: 'hex IV' }, s: { type: 'string', description: 'hex salt' } },
      },
    },
  },
  paths,
};

const out = path.join(__dirname, '..', 'docs', 'openapi.json');
fs.writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
console.log(`Wrote ${out} (${Object.keys(paths).length} paths)`);

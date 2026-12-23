'use strict';

/**
 * Writes docs/integration/API_REFERENCE.md, openapi.json and postman_collection.json from
 * scripts/integration-api-spec.js.
 *
 *   npm run docs:integration
 */
const fs = require('fs');
const path = require('path');

process.env.CRYPTO_PASSPHRASE = process.env.CRYPTO_PASSPHRASE || 'placeholder';
const { BASE, USER, ENDPOINTS, SUPPORT_ENDPOINTS, COMMON, ERRORS, SECTIONS, ACCOUNT } = require('./integration-api-spec');

const stories = require('../src/services/successStoryService');

const dir = path.join(__dirname, '..', 'docs', 'integration');
fs.mkdirSync(dir, { recursive: true });
const write = (name, text) => {
  fs.writeFileSync(path.join(dir, name), text);
  console.log(`Wrote docs/integration/${name}`);
};
const json = (v) => JSON.stringify(v, null, 2);
const EVENT = '6f1c1b9e-6d0c-4f0e-9a53-2f3c0f7c1a01';
const VERSION = '1797761700000';
/** The id in the URL of a sample: a photo, a request or a story. */
const recordOf = (e) => (e.path.includes(':photoId') ? '502' : e.path.includes(':recordId') ? e.response.requestId || e.response.storyId : null);
const urlOf = (e) => `${BASE}${e.path.replace(':userId', USER).replace(/:(photoId|recordId)/, recordOf(e))}`;
const multipart = (e) => Boolean(e.file);
const ack = (e) => ({ success: true, result: 'applied', userId: USER, ...e.response, eventId: EVENT, activity: e.activity });
const parts = (e) => (e.json ? { payload: JSON.stringify(e.json) } : e.form);

// ------------------------------------------------------------------ rules in words

const rule = (r) => {
  const none = r.notBlank || ['dob', 'enum', 'email', 'phone'].includes(r.type) ? ', not empty' : '';
  switch (r.type) {
    case 'text': return `text, at most ${r.max}${none}`;
    case 'int': return `whole number ${r.min} to ${r.max}`;
    case 'number': return `number ${r.min} to ${r.max}`;
    case 'enum': return r.values.join(' or ');
    case 'dob': return 'YYYY-MM-DD, age 18 to 100';
    case 'email': return `e-mail, at most ${r.max}, unique`;
    case 'phone': return '6 to 10 digits, no country code, unique';
    case 'whatsapp': return '6 to 15 digits';
    case 'dial': return 'country code, for example 91';
    default: return 'JSON object: keys `user_...`, `from_user_age`, `to_user_age`; values are text, numbers or lists';
  }
};

// ------------------------------------------------------------------ Markdown

function curl(e) {
  const head = [`curl -X ${e.method} '${urlOf(e)}'`, `-H 'X-Sync-Site: gopalabibaha'`, `-H "Authorization: Bearer $CHOICEMARRIAGE_API_KEY"`, `-H 'X-Event-Id: ${EVENT}'`, `-H 'X-Record-Version: ${VERSION}'`];
  if (!multipart(e) && !e.json) return head.join(' \\\n  ');
  if (!multipart(e)) return [...head, `-H 'Content-Type: application/json'`, `-d '${JSON.stringify(e.json)}'`].join(' \\\n  ');
  const p = e.json ? [`-F 'payload=<${e.path.includes(':userId') ? 'story' : 'registration'}.json'`] : Object.entries(e.form).map(([k, v]) => `-F '${k}=${v}'`);
  return [...head, ...p, `-F '${e.file.field}=@${e.file.name};type=${e.file.type}'`].join(' \\\n  ');
}

function axios(e) {
  const url = `\`${e.path.replace(':userId', '${encodeURIComponent(userId)}').replace(/:(photoId|recordId)/, '${$1}')}\``;
  const ids = recordOf(e) ? `const ${/:(photoId|recordId)/.exec(e.path)[1]} = '${recordOf(e)}';\n` : '';
  if (!multipart(e)) {
    return `const userId = '${USER}';\n${ids}const { data } = await api.request({\n  method: '${e.method}',\n  url: ${url},\n  headers: { 'X-Event-Id': event.id, 'X-Record-Version': event.version },\n${e.json ? `  data: ${json(e.json).replace(/\n/g, '\n  ')},\n` : ''}});`;
  }
  const add = e.json ? `form.append('payload', JSON.stringify(${e.path.includes(':userId') ? 'story' : 'registration'})); // the JSON above` : Object.entries(e.form).map(([k, v]) => `form.append('${k}', '${v}');`).join('\n');
  return `const form = new FormData();\n${add}\nform.append('${e.file.field}', fs.createReadStream('${e.file.name}'), { filename: '${e.file.name}', contentType: '${e.file.type}' });\n${e.path.includes(':userId') ? `const userId = '${USER}';\n${ids}` : ''}const { data } = await api.request({\n  method: '${e.method}',\n  url: ${e.path.includes(':userId') ? url : `'${e.path}'`},\n  headers: { ...form.getHeaders(), 'X-Event-Id': event.id, 'X-Record-Version': event.version },\n  data: form,\n});`;
}

const errorRows = (codes) => codes.map((c) => `| ${ERRORS[c][0]} | \`${c}\` | ${ERRORS[c][1]} | ${ERRORS[c][2]} |`).join('\n');
const ERROR_HEAD = '| HTTP | Code | Meaning | What to do |\n|---|---|---|---|';

const endpointText = (e) => `## ${e.title}

\`${e.method} ${BASE}${e.path}\`

${e.what}

| | |
|---|---|
| Content type | ${e.payload === 'none' ? 'no body' : e.payload === 'both' ? '`application/json`, or `multipart/form-data` with photos' : multipart(e) ? '`multipart/form-data`' : '`application/json`'} |
| Tables | \`${e.table}\` |
${e.columns ? `| Columns | ${e.columns.map((c) => `\`${c}\``).join(', ')} |\n` : ''}| Status mapping | ${e.mapping} |

${e.payload === 'none' ? '' : `| Field | | Rules |
|---|---|---|
${Object.entries(e.fields).map(([k, [need, text]]) => `| \`${k}\` | ${need} | ${text} |`).join('\n')}

Sample request${e.json ? '' : ' (form fields)'}:

\`\`\`json
${json(e.json || { ...e.form, [e.file.field]: `(file) ${e.file.name}` })}
\`\`\`
`}
Response, HTTP ${e.http}:

\`\`\`json
${json(ack(e))}
\`\`\`
${e.errors.length ? `\nErrors besides the common ones:\n\n${ERROR_HEAD}\n${errorRows(e.errors)}\n` : ''}
cURL:

\`\`\`bash
${curl(e)}
\`\`\`

Node.js (Axios), with the \`api\` client from [Calling the API](#calling-the-api):

\`\`\`js
${axios(e)}
\`\`\`
`;

const supportText = (e) => `### ${e.title}

\`${e.method} ${BASE}${e.path}${e.query ? `?${e.query}` : ''}\`

${e.what}
${e.json ? `
Sample request:

\`\`\`json
${json(e.json)}
\`\`\`
` : ''}
Response:

\`\`\`json
${json(e.response)}
\`\`\`
`;

write('API_REFERENCE.md', `# ChoiceMarriage integration API

<!-- Generated by scripts/generate-integration-docs.js. Change scripts/integration-api-spec.js, not this file. -->

Child websites send their members to ChoiceMarriage.com with these ${ENDPOINTS.length} calls. Data goes one way only. A child website receives the acknowledgement of its own requests and can read the [sync state](#bulk-and-sync-state) of its own members, never profile, membership or payment data.

Base URL: \`${BASE}\`

| | Activity | Method | Path |
|---|---|---|---|
${ENDPOINTS.map((e) => `| ${e.title.split('.')[0]} | ${e.title.replace(/^\d+\. /, '')} | ${e.method} | \`${e.path}\` |`).join('\n')}

Related files: [child website guide](CHILD_WEBSITE_GUIDE.md), [table and column mapping](DATABASE_MAPPING.md), [Swagger / OpenAPI](openapi.json), [Postman collection](postman_collection.json).

## Headers

Every request needs these headers. Calls are allowed from servers only and over HTTPS.

| Header | Value |
|---|---|
| \`X-Sync-Site\` | Your website code, for example \`gopalabibaha\` |
| \`Authorization\` | \`Bearer <API key>\`. ChoiceMarriage creates the key on its server with \`node scripts/central-sync-site.js add\` and shows it once. |
| \`X-Event-Id\` | A new UUID for every event. Use the same UUID when you send the same event again. |
| \`X-Record-Version\` | A whole number that grows with every change of the record, for example the time of the change in milliseconds. |
| \`Content-Type\` | \`application/json\`, or \`multipart/form-data\` for files |

\`:userId\` is always the user ID of **your** website, also when ChoiceMarriage had to give the member another ID. Encode it for the URL (\`encodeURIComponent\`).

## Answers

\`result\` tells what happened. All of these are successful:

| \`result\` | Meaning |
|---|---|
| \`applied\` | Stored. |
| \`unchanged\` | ChoiceMarriage already had this data or status. |
| \`duplicate\` | This event was received before; it was not applied again. |

An error has \`success: false\`:

\`\`\`json
${json({ success: false, result: 'refused', error: { code: 'VALIDATION_FAILED', message: 'Some fields are not valid.', fields: { 'user_info.user_dob': 'must be a real date, YYYY-MM-DD' } }, eventId: EVENT, activity: 'PROFILE_UPDATE' })}
\`\`\`

Fields that are not listed for an endpoint are refused, never ignored. This includes every membership, payment and status column.

Send again only after \`429\`, \`5xx\` or a network failure, with the same event ID and an unchanged body. Every other error needs a correction or a person.

## Common errors

${ERROR_HEAD}
${errorRows(COMMON)}

## Calling the API

\`\`\`js
// npm install axios form-data
const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');

const api = axios.create({
  baseURL: '${BASE}',
  timeout: 30000,
  maxBodyLength: 40 * 1024 * 1024,
  headers: {
    'X-Sync-Site': process.env.CHOICEMARRIAGE_SITE_ID,
    Authorization: \`Bearer \${process.env.CHOICEMARRIAGE_API_KEY}\`,
  },
});
// event = the row of your outbox: { id: <uuid>, version: <number> }
\`\`\`

${ENDPOINTS.map(endpointText).join('\n')}
## Bulk and sync state

These calls need only the \`X-Sync-Site\` and \`Authorization\` headers. They reach the members and events of your own website only.

${SUPPORT_ENDPOINTS.map(supportText).join('\n')}
## Profile columns

Used by registration and profile update. The names are the real table and column names, which are the same on both sides.

| Table | Column | Rule |
|---|---|---|
${Object.entries(SECTIONS).map(([t, s]) => Object.entries(s.columns).map(([c, r]) => `| \`${t}\` | \`${c}\` | ${rule(r)} |`).join('\n')).join('\n')}

\`user_physical_details.user_height\` is required the first time that section is sent. HTML tags and control characters are removed from text.

Login and contact columns are part of registration and of the account update only:

| Column | Rule |
|---|---|
${Object.entries(ACCOUNT).map(([c, r]) => `| \`${c}\` | ${rule(r)} |`).join('\n')}

## All error codes

${ERROR_HEAD}
${errorRows(Object.keys(ERRORS))}
`);

// ------------------------------------------------------------------ OpenAPI

const schemaOf = (r) => {
  const nullable = !(r.notBlank || r.notNull || ['dob', 'enum', 'email', 'phone', 'preferences'].includes(r.type));
  const base = {
    text: { type: 'string', maxLength: r.max }, int: { type: 'integer', minimum: r.min, maximum: r.max }, number: { type: 'number', minimum: r.min, maximum: r.max },
    enum: { type: 'string', enum: r.values }, dob: { type: 'string', format: 'date' }, email: { type: 'string', format: 'email', maxLength: r.max },
    phone: { type: 'string', description: rule(r) }, whatsapp: { type: 'string', description: rule(r) }, dial: { type: 'string', description: rule(r) },
    preferences: { type: 'object', additionalProperties: true },
  }[r.type];
  return nullable ? { ...base, nullable: true } : base;
};
const object = (columns, extra = {}) => ({ type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries(columns).map(([k, r]) => [k, schemaOf(r)])), ...extra });
const text = { type: 'string' };
const md5 = { type: 'string', pattern: '^[0-9a-fA-F]{32}$', description: 'The stored MD5 value, never the password' };
const reviewed = { status: { type: 'string', enum: ['approved', 'rejected'] }, reason: { type: 'string', maxLength: 500 } };
const sections = Object.fromEntries(Object.entries(SECTIONS).map(([t, s]) => [t, object(s.columns)]));
const { auth_email: mail, auth_phone_no: phone, ...contact } = ACCOUNT;
const SCHEMAS = {
  USER_REGISTER: {
    type: 'object', additionalProperties: false, required: ['userId', 'consent', 'auth_user', 'user_info', 'user_religion'],
    properties: {
      userId: { type: 'string', pattern: '^[A-Za-z0-9_@-]{1,45}$' },
      consent: { type: 'object', required: ['profileSharing', 'acceptedAt'], properties: { profileSharing: { type: 'boolean', enum: [true] }, documentSharing: { type: 'boolean' }, acceptedAt: { type: 'string', format: 'date-time' } } },
      auth_user: { type: 'object', additionalProperties: false, required: ['auth_email', 'auth_phone_no'], properties: { auth_email: schemaOf(mail), auth_phone_no: schemaOf(phone), auth_password: md5 } },
      ...sections,
      user_info: object({ ...SECTIONS.user_info.columns, ...contact }, { required: ['user_fname', 'user_lname', 'user_gender', 'user_dob', 'user_marital_status'] }),
      user_religion: { ...sections.user_religion, required: ['user_religion', 'user_caste'] },
      photos: { type: 'array', maxItems: 6, items: { type: 'object', required: ['photoId'], properties: { photoId: text } } },
    },
  },
  PROFILE_UPDATE: { type: 'object', additionalProperties: false, minProperties: 1, properties: sections },
  INITIAL_APPROVAL: { type: 'object', additionalProperties: false, required: ['status'], properties: reviewed },
  PHOTO_APPROVAL: { type: 'object', additionalProperties: false, required: ['status'], properties: { ...reviewed, isProfilePhoto: { type: 'boolean' } } },
  ACCOUNT_UPDATE: object(ACCOUNT, { minProperties: 1 }),
  ACCOUNT_STATUS: { type: 'object', additionalProperties: false, required: ['status'], properties: { status: { type: 'string', enum: ['active', 'inactive'] }, reason: { type: 'string', maxLength: 250 } } },
  CREDENTIAL_UPDATE: { type: 'object', additionalProperties: false, required: ['auth_password'], properties: { auth_password: md5 } },
};
const when = { type: 'string', format: 'date-time' };
const documentState = { type: 'string', enum: ['none', 'pending', 'approved', 'rejected'] };
const requestState = { type: 'string', enum: ['pending', 'approved', 'rejected'] };
const DOCUMENTS = ['idProof', 'salarySlip', 'horoscope'];
SCHEMAS.VERIFICATION_UPDATE = { type: 'object', additionalProperties: false, required: DOCUMENTS, properties: { ...Object.fromEntries(DOCUMENTS.map((k) => [k, documentState])), reasons: { type: 'object', additionalProperties: false, properties: Object.fromEntries(DOCUMENTS.map((k) => [k, reviewed.reason])) } } };
SCHEMAS.DELETE_REQUEST = { type: 'object', additionalProperties: false, required: ['status'], properties: { status: { type: 'string', enum: ['pending', 'rejected'] }, cause: { type: 'string', maxLength: 2000 }, reason: reviewed.reason, requestedAt: when } };
SCHEMAS.CHANGE_REQUEST = { type: 'object', additionalProperties: false, required: ['kind', 'status', 'requested'], properties: { kind: { type: 'string', enum: ['email', 'mobile', 'whatsapp', 'gender'] }, status: requestState, previous: { type: 'string', maxLength: 100 }, requested: text, countryCode: text, reason: reviewed.reason, requestedAt: when } };
SCHEMAS.SUCCESS_STORY = {
  type: 'object', additionalProperties: false, required: ['status', 'story'],
  properties: {
    status: requestState, published: { type: 'boolean' }, reason: reviewed.reason, submittedAt: when, partnerUserId: text,
    story: {
      type: 'object', additionalProperties: false, required: ['login_name', 'partner_name'],
      properties: { ...Object.fromEntries(['login_name', 'partner_name'].map((k) => [k, { type: 'string', maxLength: stories.NAME_MAX }])), ...Object.fromEntries(['marriage_date', 'ring_exchange_date'].map((k) => [k, { type: 'string', format: 'date' }])), ...Object.fromEntries(stories.TEXT_FIELDS.map((k) => [k, { type: 'string', maxLength: stories.TEXT_MAX }])) },
    },
  },
};
const DOC_APPROVAL = { type: 'object', additionalProperties: false, required: ['documentId', 'status'], properties: { documentId: text, ...reviewed } };
const file = { type: 'string', format: 'binary' };

function requestBody(e) {
  const content = {};
  if (e.json) content['application/json'] = { schema: SCHEMAS[e.activity] || DOC_APPROVAL, example: e.activity === 'USER_REGISTER' ? { ...e.json, photos: undefined } : e.json };
  if (e.activity === 'USER_REGISTER') {
    content['multipart/form-data'] = { schema: { type: 'object', required: ['payload'], properties: { payload: { type: 'string', description: 'The registration as JSON text' }, photos: { type: 'array', maxItems: 6, items: file } } } };
  } else if (e.json && multipart(e)) {
    content['multipart/form-data'] = { schema: { type: 'object', required: ['payload'], properties: { payload: { type: 'string', description: 'The data as JSON text' }, [e.file.field]: file } } };
  } else if (multipart(e)) {
    const doc = 'documentId' in e.form;
    content['multipart/form-data'] = { schema: { type: 'object', required: [...Object.keys(e.form), 'file'], properties: { ...Object.fromEntries(Object.keys(e.form).map((k) => [k, { ...text, example: e.form[k] }])), file, ...(doc ? { documentConsent: { type: 'string', enum: ['true'] }, consentAcceptedAt: { type: 'string', format: 'date-time' } } : {}) } } };
  }
  return { required: true, content };
}
const paths = {};
for (const e of ENDPOINTS) {
  const byStatus = {};
  for (const c of [...e.errors, ...COMMON]) (byStatus[ERRORS[c][0]] = byStatus[ERRORS[c][0]] || []).push(c);
  const p = e.path.replace(/:(\w+)/g, '{$1}');
  paths[p] = paths[p] || {};
  paths[p][e.method.toLowerCase()] = {
    operationId: e.activity, summary: e.title.replace(/^\d+\. /, ''), description: `${e.what}\n\nTables: ${e.table}. ${e.mapping}`,
    parameters: [...['EventId', 'RecordVersion'].map((n) => ({ $ref: `#/components/parameters/${n}` })), ...[...e.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: text, example: m[1] === 'userId' ? USER : recordOf(e) }))],
    ...(e.payload === 'none' ? {} : { requestBody: requestBody(e) }),
    responses: {
      [e.http]: { description: 'Acknowledged', content: { 'application/json': { schema: { $ref: '#/components/schemas/Ack' }, example: ack(e) } } },
      ...(e.http === 201 ? { 200: { description: 'Nothing new: `unchanged` or `duplicate`', content: { 'application/json': { schema: { $ref: '#/components/schemas/Ack' } } } } } : {}),
      ...Object.fromEntries(Object.entries(byStatus).map(([s, codes]) => [s, { description: codes.join(', '), content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
    },
  };
}
for (const e of SUPPORT_ENDPOINTS) {
  const p = e.path.replace(/:(\w+)/g, '{$1}');
  const query = [...new URLSearchParams(e.query || '')].map(([name, example]) => ({ name, in: 'query', required: false, schema: text, example }));
  paths[p] = paths[p] || {};
  paths[p][e.method.toLowerCase()] = {
    summary: e.title, description: e.what,
    parameters: [...[...e.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: text, example: m[1] === 'userId' ? USER : EVENT })), ...query],
    ...(e.json ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' }, example: e.json } } } } : {}),
    responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object' }, example: e.response } } }, default: { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
  };
}
write('openapi.json', `${json({
  openapi: '3.0.3',
  info: { title: 'ChoiceMarriage integration API', version: '1.0.0', description: 'One-way, server to server: child website to ChoiceMarriage. See API_REFERENCE.md.' },
  servers: [{ url: BASE, description: 'Production' }],
  security: [{ site: [], apiKey: [] }],
  paths,
  components: {
    securitySchemes: { site: { type: 'apiKey', in: 'header', name: 'X-Sync-Site' }, apiKey: { type: 'http', scheme: 'bearer' } },
    parameters: {
      EventId: { name: 'X-Event-Id', in: 'header', required: true, schema: { type: 'string', format: 'uuid' }, description: 'New for every event, the same when it is sent again' },
      RecordVersion: { name: 'X-Record-Version', in: 'header', required: true, schema: { type: 'integer', format: 'int64', minimum: 1 }, description: 'Grows with every change of the record' },
    },
    schemas: {
      Ack: { type: 'object', required: ['success', 'result', 'eventId', 'activity', 'userId'], properties: { success: { type: 'boolean', enum: [true] }, result: { type: 'string', enum: ['applied', 'unchanged', 'duplicate'] }, originalResult: text, eventId: text, activity: text, userId: text } },
      Error: { type: 'object', required: ['success', 'error'], properties: { success: { type: 'boolean', enum: [false] }, result: { type: 'string', enum: ['refused', 'conflict', 'stale', 'failed'] }, error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string', enum: Object.keys(ERRORS) }, message: text, fields: { type: 'object', additionalProperties: text } } }, eventId: text, activity: text } },
    },
  },
})}\n`);

// ------------------------------------------------------------------ Postman

write('postman_collection.json', `${json({
  info: { name: 'ChoiceMarriage integration API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: 'Set the variables baseUrl, siteId and userId, and store apiKey as a secret in an environment. Run the requests in order. Choose the files by hand.' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{apiKey}}', type: 'string' }] },
  variable: [{ key: 'baseUrl', value: BASE }, { key: 'siteId', value: 'gopalabibaha' }, { key: 'apiKey', value: '' }, { key: 'userId', value: USER }],
  item: ENDPOINTS.map((e) => ({
    name: e.title,
    request: {
      method: e.method, description: e.what,
      header: [{ key: 'X-Sync-Site', value: '{{siteId}}' }, { key: 'X-Event-Id', value: '{{$guid}}' }, { key: 'X-Record-Version', value: '{{$timestamp}}' }, ...(multipart(e) ? [] : [{ key: 'Content-Type', value: 'application/json' }])],
      url: `{{baseUrl}}${e.path.replace(':userId', '{{userId}}').replace(/:(photoId|recordId)/, recordOf(e))}`,
      body: multipart(e)
        ? { mode: 'formdata', formdata: [...Object.entries(parts(e)).map(([key, value]) => ({ key, value: key === 'payload' ? value.replace(`"userId":"${USER}"`, '"userId":"{{userId}}"') : value, type: 'text' })), { key: e.file.field, type: 'file', src: [] }] }
        : e.json ? { mode: 'raw', raw: json(e.json), options: { raw: { language: 'json' } } } : undefined,
    },
    response: [],
  })).concat(SUPPORT_ENDPOINTS.map((e) => ({
    name: e.title,
    request: {
      method: e.method, description: e.what,
      header: [{ key: 'X-Sync-Site', value: '{{siteId}}' }, ...(e.json ? [{ key: 'Content-Type', value: 'application/json' }] : [])],
      url: `{{baseUrl}}${e.path.replace(':userId', '{{userId}}').replace(':eventId', EVENT)}${e.query ? `?${e.query}` : ''}`,
      ...(e.json ? { body: { mode: 'raw', raw: json(e.json).replace(EVENT, '{{$guid}}').replace(`"${USER}"`, '"{{userId}}"'), options: { raw: { language: 'json' } } } } : {}),
    },
    response: [],
  }))),
})}\n`);

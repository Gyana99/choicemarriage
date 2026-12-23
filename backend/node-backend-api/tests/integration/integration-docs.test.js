'use strict';

/**
 * The documentation of the integration API is true: every sample request is accepted by the real API
 * and gives the documented answer, and every error code in the code is documented (and the reverse).
 * Same TEST database as integration-api.test.js.
 */
process.env.DB_DATABASE = 'choicemarriage_integration_test';
process.env.INTEGRATION_API_ENABLED = 'true';
process.env.INTEGRATION_ACCEPT_DOCUMENTS = 'true';
process.env.INTEGRATION_ACCEPT_PASSWORDS = 'true';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const request = require('supertest');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const receiver = require('../../src/services/centralSync/receiver');
const { createApp } = require('../../src/app');
const { ENDPOINTS, SUPPORT_ENDPOINTS, USER, ERRORS, COMMON } = require('../../scripts/integration-api-spec');

const app = createApp();
const site = `docs-${Date.now().toString(36)}`;
let key;
let version = 1;
const jpg = (n) => require('sharp')({ create: { width: 30, height: 30, channels: 3, background: { r: n, g: 9, b: 9 } } }).jpeg().toBuffer();

beforeAll(async () => {
  key = await receiver.registerSite(db, { siteId: site, name: 'Docs', domain: 'docs.example.com' });
});
afterAll(async () => {
  const ids = (await db.query('SELECT central_member_id AS id FROM sync_member_map WHERE site_id = ?', [site])).map((r) => r.id);
  const cols = await db.query("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND LOWER(column_name) IN ('user_id', 'auth_id') AND (table_name LIKE 'u%' OR table_name LIKE '%plan_details' OR table_name = 'auth_user')");
  for (const id of ids) for (const { t, c } of cols) await db.query(`DELETE FROM \`${t}\` WHERE \`${c}\` = ?`, [id]);
  for (const t of ['sync_member_state', 'sync_inbox', 'sync_record_map', 'sync_member_map', 'sync_site']) await db.query(`DELETE FROM ${t} WHERE site_id = ?`, [site]);
  await db.close();
  if (/patrabibaha-node-test-uploads/.test(config.uploads.path)) fs.rmSync(config.uploads.path, { recursive: true, force: true });
});

test.each(ENDPOINTS.map((e) => [e.title, e]))('%s: the sample works as documented', async (title, e) => {
  const r = request(app)[e.method.toLowerCase()](`/v1/integration${e.path.replace(':userId', USER).replace(':photoId', '502').replace(':recordId', (e.response && (e.response.requestId || e.response.storyId)) || '')}`)
    .set('X-Sync-Site', site).set('Authorization', `Bearer ${key}`).set('X-Event-Id', crypto.randomUUID()).set('X-Record-Version', String((version += 1)));
  let res;
  if (e.file) {
    for (const [k, v] of Object.entries(e.json ? { payload: JSON.stringify(e.json) } : e.form)) r.field(k, v);
    res = await r.attach(e.file.field, e.file.type === 'image/jpeg' ? await jpg(version * 9) : Buffer.from('%PDF-1.4 sample file %%EOF'), e.file.name);
  } else res = await (e.json ? r.send(e.json) : r);
  expect([res.status, res.body.error]).toEqual([e.http, undefined]);
  expect(res.body).toEqual({ success: true, result: 'applied', userId: USER, ...e.response, eventId: expect.any(String), activity: e.activity });
});

const shape = (v) => (Array.isArray(v) ? v.slice(0, 1).map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ['photos', 'documents'].includes(k) ? 'x' : shape(x)])) : 'x');
test.each(SUPPORT_ENDPOINTS.map((e) => [e.title, e]))('%s: answers in the documented form', async (title, e) => {
  const seen = (await db.query('SELECT event_id FROM sync_inbox WHERE site_id = ? LIMIT 1', [site]))[0].event_id;
  const url = `/v1/integration${e.path.replace(':userId', USER).replace(':eventId', seen)}${e.query ? `?${e.query.replace('result=failed&', '')}` : ''}`;
  const res = await request(app)[e.method.toLowerCase()](url).set('X-Sync-Site', site).set('Authorization', `Bearer ${key}`).send(e.json);
  expect(res.status).toBe(200);
  if (e.json) expect(res.body.results[0].error.code).toBe('USER_REMOVED'); // the samples above ended with the deletion
  else expect(shape(res.body)).toEqual(shape(e.response));
});

test('the example client sends events over HTTP and tells done, retry and failed apart', async () => {
  const { sendEvent } = require('../../docs/integration/examples/choicemarriage-client');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const file = path.join(require('os').tmpdir(), `${site}.pdf`);
  fs.writeFileSync(file, '%PDF-1.4 another file %%EOF');
  try {
    Object.assign(process.env, { CHOICEMARRIAGE_API_URL: `http://127.0.0.1:${server.address().port}/v1/integration`, CHOICEMARRIAGE_SITE_ID: site, CHOICEMARRIAGE_API_KEY: key });
    await db.query("UPDATE sync_member_map SET site_status = 'active' WHERE site_id = ?", [site]); // undo the sample deletion
    const event = { id: crypto.randomUUID(), version: (version += 1), method: 'POST', path: `/users/${USER}/id-proof`, form: { documentId: '302' }, files: [{ field: 'file', path: file }] };
    expect(await sendEvent(event)).toMatchObject({ state: 'done', status: 201 });
    expect((await sendEvent(event)).answer.result).toBe('duplicate');
    const profile = { method: 'PUT', path: `/users/${USER}/profile`, json: { user_about: { user_about: 'ପରିଚୟ' } } };
    expect(await sendEvent({ ...profile, id: crypto.randomUUID(), version: (version += 1) })).toMatchObject({ state: 'done', status: 200 });
    expect(await sendEvent({ ...profile, id: crypto.randomUUID(), version: 1 })).toMatchObject({ state: 'done', code: 'STALE_VERSION' });
    expect(await sendEvent({ ...profile, id: crypto.randomUUID(), version: (version += 1), json: { nope: 1 } })).toMatchObject({ state: 'failed', code: 'VALIDATION_FAILED' });
  } finally {
    fs.unlinkSync(file);
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
  }
  expect(await sendEvent({ id: crypto.randomUUID(), version: 1, method: 'PUT', path: '/x', json: {} })).toMatchObject({ state: 'retry', code: 'NETWORK' });
});

test('the documented error codes are those of the code', () => {
  const src = ['services/integration/service.js', 'controllers/integrationController.js', 'routes/integration.js'].map((f) => fs.readFileSync(path.join(__dirname, '../../src', f), 'utf8')).join('\n');
  const used = new Map([...src.matchAll(/(?:Refusal\(|problem\(res, )(\d{3}), '([A-Z_]+)'/g)].map((m) => [m[2], Number(m[1])]));
  expect(Object.fromEntries([...used].sort())).toEqual(Object.fromEntries(Object.entries(ERRORS).map(([k, v]) => [k, v[0]]).sort()));
  for (const e of ENDPOINTS) for (const c of [...e.errors, ...COMMON]) expect(ERRORS[c]).toBeDefined();
});

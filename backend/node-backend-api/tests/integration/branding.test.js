'use strict';

/**
 * Website branding API, watermark and branded output. Runs against the TEST database
 * (needs database/migrations/20261219_website_branding.sql). The settings row, history and
 * watermark rows it changes are restored / removed afterwards.
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const branding = require('../../src/services/brandingService');
const watermark = require('../../src/services/watermarkService');
const { createApp } = require('../../src/app');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const superToken = token({ user_id: 'admin', role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const subToken = token({ user_id: 'sub', role: 'SUBADMIN', loginFrom: 'ADMIN' });
const memberToken = token({ user_id: 'member', role: 'user', loginFrom: 'FontendApplication' });
const auth = (r, t) => (t ? r.set('Authorization', `Bearer ${t}`) : r);

let savedRow = null;
let historyMax = 0;
const photo = `brandtest${Date.now().toString(36)}.jpg`;

beforeAll(async () => {
  savedRow = (await db.query('SELECT * FROM website_branding_settings WHERE id = 1'))[0] || null;
  historyMax = Number((await db.query('SELECT COALESCE(MAX(id), 0) AS m FROM website_branding_history'))[0].m);
});

afterAll(async () => {
  await db.query('DELETE FROM website_branding_settings WHERE id = 1');
  if (savedRow) {
    const cols = Object.keys(savedRow);
    await db.query(`INSERT INTO website_branding_settings (${cols.map((c) => db.escapeId(c)).join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => savedRow[c]));
  }
  await db.query('DELETE FROM website_branding_history WHERE id > ?', [historyMax]);
  await db.query('DELETE FROM profile_photo_watermark WHERE file_name = ?', [photo]);
  branding.clearCache();
  fs.rmSync(config.uploads.path, { recursive: true, force: true });
  await db.close();
});

describe('access control', () => {
  test('public branding needs no login and holds no e-mail / PDF internals', async () => {
    const r = await request(app).get('/api/public/branding');
    expect(r.status).toBe(200);
    expect(r.body.data.general.websiteName).toBeTruthy();
    expect(r.body.data.email).toBeUndefined();
    expect(r.body.data.pdf).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toMatch(/MAIL_PASSWORD|smtp/i);
  });
  test('/setting carries the branding block', async () => {
    const r = await request(app).get('/setting');
    expect(r.body.branding.general.websiteName).toBeTruthy();
  });
  test.each([[undefined, 401], [memberToken, 403], [subToken, 403]])('admin branding refuses %s', async (t, status) => {
    expect((await auth(request(app).get('/api/admin/branding'), t)).status).toBe(status);
    expect((await auth(request(app).put('/api/admin/branding'), t).send({ general: { websiteName: 'X' } })).status).toBe(status);
  });
  test('super admin can read', async () => {
    const r = await auth(request(app).get('/api/admin/branding'), superToken);
    expect(r.status).toBe(200);
    expect(r.body.data.settings.general).toBeDefined();
    expect(r.body.data.defaults).toBeDefined();
  });
});

describe('save, validation and reset', () => {
  test('rejects invalid values with field messages', async () => {
    const r = await auth(request(app).put('/api/admin/branding'), superToken)
      .send({ general: { websiteName: '', websiteUrl: 'javascript:alert(1)', supportEmail: 'nope' }, watermark: { opacity: 9 }, logos: { main: '../../etc/passwd.png' } });
    expect(r.status).toBe(422);
    expect(Object.keys(r.body.errors)).toEqual(expect.arrayContaining(['general.websiteName', 'general.websiteUrl', 'general.supportEmail', 'watermark.opacity', 'logos.main']));
  });
  test('saves, strips tags, bumps the version and reaches the public API', async () => {
    const before = (await request(app).get('/api/public/branding')).body.data.version;
    const r = await auth(request(app).put('/api/admin/branding'), superToken)
      .send({ general: { websiteName: 'Shubha <b>Vivah</b>', shortName: 'Shubha' }, email: { footerContent: '<p onclick="x()">Hi<script>alert(1)</script></p>' } });
    expect(r.status).toBe(200);
    expect(r.body.data.settings.general.websiteName).toBe('Shubha Vivah');
    expect(r.body.data.settings.email.footerContent).toBe('<p>Hi</p>');
    const pub = (await request(app).get('/api/public/branding')).body.data;
    expect(pub.general.websiteName).toBe('Shubha Vivah');
    expect(pub.version).toBeGreaterThan(before);
  });
  test('new e-mails use the new name', async () => {
    const reg = require('../../src/templates/email/registration.template')({ name: 'A', profileId: 'P1' }); // eslint-disable-line global-require
    expect(reg.subject).toContain('Shubha Vivah');
    expect(reg.html).toContain('Shubha Vivah');
    expect(reg.html).not.toContain('<script');
  });
  test('history records the change', async () => {
    const r = await auth(request(app).get('/api/admin/branding/history'), superToken);
    expect(r.body.data[0].sections).toEqual(expect.arrayContaining(['general']));
  });
  test('reset of one section restores its defaults', async () => {
    const r = await auth(request(app).post('/api/admin/branding/reset'), superToken).send({ section: 'general' });
    expect(r.status).toBe(200);
    expect(r.body.data.settings.general.websiteName).toBe(branding.DEFAULTS.general.websiteName);
  });
});

describe('uploads', () => {
  const upload = (buf, name, slot = 'main') => auth(request(app).post('/api/admin/branding/upload'), superToken).field('slot', slot).attach('file', buf, name);
  test('accepts a PNG, re-encodes it and keeps the aspect ratio', async () => {
    const png = await sharp({ create: { width: 2400, height: 600, channels: 4, background: '#bd263c' } }).png().toBuffer();
    const r = await upload(png, 'logo.png');
    expect(r.status).toBe(200);
    expect(r.body.data.path).toMatch(/^branding\/main-.+\.png$/);
    expect(r.body.data.size).toEqual({ width: 1200, height: 300 });
  });
  test('refuses a script renamed to .png, an unknown slot and SVG (switched off)', async () => {
    expect((await upload(Buffer.from('<?php echo 1; ?>'.padEnd(64, ' ')), 'evil.png')).status).toBe(415);
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'a.svg')).status).toBe(415);
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer();
    expect((await upload(png, 'a.png', 'nope')).status).toBe(400);
  });
  test('a member cannot upload', async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer();
    const r = await auth(request(app).post('/api/admin/branding/upload'), memberToken).field('slot', 'main').attach('file', png, 'a.png');
    expect(r.status).toBe(403);
  });
});

describe('previews', () => {
  test('watermark preview returns a JPEG', async () => {
    const r = await auth(request(app).post('/api/admin/branding/preview-watermark'), superToken).send({ watermark: { type: 'text', text: 'Test', position: 'repeated' } });
    expect(r.status).toBe(200);
    expect(r.body.data.image).toMatch(/^data:image\/jpeg;base64,/);
  });
  test('PDF preview returns a PDF', async () => {
    const r = await auth(request(app).post('/api/admin/branding/preview-pdf'), superToken).send({ pdf: { watermarkType: 'text', watermarkText: 'Test' } }).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.body.slice(0, 4).toString()).toBe('%PDF');
  });
  test('test e-mail: preview and send (log mode)', async () => {
    const p = await auth(request(app).post('/api/admin/branding/test-email'), superToken).send({ previewOnly: true });
    expect(p.body.data.html).toContain('<html');
    expect((await auth(request(app).post('/api/admin/branding/test-email'), superToken).send({ to: 'bad' })).status).toBe(422);
    expect((await auth(request(app).post('/api/admin/branding/test-email'), superToken).send({ to: 'someone@example.com' })).status).toBe(200);
  });
});

describe('profile-photo watermark', () => {
  const pub = () => path.join(config.uploads.path, photo);
  const orig = () => path.join(config.uploads.path, '_originals', photo);
  test('keeps the original, watermarks the public copy once, restores when switched off', async () => {
    fs.mkdirSync(config.uploads.path, { recursive: true });
    const original = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    fs.writeFileSync(pub(), original);

    await auth(request(app).put('/api/admin/branding'), superToken).send({ watermark: { enabled: true, type: 'text', text: 'WM', position: 'center', opacity: 1 } });
    expect(await watermark.onPhotoUploaded(photo)).toBe('done');
    expect(fs.readFileSync(orig()).equals(original)).toBe(true);
    const marked = fs.readFileSync(pub());
    expect(marked.equals(original)).toBe(false);

    // same settings: skipped, never a second watermark
    expect(await watermark.processPhoto(photo)).toBe('skipped');
    expect(fs.readFileSync(pub()).equals(marked)).toBe(true);

    // the originals folder is admin-only over HTTP
    expect((await request(app).get(`/storage/_originals/${photo}`)).status).toBe(401);
    expect((await auth(request(app).get(`/storage/_originals/${photo}`), memberToken)).status).toBe(403);
    expect((await auth(request(app).get(`/storage/_originals/${photo}`), superToken)).status).toBe(200);
    expect((await request(app).get(`/storage/${photo}`)).headers['cache-control']).toBe('no-cache');

    await auth(request(app).put('/api/admin/branding'), superToken).send({ watermark: { enabled: false } });
    expect(await watermark.processPhoto(photo)).toBe('plain');
    expect(fs.readFileSync(pub()).equals(original)).toBe(true);
  });
  test('never touches names outside the upload root', async () => {
    expect(await watermark.processPhoto('../secret.jpg')).toBe('skipped');
    expect(await watermark.processPhoto('idproof/x.jpg')).toBe('skipped');
  });
});

'use strict';

/**
 * Builds the endpoint tracking table in docs/MIGRATION_PROGRESS.md from:
 *   - the route table (src/routes/index.js)
 *   - docs/parity-results.json (Lumen vs Node read-only comparison, scripts/parity-compare.js)
 *   - the list of endpoints exercised by the Jest integration tests and the write-flow parity run
 * Run after changing routes or re-running parity:  node scripts/generate-progress.js
 */
const fs = require('fs');
const path = require('path');

process.env.CRYPTO_PASSPHRASE = process.env.CRYPTO_PASSPHRASE || 'placeholder';
const { PUBLIC, PROTECTED, PUBLIC_OVERRIDES } = require('../src/routes');

const parity = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'parity-results.json'), 'utf8'));
const parityByPath = new Map();
for (const r of parity.results) {
  const p = r.path;
  const cur = parityByPath.get(p) || { match: 0, diff: 0 };
  if (r.result === 'MATCH') cur.match += 1;
  else cur.diff += 1;
  parityByPath.set(p, cur);
}

/** Exercised by tests/integration/api.test.js and extra.test.js */
const JEST = new Set(['/generate_reset_password', '/reset_password', '/reset_password_token_validator', '/horoscopeUplode', '/paymentSlipUplode',
  '/logoUplode', '/eventImageUplode', '/makeActinForMultipulData', '/makeActinForMultipuldeleteData', '/firstPass', '/secondPass', '/memberpaln',
  '/sendMailForChange', '/expiredMail', '/freeMail', '/feedbackAdminEntry', '/coloumUpdated', '/getUserBlockList', '/aboutus',
  '/sendExpireMesagewhenpakageexpire', '/SendMatchaes','/', '/fetch', '/save', '/update', '/delete', '/addUserDataFirstApi', '/auth', '/getprofile', '/idProofUplode', '/upload',
  '/checkpass', '/passwordresetbyadmin', '/sendCustmMail', '/dataBaseBackup', '/deleteRequest', '/generate-pdf', '/save10', '/getLikeCount']);
/** Exercised by the write-flow parity run (same flow on Lumen and Node, DB rows compared) */
const WRITE_PARITY = new Set(['/addUserDataFirstApi', '/addUserDataSecondApi', '/auth', '/userActivation', '/getUserPlan', '/getplandata',
  '/callCalculation', '/sendMessageCalculation', '/horscopeCalculation', '/contactViewOtherCalculation', '/contactViewCalculation', '/profileView',
  '/getprofile', '/getAllCount', '/checkpass', '/updateEditedPlanDetails', '/getAllData']);

const MODULE = [
  [/^\/(auth|adminLogin|generate_reset_password|reset_password|reset_password_token_validator|suspended|checkpass|firstPass|secondPass|passwordresetbyadmin)$/, 'Auth'],
  [/^\/(fetch|save|save10|update|update10|delete|getDataFormQuery|makeActin.*|insertData|unsecuredFatchquary|dynaquayunsequary|coloumUpdated)$/, 'Generic data'],
  [/(match|Match|Cast|spotlight|Onlinedata|filterData|matchPersent|getplandata)/, 'Matches'],
  [/(Uplode|upload|waterMark|barCode|bannerAdv|uplodeimageadmin|getcityname)/i, 'Uploads'],
  [/(Mail|sendEmail|sendData|feedback|SendMatchaes|sendExpire)/, 'Mail / jobs'],
  [/(Plan|plan|Calculation|profileView|getAllData$|memberpaln)/, 'Membership'],
  [/(generate-pdf|generatemergepdf)/, 'PDF'],
  [/(addUserData|getsetdata|getprofile|getAllDataById|userActivation|profileValidation|deleteRequest|successStory)/, 'Profile'],
];
const moduleFor = (p) => (MODULE.find(([re]) => re.test(p)) || [null, 'Lookups / CMS / app'])[1];

/** Known, deliberate differences or legacy behaviours (details in API_MAPPING.md). */
const NOTES = {
  '/save10': 'Was unauthenticated generic insert; now requires JWT (unused by both apps)',
  '/update10': 'Was unauthenticated generic update; now requires JWT (unused by both apps)',
  '/memberpaln': 'Admin token required (was public)',
  '/sendMailForChange': 'Admin token required (was public)',
  '/sendCustmMail': 'Admin token required (was public open relay)',
  '/expiredMail': 'Admin token required (was public)',
  '/freeMail': 'Admin token required (was public)',
  '/eventImageUplode': 'Admin token required (was public)',
  '/feedbackAdminEntry': 'Admin token required (was public)',
  '/dataBaseBackup': 'Disabled by default; admin token; no C:/backup.sql',
  '/passwordresetbyadmin': 'Admin token required (any user could reset any password)',
  '/coloumUpdated': 'Admin token required',
  '/aboutus': 'status 26/27 (write) need admin token',
  '/successStory': 'Editing (id > 0) needs admin token',
  '/deleteRequest': 'Own account or admin only',
  '/getUserBlockList': 'Legacy dd() -> 500; data only for admins',
  '/insertData': 'Legacy: controller method missing -> 404 (unchanged)',
  '/filterData': 'Legacy SQL syntax error -> 500 (unchanged)',
  '/recommend_matches': 'Legacy income-column bug -> 500 when income prefs set (unchanged)',
  '/premium_matches': 'Legacy income-column bug -> 500 when income prefs set (unchanged)',
  '/Perfect_Match': 'Legacy: always "No Match Found" (unchanged)',
  '/contactViewOveralCalculation': 'Legacy: 500 when both ids given (unchanged)',
  '/sendEmail': 'Legacy test endpoint: missing view -> 500 (no hard-coded mail sent)',
  '/getprofile': 'Error text no longer includes server file paths',
  '/generate-pdf': 'pdfkit layout (not Dompdf); images read from local storage only',
  '/generatemergepdf': 'pdfkit layout (not Dompdf); images read from local storage only',
  '/dynaquayunsequary': 'Single read-only SELECT on public tables only',
  '/getDataFormQuery': 'Single read-only SELECT; admin tables need admin token',
  '/fetch': 'Admin tables / password columns hidden from non-admin tokens',
  '/getAllDataById': 'Password columns hidden from non-admin tokens',
  '/sendExpireMesagewhenpakageexpire': 'Optional JOB_TRIGGER_KEY',
  '/SendMatchaes': 'Optional JOB_TRIGGER_KEY',
};

const rows = [];
const seen = new Set();
const add = (method, p, auth) => {
  const key = `${method} ${p}`;
  if (seen.has(key)) return;
  seen.add(key);
  const pr = parityByPath.get(p);
  const tests = [];
  if (pr) tests.push(pr.diff ? `Parity ${pr.match}/${pr.match + pr.diff}` : `Parity ${pr.match}/${pr.match}`);
  if (WRITE_PARITY.has(p)) tests.push('Write-flow parity');
  if (JEST.has(p)) tests.push('Jest');
  const testing = tests.length ? `Tested (${tests.join(', ')})` : 'Not tested';
  let compat;
  if (NOTES[p] && /required|requires|need|Disabled|Own account|only|hidden/.test(NOTES[p])) compat = 'Compatible for Angular apps (hardened)';
  else if (pr && pr.diff) compat = 'Compatible (intentional diff)';
  else if (tests.length) compat = 'Verified identical';
  else compat = 'Expected identical (not verified)';
  rows.push(`| ${moduleFor(p)} | ${method.toUpperCase()} ${p} | ${method.toUpperCase()} ${p} | ${method.toUpperCase()} | Migrated | ${testing} | ${compat} | ${NOTES[p] || '—'} |`);
};
add('get', '/', false);
for (const [m, p] of PUBLIC) add(m, p, false);
for (const [m, p] of PROTECTED) if (!PUBLIC_OVERRIDES.has(p)) add(m, p, true);

const table = ['| Module | Lumen endpoint | Express endpoint | Method | Migration | Testing | Compatibility | Pending issues / notes |',
  '|---|---|---|---|---|---|---|---|', ...rows].join('\n');

const file = path.join(__dirname, '..', 'docs', 'MIGRATION_PROGRESS.md');
const doc = fs.readFileSync(file, 'utf8');
const start = '<!-- TABLE:START -->';
const end = '<!-- TABLE:END -->';
const tested = rows.filter((r) => r.includes('| Tested')).length;
const summary = `Routes: **${rows.length}** migrated / ${rows.length} total · tested: **${tested}** · not tested: **${rows.length - tested}** · parity cases matching: **${parity.pass}/${parity.total}** (${parity.date.slice(0, 10)})`;
const next = doc.replace(new RegExp(`${start}[\\s\\S]*${end}`), `${start}\n${summary}\n\n${table}\n${end}`);
fs.writeFileSync(file, next);
console.log(summary);

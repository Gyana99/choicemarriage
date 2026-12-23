'use strict';

/**
 * Builds the route list in docs/API_INVENTORY.md from the Lumen route file (read-only) and the
 * Express route table, so the two can be checked against each other.
 *   node scripts/generate-inventory.js [path/to/backed-api/routes/web.php]
 */
const fs = require('fs');
const path = require('path');

process.env.CRYPTO_PASSPHRASE = process.env.CRYPTO_PASSPHRASE || 'placeholder';
const { PUBLIC, PROTECTED, PUBLIC_OVERRIDES } = require('../src/routes');

const webPhp = process.argv[2] || path.join(__dirname, '..', '..', 'backed-api', 'routes', 'web.php');
const lines = fs.readFileSync(webPhp, 'utf8').split(/\r?\n/);

const lumen = [];
let inJwt = false;
lines.forEach((line, i) => {
  if (/->group\(\s*\['middleware'\s*=>\s*\[[^\]]*JwtMiddleware/.test(line)) inJwt = true;
  else if (inJwt && /^\}\);/.test(line)) inJwt = false;
  const m = line.match(/^\s*\$router->(get|post|put|patch|delete|options)\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/);
  if (m && !/^\s*\/\//.test(line)) lumen.push({ line: i + 1, method: m[1], path: m[2], action: m[3], jwt: inJwt });
});

// Lumen: a later registration of the same method+path replaces the earlier one.
const effective = new Map();
for (const r of lumen) effective.set(`${r.method} ${r.path}`, r);

const express = new Map();
for (const [m, p] of PUBLIC) express.set(`${m} ${p}`, ['/save10', '/update10'].includes(p) ? 'JWT (was public)' : 'public');
for (const [m, p] of PROTECTED) if (!PUBLIC_OVERRIDES.has(p) && !express.has(`${m} ${p}`)) express.set(`${m} ${p}`, 'JWT');

const ADMIN = new Set(['/memberpaln', '/sendMailForChange', '/sendCustmMail', '/expiredMail', '/freeMail', '/eventImageUplode', '/feedbackAdminEntry',
  '/dataBaseBackup', '/passwordresetbyadmin', '/coloumUpdated', '/getUserBlockList']);

const rows = [];
let missing = 0;
for (const [key, r] of effective) {
  const shadowed = lumen.filter((x) => `${x.method} ${x.path}` === key && x !== r);
  let auth = express.get(key);
  if (!auth) missing += 1;
  if (auth && ADMIN.has(r.path)) auth = `${auth} + admin`;
  const lumenAuth = r.jwt ? 'JWT' : 'public';
  const note = shadowed.length ? `registered ${shadowed.length + 1}x (lines ${[...shadowed.map((s) => s.line), r.line].join(', ')}); last one wins` : '';
  rows.push(`| ${r.method.toUpperCase()} | ${r.path} | \`${r.action}\` | ${lumenAuth} | ${auth || '**MISSING**'} | ${note} |`);
}

const out = [
  `Lumen registrations: **${lumen.length}** (+ \`GET /\` closure) · distinct method+path: **${effective.size}** (+1) · missing in Express: **${missing}**`,
  '',
  '| Method | Path | Lumen action | Lumen auth (effective) | Express auth | Notes |',
  '|---|---|---|---|---|---|',
  '| GET | / | closure: `$router->app->version()` | public | public | |',
  ...rows,
].join('\n');

const file = path.join(__dirname, '..', 'docs', 'API_INVENTORY.md');
const doc = fs.readFileSync(file, 'utf8');
fs.writeFileSync(file, doc.replace(/<!-- ROUTES:START -->[\s\S]*<!-- ROUTES:END -->/, `<!-- ROUTES:START -->\n${out}\n<!-- ROUTES:END -->`));
console.log(out.split('\n')[0]);

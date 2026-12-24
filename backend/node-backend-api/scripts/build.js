'use strict';

/**
 * Production build: there is nothing to compile, so "build" means
 *   1. regenerate docs/openapi.json from the routes,
 *   2. check every source file parses,
 *   3. copy only what the server needs (code + database/migrations) into dist/patrabibaha-api/,
 *   4. pack it as dist/patrabibaha-api-<version>-<timestamp>.zip (Windows) or .tar.gz,
 *      ready to upload (cPanel File Manager → Extract, then "Run NPM Install").
 * Never included: .env, node_modules, logs, uploads, backups, tests.
 *
 *   npm run build
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const dist = path.join(root, 'dist');
const out = path.join(dist, 'patrabibaha-api');

// database/migrations ships with the code: a release whose SQL is left behind answers 500 on every
// endpoint that needs the new schema (src/config/schemaCheck.js logs which one at startup).
const INCLUDE = ['src', 'database/migrations', 'scripts/backup-database.js', 'scripts/central-sync-site.js', 'scripts/generate-openapi.js', 'docs/openapi.json', 'docs/DEPLOYMENT_GUIDE.md', 'docs/integration',
  'package.json', 'package-lock.json', '.env.example', 'README.md'];
const SKIP = /(^|[\\/])(\.env|node_modules|logs|uploads|backups)([\\/]|$)/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

// 1. OpenAPI
for (const f of ['generate-openapi.js', 'generate-integration-docs.js']) execFileSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' });

// 2. syntax check
let checked = 0;
for (const f of walk(path.join(root, 'src')).filter((f) => f.endsWith('.js'))) {
  execFileSync(process.execPath, ['--check', f]);
  checked += 1;
}
console.log(`Syntax OK: ${checked} files in src/`);

// 3. copy
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let files = 0;
for (const item of INCLUDE) {
  const src = path.join(root, item);
  if (!fs.existsSync(src)) throw new Error(`Missing ${item}`);
  const list = fs.statSync(src).isDirectory() ? walk(src) : [src];
  for (const f of list) {
    const rel = path.relative(root, f);
    if (SKIP.test(rel)) continue;
    const dest = path.join(out, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(f, dest);
    files += 1;
  }
}
for (const d of ['logs', 'uploads']) {
  fs.mkdirSync(path.join(out, d), { recursive: true });
  fs.writeFileSync(path.join(out, d, '.gitkeep'), '');
}
// production start file for Passenger / pm2 (same as npm start)
fs.writeFileSync(path.join(out, 'app.js'), "'use strict';\n// Entry point for hosts that expect app.js (cPanel / Passenger).\nrequire('./src/server');\n");
console.log(`Copied ${files} files to ${path.relative(root, out)}`);

// 4. archive
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
const base = `patrabibaha-api-${pkg.version}-${stamp}`;
let archive;
if (process.platform === 'win32') {
  archive = path.join(dist, `${base}.zip`);
  // Windows 10+ ships bsdtar, which writes zip with -a
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', archive, '-C', dist, 'patrabibaha-api']);
} else {
  archive = path.join(dist, `${base}.tar.gz`);
  execFileSync('tar', ['-czf', archive, '-C', dist, 'patrabibaha-api']);
}
console.log(`Package: ${path.relative(root, archive)} (${Math.round(fs.statSync(archive).size / 1024)} KB)`);

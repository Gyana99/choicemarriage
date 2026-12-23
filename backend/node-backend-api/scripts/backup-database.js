'use strict';

/**
 * Timestamped mysqldump of DB_DATABASE into DB_BACKUP_DIR (default ./backups, git-ignored).
 * Never overwrites an existing file. The password is passed via MYSQL_PWD, not the command line.
 *
 *   npm run db:backup
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../src/config/environment');

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
fs.mkdirSync(config.backup.dir, { recursive: true });
const file = path.join(config.backup.dir, `${config.db.database}_${stamp}.sql`);
if (fs.existsSync(file)) {
  console.error(`Refusing to overwrite ${file}`);
  process.exit(1);
}
const args = [`--host=${config.db.host}`, `--port=${config.db.port}`, `--user=${config.db.user}`, '--single-transaction', '--routines',
  '--max_allowed_packet=512M', `--result-file=${file}`, config.db.database];
const child = spawn(config.backup.mysqldumpPath, args, { env: { ...process.env, MYSQL_PWD: config.db.password }, stdio: ['ignore', 'inherit', 'inherit'] });
child.on('error', (e) => {
  console.error(`mysqldump could not start (${e.message}). Set MYSQLDUMP_PATH, e.g. C:/xampp/mysql/bin/mysqldump.exe`);
  process.exit(1);
});
child.on('close', (code) => {
  if (code === 0) console.log(`Backup written: ${file} (${fs.statSync(file).size} bytes)`);
  process.exit(code);
});

'use strict';

/**
 * Central, validated application configuration.
 *
 * Every value comes from the environment (.env in development). Nothing secret is
 * hard-coded here; see .env.example for the full list and the Lumen keys they map from.
 */
const path = require('path');
const dotenv = require('dotenv');

const ROOT_DIR = path.resolve(__dirname, '..', '..');

if (process.env.NODE_ENV !== 'test' || process.env.LOAD_DOTENV_IN_TEST === 'true') {
  dotenv.config({ path: process.env.DOTENV_PATH || path.join(ROOT_DIR, '.env'), quiet: true });
}

function str(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v === null ? fallback : String(v);
}

function int(name, fallback) {
  const v = parseInt(process.env[name], 10);
  return Number.isFinite(v) ? v : fallback;
}

function bool(name, fallback = false) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function list(name, fallback = []) {
  const v = process.env[name];
  if (!v) return fallback;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

function resolvePath(p) {
  if (!p) return p;
  return path.isAbsolute(p) ? p : path.resolve(ROOT_DIR, p);
}

const nodeEnv = str('NODE_ENV', 'development');

const config = {
  rootDir: ROOT_DIR,
  env: nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: int('PORT', 3000),
  host: str('HOST', '0.0.0.0'),
  /** Path prefix the API is mounted under (e.g. "/backend-api/public" on shared hosting). */
  basePath: str('BASE_PATH', '').replace(/\/+$/, ''),
  trustProxy: str('TRUST_PROXY', 'loopback'),

  appUrl: str('APP_URL', 'http://localhost:3000'),
  frontendUrl: str('FRONTEND_URL', 'http://localhost:4200'),
  /** Timezone PHP used for date() (Lumen APP_TIMEZONE). */
  appTimezone: str('APP_TIMEZONE', 'UTC'),

  db: {
    host: str('DB_HOST', '127.0.0.1'),
    port: int('DB_PORT', 3306),
    database: str('DB_DATABASE', ''),
    user: str('DB_USERNAME', ''),
    password: str('DB_PASSWORD', ''),
    connectionLimit: int('DB_POOL_LIMIT', 10),
    /** Same session settings Lumen applied (config/database.php: strict=true, timezone=+00:00). */
    timezone: str('DB_TIMEZONE', '+00:00'),
    strict: bool('DB_STRICT_MODE', true),
    charset: str('DB_CHARSET', 'utf8mb4'),
    collation: str('DB_COLLATION', 'utf8mb4_unicode_ci'),
  },

  jwt: {
    secret: str('JWT_SECRET', ''),
    /** Lumen issued 12 hour tokens (Carbon::now()->addHours(12)). */
    expiresInHours: int('JWT_EXPIRES_IN_HOURS', 12),
    /**
     * Lumen put the plain-text password inside every login token. Keep false (recommended):
     * nothing in either Angular app reads that claim.
     */
    includePasswordClaim: bool('JWT_INCLUDE_PASSWORD_CLAIM', false),
    cookieSecure: bool('AUTH_COOKIE_SECURE', true),
  },

  /** Passphrase shared with the Angular apps for the CryptoJS AES envelope ({ct, iv, s}). */
  cryptoPassphrase: str('CRYPTO_PASSPHRASE', ''),

  /** Legacy admin "first/second password" gate (config/constant.php FIRSTPASS / SENDPASS). */
  adminGate: {
    first: str('ADMIN_GATE_FIRST_PASS', ''),
    second: str('ADMIN_GATE_SECOND_PASS', ''),
  },

  uploads: {
    /** Same directory Lumen wrote to (FILE_UPLOAD_PATH="../../storage" relative to backed-api/public). */
    path: resolvePath(str('UPLOAD_PATH', 'uploads')),
    maxFileSizeBytes: int('UPLOAD_MAX_FILE_SIZE_MB', 5) * 1024 * 1024,
    maxBodySize: str('MAX_BODY_SIZE', '25mb'),
    /** Serve the upload folder at /storage (public folders only, see SECURITY_REPORT.md). */
    serveStatic: bool('SERVE_UPLOADS', true),
    /** Allow private document folders (idproof, paymentslip, horoscope) to be served only with a valid JWT. */
    privateFolders: list('PRIVATE_UPLOAD_FOLDERS', ['idproof', 'paymentslip', 'horoscope']),
    /**
     * Public address of UPLOAD_PATH, used for absolute links (e-mail logos, social sharing image).
     * In production this is usually the Apache-served folder, e.g. https://example.com/storage/.
     */
    publicUrl: str('PUBLIC_STORAGE_URL', '') || `${str('APP_URL', 'http://localhost:3000').replace(/\/+$/, '')}/storage/`,
  },

  branding: {
    /** Seconds the branding settings stay cached in memory (a save clears the cache at once). */
    cacheSeconds: int('BRANDING_CACHE_SECONDS', 60),
    /** Largest logo / favicon upload in KB. */
    maxUploadKb: int('BRANDING_MAX_UPLOAD_KB', 2048),
    /** SVG logos are refused unless this is true; when allowed they are sanitised first. */
    allowSvg: bool('BRANDING_ALLOW_SVG', false),
  },

  /**
   * Copy of every new registration to a second site (e.g. choicemarriage.com) through that site's
   * existing API: POST <apiUrl>addUserDataFirstApi10 (registration with our profile ID) and
   * addUserDataSecondApi (name / date of birth changed in registration step 2).
   * Off unless MEMBER_SYNC_ENABLED=true.
   */
  memberSync: {
    enabled: bool('MEMBER_SYNC_ENABLED', false),
    apiUrl: str('MEMBER_SYNC_API_URL', 'https://choicemarriage.com/backend-api/public/').replace(/\/*$/, '/'),
    /** Stored in data_come_from on the other site so its admins see where the member registered (default FRONTEND_URL). */
    source: str('MEMBER_SYNC_SOURCE', ''),
    timeoutSeconds: Math.max(5, int('MEMBER_SYNC_TIMEOUT_SECONDS', 20)),
    pollSeconds: Math.max(10, int('MEMBER_SYNC_POLL_SECONDS', 30)),
    maxAttempts: Math.max(1, int('MEMBER_SYNC_MAX_ATTEMPTS', 6)),
  },

  /**
   * Central ChoiceMarriage sync of approvals and approved updates (src/services/centralSync/).
   * The same code on every website; only these values differ per deployment.
   *   sender:   this website's stable id (never the domain) and its API key at the central platform
   *   receiver: CENTRAL_RECEIVER_ENABLED=true only on the central platform itself
   */
  centralSync: {
    enabled: bool('CENTRAL_SYNC_ENABLED', false),
    siteId: str('CENTRAL_SYNC_SITE_ID', '').trim(),
    apiBaseUrl: str('CENTRAL_API_BASE_URL', '').trim().replace(/\/*$/, '/'),
    apiKey: str('CENTRAL_API_KEY', ''),
    timeoutMs: Math.max(2000, int('CENTRAL_SYNC_TIMEOUT_MS', 30000)),
    maxRetries: Math.max(1, int('CENTRAL_SYNC_MAX_RETRIES', 5)),
    pollSeconds: Math.max(5, int('CENTRAL_SYNC_POLL_SECONDS', 30)),
    /** Largest file sent with an event (photos, documents); larger files are reported, not sent. */
    maxFileBytes: Math.max(1, int('CENTRAL_SYNC_MAX_FILE_MB', 5)) * 1024 * 1024,
    receiverEnabled: bool('CENTRAL_RECEIVER_ENABLED', false),
  },

  /**
   * One-way integration API for child websites (/v1/integration, docs/integration/). Child website ->
   * ChoiceMarriage only; true only on ChoiceMarriage itself.
   */
  integration: {
    enabled: bool('INTEGRATION_API_ENABLED', false),
    /** Refuse plain HTTP. */
    requireHttps: bool('INTEGRATION_REQUIRE_HTTPS', nodeEnv === 'production'),
    /** Requests per child website and minute. */
    ratePerMinute: Math.max(1, int('INTEGRATION_RATE_PER_MINUTE', 300)),
    /** Requests with wrong credentials per address and minute. */
    failedAuthPerMinute: Math.max(1, int('INTEGRATION_FAILED_AUTH_PER_MINUTE', 20)),
    /** Photos in one registration request. */
    maxRegistrationPhotos: Math.max(1, int('INTEGRATION_MAX_REGISTRATION_PHOTOS', 6)),
    /** Events in one POST /events/batch. */
    maxBatchEvents: Math.max(1, int('INTEGRATION_MAX_BATCH_EVENTS', 50)),
    /** Raw ID proofs, salary slips and horoscope files. Off: only their verification status is taken. */
    acceptDocuments: bool('INTEGRATION_ACCEPT_DOCUMENTS', false),
    /** Password hashes. Off: a synchronized member sets a password here through "Forgot password". */
    acceptPasswords: bool('INTEGRATION_ACCEPT_PASSWORDS', false),
  },


  cors: {
    /** Development convenience: accept any http://localhost:<port> origin. Never in production. */
    allowLocalhost: nodeEnv !== 'production' && bool('CORS_ALLOW_LOCALHOST', true),
    /** Lumen CorsMiddleware allow-list; other origins received "*" (no credentials). */
    origins: list('CORS_ORIGINS', [
      'http://localhost:4200',
      'http://localhost:52418',
      'http://localhost:54225',
      'http://localhost:64590',
      'http://localhost:60845',
      'http://localhost:52308',
      'http://localhost:65278',
      'http://localhost:52502'
    ]),
  },

  rateLimit: {
    loginWindowMs: int('LOGIN_RATE_WINDOW_MINUTES', 15) * 60 * 1000,
    loginMax: int('LOGIN_RATE_MAX', 20),
    apiWindowMs: int('API_RATE_WINDOW_MINUTES', 1) * 60 * 1000,
    apiMax: int('API_RATE_MAX', 600),
    /** Password reset: requests and token checks per address, inside the login window. */
    resetMax: int('RESET_RATE_MAX', 10),
  },

  mail: {
    /** Master switch: false = no e-mail of any kind leaves the server. */
    enabled: bool('MAIL_ENABLED', true),
    /** smtp | log  — "log" never sends (default outside production). MAIL_MAILER is the older name. */
    mailer: str('MAIL_DRIVER') || str('MAIL_MAILER') || (nodeEnv === 'production' ? 'smtp' : 'log'),
    host: str('MAIL_HOST', ''),
    port: int('MAIL_PORT', 587),
    username: str('MAIL_USER') || str('MAIL_USERNAME'),
    password: str('MAIL_PASSWORD', ''),
    /** true = TLS from the first byte (port 465); false = plain connection upgraded with STARTTLS (587 / 2525). */
    secure: bool('MAIL_SECURE', int('MAIL_PORT', 587) === 465 || str('MAIL_ENCRYPTION') === 'ssl'),
    /** tls = refuse to send unless STARTTLS succeeds (only used when secure is false). */
    encryption: str('MAIL_ENCRYPTION', 'tls'),
    fromAddress: str('MAIL_FROM_ADDRESS', 'info@choicemarriage.com'),
    fromName: str('MAIL_FROM_NAME', 'choicemarriage'),
    /** Test mode sends EVERY message to testRecipient. On by default outside production. */
    testMode: bool('MAIL_TEST_MODE', nodeEnv !== 'production'),
    testRecipient: str('MAIL_TEST_RECIPIENT', ''),
    /** Public site used inside e-mails (Lumen hard-coded https://choicemarriage.com/). */
    publicSiteUrl: str('MAIL_ASSET_BASE_URL', 'https://choicemarriage.com/'),
    teamName: str('MAIL_TEAM_NAME', 'choicemarriage'),
    /** Branding of the notification e-mails (src/templates/email). */
    brandName: 'Patarabibaha',
    logoUrl: str('MAIL_LOGO_URL') || 'https://patarabibaha.com/assets/img/brand/patarabibaha-logo.png',
    supportEmail: str('MAIL_SUPPORT_EMAIL', ''),

    /**
     * One switch per notification. The four new ones stay off until they are set, so deploying the
     * code cannot start mailing members by itself; password reset existed before and stays on.
     */
    notifications: {
      registration: bool('MAIL_REGISTRATION_ENABLED', false),
      forgot_password: bool('MAIL_FORGOT_PASSWORD_ENABLED', true),
      profile_like: bool('MAIL_PROFILE_LIKE_ENABLED', false),
      new_message: bool('MAIL_NEW_MESSAGE_ENABLED', false),
      profile_view: bool('MAIL_PROFILE_VIEW_ENABLED', false),
    },
    profileViewCooldownHours: int('MAIL_PROFILE_VIEW_COOLDOWN_HOURS', 24),
    messageCooldownMinutes: int('MAIL_MESSAGE_COOLDOWN_MINUTES', 15),
    resetTokenExpiryMinutes: int('MAIL_RESET_TOKEN_EXPIRY_MINUTES', 15),
    /** Reset e-mails per account and hour (the per-address limit is RESET_RATE_MAX). */
    resetMaxPerHour: int('MAIL_RESET_MAX_PER_HOUR', 3),
    maxAttempts: int('MAIL_MAX_ATTEMPTS', 4),
    queuePollSeconds: Math.max(5, int('MAIL_QUEUE_POLL_SECONDS', 30)),
    /** Hold back like / message / view e-mails after this many sends per hour (0 = no limit). */
    hourlyLimit: int('MAIL_HOURLY_LIMIT', 0),
  },

  jobs: {
    enabled: bool('ENABLE_SCHEDULED_JOBS', false),
    expiryCron: str('JOB_EXPIRY_MAIL_CRON', '0 9 * * *'),
    matchesCron: str('JOB_SEND_MATCHES_CRON', '0 10 * * 1'),
  },

  backup: {
    enabled: bool('ENABLE_DB_BACKUP_ENDPOINT', false),
    dir: resolvePath(str('DB_BACKUP_DIR', 'backups')),
    mysqldumpPath: str('MYSQLDUMP_PATH', 'mysqldump'),
  },

  security: {
    /** Tables the generic CRUD / query endpoints must never expose or modify for non-admin tokens. */
    adminOnlyTables: [
      ...list('ADMIN_ONLY_TABLES', ['admin', 'password_resets', 'apierror', 'email_notification_logs', 'success_story_by_user']),
      // website credentials, member mapping and sync history: whatever ADMIN_ONLY_TABLES says
      'sync_site', 'sync_member_map', 'sync_record_map', 'sync_inbox', 'sync_member_state', 'central_sync_outbox',
    ],
    /** Columns stripped from generic read results for non-admin tokens. */
    sensitiveColumns: list('SENSITIVE_COLUMNS', ['auth_password', 'password_created_by_admin', 'Password', 'user_otp']),
  },

  log: {
    level: str('LOG_LEVEL', nodeEnv === 'production' ? 'info' : 'debug'),
    dir: resolvePath(str('LOG_DIR', 'logs')),
    toFile: bool('LOG_TO_FILE', nodeEnv !== 'test'),
  },

  /** Mirror Lumen APP_DEBUG: include exception details in 500 responses. Never enable in production. */
  debug: bool('APP_DEBUG', false),
};

function assertConfig() {
  const missing = [];
  if (!config.jwt.secret) missing.push('JWT_SECRET');
  if (!config.db.database) missing.push('DB_DATABASE');
  if (!config.cryptoPassphrase) missing.push('CRYPTO_PASSPHRASE');
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

module.exports = config;
module.exports.assertConfig = assertConfig;

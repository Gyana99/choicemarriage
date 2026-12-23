'use strict';

/**
 * Startup check for schema the code depends on but that only exists after a migration.
 * A missing column or table makes the membership endpoints answer 500 "ERROR" (the member
 * profile page then cannot open any profile), so each one is reported by name at startup.
 * Read-only: looks at information_schema, never changes the database.
 */
const db = require('./database');
const logger = require('../utils/logger');

const REQUIRED = [
  {
    table: 'user_activities_for_view_profile',
    column: 'photo_viewed',
    migration: 'database/migrations/20261219_membership_activity.sql',
    feature: 'opening member profiles (/membership/profileView) and photo-view checks',
  },
  {
    table: 'kundali_request',
    column: null,
    migration: 'database/migrations/20261219_kundali_request.sql',
    feature: 'Request for Kundali and the kundali_request plan check',
  },
  {
    table: 'website_branding_settings',
    column: null,
    migration: 'database/migrations/20261219_website_branding.sql',
    feature: 'saving Website Branding (until then the built-in default branding is used)',
  },
  {
    table: 'profile_photo_watermark',
    column: null,
    migration: 'database/migrations/20261219_website_branding.sql',
    feature: 'server-side profile-photo watermarks',
  },
  {
    table: 'member_sync_queue',
    column: null,
    migration: 'database/migrations/20261220_member_sync_queue.sql',
    feature: 'copying new registrations to the other site (MEMBER_SYNC_ENABLED)',
    only: () => require('./environment').memberSync.enabled,
  },
  {
    table: 'sync_member_map',
    column: 'credential_ref',
    migration: 'database/migrations/20261226_integration_api.sql',
    feature: 'the integration API for child websites (INTEGRATION_API_ENABLED)',
    only: () => require('./environment').integration.enabled,
  },
  {
    table: 'sync_inbox',
    column: 'payload_hash',
    migration: 'database/migrations/20261226_integration_api.sql',
    feature: 'the integration API for child websites (INTEGRATION_API_ENABLED)',
    only: () => require('./environment').integration.enabled,
  },
  {
    table: 'sync_member_map',
    column: 'id_proof_status',
    migration: 'database/migrations/20261228_integration_verification.sql',
    feature: 'the verification status of the integration API (INTEGRATION_API_ENABLED)',
    only: () => require('./environment').integration.enabled,
  },
  {
    table: 'use_id_upload',
    column: 'review_status',
    migration: 'database/migrations/20261221_approval_review.sql',
    feature: 'the integration API for child websites (INTEGRATION_API_ENABLED)',
    only: () => require('./environment').integration.enabled,
  },
  {
    table: 'success_story_by_user',
    column: 'review_status',
    migration: 'database/migrations/20261220_success_story_review.sql',
    feature: 'rejecting success stories, and the success stories of child websites',
  },
  {
    table: 'user_delete_request',
    column: 'review_status',
    migration: 'database/migrations/20261220_delete_request_review.sql',
    feature: 'rejecting delete requests, and the delete requests of child websites',
  },
];

/** @returns {Promise<Array<{table:string,column:string|null,migration:string,feature:string}>>} missing items */
async function missingSchema() {
  const missing = [];
  for (const item of REQUIRED) {
    if (item.only && !item.only()) continue;
    const rows = item.column
      ? await db.query(
        'SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1',
        [item.table, item.column]
      )
      : await db.query(
        'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
        [item.table]
      );
    if (!rows.length) missing.push(item);
  }
  return missing;
}

/** Logs one error per missing item (never throws: the API still starts). */
async function reportMissingSchema() {
  try {
    const missing = await missingSchema();
    for (const m of missing) {
      const what = m.column ? `column ${m.table}.${m.column}` : `table ${m.table}`;
      logger.error(`[schema] ${what} is missing: ${m.feature} will fail with 500. Run ${m.migration}`);
    }
    return missing;
  } catch (e) {
    logger.warn(`[schema] check skipped: ${e.code || e.message}`);
    return [];
  }
}

module.exports = { REQUIRED, missingSchema, reportMissingSchema };

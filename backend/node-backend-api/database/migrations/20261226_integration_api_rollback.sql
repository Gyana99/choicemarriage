-- Rollback of 20261226_integration_api.sql (ChoiceMarriage database only).
-- Set INTEGRATION_API_ENABLED=false and restart the API first, and take a backup.
--
-- Members, photos and documents already received stay in the normal member tables. What is lost: which
-- child website each member came from, the original user ids, the file ids, the history and the API keys.
-- After this a child website cannot update the members it sent earlier.
--
-- If the older central sync (20261223_central_sync_receiver.sql) is also in use on this database, run
-- only PART A. Otherwise run both parts.

-- PART A: columns added by the integration API
ALTER TABLE `sync_inbox`
  DROP INDEX IF EXISTS `idx_sync_inbox_received`,
  DROP COLUMN IF EXISTS `source_record_id`,
  DROP COLUMN IF EXISTS `payload_hash`,
  DROP COLUMN IF EXISTS `http_status`,
  DROP COLUMN IF EXISTS `error_code`,
  DROP COLUMN IF EXISTS `attempts`,
  DROP COLUMN IF EXISTS `updated_at`;
ALTER TABLE `sync_member_map`
  DROP COLUMN IF EXISTS `consent_profile`,
  DROP COLUMN IF EXISTS `consent_documents`,
  DROP COLUMN IF EXISTS `consent_at`,
  DROP COLUMN IF EXISTS `credential_ref`,
  DROP COLUMN IF EXISTS `credential_state`,
  DROP COLUMN IF EXISTS `last_sync_at`,
  DROP COLUMN IF EXISTS `site_status`,
  DROP COLUMN IF EXISTS `site_hidden`;
ALTER TABLE `sync_site`
  DROP COLUMN IF EXISTS `key_hint`,
  DROP COLUMN IF EXISTS `last_used_at`;

-- PART B: the tables themselves. Remove the leading "-- " to run it.
-- DROP TABLE IF EXISTS `sync_member_state`;
-- DROP TABLE IF EXISTS `sync_inbox`;
-- DROP TABLE IF EXISTS `sync_record_map`;
-- DROP TABLE IF EXISTS `sync_member_map`;
-- DROP TABLE IF EXISTS `sync_site`;

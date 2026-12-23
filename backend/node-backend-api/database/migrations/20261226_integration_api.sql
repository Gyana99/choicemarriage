-- ============================================================================
-- One-way integration API: child matrimonial websites -> ChoiceMarriage.
-- Run on the ChoiceMarriage database only. Never on a child website.
--
-- Uses the sync_* tables of 20261223_central_sync_receiver.sql. That file does not have to be run
-- first: the same tables are created here when they are missing, then the columns the REST API needs
-- are added. No existing member, membership or payment table is changed.
--
--   sync_site          child websites: site id, name, hashed API key, on / off
--   sync_member_map    (website, original user id) -> ChoiceMarriage user id, consent, credential state
--   sync_record_map    (website, kind, original file id) -> ChoiceMarriage row, file checksum
--   sync_inbox         every event received: duplicate protection and the sync history
--   sync_member_state  last applied record version per member and kind of data
--
-- Needs 20261221_approval_review.sql (review_status columns). MariaDB 10.0.2+.
-- Additive and safe to run more than once. Rollback: 20261226_integration_api_rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS `sync_site` (
  `site_id` varchar(64) NOT NULL,
  `name` varchar(100) NOT NULL,
  `domain` varchar(190) DEFAULT NULL COMMENT 'informational; never used to identify the site',
  `admin_domain` varchar(190) DEFAULT NULL,
  `api_base_url` varchar(190) DEFAULT NULL COMMENT 'the website backend, informational',
  `legacy_sources` varchar(500) DEFAULT NULL COMMENT 'comma list of data_come_from values the old registration copy stored for this site',
  `key_hash` char(64) NOT NULL COMMENT 'SHA-256 of the API key (the key itself is shown once when created)',
  `status` varchar(20) NOT NULL DEFAULT 'active' COMMENT 'active | disabled',
  `sync_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `allowed_events` varchar(500) DEFAULT NULL COMMENT 'comma list; NULL = all event types',
  `allow_create` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'may create new central profiles',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`site_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `sync_member_map` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `site_id` varchar(64) NOT NULL,
  `source_member_id` varchar(100) NOT NULL,
  `central_member_id` varchar(45) NOT NULL,
  `how` varchar(20) NOT NULL DEFAULT 'created' COMMENT 'created | adopted (copied earlier by the old registration sync)',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sync_member_source` (`site_id`, `source_member_id`),
  UNIQUE KEY `uq_sync_member_central` (`central_member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `sync_record_map` (
  `site_id` varchar(64) NOT NULL,
  `kind` varchar(20) NOT NULL COMMENT 'photo | idproof | horoscope | salaryslip | story',
  `source_record_id` varchar(100) NOT NULL,
  `central_record_id` varchar(100) NOT NULL,
  `file_name` varchar(150) DEFAULT NULL,
  `file_sha256` char(64) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`site_id`, `kind`, `source_record_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `sync_inbox` (
  `site_id` varchar(64) NOT NULL,
  `event_id` char(36) NOT NULL,
  `event_type` varchar(40) NOT NULL,
  `version` bigint(20) unsigned NOT NULL,
  `source_member_id` varchar(100) NOT NULL,
  `central_member_id` varchar(45) DEFAULT NULL,
  `result` varchar(20) NOT NULL COMMENT 'applied | unchanged | stale | refused | conflict | failed',
  `message` varchar(255) DEFAULT NULL,
  `received_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`site_id`, `event_id`),
  KEY `idx_sync_inbox_member` (`site_id`, `source_member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `sync_member_state` (
  `site_id` varchar(64) NOT NULL,
  `source_member_id` varchar(100) NOT NULL,
  `data_group` varchar(60) NOT NULL,
  `last_version` bigint(20) unsigned NOT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`site_id`, `source_member_id`, `data_group`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE `sync_site`
  ADD COLUMN IF NOT EXISTS `key_hint` varchar(12) DEFAULT NULL COMMENT 'last characters of the key, to recognise it in the admin panel',
  ADD COLUMN IF NOT EXISTS `last_used_at` datetime DEFAULT NULL COMMENT 'last authenticated request';

ALTER TABLE `sync_member_map`
  ADD COLUMN IF NOT EXISTS `consent_profile` tinyint(1) NOT NULL DEFAULT 0 COMMENT 'member agreed to share the profile and photos',
  ADD COLUMN IF NOT EXISTS `consent_documents` tinyint(1) NOT NULL DEFAULT 0 COMMENT 'member agreed to share ID proof, salary slip and horoscope',
  ADD COLUMN IF NOT EXISTS `consent_at` datetime DEFAULT NULL COMMENT 'when the member agreed (UTC)',
  ADD COLUMN IF NOT EXISTS `credential_ref` char(64) DEFAULT NULL COMMENT 'SHA-256 of the password hash last written by the sync; differs from auth_user when the member changed the password here',
  ADD COLUMN IF NOT EXISTS `credential_state` varchar(20) DEFAULT NULL COMMENT 'synced | reset_required',
  ADD COLUMN IF NOT EXISTS `last_sync_at` datetime DEFAULT NULL COMMENT 'last applied event',
  ADD COLUMN IF NOT EXISTS `site_status` varchar(10) NOT NULL DEFAULT 'active' COMMENT 'active | inactive | deleted on the child website',
  ADD COLUMN IF NOT EXISTS `site_hidden` tinyint(1) NOT NULL DEFAULT 0 COMMENT '1 = hidden here by the child website, not by a ChoiceMarriage admin';

ALTER TABLE `sync_inbox`
  ADD COLUMN IF NOT EXISTS `source_record_id` varchar(100) DEFAULT NULL COMMENT 'original photo / document id',
  ADD COLUMN IF NOT EXISTS `payload_hash` char(64) DEFAULT NULL COMMENT 'SHA-256 of the request, to detect a reused event id',
  ADD COLUMN IF NOT EXISTS `http_status` smallint(5) unsigned DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `error_code` varchar(40) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `attempts` int(10) unsigned NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT NULL;

ALTER TABLE `sync_inbox`
  ADD INDEX IF NOT EXISTS `idx_sync_inbox_received` (`received_at`);

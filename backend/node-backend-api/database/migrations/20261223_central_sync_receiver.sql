-- ============================================================================
-- Central ChoiceMarriage sync – RECEIVER (only on the central platform's database).
--
-- sync_site          the websites allowed to send (tenant registry): stable site_id, name, domains,
--                    hashed API key, status, sync on/off, allowed events. A domain change is an
--                    update of this row only; the site_id and key stay.
-- sync_member_map    (site_id, source_member_id) -> central_member_id. One central profile per
--                    source member; a central profile belongs to one source member only.
-- sync_record_map    (site_id, kind, source_record_id) -> central record (photos, stories ...) and
--                    the file checksum, so a repeated event does not add a second photo.
-- sync_inbox         every event received (idempotency on site_id + event_id) and what was done.
-- sync_member_state  last applied event version per member and data group (older events cannot
--                    overwrite newer data).
-- Read by src/services/centralSync/receiver.js. Non-destructive, safe to run more than once.
-- Rollback: 20261223_central_sync_receiver_rollback.sql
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
  `kind` varchar(20) NOT NULL COMMENT 'photo | idproof | horoscope | story',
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
  `result` varchar(20) NOT NULL COMMENT 'applied | stale | refused | conflict',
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

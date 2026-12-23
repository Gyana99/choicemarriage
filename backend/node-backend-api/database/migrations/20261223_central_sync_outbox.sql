-- ============================================================================
-- Central ChoiceMarriage sync – OUTBOX (every website backend).
--
-- One row per successful business event (registration, approval, approved change, profile update)
-- that must reach the central platform. Written in the same database transaction as the change
-- itself (transactional outbox), sent by the background worker in src/services/centralSync/,
-- retried with back-off, never lost when the central platform is down or the admin closes the browser.
-- Read by src/services/centralSync/outbox.js. Non-destructive, safe to run more than once.
-- Rollback: 20261223_central_sync_outbox_rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS `central_sync_outbox` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT COMMENT 'also the event version: later events have higher ids',
  `event_id` char(36) NOT NULL COMMENT 'UUID sent to the central platform (idempotency key)',
  `event_type` varchar(40) NOT NULL,
  `event_version` smallint(5) unsigned NOT NULL DEFAULT 1 COMMENT 'payload format version',
  `site_id` varchar(64) NOT NULL COMMENT 'CENTRAL_SYNC_SITE_ID when the event was recorded',
  `user_id` varchar(100) NOT NULL COMMENT 'source member (profile id on this website)',
  `source_table` varchar(64) DEFAULT NULL,
  `source_id` varchar(100) DEFAULT NULL COMMENT 'source record (photo id, document id, story id, request id ...)',
  `snapshot` mediumtext DEFAULT NULL COMMENT 'JSON data captured at the event when it cannot be read later (e.g. deleted profile)',
  `status` varchar(20) NOT NULL DEFAULT 'pending' COMMENT 'pending | sent | failed | refused | conflict',
  `attempts` int(10) unsigned NOT NULL DEFAULT 0,
  `next_attempt_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_error` varchar(255) DEFAULT NULL,
  `central_member_id` varchar(100) DEFAULT NULL COMMENT 'central profile id answered by the central platform',
  `created_by` varchar(100) DEFAULT NULL COMMENT 'admin or member who made the change',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_central_sync_event` (`event_id`),
  KEY `idx_central_sync_due` (`status`, `next_attempt_at`),
  KEY `idx_central_sync_member` (`user_id`, `id`),
  KEY `idx_central_sync_source` (`source_table`, `source_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

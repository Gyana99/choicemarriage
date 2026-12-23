-- ============================================================================
-- Copy of new registrations to a second site (MEMBER_SYNC_* in .env), e.g. choicemarriage.com,
-- through that site's existing API (addUserDataFirstApi10 / addUserDataSecondApi).
--
-- One row per member waiting to be copied, or already copied. Read by
-- src/services/memberSyncService.js. Non-destructive and safe to run more than once.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `member_sync_queue` (
  `user_id` varchar(100) NOT NULL,
  `action` varchar(10) NOT NULL DEFAULT 'create' COMMENT 'create = new member there | update = name / date of birth changed',
  `status` varchar(20) NOT NULL DEFAULT 'pending' COMMENT 'pending | done | skipped | failed',
  `attempts` int(10) unsigned NOT NULL DEFAULT 0,
  `next_attempt_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_error` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  KEY `idx_member_sync_due` (`status`, `next_attempt_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

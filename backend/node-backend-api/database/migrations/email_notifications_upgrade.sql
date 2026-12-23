-- Outbox of the member notification e-mails (src/services/emailQueueService.js,
-- docs/EMAIL_NOTIFICATIONS.md): registration, password reset, like, message, profile view.
--
-- The original file was missing from the repository; this one was rebuilt from the queries in
-- emailQueueService.js. Rows hold ids and states only: no address, message text or reset token.
-- Adds one table, changes nothing else. Safe to run more than once.

CREATE TABLE IF NOT EXISTS `email_notification_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `recipient_user_id` varchar(100) NOT NULL COMMENT 'profile id (auth_user.auth_ID)',
  `sender_user_id` varchar(100) DEFAULT NULL COMMENT 'profile id of the member who liked / wrote / viewed',
  `notification_type` varchar(50) NOT NULL COMMENT 'registration | forgot_password | profile_like | new_message | profile_view',
  `event_reference_id` varchar(100) DEFAULT NULL COMMENT 'id of the like / message / view row',
  `status` varchar(20) NOT NULL DEFAULT 'pending' COMMENT 'pending | processing | sent | skipped | failed',
  `attempt_count` int(10) unsigned NOT NULL DEFAULT 0,
  `next_attempt_at` datetime NOT NULL DEFAULT current_timestamp(),
  `error_message` varchar(255) DEFAULT NULL COMMENT 'error code or skip reason',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `sent_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_email_log_due` (`status`, `next_attempt_at`),
  KEY `idx_email_log_limit` (`recipient_user_id`, `notification_type`, `sender_user_id`, `created_at`),
  KEY `idx_email_log_sent` (`sent_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

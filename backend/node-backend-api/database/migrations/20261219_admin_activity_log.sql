-- Admin activity log, shown as "Recent administrative activities" on the admin landing page.
-- One row per successful change an admin makes (save / update / delete, approvals, plan
-- activation, uploads, mails sent). Written by src/middleware/adminAudit.js.
-- Holds no member data: only the admin's id, the endpoint, the table touched and the
-- member profile id the change was about, when the request names one.
-- Until this table exists the backend simply writes nothing and the panel says so.
-- Safe to run more than once; changes no existing table or row.

CREATE TABLE IF NOT EXISTS `admin_activity_log` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `admin_user_id` varchar(100) NOT NULL COMMENT 'admin.UserId of the admin who acted',
  `admin_role` varchar(50) DEFAULT NULL,
  `action` varchar(100) NOT NULL COMMENT 'endpoint, e.g. /update or /userActivation',
  `action_type` varchar(50) DEFAULT NULL COMMENT 'type field of the request, e.g. Delete',
  `table_name` varchar(100) DEFAULT NULL,
  `target_user_id` varchar(100) DEFAULT NULL COMMENT 'member profile id the change was about',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_admin_activity_created` (`created_at`),
  KEY `idx_admin_activity_admin` (`admin_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

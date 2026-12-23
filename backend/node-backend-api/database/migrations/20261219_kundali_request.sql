-- Request for Kundali (member profile page).
-- The old site had only an empty "Send Request" placeholder, so there was no table for it.
-- One row per member pair: the UNIQUE key stops duplicate requests, also from parallel clicks.
-- status: 'pending' when sent. The page shows "View Kundali" once the member's Kundali is
-- approved (use_horoscope_upload.status = 1), so no other status is written today.
-- Safe to run more than once; changes no existing table or row.

CREATE TABLE IF NOT EXISTS `kundali_request` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `requested_by` varchar(100) NOT NULL COMMENT 'profile id of the member who asked (user_info.user_id)',
  `requested_to` varchar(100) NOT NULL COMMENT 'profile id of the member whose Kundali is asked for',
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_kundali_request_pair` (`requested_by`, `requested_to`),
  KEY `idx_kundali_request_to` (`requested_to`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

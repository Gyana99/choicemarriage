-- ============================================================================
-- Website branding (Admin → Settings → Website Branding)
--
-- One settings row (id = 1) holds the whole branding of the site, the admin panel, the e-mails,
-- the PDFs and the profile-photo watermark. Read by src/services/brandingService.js.
--
-- Non-destructive and safe to run more than once:
--   * only CREATE TABLE IF NOT EXISTS and INSERT IGNORE;
--   * no existing table, column or row is changed or removed;
--   * the first row is seeded from what the site uses today (published logo_table / watermark
--     image, social_media_links), so nothing changes visibly after the migration.
--
-- MySQL 5.7+ / MariaDB 10.2+ (XAMPP and cPanel). JSON columns are LONGTEXT + JSON_VALID so the
-- same file works on MariaDB, where JSON is an alias of LONGTEXT.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `website_branding_settings` (
  `id` tinyint(3) unsigned NOT NULL,
  -- A. General website information
  `website_name` varchar(150) NOT NULL DEFAULT '',
  `short_brand_name` varchar(60) NOT NULL DEFAULT '',
  `tagline` varchar(255) NOT NULL DEFAULT '',
  `website_url` varchar(255) NOT NULL DEFAULT '',
  `company_name` varchar(150) NOT NULL DEFAULT '',
  `copyright_text` varchar(255) NOT NULL DEFAULT '',
  `support_email` varchar(150) NOT NULL DEFAULT '',
  `contact_number` varchar(30) NOT NULL DEFAULT '',
  `whatsapp_number` varchar(30) NOT NULL DEFAULT '',
  `office_address` text DEFAULT NULL,
  `website_description` text DEFAULT NULL,
  -- B-F. Grouped settings (validated by the API before they are written)
  `logos_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`logos_json`)),
  `watermark_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`watermark_json`)),
  `pdf_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`pdf_json`)),
  `email_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`email_json`)),
  `seo_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`seo_json`)),
  `social_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '{}' CHECK (json_valid(`social_json`)),
  -- Bookkeeping
  `config_version` int(10) unsigned NOT NULL DEFAULT 1 COMMENT 'raised on every change; clients use it to drop cached settings',
  `updated_by` varchar(100) DEFAULT NULL COMMENT 'admin.UserId of the last editor',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Change history shown on the settings page (one row per save / reset).
CREATE TABLE IF NOT EXISTS `website_branding_history` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `config_version` int(10) unsigned NOT NULL,
  `action` varchar(30) NOT NULL COMMENT 'update | reset | regenerate-watermarks',
  `changed_sections` varchar(255) DEFAULT NULL,
  `snapshot_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL COMMENT 'settings after the change',
  `changed_by` varchar(100) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_branding_history_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Which profile photos carry which watermark. The original upload is kept in
-- <storage>/_originals/<file_name>; the public <storage>/<file_name> is the watermarked copy.
-- settings_hash tells whether a photo has to be redrawn after the watermark settings changed,
-- and stops a photo from ever being watermarked twice.
CREATE TABLE IF NOT EXISTS `profile_photo_watermark` (
  `file_name` varchar(255) NOT NULL,
  `settings_hash` char(40) NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'done' COMMENT 'done | plain | failed',
  `error` varchar(255) DEFAULT NULL,
  `processed_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`file_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ---------------------------------------------------------------------------
-- Seed: today's branding. Uses the logo / watermark currently published in the admin panel and
-- the contact + social links from social_media_links. Does nothing when row 1 already exists.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO `website_branding_settings`
  (`id`, `website_name`, `short_brand_name`, `tagline`, `website_url`, `company_name`, `copyright_text`,
   `support_email`, `contact_number`, `whatsapp_number`, `office_address`, `website_description`,
   `logos_json`, `watermark_json`, `pdf_json`, `email_json`, `seo_json`, `social_json`, `config_version`, `updated_by`)
SELECT
  1,
  'Patarabibaha',
  'Patarabibaha',
  'Find Your Perfect Life Partner',
  'https://patarabibaha.com',
  'Patarabibaha',
  'All rights reserved.',
  COALESCE((SELECT TRIM(s.gmail_id) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
  COALESCE((SELECT TRIM(s.phone_no) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
  COALESCE((SELECT TRIM(s.whatsapp_no) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
  '',
  'Patarabibaha is a trusted matrimony platform. Create your profile, search compatible brides and grooms, and connect with your life partner built on trust, tradition and compatibility.',
  JSON_OBJECT(
    'main', COALESCE((SELECT CONCAT('logo_image/', l.image) FROM logo_table l WHERE l.status = 1 ORDER BY l.id DESC LIMIT 1), ''),
    'mobile', '', 'admin', '', 'adminCollapsed', '', 'login', '', 'footer', '', 'email', '', 'pdf', '',
    'favicon', '', 'defaultMale', '', 'defaultFemale', ''
  ),
  JSON_OBJECT(
    'enabled', FALSE,
    'type', IF((SELECT COUNT(*) FROM watermark w WHERE w.status = 1) > 0, 'logo', 'text'),
    'text', 'Patarabibaha',
    'logo', COALESCE((SELECT CONCAT('watermark/', w.image) FROM watermark w WHERE w.status = 1 ORDER BY w.id DESC LIMIT 1), ''),
    'opacity', 0.35, 'fontSize', 36, 'fontColor', '#ffffff', 'logoSize', 22, 'rotation', -30, 'position', 'bottom-right'
  ),
  JSON_OBJECT(
    'headerLogo', '', 'websiteName', '', 'companyName', '', 'headerText', 'Matrimonial Bio-data',
    'footerText', 'Generated by Patarabibaha', 'watermarkType', 'none', 'watermarkText', 'Patarabibaha',
    'watermarkOpacity', 0.08, 'contactInfo', '', 'copyright', '', 'showPageNumbers', TRUE
  ),
  JSON_OBJECT(
    'headerLogo', '', 'senderName', '', 'headerText', '', 'footerContent', '', 'signature', 'Team Patarabibaha',
    'supportEmail', '', 'websiteUrl', '', 'contactNumber', '', 'copyright', '', 'buttonColor', '#bd263c', 'showSocialLinks', TRUE
  ),
  JSON_OBJECT(
    'title', 'Patarabibaha – Find Your Perfect Life Partner',
    'description', 'Patarabibaha is a trusted matrimony platform. Create your profile, search compatible brides and grooms, and connect with your life partner built on trust, tradition and compatibility.',
    'keywords', 'matrimony, matrimonial, marriage, bride, groom, Odisha matrimony, Patarabibaha',
    'ogTitle', 'Patarabibaha – Find Your Perfect Life Partner',
    'ogDescription', 'Begin your journey with Patarabibaha and discover meaningful connections built on trust, tradition and compatibility.',
    'ogImage', ''
  ),
  JSON_OBJECT(
    'facebook', COALESCE((SELECT TRIM(s.facebook_link) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
    'instagram', COALESCE((SELECT TRIM(s.insta_id) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
    'youtube', COALESCE((SELECT TRIM(s.youtub_link) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
    'linkedin', COALESCE((SELECT TRIM(s.linkedin_link) FROM social_media_links s ORDER BY s.id LIMIT 1), ''),
    'twitter', COALESCE((SELECT TRIM(s.twitter_link) FROM social_media_links s ORDER BY s.id LIMIT 1), '')
  ),
  1,
  'migration';

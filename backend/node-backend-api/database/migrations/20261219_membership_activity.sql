-- Membership activity validation and usage tracking (src/services/membershipService.js).
--
-- Packages, balances and activity history stay in the existing tables:
--   membership_plan       package limits (a value of -1 now means "unlimited", 0/NULL "not included")
--   plan_details          allocated counters, edited_plan_details remaining counters
--   user_plan_deatils     every activation (history), active_status = 1 is the current one
--   user_activities_for_* one row per member pair and activity
--
-- This file only adds what the server needs to count photo views once per member and to look
-- the per-member rows up quickly. Safe to run more than once (MariaDB 10.4 IF NOT EXISTS);
-- no row is removed and no existing value changes except the photo_viewed backfill below.

-- 1. Photo views were allocated (membership_plan_no_of_photo -> photoviwe) but never counted.
--    The server now deducts one photo view the first time a member's photos are shown.
ALTER TABLE `user_activities_for_view_profile`
  ADD COLUMN IF NOT EXISTS `photo_viewed` TINYINT(1) NOT NULL DEFAULT 0
    COMMENT '1 = photos of this member were unlocked for the viewer (photo view counted once)';

-- Profiles viewed before this change were shown with their photos and nothing was deducted for
-- them, so they stay unlocked: no member pays again for photos they already saw.
UPDATE `user_activities_for_view_profile` SET `photo_viewed` = 1
  WHERE `photo_viewed` = 0
    AND NOT EXISTS (SELECT 1 FROM (SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'user_activities_for_view_profile'
        AND column_name = 'photo_viewed' AND column_comment LIKE '%backfilled%') AS done);

-- Mark the backfill as done so a second run does not unlock photos viewed after the first run.
ALTER TABLE `user_activities_for_view_profile`
  MODIFY COLUMN `photo_viewed` TINYINT(1) NOT NULL DEFAULT 0
    COMMENT '1 = photos of this member were unlocked for the viewer (photo view counted once); backfilled 20261219';

-- 2. Lookups the server makes on every activity (repeat check per member pair).
CREATE INDEX IF NOT EXISTS `idx_view_profile_pair`
  ON `user_activities_for_view_profile` (`profile_view_by_profile_id`, `viewed_profile_id`);
CREATE INDEX IF NOT EXISTS `idx_contact_details_pair`
  ON `user_activities_for_contact_details` (`profile_view_by_profile_id`, `viewed_profile_id`);
CREATE INDEX IF NOT EXISTS `idx_horoscope_details_pair`
  ON `user_activities_for_horoscope_details` (`profile_view_by_profile_id`, `viewed_profile_id`);
CREATE INDEX IF NOT EXISTS `idx_chat_connection_pair`
  ON `chat_connection_details` (`requested_by`, `requested_to`);
CREATE INDEX IF NOT EXISTS `idx_user_plan_active`
  ON `user_plan_deatils` (`user_id`, `active_status`);
CREATE INDEX IF NOT EXISTS `idx_plan_details_user`
  ON `plan_details` (`user_id`);

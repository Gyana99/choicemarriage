-- Rollback of 20261221_approval_review.sql: drops only the columns it added (review history is lost).

ALTER TABLE `gender_update` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`;
ALTER TABLE `email_id_update` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`;
ALTER TABLE `mobile_no_update` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`;
ALTER TABLE `whatsapp_no_update` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`;
ALTER TABLE `use_id_upload` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`, DROP COLUMN IF EXISTS `created_At`;
ALTER TABLE `use_horoscope_upload` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`, DROP COLUMN IF EXISTS `created_At`;
ALTER TABLE `use_payment_slip_upload` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`, DROP COLUMN IF EXISTS `created_At`;
ALTER TABLE `user_profile_images` DROP COLUMN IF EXISTS `review_status`, DROP COLUMN IF EXISTS `review_note`, DROP COLUMN IF EXISTS `reviewed_by`, DROP COLUMN IF EXISTS `reviewed_at`;

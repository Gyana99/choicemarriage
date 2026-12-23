-- Approval review (Admin -> Approve: profile photo, ID proof, horoscope, SAL / payment slip,
-- gender, email, mobile and WhatsApp change requests).
--
-- Why: these tables could only be approved. Documents have status BIT 0/1, change requests have
-- change_states BIT 0/1 (1 = closed), photos have status 'pending' / 'approved' / 'reject'.
-- There was no way to reject with a reason, nor to record who reviewed a request and when.
-- The three document tables also had no upload date.
--
--   review_status  NULL = not reviewed, 'approved', 'rejected'
--   review_note    rejection reason given by the admin (required for a rejection)
--   reviewed_by    admin.UserId of the admin who approved / rejected
--   reviewed_at    when that happened
--   created_At     (document tables only) upload date; NULL for files uploaded before this
--                  migration (their date is unknown), set automatically for new uploads
--
-- Meaning of the existing columns is unchanged: a verified document still has status = 1, an
-- approved change request still has change_states = 1, an approved photo status = 'approved'.
-- A rejected document keeps status = 0 (not shown on the website); a rejected change request is
-- closed (change_states = 1, value not applied); a rejected photo gets status = 'reject' as before.
--
-- Until these columns exist the API still lists and approves; only Reject (with reason) and
-- the upload date are unavailable. Nothing existing is altered, emptied or dropped.
-- Safe to run more than once (MariaDB 10.0.2+). Rollback: 20261221_approval_review_rollback.sql

ALTER TABLE `gender_update`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `email_id_update`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `mobile_no_update`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `whatsapp_no_update`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `use_id_upload`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `use_horoscope_upload`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `use_payment_slip_upload`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

ALTER TABLE `user_profile_images`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = not reviewed, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

-- upload date: existing rows stay NULL (unknown), new rows get the time of the insert
ALTER TABLE `use_id_upload` ADD COLUMN IF NOT EXISTS `created_At` DATETIME NULL DEFAULT NULL;
ALTER TABLE `use_id_upload` MODIFY COLUMN `created_At` DATETIME NULL DEFAULT CURRENT_TIMESTAMP;

-- upload date: existing rows stay NULL (unknown), new rows get the time of the insert
ALTER TABLE `use_horoscope_upload` ADD COLUMN IF NOT EXISTS `created_At` DATETIME NULL DEFAULT NULL;
ALTER TABLE `use_horoscope_upload` MODIFY COLUMN `created_At` DATETIME NULL DEFAULT CURRENT_TIMESTAMP;

-- upload date: existing rows stay NULL (unknown), new rows get the time of the insert
ALTER TABLE `use_payment_slip_upload` ADD COLUMN IF NOT EXISTS `created_At` DATETIME NULL DEFAULT NULL;
ALTER TABLE `use_payment_slip_upload` MODIFY COLUMN `created_At` DATETIME NULL DEFAULT CURRENT_TIMESTAMP;

-- Already verified documents / approved photos: mark them approved (who / when unknown).
UPDATE `use_id_upload`           SET `review_status` = 'approved' WHERE `status` = 1 AND `review_status` IS NULL;
UPDATE `use_horoscope_upload`    SET `review_status` = 'approved' WHERE `status` = 1 AND `review_status` IS NULL;
UPDATE `use_payment_slip_upload` SET `review_status` = 'approved' WHERE `status` = 1 AND `review_status` IS NULL;
UPDATE `user_profile_images`     SET `review_status` = 'approved' WHERE `status` = 'approved' AND `review_status` IS NULL;
UPDATE `user_profile_images`     SET `review_status` = 'rejected' WHERE `status` = 'reject' AND `review_status` IS NULL;

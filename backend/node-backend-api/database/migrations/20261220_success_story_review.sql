-- Success story review (Admin -> Approve -> Success Story, /approve/successstotyapprovel-page).
--
-- Why: success_story_by_user.status is BIT(1) and means "shown on the website" (1) or not (0).
-- A story could therefore not be rejected, an approved story could not be taken off the website
-- without looking "pending" again, and the partner's profile ID chosen on /add_success_story was
-- never stored. These columns add that, without changing what status means: status = 1 is still
-- "published", and the website keeps showing exactly the status = 1 stories.
--
--   partner_id     profile ID of the partner picked on the member form (login_id is the submitter)
--   review_status  NULL = waiting for review, 'approved', 'rejected'
--   review_note    rejection reason given by the admin (required for a rejection)
--   reviewed_by    admin.UserId of the admin who approved / rejected
--   reviewed_at    when that happened
--
-- Until these columns exist the API lists, approves (= publishes), unpublishes, edits and deletes
-- stories as before; only Reject and the separate approved / published states are unavailable.
-- Nothing existing is altered, emptied or dropped. Safe to run more than once (MariaDB 10.0.2+).
-- On MySQL 8, run the ALTER without the IF NOT EXISTS clauses, once.
-- Rollback: 20261220_success_story_review_rollback.sql

ALTER TABLE `success_story_by_user`
  ADD COLUMN IF NOT EXISTS `partner_id`    VARCHAR(100) DEFAULT NULL COMMENT 'partner profile ID',
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = waiting, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

-- Stories published before this migration were approved by an admin (who / when is unknown).
UPDATE `success_story_by_user` SET `review_status` = 'approved' WHERE `status` = 1 AND `review_status` IS NULL;

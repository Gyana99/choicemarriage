-- Delete request review (Admin -> Approve -> Delete Request, /approve/deleterequest-page).
--
-- Why: user_delete_request.states is BIT(1) (0 = waiting, 1 = approved and profile removed), so a
-- request could only be approved; there was no way to reject one or to record who reviewed it.
-- These four columns let the admin reject a request with a reason and keep who / when for both
-- approvals and rejections. Approval itself is unchanged: states = 1 still means "approved and
-- the profile rows were removed", and every page that reads states keeps working.
--
--   review_status  NULL = not reviewed (waiting), 'approved', 'rejected'
--   review_note    rejection reason given by the admin (required for a rejection)
--   reviewed_by    admin.UserId of the admin who approved / rejected
--   reviewed_at    when that happened
--
-- Until these columns exist the API still lists and approves requests; only Reject is disabled.
-- Nothing existing is altered, emptied or dropped. Safe to run more than once (MariaDB 10.0.2+).
-- On MySQL 8, run the ALTER without the IF NOT EXISTS clauses, once.
-- Rollback: 20261220_delete_request_review_rollback.sql

ALTER TABLE `user_delete_request`
  ADD COLUMN IF NOT EXISTS `review_status` VARCHAR(20)  DEFAULT NULL COMMENT 'NULL = waiting, approved, rejected',
  ADD COLUMN IF NOT EXISTS `review_note`   VARCHAR(500) DEFAULT NULL COMMENT 'rejection reason',
  ADD COLUMN IF NOT EXISTS `reviewed_by`   VARCHAR(100) DEFAULT NULL COMMENT 'admin.UserId',
  ADD COLUMN IF NOT EXISTS `reviewed_at`   DATETIME     DEFAULT NULL;

-- Requests approved before this migration: mark them as approved (who / when is unknown).
UPDATE `user_delete_request` SET `review_status` = 'approved' WHERE `states` = 1 AND `review_status` IS NULL;

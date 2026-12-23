-- Rollback of 20261220_delete_request_review.sql.
-- Removes the review columns. Rejected requests then show as waiting again (states stays 0),
-- and rejection reasons are lost: export them first if they are needed.

ALTER TABLE `user_delete_request`
  DROP COLUMN IF EXISTS `review_status`,
  DROP COLUMN IF EXISTS `review_note`,
  DROP COLUMN IF EXISTS `reviewed_by`,
  DROP COLUMN IF EXISTS `reviewed_at`;

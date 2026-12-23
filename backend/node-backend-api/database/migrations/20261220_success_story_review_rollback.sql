-- Rollback of 20261220_success_story_review.sql.
-- Removes the added columns. Published stories (status = 1) stay published; rejected stories show
-- as waiting again, and partner IDs and rejection reasons are lost: export them first if needed.

ALTER TABLE `success_story_by_user`
  DROP COLUMN IF EXISTS `partner_id`,
  DROP COLUMN IF EXISTS `review_status`,
  DROP COLUMN IF EXISTS `review_note`,
  DROP COLUMN IF EXISTS `reviewed_by`,
  DROP COLUMN IF EXISTS `reviewed_at`;

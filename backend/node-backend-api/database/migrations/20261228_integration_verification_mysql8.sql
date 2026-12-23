-- ============================================================================
-- Verification status of synchronized members (ChoiceMarriage database only).
-- Run after 20261226_integration_api_mysql8.sql.
--
-- A child website reports whether it verified a member's ID proof, salary slip and horoscope. Only the
-- status is stored; the documents stay on the child website.
-- Additive: no existing row changes. MySQL 8 variant: run it once.
-- Rollback: 20261228_integration_verification_rollback.sql
-- ============================================================================

ALTER TABLE `sync_member_map`
  ADD COLUMN `id_proof_status` varchar(10) DEFAULT NULL COMMENT 'reported by the child website: none | pending | approved | rejected',
  ADD COLUMN `salary_slip_status` varchar(10) DEFAULT NULL COMMENT 'like id_proof_status',
  ADD COLUMN `horoscope_status` varchar(10) DEFAULT NULL COMMENT 'like id_proof_status';

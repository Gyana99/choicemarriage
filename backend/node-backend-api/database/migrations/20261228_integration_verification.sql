-- ============================================================================
-- Verification status of synchronized members (ChoiceMarriage database only).
-- Run after 20261226_integration_api.sql.
--
-- A child website reports whether it verified a member's ID proof, salary slip and horoscope. Only the
-- status is stored; the documents stay on the child website.
-- Additive: no existing row changes. Safe to run more than once (MariaDB 10.0.2+).
-- Rollback: 20261228_integration_verification_rollback.sql
-- ============================================================================

ALTER TABLE `sync_member_map`
  ADD COLUMN IF NOT EXISTS `id_proof_status` varchar(10) DEFAULT NULL COMMENT 'reported by the child website: none | pending | approved | rejected',
  ADD COLUMN IF NOT EXISTS `salary_slip_status` varchar(10) DEFAULT NULL COMMENT 'like id_proof_status',
  ADD COLUMN IF NOT EXISTS `horoscope_status` varchar(10) DEFAULT NULL COMMENT 'like id_proof_status';

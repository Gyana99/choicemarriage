-- Rollback of 20261228_integration_verification.sql. Set INTEGRATION_API_ENABLED=false and restart first.
-- Only the reported verification states are lost; the child website sends them again after a new sync.
-- MySQL 8: remove the words IF EXISTS.
ALTER TABLE `sync_member_map`
  DROP COLUMN IF EXISTS `id_proof_status`,
  DROP COLUMN IF EXISTS `salary_slip_status`,
  DROP COLUMN IF EXISTS `horoscope_status`;

-- Rollback of 20261223_central_sync_receiver.sql (central platform only). Central profiles,
-- photos and documents created by the sync stay; only the mapping and the logs are dropped.
DROP TABLE IF EXISTS `sync_member_state`;
DROP TABLE IF EXISTS `sync_inbox`;
DROP TABLE IF EXISTS `sync_record_map`;
DROP TABLE IF EXISTS `sync_member_map`;
DROP TABLE IF EXISTS `sync_site`;

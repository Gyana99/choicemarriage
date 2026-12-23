-- Rollback of 20261223_central_sync_outbox.sql (drops the queue of events not yet sent).
DROP TABLE IF EXISTS `central_sync_outbox`;

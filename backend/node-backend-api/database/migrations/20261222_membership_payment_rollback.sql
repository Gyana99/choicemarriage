-- Rollback of 20261222_membership_payment.sql: removes the payment records table (and its rows).
-- Take a backup of membership_payment first if it holds payments you want to keep.
DROP TABLE IF EXISTS membership_payment;

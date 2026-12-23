-- Membership payments recorded by an admin (Admin -> Add to Paid /addtopaid, Upgrade /upgrade).
--
-- Why: a plan was activated with only a payment mode string (user_plan_deatils.planactiveted_mode).
-- The amount received, payment date, transaction / reference number, receipt and remarks were not
-- stored anywhere, so payments could not be checked, traced or protected against being entered twice.
--
-- This adds ONE new table. No existing table or column is changed; user_plan_deatils (membership
-- history), plan_details / edited_plan_details (balances) and left_plan keep working as before.
-- One row per activation done from those pages; the activation row is user_plan_deatils.id.
--
--   action           'assign' (Add to Paid) or 'upgrade' (Upgrade page)
--   previous_plan    the member's plan type before (user_info.user_membership_plan_type)
--   plan_amount      plan price at the time; discount_percent; payable_amount = what was due
--   received_amount  what the admin recorded as received (must equal payable_amount)
--   payment_mode     same values as planactiveted_mode: online / offline / direct / other
--   reference_no     transaction / reference number; unique when given (duplicate payments)
--   receipt_file     receipt uploaded with the payment (storage folder paymentslip, own file name:
--                    the member's own slip in use_payment_slip_upload is never replaced)
--   slip_id          use_payment_slip_upload.id of the member's slip, when the admin links it
--   request_key      one per form submission; unique, so a repeated click is not saved twice
--   created_by       admin.UserId of the admin who recorded it
--
-- Rollback: 20261222_membership_payment_rollback.sql

CREATE TABLE IF NOT EXISTS membership_payment (
  id               INT NOT NULL AUTO_INCREMENT,
  user_id          VARCHAR(45)  NOT NULL,
  user_plan_row_id INT          NULL COMMENT 'user_plan_deatils.id created by this activation',
  membership_plan_id VARCHAR(45) NOT NULL,
  plan_type        VARCHAR(45)  NOT NULL,
  previous_plan    VARCHAR(45)  NULL,
  action           VARCHAR(10)  NOT NULL COMMENT 'assign | upgrade',
  plan_amount      INT          NOT NULL DEFAULT 0,
  discount_percent INT          NOT NULL DEFAULT 0,
  payable_amount   INT          NOT NULL DEFAULT 0,
  received_amount  INT          NOT NULL DEFAULT 0,
  currency         VARCHAR(10)  NOT NULL DEFAULT 'INR',
  payment_mode     VARCHAR(20)  NOT NULL,
  payment_date     DATE         NOT NULL,
  reference_no     VARCHAR(100) NULL,
  receipt_file     VARCHAR(150) NULL,
  slip_id          INT          NULL COMMENT 'use_payment_slip_upload.id',
  payment_status   VARCHAR(20)  NOT NULL DEFAULT 'paid',
  remarks          VARCHAR(500) NULL,
  request_key      VARCHAR(64)  NOT NULL,
  created_by       VARCHAR(100) NOT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_membership_payment_request (request_key),
  UNIQUE KEY uq_membership_payment_reference (reference_no),
  KEY idx_membership_payment_user (user_id, created_at),
  KEY idx_membership_payment_plan_row (user_plan_row_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

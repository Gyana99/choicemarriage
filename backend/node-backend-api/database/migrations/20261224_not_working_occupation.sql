-- ============================================================================
-- Education & Occupation: "Not Working" occupation and "NA" employer / designation.
--
-- Profiles store the option TEXT (user_education_occupations.user_occupation / user_employed_In /
-- user_deg), not master ids, so only the missing master rows are added. Existing rows, their ids
-- and every member's saved values are left as they are. Safe to run more than once: a row is added
-- only when no row with the same name (case and spaces ignored) exists, active or not.
-- Rollback: 20261224_not_working_occupation_rollback.sql
-- ============================================================================

INSERT INTO `occupation` (`occupation_name`, `status`, `deleted`, `created_At`)
SELECT 'Not Working', b'1', b'1', DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `occupation` WHERE LOWER(TRIM(`occupation_name`)) = 'not working');

INSERT INTO `employer_in` (`Employer_in_name`, `status`, `deleted`, `Employer_in_date_time`)
SELECT 'NA', b'1', b'1', DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `employer_in` WHERE UPPER(TRIM(`Employer_in_name`)) = 'NA');

INSERT INTO `designation` (`designation`, `status`, `deleted`, `created_At`)
SELECT 'NA', b'1', b'1', DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `designation` WHERE UPPER(TRIM(`designation`)) = 'NA');

-- An existing but switched-off row is switched on (nothing else about it changes).
UPDATE `occupation` SET `status` = b'1' WHERE LOWER(TRIM(`occupation_name`)) = 'not working' AND `status` = b'0';
UPDATE `employer_in` SET `status` = b'1' WHERE UPPER(TRIM(`Employer_in_name`)) = 'NA' AND `status` = b'0';
UPDATE `designation` SET `status` = b'1' WHERE UPPER(TRIM(`designation`)) = 'NA' AND `status` = b'0';

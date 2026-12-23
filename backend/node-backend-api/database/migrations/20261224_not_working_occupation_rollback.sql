-- Rollback of 20261224_not_working_occupation.sql: switches the three options off (rows are kept,
-- so profiles that already saved "Not Working" / "NA" still show their value).
UPDATE `occupation` SET `status` = b'0' WHERE LOWER(TRIM(`occupation_name`)) = 'not working';
UPDATE `employer_in` SET `status` = b'0' WHERE UPPER(TRIM(`Employer_in_name`)) = 'NA';
UPDATE `designation` SET `status` = b'0' WHERE UPPER(TRIM(`designation`)) = 'NA';

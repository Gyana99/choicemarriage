-- ============================================================================
-- Education & Occupation: the occupations without a job, "Preparing for job" and "Study continue"
-- ("Not Working", "NA" employer / designation: 20261224_not_working_occupation.sql, run that too).
--
-- For a website database that lacks one of them. A row is added only when no row with that name
-- exists (case and spaces ignored), so the existing rows (ids 15 and 16 on the migrated data) and
-- their ids are kept and no duplicate appears. Members' saved values are not touched.
-- Safe to run more than once.
--
-- No rollback script: on most databases these rows existed before this script, so switching them
-- off would hide options members already use. Where this script added a row and it must go, set
-- its status to b'0' by hand (never delete: profiles store the name).
-- ============================================================================

INSERT INTO `occupation` (`occupation_name`, `status`, `deleted`, `created_At`)
SELECT 'Preparing for job', b'1', b'1', DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `occupation` WHERE LOWER(TRIM(`occupation_name`)) = 'preparing for job');

INSERT INTO `occupation` (`occupation_name`, `status`, `deleted`, `created_At`)
SELECT 'Study continue', b'1', b'1', DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `occupation` WHERE LOWER(TRIM(`occupation_name`)) = 'study continue');

-- An existing but switched-off row is switched on (nothing else about it changes).
UPDATE `occupation` SET `status` = b'1'
 WHERE LOWER(TRIM(`occupation_name`)) IN ('preparing for job', 'study continue') AND `status` = b'0';

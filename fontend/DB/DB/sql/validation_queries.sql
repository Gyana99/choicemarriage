-- Validation queries for the Patarabibaha -> ChoiceMarriage migration.
-- Database names are the local ones used in this folder; replace them on staging / production:
--   mig_patarabi_src   = Patarabibaha (source, read-only)
--   mig_choicemarriage = ChoiceMarriage (destination)
--   mig_cm_state       = migration bookkeeping (MIGRATION_STATE_DATABASE)
-- All queries are SELECT only. They return counts or ids, never passwords or hashes.

-- 1. Outcome per legacy member
SELECT migration_status, COUNT(*) AS members
FROM mig_cm_state.user_id_mapping GROUP BY migration_status;

-- 2. How many User IDs / Profile IDs were kept identical
SELECT SUM(user_id_preserved) AS user_ids_kept, SUM(profile_id_preserved) AS profile_ids_kept, COUNT(*) AS created
FROM mig_cm_state.user_id_mapping WHERE migration_status = 'created';

-- 3. Members whose id could not be kept (expected: ids already used by ChoiceMarriage members, or unsafe legacy ids)
SELECT old_user_id, new_user_id, old_profile_id, new_profile_id, error_details
FROM mig_cm_state.user_id_mapping
WHERE migration_status = 'created' AND (user_id_preserved = 0 OR profile_id_preserved = 0);

-- 4. Password hashes copied unchanged (expect differs = 0). Compares inside SQL, prints only counts.
SELECT SUM(a.auth_password = r.password) AS identical, SUM(a.auth_password <> r.password) AS differs,
       SUM(a.auth_password IS NULL) AS no_password_use_forgot_password
FROM mig_cm_state.user_id_mapping m
JOIN mig_choicemarriage.auth_user a ON a.auth_ID = m.new_profile_id
JOIN mig_patarabi_src.register r ON r.id = m.old_user_id
WHERE m.migration_status = 'created';

-- 5. Mapping consistent with auth_user (expect 0)
SELECT COUNT(*) AS mismatches
FROM mig_cm_state.user_id_mapping m
LEFT JOIN mig_choicemarriage.auth_user a ON a.auth_ID = m.new_profile_id AND a.id = m.new_user_id
WHERE m.migration_status = 'created' AND a.id IS NULL;

-- 6. No duplicate login identifiers (expect no rows)
SELECT auth_email, COUNT(*) FROM mig_choicemarriage.auth_user WHERE auth_email IS NOT NULL GROUP BY auth_email HAVING COUNT(*) > 1;
SELECT auth_phone_no, COUNT(*) FROM mig_choicemarriage.auth_user WHERE auth_phone_no IS NOT NULL GROUP BY auth_phone_no HAVING COUNT(*) > 1;
SELECT auth_ID, COUNT(*) FROM mig_choicemarriage.auth_user GROUP BY auth_ID HAVING COUNT(*) > 1;

-- 7. Profile pictures: set / pending approval / no photo at all
SELECT
  SUM(i.user_profile_image <> 'no_profile_picture_found.jpg') AS with_profile_picture,
  SUM(i.user_profile_image = 'no_profile_picture_found.jpg'
      AND EXISTS (SELECT 1 FROM mig_choicemarriage.user_profile_images p WHERE p.user_ID = i.user_id)) AS photo_awaiting_approval,
  SUM(i.user_profile_image = 'no_profile_picture_found.jpg'
      AND NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_profile_images p WHERE p.user_ID = i.user_id)) AS no_photo_uploaded
FROM mig_choicemarriage.user_info i
JOIN mig_cm_state.user_id_mapping m ON m.new_profile_id = i.user_id AND m.migration_status = 'created';

-- 8. Profile picture points at a migrated photo row (expect 0)
SELECT COUNT(*) AS broken_profile_pictures
FROM mig_choicemarriage.user_info i
JOIN mig_cm_state.user_id_mapping m ON m.new_profile_id = i.user_id AND m.migration_status = 'created'
WHERE i.user_profile_image <> 'no_profile_picture_found.jpg'
  AND NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_profile_images p WHERE p.user_ID = i.user_id AND p.user_profile_images = i.user_profile_image);

-- 9. Media copy results (expect only 'copied' and 'duplicate_of_*')
SELECT kind, status, COUNT(*) FROM mig_cm_state.media GROUP BY kind, status;

-- 10. Every created member has every profile section row (expect 0 in each column)
SELECT
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_religion t WHERE t.user_ID = m.new_profile_id)) AS no_religion,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_physical_details t WHERE t.user_ID = m.new_profile_id)) AS no_physical,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_education_occupations t WHERE t.user_ID = m.new_profile_id)) AS no_education,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_family t WHERE t.user_ID = m.new_profile_id)) AS no_family,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_horoscope t WHERE t.user_id = m.new_profile_id)) AS no_horoscope,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_locations t WHERE t.user_ID = m.new_profile_id)) AS no_location,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_about t WHERE t.user_ID = m.new_profile_id)) AS no_about,
  SUM(NOT EXISTS (SELECT 1 FROM mig_choicemarriage.user_diet_hobbies t WHERE t.user_ID = m.new_profile_id)) AS no_diet
FROM mig_cm_state.user_id_mapping m WHERE m.migration_status = 'created';

-- 11. Activity rows only between existing members (expect 0)
SELECT COUNT(*) AS orphan_likes FROM mig_choicemarriage.user_like l
WHERE l.liked_by_profile_id NOT IN (SELECT auth_ID FROM mig_choicemarriage.auth_user)
   OR l.liked_profile NOT IN (SELECT auth_ID FROM mig_choicemarriage.auth_user);
SELECT COUNT(*) AS orphan_chat FROM mig_choicemarriage.chat_messages c
WHERE c.chat_room_id NOT IN (SELECT connection_id FROM mig_choicemarriage.chat_connection_details);

-- 12. No expired legacy membership was activated: migrated plans are only the CM default plan
SELECT p.user_plan_type, COUNT(*) FROM mig_choicemarriage.user_plan_deatils p
JOIN mig_cm_state.user_id_mapping m ON m.new_profile_id = p.user_id AND m.migration_status = 'created'
GROUP BY p.user_plan_type;

-- 13. Pre-existing ChoiceMarriage members untouched: compare with the pre-migration backup
--     (import DB/_work/backup_before_migration.sql as mig_cm_original first)
-- CHECKSUM TABLE mig_cm_original.auth_user;  -- after migration:rollback --all this equals mig_choicemarriage.auth_user
SELECT COUNT(*) AS pre_existing_members FROM mig_choicemarriage.auth_user
WHERE auth_ID NOT IN (SELECT new_profile_id FROM mig_cm_state.user_id_mapping WHERE migration_status = 'created');

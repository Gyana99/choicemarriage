/**
 * Turns the answer of the filter dialog into "AND <column> IN (members that match)", so any member
 * list can use the dialog without joining all profile tables itself.
 */
export function memberFilterSql(event: any, memberIdColumn: string): string {
  if (!event?.whereConditions) return '';
  return ` AND ${memberIdColumn} IN (SELECT user_info.user_id
    FROM user_info
    LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
    LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
    LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
    LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
    LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
    LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
    ${event.whereConditions}) `;
}

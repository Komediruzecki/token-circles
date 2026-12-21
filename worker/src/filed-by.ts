// The SQL that keeps who filed a transaction right (shared/filedBy.ts).

/** For the SET of an update that names a category for a person: it is theirs from now on. */
export const CLEAR_FILED = 'filed_by = NULL, filed_category_id = NULL, filed_at = NULL';

/**
 * The profile's transactions once the category `from` is gone, moved into `into` or into none
 * (shared/filedBy.ts filedAfterMove): a row the app filed under `from` stays the app's under
 * `into`, and every other row that named `from`, as its category or as the app's choice, is the
 * person's. Leaving a category also clears the loan person and role it carried.
 */
export function moveCategoryRows(
  DB: D1Database,
  profileId: number,
  from: number,
  into: number | null
): D1PreparedStatement[] {
  return [
    DB.prepare(
      `UPDATE transactions SET ${CLEAR_FILED}
        WHERE profile_id = ? AND filed_category_id = ? AND category_id IS NOT filed_category_id`
    ).bind(profileId, from),
    DB.prepare(
      `UPDATE transactions
          SET category_id = ?1, person_id = NULL, loan_role = NULL,
              filed_by = CASE WHEN ?1 IS NOT NULL AND filed_category_id = category_id
                              THEN filed_by END,
              filed_at = CASE WHEN ?1 IS NOT NULL AND filed_category_id = category_id
                              THEN filed_at END,
              filed_category_id = CASE WHEN filed_category_id = category_id THEN ?1 END
        WHERE profile_id = ?2 AND category_id = ?3`
    ).bind(into, profileId, from),
  ];
}

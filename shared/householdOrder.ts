/**
 * The order both runtimes list a household's rows in, with several profiles selected: profile by
 * profile in the order `profileIds` names them, then by name (by code unit, as D1 sorts text),
 * then by id. GET /api/accounts answers in it in both runtimes; bills add "active first"
 * (shared/billSchedule.ts inHouseholdOrder).
 */
export interface HouseholdRow {
  id?: unknown;
  profile_id?: unknown;
  name?: unknown;
}

export function inProfileOrder<T extends HouseholdRow>(
  rows: readonly T[],
  profileIds: readonly number[]
): T[] {
  const rank = new Map(profileIds.map((id, i) => [id, i]));
  const at = (row: T) => rank.get(Number(row.profile_id)) ?? profileIds.length;
  const name = (row: T) => (typeof row.name === 'string' ? row.name : '');
  return [...rows].sort(
    (a, b) =>
      at(a) - at(b) ||
      (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0) ||
      Number(a.id) - Number(b.id)
  );
}

/** A budget alert as GET /api/budgets/alerts answers it. */
export interface AlertRow {
  categoryId: number;
  categoryName?: string | null;
  percentage: number;
}

/** The alerts, the most used first, then by category name and id: one order in both runtimes. */
export function inAlertOrder<T extends AlertRow>(alerts: readonly T[]): T[] {
  const name = (a: T) => a.categoryName ?? '';
  return [...alerts].sort(
    (a, b) =>
      b.percentage - a.percentage ||
      (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0) ||
      a.categoryId - b.categoryId
  );
}

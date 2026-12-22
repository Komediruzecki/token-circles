// The words and payees a profile remembers (shared/filing/remembered.ts, migration 0073): reading
// them for an import, and recording the first contradiction that stops a word.
import { rowReader } from '../../shared/filing/history';
import { chosenRow, stopsOf } from '../../shared/filing/remembered';
import type { ChosenRow, StoredRemembered } from '../../shared/filing/remembered';
import * as db from './db';

/** The profile's words and payees, as the import and the stops read them. */
export function rememberedRows(DB: D1Database, profileId: number) {
  return db.all<StoredRemembered>(
    DB,
    `SELECT id, match, pattern, direction, action, category_id, stopped_at
       FROM category_mappings
      WHERE profile_id = ? AND match IN ('word', 'payee')`,
    profileId
  );
}

/**
 * Stops each live word that one of `rows` contradicts, recording that row's payee and category.
 * A word already stopped keeps its first contradiction.
 */
export async function recordStops(
  DB: D1Database,
  profileId: number,
  rows: readonly (ChosenRow | null)[]
): Promise<void> {
  const chosen = rows.filter((row): row is ChosenRow => row !== null);
  if (chosen.length === 0) return;
  const stored = await rememberedRows(DB, profileId);
  const stops = stopsOf(stored, chosen, rowReader());
  if (stops.length === 0) return;
  const at = new Date().toISOString();
  await DB.batch(
    stops.map((stop) =>
      DB.prepare(
        `UPDATE category_mappings SET stopped_at = ?, stopped_by = ?, stopped_category_id = ?
          WHERE id = ? AND profile_id = ? AND stopped_at IS NULL`
      ).bind(at, stop.payee, stop.categoryId, stop.id, profileId)
    )
  );
}

/**
 * The rows of an edit whose category the person changed, each as `recordStops` reads it: rows
 * whose category stayed what it was say nothing new.
 */
export async function changedCategoryRows(
  DB: D1Database,
  profileId: number,
  changes: readonly {
    before: number | null;
    row: Parameters<typeof chosenRow>[0] & { category_id: number | null };
  }[]
): Promise<(ChosenRow | null)[]> {
  const changed = changes.filter(
    ({ before, row }) => row.category_id !== null && row.category_id !== before
  );
  if (changed.length === 0) return [];
  const names = new Map(
    (
      await db.all<{ id: number; name: string }>(
        DB,
        'SELECT id, name FROM categories WHERE profile_id = ?',
        profileId
      )
    ).map((category) => [category.id, category.name])
  );
  return changed.map(({ row }) => {
    const name = names.get(row.category_id!);
    return name === undefined ? null : chosenRow(row, { id: row.category_id, name });
  });
}

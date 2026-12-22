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
 * Whether the profile has a word that still files: one indexed lookup, so a save on a profile that
 * remembers nothing costs nothing more.
 */
export async function hasLiveWord(DB: D1Database, profileId: number): Promise<boolean> {
  const row = await db.first<{ ok: number }>(
    DB,
    `SELECT 1 AS ok FROM category_mappings
      WHERE profile_id = ? AND match IN ('word', 'payee') AND match = 'word' AND stopped_at IS NULL
      LIMIT 1`,
    profileId
  );
  return Boolean(row);
}

/**
 * Stops each live word that one of `rows` contradicts, recording that row's payee and category.
 * A word already stopped keeps its first contradiction. `stored` is the profile's entries when the
 * caller has read them already, as an import has.
 */
export async function recordStops(
  DB: D1Database,
  profileId: number,
  rows: readonly (ChosenRow | null)[],
  stored?: readonly StoredRemembered[]
): Promise<void> {
  const chosen = rows.filter((row): row is ChosenRow => row !== null);
  if (chosen.length === 0) return;
  const entries = stored ?? (await rememberedRows(DB, profileId));
  const stops = stopsOf(entries, chosen, rowReader());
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

/** The stops as the saves call them, through one place a test can make fail. */
export const stopWriter = { recordStops };

/**
 * `recordStops` after a save has been stored: a failure is logged and the save answers as it would
 * have. A stop that could not be written leaves the word filing, which the person can still stop by
 * filing the next row elsewhere; an error for a stored row would have them save it twice.
 */
export async function recordStopsSoftly(...args: Parameters<typeof recordStops>): Promise<void> {
  try {
    await stopWriter.recordStops(...args);
  } catch (error) {
    console.error('Recording a remembered word’s stop failed', error);
  }
}

/** A stored transaction as an edit's stops read it. */
interface EditedRow {
  id: number;
  type: string;
  date: string;
  description: string | null;
  beneficiary: string | null;
  payor: string | null;
  amount: number;
  category_id: number | null;
}

/**
 * After a person's edit: stops the remembered words that the rows they moved contradict, each row
 * as it is now against its category before. A row whose category stayed says nothing new. Soft,
 * and nothing is read when the profile has no live word.
 */
export async function stopWordsSoftly(
  DB: D1Database,
  profileId: number,
  before: readonly (readonly [number, number | null])[]
): Promise<void> {
  try {
    if (before.length === 0 || !(await hasLiveWord(DB, profileId))) return;
    const was = new Map(before);
    const rows: EditedRow[] = [];
    const ids = before.map(([id]) => id);
    for (let at = 0; at < ids.length; at += 90) {
      const placeholders = db.inList(ids.slice(at, at + 90));
      rows.push(
        ...(await db.all<EditedRow>(
          DB,
          `SELECT id, type, date, description, beneficiary, payor, amount, category_id
             FROM transactions WHERE profile_id = ? AND id ${placeholders.sql}`,
          profileId,
          placeholders.param
        ))
      );
    }
    const moved = rows.filter(
      (row) => row.category_id !== null && row.category_id !== was.get(row.id)
    );
    if (moved.length === 0) return;
    const names = new Map(
      (
        await db.all<{ id: number; name: string }>(
          DB,
          'SELECT id, name FROM categories WHERE profile_id = ?',
          profileId
        )
      ).map((category) => [category.id, category.name])
    );
    await stopWriter.recordStops(
      DB,
      profileId,
      moved.map((row) => {
        const name = names.get(row.category_id!);
        return name === undefined ? null : chosenRow(row, { id: row.category_id, name });
      })
    );
  } catch (error) {
    console.error('Recording a remembered word’s stop failed', error);
  }
}

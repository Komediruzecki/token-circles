/**
 * Who filed a transaction under its category: the app, or the person.
 *
 * Three columns of a transaction (migration 0069), empty on most rows:
 *
 * - `filed_by`: what the app filed the row by (`FiledBy`).
 * - `filed_category_id`: the category it chose.
 * - `filed_at`: when, as an ISO instant. Every row filed by one import, or by one press of a
 *   button, has the same one, so a batch can be found and undone.
 *
 * A row is the app's own filing only while its `category_id` is still `filed_category_id`
 * (`filedMarkOf`). With the columns empty, or once the two differ, its category is the person's:
 * picked, typed, given by their sheet, or stored before these columns were. So a write that changes
 * a category and knows nothing of the columns leaves a row that reads as the person's, never one
 * that reads as the app's.
 *
 * The writes that name a category for a person (the form, the bulk bar, a loan, an API client)
 * also empty the columns, so picking the very category the app chose confirms it. A category that
 * moves into another takes the rows the app filed under it along (`filedAfterMove`), and a row
 * that becomes a transfer keeps its mark in the link's record, for unlinking to put back
 * (shared/transferReviews.ts).
 */

/**
 * What the app filed a row by: the category earlier rows like it have (`history`), a keyword rule
 * (`keyword`), a word (`word`) or a payee (`payee`) the person had it remember, or an offer the
 * person accepted for several payees with one button (`accepted`).
 */
export const FILED_BY = ['history', 'keyword', 'word', 'payee', 'accepted'] as const;
export type FiledBy = (typeof FILED_BY)[number];

/** What the app filed a row by, and when. */
export interface FiledMark {
  by: FiledBy;
  at: string;
}

/** The three columns, as a row stores them. */
export interface FiledColumns {
  filed_by: FiledBy | null;
  filed_category_id: number | null;
  filed_at: string | null;
}

/** The columns of a row whose category is the person's. */
export const NOT_FILED: Readonly<FiledColumns> = {
  filed_by: null,
  filed_category_id: null,
  filed_at: null,
};

export function readFiledBy(value: unknown): FiledBy | null {
  return FILED_BY.find((by) => by === value) ?? null;
}

/** A stored mark (a link's record keeps one), or null for anything else. */
export function readFiledMark(value: unknown): FiledMark | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { by, at } = value as Record<string, unknown>;
  const read = readFiledBy(by);
  return read === null ? null : { by: read, at: typeof at === 'string' ? at : '' };
}

/** A row's category and the three columns, as either runtime stores them. */
export interface FiledRow {
  category_id?: unknown;
  filed_by?: unknown;
  filed_category_id?: unknown;
  filed_at?: unknown;
}

/** What the app filed the row's category by, or null when the category is the person's. */
export function filedMarkOf(row: FiledRow): FiledMark | null {
  if (typeof row.category_id !== 'number' || row.category_id !== row.filed_category_id) return null;
  return readFiledMark({ by: row.filed_by, at: row.filed_at });
}

/** The columns of a row stored under `categoryId`, filed by `mark` or, without one, by the person. */
export function filedColumns(mark: FiledMark | null, categoryId: number | null): FiledColumns {
  if (mark === null || categoryId === null) return { ...NOT_FILED };
  return { filed_by: mark.by, filed_category_id: categoryId, filed_at: mark.at };
}

/**
 * The columns of a row once the category `from` is gone, its rows now under `into` (or under none):
 * a row the app filed under it stays the app's under `into`. Any other row that names `from`, in
 * its category or as the app's choice, is the person's, so a row they had moved from one of the
 * two to the other never comes out reading as the app's. Null: the row's columns stay.
 */
export function filedAfterMove(
  row: FiledRow,
  from: number,
  into: number | null
): FiledColumns | null {
  if (row.category_id !== from && row.filed_category_id !== from) return null;
  return filedColumns(row.category_id === from ? filedMarkOf(row) : null, into);
}

/**
 * The columns of a row a backup restores, its category ids moved to the restored ones. A backup
 * from before the columns has none, and a choice whose category the file does not carry is
 * dropped: the row is the person's.
 */
export function restoredFiled(
  row: FiledRow,
  categories: ReadonlyMap<number, number>
): FiledColumns {
  const mark = readFiledMark({ by: row.filed_by, at: row.filed_at });
  return filedColumns(mark, categories.get(Number(row.filed_category_id)) ?? null);
}

/** Whether an edit's body names a category, the one the row already has included. */
export function namesCategory(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as Record<string, unknown>).category_id !== undefined
  );
}

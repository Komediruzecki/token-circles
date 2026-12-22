// What an import's review teaches (shared/filing/teach.ts), written after the import's rows: the
// words and payees, and the stored rows a taught word moves from the catch-all. One D1 batch, so
// all of it is written or none. Undo puts each entry back as it was, while it is still as the import
// wrote it, and the moved rows back under the catch-all, where nobody has touched them since.
import * as db from './db';
import type { EntryBefore, Taught, TeachBody, UntaughtBody } from '../../shared/rememberedSchema';

/** The writes, through one place a test can make fail. */
export const teachWriter = { writeTeaching, undoTeaching };

/** Writes `body` for the profile: entries whose category is not the profile's are left out. */
export async function writeTeaching(DB: D1Database, pid: number, body: TeachBody): Promise<Taught> {
  const [categories, stored] = await Promise.all([
    db.all<{ id: number; name: string }>(
      DB,
      'SELECT id, name FROM categories WHERE profile_id = ?',
      pid
    ),
    db.all<EntryBefore & { id: number; match: string; direction: string; pattern: string }>(
      DB,
      `SELECT id, match, direction, pattern, category_id, action, stopped_at, stopped_by,
              stopped_category_id
         FROM category_mappings WHERE profile_id = ? AND match IN ('word', 'payee')`,
      pid
    ),
  ]);
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const entries = body.entries.filter(
    (entry) => entry.category_id === null || names.has(entry.category_id)
  );
  const moves = body.moves.filter((move) => names.has(move.to));
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = entries.map((entry) =>
    DB.prepare(
      `INSERT INTO category_mappings (profile_id, pattern, category_id, confidence, use_count,
         match, direction, action, created_at)
       VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?)
       ON CONFLICT (profile_id, match, direction, pattern) WHERE match IN ('word', 'payee')
       DO UPDATE SET category_id = excluded.category_id, action = excluded.action,
         stopped_at = NULL, stopped_by = NULL, stopped_category_id = NULL
       RETURNING id`
    ).bind(pid, entry.pattern, entry.category_id, entry.match, entry.direction, entry.action, now)
  );
  // Only rows still under a catch-all now: one moved by hand since the preview stays where it is.
  const movedFrom: number[] = [];
  for (const move of moves) {
    const byFrom = new Map<number, number[]>();
    for (const row of move.rows) {
      if (!names.has(row.from)) continue;
      byFrom.set(row.from, [...(byFrom.get(row.from) ?? []), row.id]);
    }
    for (const [from, ids] of byFrom) {
      statements.push(
        DB.prepare(
          `UPDATE transactions
              SET category_id = ?, filed_by = 'accepted', filed_category_id = ?, filed_at = ?
            WHERE profile_id = ? AND category_id = ? AND type IN ('expense', 'income')
              AND id IN (SELECT value FROM json_each(?))
            RETURNING id`
        ).bind(move.to, move.to, now, pid, from, JSON.stringify(ids))
      );
      movedFrom.push(from);
    }
  }
  const results = statements.length === 0 ? [] : await DB.batch(statements);
  const before = new Map(
    stored.map((row) => [`${row.match}|${row.direction}|${row.pattern}`, row])
  );
  const written: Taught['entries'] = entries.map((entry, at) => {
    const id = (results[at]?.results?.[0] as { id?: number } | undefined)?.id ?? 0;
    const was = before.get(`${entry.match}|${entry.direction}|${entry.pattern}`);
    return {
      ...entry,
      id,
      before: was
        ? {
            category_id: was.category_id,
            action: was.action === 'ask' ? 'ask' : 'file',
            stopped_at: was.stopped_at,
            stopped_by: was.stopped_by,
            stopped_category_id: was.stopped_category_id,
          }
        : null,
    };
  });
  const rows = results.slice(entries.length).flatMap((result, at) =>
    ((result.results ?? []) as { id: number }[]).map((row) => ({
      id: row.id,
      from: movedFrom[at]!,
    }))
  );
  const from = [...new Set(rows.map((row) => names.get(row.from) ?? ''))].filter(Boolean);
  return { entries: written, moved: rows.length > 0 ? { filed_at: now, rows, from } : null };
}

/**
 * Takes a teach back: an entry it made goes, one it changed is put back as it was; a moved row
 * goes back under its catch-all while it is still as the move left it.
 */
export async function undoTeaching(DB: D1Database, pid: number, body: UntaughtBody): Promise<void> {
  // Only while it is as the import wrote it: one the person has given another category or Ask me
  // since stays. A stop since is no change of the person's, and is taken back with it.
  const statements: D1PreparedStatement[] = body.entries.map(
    ({ id, before, category_id, action }) =>
      before === null
        ? DB.prepare(
            `DELETE FROM category_mappings
            WHERE id = ? AND profile_id = ? AND match IN ('word', 'payee')
              AND category_id IS ? AND action = ?`
          ).bind(id, pid, category_id, action)
        : DB.prepare(
            `UPDATE category_mappings
              SET category_id = ?, action = ?, stopped_at = ?, stopped_by = ?,
                  stopped_category_id = ?
            WHERE id = ? AND profile_id = ? AND match IN ('word', 'payee')
              AND category_id IS ? AND action = ?
              AND (? IS NULL OR EXISTS (SELECT 1 FROM categories WHERE id = ? AND profile_id = ?))`
          ).bind(
            before.category_id,
            before.action,
            before.stopped_at,
            before.stopped_by,
            before.stopped_category_id,
            id,
            pid,
            category_id,
            action,
            before.category_id,
            before.category_id,
            pid
          )
  );
  if (body.moved) {
    const byFrom = new Map<number, number[]>();
    for (const row of body.moved.rows)
      byFrom.set(row.from, [...(byFrom.get(row.from) ?? []), row.id]);
    for (const [from, ids] of byFrom) {
      statements.push(
        DB.prepare(
          `UPDATE transactions
              SET category_id = ?, filed_by = NULL, filed_category_id = NULL, filed_at = NULL
            WHERE profile_id = ? AND filed_by = 'accepted' AND filed_at = ?
              AND category_id = filed_category_id
              AND id IN (SELECT value FROM json_each(?))
              AND EXISTS (SELECT 1 FROM categories WHERE id = ? AND profile_id = ?)`
        ).bind(from, pid, body.moved.filed_at, JSON.stringify(ids), from, pid)
      );
    }
  }
  if (statements.length > 0) await DB.batch(statements);
}

/**
 * The teach an import writes after its rows, soft: the import stands whatever happens here. The
 * answer says what was written, or what Try again sends when the write failed.
 */
export async function teachAfterImport(
  DB: D1Database,
  pid: number,
  body: TeachBody | null
): Promise<{ taught: Taught } | { teach_failed: TeachBody } | Record<string, never>> {
  if (body === null) return {};
  try {
    return { taught: await teachWriter.writeTeaching(DB, pid, body) };
  } catch (error) {
    console.error('Writing what the review taught failed', error);
    return { teach_failed: body };
  }
}

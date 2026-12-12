/**
 * Worker-side SQL helper for `?tagId=` filtering on transactions.
 *
 * Joining `tags` and scoping `tg.profile_id IN (${inClause})` ensures that supplying a foreign
 * profile's or another user's `tagId` never leaks cross-profile rows.
 */
import type { Context } from 'hono';
import { parseTagIdParam } from '../../shared/tagFilter';

export function tagIdFromRequest(c: Context): number | null {
  return parseTagIdParam(c.req.query('tagId') ?? c.req.query('tag_id'));
}

export function tagFilterClause(
  tagId: number | null,
  pids: readonly number[],
  txAlias = 't'
): { sql: string; params: unknown[] } {
  if (tagId === null) return { sql: '', params: [] };
  const inClause = pids.map(() => '?').join(',');
  return {
    sql: ` AND EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.transaction_id = ${txAlias}.id AND tt.tag_id = ? AND tg.profile_id IN (${inClause}))`,
    params: [tagId, ...pids],
  };
}

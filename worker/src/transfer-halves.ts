/**
 * The two halves of a transfer between profiles, when one of them is edited or deleted on its own.
 *
 * A half stays locked while the person can still reverse the transfer: every other half exists
 * and sits in a profile they can write, which is what the reversal route asks for. Reversing
 * then undoes both halves together. Once a transfer can no longer be reversed (the other half's
 * owner left the household or was removed, that profile went private or summary only, or the
 * other half is gone), the person may edit or delete their own half, and the link is dropped on
 * both halves. The other half keeps everything but its group and role.
 */
import { canAccessProfile } from './profile';
import * as db from './db';

/** The groups among these halves that the person can still reverse. */
export async function reversibleTransferGroups(
  DB: D1Database,
  userId: number,
  halves: readonly { id: number | string; transfer_group_id?: string | null }[]
): Promise<Set<string>> {
  const groups = [
    ...new Set(halves.map((half) => half.transfer_group_id).filter((g): g is string => !!g)),
  ];
  if (groups.length === 0) return new Set();
  const others = await db.all<{ transfer_group_id: string; profile_id: number }>(
    DB,
    `SELECT DISTINCT transfer_group_id, profile_id
       FROM transactions
      WHERE transfer_group_id IN (SELECT value FROM json_each(?))
        AND id NOT IN (SELECT value FROM json_each(?))`,
    JSON.stringify(groups),
    JSON.stringify(halves.map((half) => Number(half.id)))
  );
  const reversible = new Set(others.map((other) => other.transfer_group_id));
  const writable = new Map<number, boolean>();
  for (const other of others) {
    if (!writable.has(other.profile_id)) {
      writable.set(other.profile_id, await canAccessProfile(DB, userId, other.profile_id, 'write'));
    }
    if (!writable.get(other.profile_id)) reversible.delete(other.transfer_group_id);
  }
  return reversible;
}

/**
 * Drops the link on every half of these groups, and changes nothing else on them. `guard` is SQL
 * that must still hold for the statement to apply, with its binds; the edit and delete routes
 * pass their unchangedSince guard, so a losing race drops no link.
 */
export function unlinkTransferGroups(
  DB: D1Database,
  groupIds: readonly string[],
  guard?: { sql: string; binds: readonly unknown[] }
): D1PreparedStatement {
  return DB.prepare(
    `UPDATE transactions
        SET transfer_group_id = NULL, transfer_role = NULL
      WHERE transfer_group_id IN (SELECT value FROM json_each(?))${guard ? ` AND ${guard.sql}` : ''}`
  ).bind(JSON.stringify(groupIds), ...(guard?.binds ?? []));
}

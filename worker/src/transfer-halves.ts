/**
 * The two halves of a transfer between profiles, when one of them is edited or deleted on its own.
 *
 * Both halves stay locked while anyone can still reverse the transfer: its other half exists, and
 * one person can write every profile it touches, which is what the reversal route asks for. That
 * holds for a member who could never reverse it themselves too, because the link is still
 * connected. Reversing then undoes both halves together. Once nobody can (the last person who
 * could write both sides left the household or was removed, a profile went private, View only or
 * Totals only, or the other half is gone), either side may edit or delete their own half, and the link is
 * dropped on both halves. The other half keeps everything but its group and role.
 */
import { canAccessProfile } from './profile';
import * as db from './db';

/** The groups among these halves that someone can still reverse. */
export async function reversibleTransferGroups(
  DB: D1Database,
  halves: readonly { id: number | string; transfer_group_id?: string | null }[]
): Promise<Set<string>> {
  const groups = [
    ...new Set(halves.map((half) => half.transfer_group_id).filter((g): g is string => !!g)),
  ];
  if (groups.length === 0) return new Set();
  const changing = new Set(halves.map((half) => Number(half.id)));
  const rows = await db.all<{ id: number; transfer_group_id: string; profile_id: number }>(
    DB,
    `SELECT id, transfer_group_id, profile_id
       FROM transactions
      WHERE transfer_group_id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(groups)
  );

  // The profiles each transfer touches, and the transfers whose other half still exists.
  const touched = new Map<string, Set<number>>();
  for (const row of rows) {
    let profiles = touched.get(row.transfer_group_id);
    if (!profiles) touched.set(row.transfer_group_id, (profiles = new Set()));
    profiles.add(row.profile_id);
  }
  const connected = new Set(
    rows.filter((row) => !changing.has(Number(row.id))).map((row) => row.transfer_group_id)
  );
  if (connected.size === 0) return new Set();

  // Only a profile's owner or a member of its household can write it, so these are everyone
  // who might reverse one of the transfers. canAccessProfile decides who actually can.
  const profileIds = [...new Set(rows.map((row) => row.profile_id))];
  const people = await db.all<{ user_id: number }>(
    DB,
    `SELECT user_id FROM profiles
      WHERE id IN (SELECT value FROM json_each(?)) AND user_id IS NOT NULL
     UNION
     SELECT hm.user_id
       FROM household_members hm
       JOIN profiles p ON p.household_id = hm.household_id
      WHERE p.id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(profileIds),
    JSON.stringify(profileIds)
  );
  const writable = new Map<string, boolean>();
  const canWrite = async (userId: number, profileId: number) => {
    const key = `${userId}:${profileId}`;
    let ok = writable.get(key);
    if (ok === undefined) {
      ok = await canAccessProfile(DB, userId, profileId, 'write');
      writable.set(key, ok);
    }
    return ok;
  };
  const canReverse = async (userId: number, group: string) => {
    for (const profileId of touched.get(group) ?? []) {
      if (!(await canWrite(userId, profileId))) return false;
    }
    return true;
  };

  const reversible = new Set<string>();
  for (const group of connected) {
    for (const { user_id } of people) {
      if (await canReverse(user_id, group)) {
        reversible.add(group);
        break;
      }
    }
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

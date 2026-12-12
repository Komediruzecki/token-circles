/**
 * cross-profile-netting — SQL fragment for netting balanced cross-profile transfer pairs
 * in combined household views (when X-Profile-Ids selects 2+ profiles).
 *
 * When viewing a single profile (`pids.length <= 1`), returns an empty clause so
 * Borrowed outflows and Reimbursements inflows show normally on that profile.
 *
 * When viewing multiple profiles (`pids.length > 1`), excludes any transaction whose
 * `transfer_group_id` spans 2+ profiles within the selected `pids`, netting internal
 * household transfers to 0 spending and 0 income automatically while keeping account
 * balances intact.
 */

export function internalTransferNettingSql(
  tableAlias: string,
  pids: readonly number[]
): { clause: string; params: number[] } {
  if (pids.length <= 1) return { clause: '', params: [] };
  const prefix = tableAlias ? `${tableAlias}.` : '';
  const inClause = pids.map(() => '?').join(',');
  return {
    clause: ` AND (${prefix}transfer_group_id IS NULL OR ${prefix}transfer_group_id NOT IN (SELECT transfer_group_id FROM transactions WHERE transfer_group_id IS NOT NULL AND profile_id IN (${inClause}) GROUP BY transfer_group_id HAVING COUNT(DISTINCT profile_id) > 1))`,
    params: [...pids],
  };
}

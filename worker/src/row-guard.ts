// The Worker's side of shared/rowGuard.ts: "each of these rows still exists with the values the
// plan read", as a condition every statement of a guarded write carries. The statement that breaks
// it (an update or a delete of one of those rows) runs last in its batch, so when that statement
// changed nothing, no statement before it did either, and the route answers 409 with ROW_GUARD_MESSAGES.
import { GUARDED_COLUMNS } from '../../shared/rowGuard';
import type { RowAsRead } from '../../shared/rowGuard';
import type { Guard } from './recompute-balances';

/** The columns a plan reads besides its own, so a guard can be built from what it read. */
export const GUARD_READ_COLUMNS = 'amount_local, updated_at';

const ONE_ROW = `EXISTS (SELECT 1 FROM transactions
                  WHERE id = ? AND profile_id = ?
                    AND ${GUARDED_COLUMNS.map((column) => `${column} IS ?`).join(' AND ')})`;

/** The condition that every row in `rows` is still stored, in the profile, as it was read. */
export function rowsStillAsRead(rows: readonly RowAsRead[], pid: number): Guard {
  if (rows.length === 0) return { sql: '1', binds: [] };
  return {
    sql: rows.map(() => ONE_ROW).join(' AND '),
    binds: rows.flatMap((row) => [row.id, pid, ...GUARDED_COLUMNS.map((column) => row[column])]),
  };
}

/** Whether the guarded statement at `index` of a batch's results changed a row. */
export function landed(results: readonly D1Result[], index: number): boolean {
  return (results[index]?.meta?.changes ?? 0) > 0;
}

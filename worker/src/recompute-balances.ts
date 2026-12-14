// The stored account balance, kept equal to the balance worked out from anchors and rows (L3,
// shared/balanceAnchors.ts).
//
// An account's balance is its latest anchor plus the rows after it; an account with no anchor yet
// keeps the rule from before anchors, its starting balance plus every row. Row by row, the same
// convention as shared/balanceAnchors.ts rowEffects (the Worker's options):
//   - expense and transfer take from account_id, on the row's date (a transfer stored without a
//     destination too, as the Worker always had it);
//   - income adds to account_id, on the row's date;
//   - a transfer adds to transfer_account_id on transfer_date, or on its date when that is empty;
//   - an income with NO account_id adds to transfer_account_id the same way.
// Money math is base currency (amount_local first, falling back to amount), to the cent.
//
// `accounts.balance` is a cache of that figure. Every write in the Worker that can move it puts
// balanceRefreshStatements in the same batch as the write, after it, so the cache is computed from
// the batch's own result in one atomic step: two devices writing at once can never leave it
// stale, and a guarded write that changes nothing leaves it as it was.
import * as db from './db';

/** D1 binds at most 100 values a statement. */
const IDS_PER_STATEMENT = 90;

/** The latest anchor's day for the account being updated, or NULL when it has none. */
const LATEST_DAY = `(SELECT MAX(x.as_of_date) FROM account_anchors x WHERE x.account_id = accounts.id)`;

/** The balance the account's rows start from: its latest anchor, else its starting balance. */
const BASE = `COALESCE(
    (SELECT x.balance FROM account_anchors x WHERE x.account_id = accounts.id
      ORDER BY x.as_of_date DESC LIMIT 1),
    accounts.starting_balance, 0)`;

/** Money leaving or reaching account_id, after the latest anchor. */
const OWN_SIDE = `COALESCE((
    SELECT SUM(CASE WHEN t.type = 'income' THEN COALESCE(t.amount_local, t.amount)
                    ELSE -COALESCE(t.amount_local, t.amount) END)
      FROM transactions t
     WHERE t.account_id = accounts.id AND t.type IN ('income', 'expense', 'transfer')
       AND (${LATEST_DAY} IS NULL OR t.date > ${LATEST_DAY})), 0)`;

/** Money reaching transfer_account_id, on the day it arrived, after the latest anchor. */
const ARRIVING_SIDE = `COALESCE((
    SELECT SUM(COALESCE(t.amount_local, t.amount))
      FROM transactions t
     WHERE t.transfer_account_id = accounts.id
       AND (t.type = 'transfer' OR (t.type = 'income' AND t.account_id IS NULL))
       AND (${LATEST_DAY} IS NULL
            OR COALESCE(NULLIF(t.transfer_date, ''), t.date) > ${LATEST_DAY})), 0)`;

/** The computed balance of the `accounts` row being updated, as SQL. */
export const COMPUTED_BALANCE_SQL = `ROUND(${BASE} + ${OWN_SIDE} + ${ARRIVING_SIDE}, 2)`;

/**
 * The statements that set each account's stored balance to its computed one. Put them in the same
 * batch as the write that moves the balance, after it.
 */
export function balanceRefreshStatements(
  DB: D1Database,
  accountIds: Iterable<number | null | undefined>
): D1PreparedStatement[] {
  const ids = [
    ...new Set(
      [...accountIds].filter(
        (id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0
      )
    ),
  ];
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_STATEMENT) {
    const group = ids.slice(i, i + IDS_PER_STATEMENT);
    statements.push(
      DB.prepare(
        `UPDATE accounts SET balance = ${COMPUTED_BALANCE_SQL}
          WHERE id IN (${group.map(() => '?').join(', ')})`
      ).bind(...group)
    );
  }
  return statements;
}

/**
 * Set each account's stored balance to its computed one, as a write of its own. Used where the
 * balance moved through several batches (an import, an undo, a link) and to repair it
 * (POST /api/accounts/recompute-balances).
 */
export async function recomputeBalancesForAccounts(
  DB: D1Database,
  accountIds: Iterable<number | null | undefined>
): Promise<void> {
  const statements = balanceRefreshStatements(DB, accountIds);
  if (statements.length > 0) await db.batch(DB, statements);
}

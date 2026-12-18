/**
 * A stored transaction as the balance reads it, and the guard that it is still as read: used by
 * every write that reverses a row's effect on its account (routes/transactions.ts, the bill payment
 * writes in billExpenses.ts). Kept apart from routes/transactions.ts so a module the reminder cron
 * reaches can import them without a cycle back into the routes.
 */
import type { LedgerRow } from '../../shared/balanceAnchors';

/** The fields of a stored transaction these read. */
export interface StoredTxRow {
  type: string | null;
  amount: number;
  amount_local?: number | null;
  account_id: number | null;
  transfer_account_id: number | null;
  date?: string | null;
  transfer_date?: string | null;
}

/** A stored row as the balance reads it (shared/balanceAnchors.ts). */
export function ledgerRowOf(row: StoredTxRow): LedgerRow {
  return {
    type: row.type,
    amount: row.amount,
    amount_local: row.amount_local ?? null,
    account_id: row.account_id,
    transfer_account_id: row.transfer_account_id,
    date: String(row.date ?? ''),
    transfer_date: row.transfer_date ?? null,
  };
}

/**
 * "This transaction is still exactly as I read it" — as SQL, for the balance-relevant fields only.
 *
 * Editing or deleting a transaction means reversing its OLD effect on the account and applying the
 * new one, and the old effect is computed in JS from a row read before the write. Two edits landing
 * together each read the same original, so each reversed it: a 100 expense edited to 50 on a laptop
 * and to 30 on a phone credited the account 200 and debited 80, and the balance was permanently
 * 50 out. The batch was atomic; what was not atomic was the decision.
 *
 * Every statement in those batches carries this, and the statement that changes the row goes LAST
 * so the ones before it still see the pre-state. A batch is one transaction, so the loser sees the
 * winner's committed row, matches nothing, and writes nothing — and says so with a 409 rather than
 * reporting a success that silently lost.
 *
 * The fields are exactly the ones the balance reads, the dates included: since balance anchors (L3)
 * a row moves today's balance only when it is dated after its account's latest anchor, and inside a
 * checked period it moves that check instead. An edit that only touches the description does not
 * collide with one that only touches the notes, because neither changes what the other has to
 * reverse.
 */
export function unchangedSince(row: StoredTxRow, id: number | string, pid: number) {
  return {
    sql: `(SELECT COUNT(*) FROM transactions
            WHERE id = ? AND profile_id = ?
              AND type = ? AND amount = ?
              AND amount_local IS ? AND account_id IS ? AND transfer_account_id IS ?
              AND date IS ? AND transfer_date IS ?) = 1`,
    binds: [
      id,
      pid,
      row.type,
      row.amount,
      row.amount_local ?? null,
      row.account_id ?? null,
      row.transfer_account_id ?? null,
      row.date ?? null,
      row.transfer_date ?? null,
    ] as const,
  };
}

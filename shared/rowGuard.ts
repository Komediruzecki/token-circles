// The guard on a write planned from stored rows (linking two rows into a transfer, an import
// linking a row into a stored one, unlinking a transfer, undoing an import's links): each row the
// plan read still exists with the values it read. Between the read and the write another device
// can edit or delete one of them, and a write planned from the old values would then link a row
// that changed, put a source onto a row that is gone, or delete a row nobody meant to delete.
//
// The Worker carries the guard in every statement of the write (worker/src/row-guard.ts), with the
// statement that breaks it last, so a batch whose guard failed changes nothing. Local-first reads
// the rows again inside its write transaction and compares them with stillAsRead.

/** What both runtimes answer when a guarded write found its rows changed. */
export const ROWS_CHANGED = 'These rows were changed on another device. Reload and try again.';

/** The values of a stored row that a guarded write checks. */
export interface RowAsRead {
  id: number;
  type: string | null;
  amount: number | null;
  amount_local: number | null;
  account_id: number | null;
  transfer_account_id: number | null;
  date: string | null;
  transfer_date: string | null;
  updated_at: string | null;
}

/** The columns a guarded write checks, in the order worker/src/row-guard.ts binds them. */
export const GUARDED_COLUMNS = [
  'type',
  'amount',
  'amount_local',
  'account_id',
  'transfer_account_id',
  'date',
  'transfer_date',
  'updated_at',
] as const;

/** A stored row as either runtime holds it: its id and, maybe, the checked columns. */
export type StoredRowLike = { id: number } & {
  [Column in (typeof GUARDED_COLUMNS)[number]]?: unknown;
};

const valueOf = (value: unknown): string | number | null =>
  typeof value === 'number' || typeof value === 'string' ? value : null;

/** A stored row's checked values, as a plan read them. A missing value reads as null. */
export function rowAsRead(row: StoredRowLike): RowAsRead {
  return {
    id: row.id,
    type: valueOf(row.type) as string | null,
    amount: valueOf(row.amount) as number | null,
    amount_local: valueOf(row.amount_local) as number | null,
    account_id: valueOf(row.account_id) as number | null,
    transfer_account_id: valueOf(row.transfer_account_id) as number | null,
    date: valueOf(row.date) as string | null,
    transfer_date: valueOf(row.transfer_date) as string | null,
    updated_at: valueOf(row.updated_at) as string | null,
  };
}

/** Whether `now` (the row read again, or undefined when it is gone) still has the values read. */
export function stillAsRead(read: RowAsRead, now: StoredRowLike | undefined): boolean {
  if (!now || now.id !== read.id) return false;
  const again = rowAsRead(now);
  return GUARDED_COLUMNS.every((column) => again[column] === read[column]);
}

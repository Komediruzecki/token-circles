/**
 * A statement read into the wrong account.
 *
 * A bank file the app has not seen before does not say which of the person's accounts it is of, so
 * they pick one. With the wrong one picked its rows are new there, while another account has them
 * already: the same amounts, moved the same way, on the same days. When that goes for at least half
 * of the statement, the import says so (importPlan.ts `other_account`).
 *
 * Statements read together are judged one by one: a short one would never be half of the rows its
 * account gets when a long one goes into the same account.
 *
 * One or two such rows say nothing: a bank takes one monthly fee from each of a person's accounts.
 */
import { moneyOf, sidesOf } from './lookAlikes';
import type { LedgerRow, LedgerSide } from './lookAlikes';

const FEWEST_ROWS = 3;

/** A statement's row, by the side of it that is the statement's own. */
export interface StatementRow {
  /** The account it is read into; null when it is not known. */
  account: number | null;
  /** Which of the statements read together it is from; null when there is one per account. */
  file: number | null;
  way: LedgerSide['way'];
  currency: string;
  amount: number;
  /** YYYY-MM-DD. */
  date: string;
  /** Whether that account has it already. */
  here: boolean;
}

export interface OtherAccount {
  /** The account the statement is read into. */
  picked: number;
  /** The account that has its rows. */
  other: number;
  /** Those rows, by their position. */
  rows: number[];
  /** How many rows that statement has. */
  of: number;
}

const bookingOf = (way: LedgerSide['way'], row: Pick<LedgerRow, 'currency' | 'amount' | 'date'>) =>
  [way, row.date, moneyOf(row)].join('\x00');

/** For each statement, the account that has most of its rows already, when that isn't the picked one. */
export function otherAccounts(
  rows: readonly StatementRow[],
  stored: readonly LedgerRow[]
): OtherAccount[] {
  const statements = new Map<string, { picked: number; of: number; open: Map<string, number[]> }>();
  for (const [index, row] of rows.entries()) {
    if (row.account === null) continue;
    const key = `${row.account}\x00${row.file ?? ''}`;
    const statement = statements.get(key) ?? { picked: row.account, of: 0, open: new Map() };
    statements.set(key, statement);
    statement.of++;
    if (row.here) continue;
    const booking = bookingOf(row.way, row);
    statement.open.set(booking, [...(statement.open.get(booking) ?? []), index]);
  }
  // How often each account has each booking the statements left open.
  const wanted = new Set([...statements.values()].flatMap(({ open }) => [...open.keys()]));
  const has = new Map<number, Map<string, number>>();
  for (const row of stored) {
    for (const { way, account } of sidesOf(row)) {
      const booking = bookingOf(way, row);
      if (!wanted.has(booking)) continue;
      const bookings = has.get(account) ?? new Map<string, number>();
      bookings.set(booking, (bookings.get(booking) ?? 0) + 1);
      has.set(account, bookings);
    }
  }
  const found: OtherAccount[] = [];
  for (const { picked, of, open } of statements.values()) {
    let best: OtherAccount | null = null;
    for (const [other, bookings] of has) {
      if (other === picked) continue;
      const theirs = [...open]
        .flatMap(([booking, indices]) => indices.slice(0, bookings.get(booking) ?? 0))
        .sort((a, b) => a - b);
      if (theirs.length > (best?.rows.length ?? 0)) best = { picked, other, rows: theirs, of };
    }
    if (best && best.rows.length >= FEWEST_ROWS && best.rows.length * 2 >= of) found.push(best);
  }
  return found;
}

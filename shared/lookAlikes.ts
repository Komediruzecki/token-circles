/**
 * Rows of an import that look like a transaction the app has already.
 *
 * An import knows a stored row by the line it came from, or by its date, text, amount and account.
 * A payment the person added in the app has their own words, and so has a sheet they keep beside
 * their bank's statements, so the bank's line for it matches neither and would count twice. Such a
 * row is imported as before, and a note names it (importPlan.ts `look_alike`).
 *
 * A row looks like a stored transaction when the same amount moved the same way on the same account
 * in the same currency, at most LOOK_ALIKE_DAYS apart. Each side of a stored transaction stands for
 * one row, the closest days first: a transfer has two, as each account's statement lists its own.
 *
 * Two rows of one kind of source are never compared: a bank lists each booking once, so one price
 * on two days of its statements is two payments, and the same goes for a sheet.
 */
import { dayNumber } from './calendarMonths';

/** A bank books a card payment up to a few days after it was made, a weekend included. */
export const LOOK_ALIKE_DAYS = 5;

/** What a source lists: one account's bookings, or rows that name both accounts. */
export type SourceNature = 'statement' | 'ledger';

export interface LedgerRow {
  type: string;
  account: number | null;
  /** Where a transfer's money goes. */
  transferAccount: number | null;
  currency: string;
  amount: number;
  /** YYYY-MM-DD. */
  date: string;
}

export interface StoredLedgerRow<T> extends LedgerRow {
  item: T;
  /** Its sources, as they are stored; none for one added in the app. */
  sources: ReadonlyArray<{ kind: unknown; side?: unknown }>;
  /** The rows of this import that were recognised as it. */
  recognised: readonly LedgerRow[];
}

/** One account's side of a row: the way the money moved there. */
interface Side {
  way: 'out' | 'in';
  key: string;
}

function sidesOf(row: LedgerRow): Side[] {
  const cents = Math.round(Math.abs(row.amount) * 100);
  const side = (way: Side['way'], account: number | null): Side[] =>
    account === null ? [] : [{ way, key: [way, account, row.currency, cents].join('\x00') }];
  if (row.type === 'income') return side('in', row.account);
  if (row.type === 'expense') return side('out', row.account);
  return [...side('out', row.account), ...side('in', row.transferAccount)];
}

/** Whether a source of the import's own kind, or one of unknown kind, listed that side already. */
function listedBy(nature: SourceNature, way: Side['way'], stored: StoredLedgerRow<unknown>) {
  return stored.sources.some(({ kind, side }) => {
    if (kind === 'backfill') return true;
    return nature === 'ledger' ? side === 'both' : side === (way === 'out' ? 'from' : 'to');
  });
}

/** For each row that looks like a stored transaction, by its position in `rows`: that transaction. */
export function lookAlikes<T>(
  rows: readonly LedgerRow[],
  stored: readonly StoredLedgerRow<T>[],
  nature: SourceNature
): Map<number, T> {
  const wanted = new Set(rows.flatMap((row) => sidesOf(row).map(({ key }) => key)));
  const bySide = new Map<string, { day: number; item: T; used: boolean }[]>();
  for (const entry of stored) {
    const sides = sidesOf(entry).filter(({ key }) => wanted.has(key));
    if (sides.length === 0) continue;
    const recognised = new Set(entry.recognised.flatMap((row) => sidesOf(row).map((s) => s.key)));
    const day = dayNumber(entry.date);
    for (const { way, key } of sides) {
      if (recognised.has(key) || listedBy(nature, way, entry)) continue;
      const bucket = bySide.get(key) ?? [];
      bucket.push({ day, item: entry.item, used: false });
      bySide.set(key, bucket);
    }
  }
  const pairs = rows.flatMap((row, index) => {
    const day = dayNumber(row.date);
    return sidesOf(row)
      .flatMap(({ key }) => bySide.get(key) ?? [])
      .map((slot) => ({ index, slot, gap: Math.abs(slot.day - day) }))
      .filter(({ gap }) => gap <= LOOK_ALIKE_DAYS);
  });
  pairs.sort((a, b) => a.gap - b.gap || a.index - b.index);
  const found = new Map<number, T>();
  for (const { index, slot } of pairs) {
    if (slot.used || found.has(index)) continue;
    slot.used = true;
    found.set(index, slot.item);
  }
  return found;
}

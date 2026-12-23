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
 *
 * An import can join a look-alike to the stored row instead (shared/joinedLines.ts): the row then
 * holds the line as one of its sources, and that side is listed from then on.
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
export interface LedgerSide {
  way: 'out' | 'in';
  account: number;
}

export function sidesOf(row: LedgerRow): LedgerSide[] {
  const side = (way: LedgerSide['way'], account: number | null): LedgerSide[] =>
    account === null ? [] : [{ way, account }];
  if (row.type === 'income') return side('in', row.account);
  if (row.type === 'expense') return side('out', row.account);
  return [...side('out', row.account), ...side('in', row.transferAccount)];
}

/** What moved, in cents, so that two readings of one amount are equal. */
export const moneyOf = (row: Pick<LedgerRow, 'currency' | 'amount'>): string =>
  `${row.currency}\x00${Math.round(Math.abs(row.amount) * 100)}`;

/** A row's sides with their keys: the same money, moved the same way on the same account. */
const keyedSides = (row: LedgerRow) =>
  sidesOf(row).map(({ way, account }) => ({ way, key: [way, account, moneyOf(row)].join('\x00') }));

/** Whether a source of the import's own kind, or one of unknown kind, listed that side already. */
function listedBy(nature: SourceNature, way: LedgerSide['way'], stored: StoredLedgerRow<unknown>) {
  return stored.sources.some(({ kind, side }) => {
    if (kind === 'backfill') return true;
    return nature === 'ledger' ? side === 'both' : side === (way === 'out' ? 'from' : 'to');
  });
}

/** A row and a stored transaction's side it may stand for, at most LOOK_ALIKE_DAYS apart. */
export interface LookAlikeCandidate<T> {
  /** The row's position in `rows`. */
  at: number;
  item: T;
  /** Days between the two. */
  gap: number;
  /** The stored side: a row takes one, and one side is taken once. */
  slot: number;
}

/** Every row and stored side that may be one payment: the same money, the same way, close enough. */
export function lookAlikeCandidates<T>(
  rows: readonly LedgerRow[],
  stored: readonly StoredLedgerRow<T>[],
  nature: SourceNature,
  /** What a candidate names its row by: its position in `rows` unless this says otherwise. */
  indexOf: (at: number) => number = (at) => at
): LookAlikeCandidate<T>[] {
  const wanted = new Set(rows.flatMap((row) => keyedSides(row).map(({ key }) => key)));
  const bySide = new Map<string, { day: number; item: T; slot: number }[]>();
  let slots = 0;
  for (const entry of stored) {
    const sides = keyedSides(entry).filter(({ key }) => wanted.has(key));
    if (sides.length === 0) continue;
    const recognised = new Set(
      entry.recognised.flatMap((row) => keyedSides(row).map((s) => s.key))
    );
    const day = dayNumber(entry.date);
    for (const { way, key } of sides) {
      if (recognised.has(key) || listedBy(nature, way, entry)) continue;
      const bucket = bySide.get(key) ?? [];
      bucket.push({ day, item: entry.item, slot: slots++ });
      bySide.set(key, bucket);
    }
  }
  const found: LookAlikeCandidate<T>[] = [];
  rows.forEach((row, position) => {
    const day = dayNumber(row.date);
    const at = indexOf(position);
    for (const { key } of keyedSides(row)) {
      for (const { item, slot, day: storedDay } of bySide.get(key) ?? []) {
        const gap = Math.abs(storedDay - day);
        if (gap <= LOOK_ALIKE_DAYS) found.push({ at, item, slot, gap });
      }
    }
  });
  return found;
}

/**
 * The candidates paired one for one: `first`, the pairs a person chose, while each still holds;
 * then, between the candidates of one row or one stored side, one `prefer` says fits (a shared
 * payee word, the category the row would be filed under) before a nearer date, and an earlier row
 * before a later one.
 */
export function pairLookAlikes<T>(
  candidates: readonly LookAlikeCandidate<T>[],
  options: {
    prefer?: (at: number, item: T) => boolean;
    first?: ReadonlyArray<{ at: number; item: T }>;
  } = {}
): Map<number, T> {
  const used = new Set<number>();
  const found = new Map<number, T>();
  const take = ({ at, item, slot }: LookAlikeCandidate<T>) => {
    used.add(slot);
    found.set(at, item);
  };
  if (options.first && options.first.length > 0) {
    const byRow = new Map<number, LookAlikeCandidate<T>[]>();
    for (const candidate of candidates) {
      const list = byRow.get(candidate.at);
      if (list) list.push(candidate);
      else byRow.set(candidate.at, [candidate]);
    }
    for (const { at, item } of options.first) {
      if (found.has(at)) continue;
      const held = byRow.get(at)?.find((c) => c.item === item && !used.has(c.slot));
      if (held) take(held);
    }
  }
  const prefer = options.prefer;
  // Ranked by place, so no candidate is copied: a busy ledger has hundreds per row.
  const fits = new Uint8Array(candidates.length);
  if (prefer) candidates.forEach((c, i) => (fits[i] = prefer(c.at, c.item) ? 0 : 1));
  const order = Array.from(candidates.keys());
  order.sort(
    (a, b) =>
      fits[a]! - fits[b]! ||
      candidates[a]!.gap - candidates[b]!.gap ||
      candidates[a]!.at - candidates[b]!.at
  );
  for (const i of order) {
    const candidate = candidates[i]!;
    if (used.has(candidate.slot) || found.has(candidate.at)) continue;
    take(candidate);
  }
  return found;
}

/** For each row that looks like a stored transaction, by its position in `rows`: that transaction. */
export function lookAlikes<T>(
  rows: readonly LedgerRow[],
  stored: readonly StoredLedgerRow<T>[],
  nature: SourceNature
): Map<number, T> {
  return pairLookAlikes(lookAlikeCandidates(rows, stored, nature));
}

/**
 * Rows waiting at a balance check, asked as one question (6.1.0): what does the bank show now?
 *
 * A row an import holds at a check (shared/checkedPeriod.ts) is one of three things, and the app
 * can tell the person what each answer does to the balance:
 *
 *   1. The typed balance did not have the row yet. Imported with the check kept, the balance stays
 *      too high by the rows' sum, as a balance is its latest check plus the rows after it. The
 *      check should move with the rows (`move`, shared/balanceAnchors.ts planCheckMove).
 *   2. The typed balance had it already. Imported with the check kept (`keep`) is right.
 *   3. The row is in the app already, put right in a sheet or typed by hand: its twin. Skipping it
 *      is right; importing it makes a double.
 *
 * So the screen shows the balance each answer leaves (`keep`, the balance now, and `move`, that
 * plus the rows), and a row with a twin asks Same payment or Another payment first. It asks only
 * when the answer could be true: never at a statement's or the bank's own check, which had the
 * rows, and never for a row whose value in the account's money isn't known, or a move between two
 * accounts that both wait.
 */
import { checkDayLabel } from './balanceAnchors';
import { dayNumber } from './calendarMonths';
import { CHECKED_PERIOD_MESSAGES } from './checkedPeriod.messages';
import { formatDate } from './dateFormat';
import { readName } from './filing/words';
import {
  LOOK_ALIKE_DAYS,
  lookAlikeCandidates,
  moneyOf,
  pairLookAlikes,
  sidesOf,
} from './lookAlikes';
import { toCents } from './money';
import type { LookAlikeCandidate, LedgerRow, SourceNature, StoredLedgerRow } from './lookAlikes';

// ---- The twin ---------------------------------------------------------------------------------

/** Whether two texts share a word that names who was paid (shared/filing/words.ts). */
export function sharePayeeWord(a: string, b: string): boolean {
  const left = new Set(readName(a).words);
  if (left.size === 0) return false;
  return readName(b).words.some((word) => left.has(word));
}

/** A stored row that a waiting row may be, with the words it is known by. */
export interface TwinLine<T> {
  item: T;
  row: LedgerRow;
  /** Its texts: the transaction's description, and its line's where it has one. */
  texts: readonly string[];
}

const sideKeys = (row: LedgerRow): string[] =>
  sidesOf(row).map(({ way, account }) => [way, account, moneyOf(row)].join('\x00'));

/**
 * The twin of each held row, by its index: a transaction already in the app that the row may be.
 * Same account, direction, currency and cents, at most LOOK_ALIKE_DAYS apart, one for one, the
 * nearest first:
 *
 *   - a look-alike (shared/lookAlikes.ts): from another kind of source, or typed by hand, and not
 *     recognised as any row of this read; or
 *   - a line of this same sheet that the read no longer has, whose texts share a payee word with
 *     the row (`lines`): the person put the row right in the sheet.
 */
export function heldRowTwins<T>(
  held: ReadonlyArray<{ index: number; row: LedgerRow; description: string }>,
  stored: readonly StoredLedgerRow<T>[],
  nature: SourceNature,
  lines: ReadonlyArray<TwinLine<T>>
): Map<number, T> {
  if (held.length === 0) return new Map();
  const candidates: LookAlikeCandidate<T>[] = lookAlikeCandidates(
    held.map((h) => h.row),
    stored,
    nature,
    (at) => held[at]!.index
  );
  // The sheet's own lines take slots after every look-alike's.
  let slot = candidates.reduce((most, c) => Math.max(most, c.slot), -1) + 1;
  for (const line of lines) {
    const keys = new Set(sideKeys(line.row));
    const day = dayNumber(line.row.date);
    for (const { index, row, description } of held) {
      if (!sideKeys(row).some((key) => keys.has(key))) continue;
      const gap = Math.abs(dayNumber(row.date) - day);
      if (!(gap <= LOOK_ALIKE_DAYS)) continue;
      if (!line.texts.some((text) => sharePayeeWord(description, text))) continue;
      candidates.push({ at: index, item: line.item, gap, slot });
    }
    slot += 1;
  }
  return pairLookAlikes(candidates);
}

/** A stored transaction as the waiting list reads it, for a twin and the rule that finds one. */
export interface WaitingStoredRow {
  id: number;
  date: string;
  description: string;
  amount: number;
  currency: string;
  type: string;
  account_id: number | null;
  transfer_account_id: number | null;
}

/** A waiting row as the twin rule reads it. */
export interface WaitingRowShape {
  id: number;
  date: string;
  description: string;
  amount: number;
  currency: string;
  from_account_id: number | null;
  to_account_id: number | null;
}

/** A waiting row as a ledger row: money out of `from`, into `to`, or a move between them. */
export function waitingLedgerRow(item: WaitingRowShape): LedgerRow {
  const type =
    item.from_account_id !== null && item.to_account_id !== null
      ? 'transfer'
      : item.from_account_id !== null
        ? 'expense'
        : 'income';
  return {
    type,
    account: type === 'income' ? item.to_account_id : item.from_account_id,
    transferAccount: type === 'transfer' ? item.to_account_id : null,
    currency: item.currency.toUpperCase(),
    amount: Math.abs(item.amount),
    date: item.date,
  };
}

const storedLedgerRow = (row: WaitingStoredRow): LedgerRow => ({
  type: row.type,
  account:
    row.type === 'income' && row.account_id === null ? row.transfer_account_id : row.account_id,
  transferAccount: row.type === 'transfer' ? row.transfer_account_id : null,
  currency: row.currency.toUpperCase(),
  amount: Math.abs(Number(row.amount) || 0),
  date: row.date,
});

/**
 * The twins of rows held by 6.0.x, which kept none: the same rule against the stored rows, each
 * sharing a payee word with the row, one for one, the nearest first. `taken` are stored rows that
 * other waiting rows name as their twin already.
 */
export function fallbackTwins(
  items: readonly WaitingRowShape[],
  stored: readonly WaitingStoredRow[],
  taken: ReadonlySet<number> = new Set()
): Map<number, WaitingStoredRow> {
  const lines = stored
    .filter((row) => !taken.has(row.id))
    .map((row) => ({ item: row, row: storedLedgerRow(row), texts: [row.description] }));
  const found = heldRowTwins(
    items.map((item) => ({
      index: item.id,
      row: waitingLedgerRow(item),
      description: item.description,
    })),
    [],
    'ledger',
    lines
  );
  return found;
}

/** Whether a twin the item names is still there with the item's amount, so the list shows it. */
export function twinStillThere(
  item: Pick<WaitingRowShape, 'amount'>,
  row: WaitingStoredRow | undefined
): row is WaitingStoredRow {
  return (
    row !== undefined &&
    Math.round(Math.abs(Number(row.amount) || 0) * 100) === Math.round(Math.abs(item.amount) * 100)
  );
}

// ---- The figures ------------------------------------------------------------------------------

/**
 * One of the account's checks on or after its earliest waiting row's day. An opening balance is
 * among them (source `migrated`) when the account has checks from before it.
 */
export interface WaitingCheck {
  as_of_date: string;
  balance: number;
  source: string;
}

/** An account with rows waiting at its checks, as the list answers it. */
export interface WaitingAccountView {
  account_id: number;
  account: string | null;
  type: string | null;
  /** The account's balance now. */
  balance: number;
  /** Its checks on or after the earliest waiting row's day, oldest first. */
  checks: WaitingCheck[];
  /** Whether the question is asked for all its waiting rows (asksAbout). */
  asks: boolean;
}

/**
 * Whether the question can be asked about rows whose day `checks` lie on or after: each check is
 * the person's own typed one, as the checks move with the rows (planCheckMove). A statement's or
 * the bank's figure has the rows already, and an opening balance starts the count again, so rows
 * from before it change nothing the bank shows now.
 */
export function asksAbout(checks: readonly WaitingCheck[]): boolean {
  return checks.length > 0 && checks.every((check) => check.source === 'you');
}

/** A waiting row as the figures read it. */
export interface WaitingEffectRow {
  id: number;
  date: string;
  /**
   * What the row does to the account's balance once in, in its money: null when it waits at the
   * checks of two accounts (a move between them) or its value there isn't known.
   */
  effect: number | null;
}

/** What one check would read after the rows, with the check moved. */
export interface WaitingCheckLine {
  as_of_date: string;
  from: number;
  to: number;
}

export interface WaitingFigures {
  /** The balance now: the rows in, the checks kept. */
  keep: number;
  /** The balance now plus the rows: the checks moved with them. */
  move: number;
  /** The rows the figures count, by id. */
  counted: number[];
  /** Every check on or after the earliest counted row's day, oldest first. */
  checks: WaitingCheckLine[];
  /** Both figures are the same: the rows cancel out, so there is nothing to ask. */
  same: boolean;
}

/**
 * The two balances the question offers for `items` of one account: `keep` the balance now, and
 * `move` that plus the rows' effects. Each check on or after the earliest row's day moves by the
 * rows dated on or before it. Null when nothing is asked: a check from that day on isn't the
 * person's own (asksAbout), or no row has an effect the figures can count.
 */
export function waitingFigures(
  account: WaitingAccountView,
  items: readonly WaitingEffectRow[]
): WaitingFigures | null {
  const counted = items.filter(
    (item): item is WaitingEffectRow & { effect: number } => item.effect !== null
  );
  if (counted.length === 0) return null;
  const earliest = counted.reduce((day, item) => (item.date < day ? item.date : day), '9999-12-31');
  const here = account.checks.filter((check) => check.as_of_date >= earliest);
  if (!asksAbout(here)) return null;
  let sum = 0;
  for (const item of counted) sum += item.effect;
  const keep = toCents(account.balance);
  const move = toCents(keep + sum);
  const checks = here.map((check) => {
    let moved = Number(check.balance) || 0;
    for (const item of counted) if (item.date <= check.as_of_date) moved += item.effect;
    return {
      as_of_date: check.as_of_date,
      from: toCents(Number(check.balance) || 0),
      to: toCents(moved),
    };
  });
  return {
    keep,
    move,
    counted: counted.map((item) => item.id),
    checks,
    same: keep === move,
  };
}

/** "12 Oct" for a check this year, "21 Dec 2025" for one of another. */
export function checkShortLabel(date: string, today: string): string {
  return date.slice(0, 4) === today.slice(0, 4)
    ? formatDate(date, 'dayMonth')
    : checkDayLabel(date);
}

/**
 * The line under the figures for one check: "12 Oct check €240.00 → €176.00" when it moves with
 * the rows, "12 Oct check stays €240.00" when it is kept.
 */
export function waitingCheckLine(
  line: WaitingCheckLine,
  choice: 'keep' | 'move',
  money: (amount: number) => string,
  today: string
): string {
  const day = checkShortLabel(line.as_of_date, today);
  return choice === 'move'
    ? CHECKED_PERIOD_MESSAGES.moves({ day, from: money(line.from), to: money(line.to) })
    : CHECKED_PERIOD_MESSAGES.stays({ day, amount: money(line.from) });
}

/** Which of the two figures a typed balance is nearer: `keep` on a tie. */
export function nearerFigure(figures: Pick<WaitingFigures, 'keep' | 'move'>, typed: number) {
  return Math.abs(typed - figures.move) < Math.abs(typed - figures.keep) ? 'move' : 'keep';
}

/** The question an account's block asks. */
export function waitingQuestion(type: string | null): string {
  return type === 'cash' ? CHECKED_PERIOD_MESSAGES.askCash : CHECKED_PERIOD_MESSAGES.askBank;
}

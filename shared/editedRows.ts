/**
 * Rows a person changed in their sheet after an import brought them in (6.1.0).
 *
 * An import knows a row by its line, or by its date, words, account and amount. Someone who puts a
 * date right in the sheet gives the next import a line it has never seen, so the payment came in a
 * second time, beside the first. Here such a row is paired with the line it replaced, and the
 * import changes the transaction that is there instead (importPlan.ts step 4a).
 *
 * A row is a stored line, changed, when
 *
 *   - the sheet no longer has the stored line, and
 *   - one thing differs between the two: the date, by at most EDIT_DAYS; the amount; the words; or
 *     the account. Everything else a line says about the payment is the same, its Type and
 *     Category cells included.
 *
 * Someone who takes one row out of the sheet and puts such a row in means the same ledger, so it
 * does not matter which of the two happened, nor which of two lines a row replaced: the one that
 * stood in its place is taken first, then the nearest. What must hold is that the line really is
 * gone, and not merely left out of this read: another tab's line, last month's in a sheet that
 * starts over each month, one of an account the sheet no longer lists. Lines go by the read that
 * brought them in (`group`), and that read must have been of this sheet: this one has other lines
 * of it, from the line's day or before, and at least as many as are missing without a row to
 * explain it, in the whole read and in the line's own account. A line with no such company, the
 * only one its import added, must stand where it stood.
 *
 * A row the person deleted here, or skipped at a balance check, or one still waiting there, may be
 * what took a line's place already: they deleted or skipped it because the line's transaction is
 * the payment. Such a line is spoken for, and a further row like it is another payment.
 *
 * Only a sheet's rows are paired (importPlan.ts): a sheet is read whole each time. A file can be
 * any part of a ledger.
 */
import { dayNumber } from './calendarMonths';
import type { ImportPlan, PlannedRowEdit, RowEditChange } from './importPlan';

/** How far a date can move and the row still be the same one. */
export const EDIT_DAYS = 5;

/** How many pairs one request may name. */
export const MAX_EDITS = 5000;

/** The one thing that differs between a row and the line it replaced. */
export type EditedPart = 'date' | 'amount' | 'description' | 'account';

/** What a line says about its payment, each cell read the way matching reads it. */
export interface SheetLine {
  /** YYYY-MM-DD. */
  date: string;
  description: string;
  currency: string;
  /** As the cell has it, its sign included. */
  amount: number;
  /** The Means of Payment, Type and Category cells. */
  account: string;
  type: string;
  category: string;
  /** Whether the payment is a move between two accounts: its Category cell names the other one. */
  move: boolean;
}

/** A line an earlier import kept, with the transaction it became still in the app. */
export interface StoredLine extends SheetLine {
  id: number;
  /** The sheet it is a line of: a connected one, or the one an import read. */
  group: string;
  /** The import that brought it in. */
  read: string;
  /** Its place in that import, from 1. */
  place: number | null;
  /** This read has the line too. */
  seen: boolean;
}

/** A row of this read that nothing in the app was recognised as. */
export interface UnknownRow extends SheetLine {
  index: number;
  /** Its place in this read, from 1. */
  place: number;
}

/** A row of this read whose line the app keeps, but no transaction: deleted, skipped or waiting. */
export interface SettledRow extends UnknownRow {
  /** Its stored line, and the import that brought that in. */
  id: number;
  read: string;
}

export interface EditedPair {
  /** The stored line's id. */
  id: number;
  /** The row's index. */
  index: number;
  changed: EditedPart;
}

const cents = (amount: number): number => Math.round(Math.abs(amount) * 100);
const way = (amount: number): string => (amount < 0 ? '-' : '+');

/** What two lines share when only `part` differs between them, as one key. */
function keyWithout(part: EditedPart, line: SheetLine): string {
  return [
    way(line.amount),
    line.currency,
    line.type,
    line.category,
    part === 'date' ? '' : line.date,
    part === 'amount' ? '' : String(cents(line.amount)),
    part === 'description' ? '' : line.description,
    part === 'account' ? '' : line.account,
  ].join('\x00');
}

/** The order the parts are tried in: the same words and money on another day say the most. */
const PARTS: readonly EditedPart[] = ['date', 'amount', 'description', 'account'];

const readable = (line: SheetLine): boolean =>
  Number.isFinite(line.amount) && Number.isFinite(dayNumber(line.date));

/**
 * How far apart the two are in the one part that differs: days, or cents. Null when they are equal
 * in it too, or no such pair: a date too far away, or a move, whose accounts are not one cell.
 */
function gapOf(part: EditedPart, line: SheetLine, row: SheetLine): number | null {
  if (part === 'date') {
    const days = Math.abs(dayNumber(line.date) - dayNumber(row.date));
    return days > 0 && days <= EDIT_DAYS ? days : null;
  }
  if (part === 'amount') return Math.abs(cents(line.amount) - cents(row.amount)) || null;
  if (part === 'description') return line.description === row.description ? null : 0;
  return line.account === row.account || line.move || row.move ? null : 0;
}

/** The one thing that differs between a line and a row, or null when it is none or several. */
export function changedPart(line: SheetLine, row: SheetLine): EditedPart | null {
  if (!readable(line) || !readable(row)) return null;
  return (
    PARTS.find(
      (part) => keyWithout(part, line) === keyWithout(part, row) && gapOf(part, line, row) !== null
    ) ?? null
  );
}

interface Pair<Row extends UnknownRow> {
  line: StoredLine;
  row: Row;
  changed: EditedPart;
}

/** Lines and rows paired one for one: the row in a line's own place first, then the nearest. */
function pairUp<Row extends UnknownRow>(
  lines: readonly StoredLine[],
  rows: readonly Row[],
  mayPair: (line: StoredLine, row: Row, part: EditedPart) => boolean
): Array<Pair<Row>> {
  const taken = new Set<StoredLine | Row>();
  const pairs: Array<Pair<Row>> = [];
  const candidates = PARTS.map((changed) => {
    const byKey = new Map<string, StoredLine[]>();
    for (const line of lines) {
      const key = keyWithout(changed, line);
      const same = byKey.get(key);
      if (same) same.push(line);
      else byKey.set(key, [line]);
    }
    const found = rows.flatMap((row) =>
      (byKey.get(keyWithout(changed, row)) ?? []).flatMap((line) => {
        const gap = gapOf(changed, line, row);
        if (gap === null || !mayPair(line, row, changed)) return [];
        const moved = line.place === null ? Infinity : Math.abs(line.place - row.place);
        return [{ line, row, changed, gap, moved }];
      })
    );
    return found.sort((a, b) => a.gap - b.gap || a.moved - b.moved || a.row.index - b.row.index);
  });
  for (const inPlace of [true, false]) {
    for (const { line, row, changed, moved } of candidates.flat()) {
      if ((inPlace && moved > 0) || taken.has(line) || taken.has(row)) continue;
      taken.add(line).add(row);
      pairs.push({ line, row, changed });
    }
  }
  return pairs;
}

/** The lines this read has beside a line: of the read it came in with, or of its account there. */
interface Company {
  seen: number;
  /** The first day of those. */
  from: string | null;
}

const inAccount = (line: StoredLine): string => `${line.group}\x00${line.account}`;

/**
 * The rows of a read that are lines of an earlier one, changed. `lines` are all the lines of
 * sheets the app keeps, those this read has too marked `seen`; `rows` the rows nothing was
 * recognised as; `settled` the rows recognised as ones with no transaction here.
 */
export function editedRows(
  lines: readonly StoredLine[],
  rows: readonly UnknownRow[],
  settled: readonly SettledRow[] = []
): EditedPair[] {
  let gone = lines.filter((line) => !line.seen && readable(line));
  const open = rows.filter(readable);
  if (gone.length === 0 || open.length === 0) return [];

  const companies = new Map<string, Company>();
  for (const line of lines) {
    if (!line.seen) continue;
    for (const key of [line.group, inAccount(line)]) {
      const company = companies.get(key) ?? { seen: 0, from: null };
      company.seen++;
      if (company.from === null || line.date < company.from) company.from = line.date;
      companies.set(key, company);
    }
  }
  if (companies.size === 0) return [];
  const seenIn = (key: string): number => companies.get(key)?.seen ?? 0;
  // The sheet goes back as far as the first line this read has of the account, or of the read.
  const reaches = (line: StoredLine): boolean => {
    const from = (companies.get(inAccount(line)) ?? companies.get(line.group))?.from ?? null;
    return from !== null && line.date >= from;
  };
  const mayPair = (line: StoredLine, row: UnknownRow, part: EditedPart): boolean =>
    // Another account's name on the row: the sheet must still list the line's own.
    (part !== 'account' || seenIn(inAccount(line)) > 0) &&
    (reaches(line) || line.place === row.place);
  // It came in after the line: two rows of one import were in the sheet together.
  const tookItsPlace = (line: StoredLine, row: SettledRow, part: EditedPart): boolean =>
    row.id > line.id && row.read !== line.read && mayPair(line, row, part);

  // Lines missing from a read this one is not of are not gone: with more of them missing than here,
  // none of theirs pairs, and a row they had taken may be another line's.
  for (;;) {
    const explained = new Set(
      pairUp(gone, settled.filter(readable), tookItsPlace).map(({ line }) => line)
    );
    const pairs = pairUp(
      gone.filter((line) => !explained.has(line)),
      open,
      mayPair
    );
    for (const { line } of pairs) explained.add(line);
    const balance = new Map<string, number>();
    for (const line of gone) {
      if (!explained.has(line) && !reaches(line)) continue;
      for (const key of [line.group, inAccount(line)]) {
        balance.set(key, (balance.get(key) ?? seenIn(key)) + (explained.has(line) ? 1 : -1));
      }
    }
    const strange = (line: StoredLine): boolean =>
      [line.group, inAccount(line)].some((key) => (balance.get(key) ?? 0) < 0);
    if (!pairs.some(({ line }) => strange(line))) {
      return pairs
        .map(({ line, row, changed }) => ({ id: line.id, index: row.index, changed }))
        .sort((a, b) => a.index - b.index);
    }
    gone = gone.filter((line) => !strange(line));
  }
}

// ---- The request ------------------------------------------------------------------------------

/**
 * What a request says about changed rows: nothing, every one this read shows (`sure`, from a caller
 * that sends the sheet whole), or the pairs the person saw on the preview, by row and source.
 */
export type EditsRequest = null | 'sure' | Array<{ index: number; sourceId: number }>;

const wholeId = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** A request's `edits`, read: `sure`, a list of `{ row, source_id }`, or nothing. */
export function readEditsRequest(value: unknown): EditsRequest {
  if (typeof value === 'string') return value.trim().toLowerCase() === 'sure' ? 'sure' : null;
  if (!Array.isArray(value)) return null;
  const pairs: Array<{ index: number; sourceId: number }> = [];
  for (const entry of value.slice(0, MAX_EDITS)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const given = entry as Record<string, unknown>;
    const index = wholeId(given.row);
    const sourceId = wholeId(given.source_id);
    if (index === null || sourceId === null || sourceId === 0) continue;
    pairs.push({ index, sourceId });
  }
  return pairs;
}

// ---- What both runtimes write and answer --------------------------------------------------------

/** The columns of `transactions` an edited row can change, for a statement built from a change. */
export const EDIT_COLUMNS = [
  'date',
  'description',
  'amount',
  'amount_local',
  'exchange_rate',
  'account_id',
  'means_of_payment',
] as const satisfies ReadonlyArray<keyof RowEditChange>;

/** The columns a change sets, with their values, in EDIT_COLUMNS' order. */
export function changedColumns(
  change: RowEditChange
): Array<{ column: (typeof EDIT_COLUMNS)[number]; value: string | number | null }> {
  return EDIT_COLUMNS.flatMap((column) => {
    const value = change[column];
    return value === undefined ? [] : [{ column, value }];
  });
}

/** What the import's answer says about changed rows, the same from either runtime. */
export function editOutcome(plan: Pick<ImportPlan, 'edits'>) {
  const changing = plan.edits.filter(({ change }) => change !== null);
  const view = ({ date, description, amount, currency, account }: PlannedRowEdit['line']) => ({
    date,
    description,
    amount,
    currency,
    account,
  });
  return {
    edited: changing.length,
    edited_indices: changing.map(({ index }) => index).sort((a, b) => a - b),
    edits: plan.edits.map((edit) => ({
      row: edit.index,
      source_id: edit.sourceId,
      transaction_id: edit.transactionId,
      changed: edit.changed,
      was: view(edit.was),
      line: view(edit.line),
      kept: edit.kept,
      applies: edit.change !== null,
    })),
  };
}

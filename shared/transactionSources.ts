/**
 * Source records: one per row an import brought in, kept beside the transaction the row became
 * (D1 `transaction_sources`, migration 0045; the local-first store of the same name, IndexedDB
 * version 14).
 *
 * Duplicate matching used to read the transaction as it is now, so an edited or deleted imported
 * row came back on the next import. A source keeps the row as it came, so the next import
 * recognises it whatever happened to the transaction since:
 *
 *   - a row is a repeat when its external id matches a source of the same connection, or its raw
 *     fingerprint and occurrence match a source (`rawFingerprint`), or its key matches any source
 *     of the profile, active or deleted, in that order;
 *   - matches are consumed one for one, so two identical lines in one file import twice, and that
 *     file imported again adds nothing;
 *   - deleting one transaction, or a selection, keeps its sources, marked `deleted`, so the row
 *     stays out. Such a source is a tombstone and keeps only what matching and the list of deleted
 *     rows read (`minimalTombstone`). Deleting every transaction of a profile, undoing an import,
 *     clearing a profile and deleting a profile remove the sources instead (a purge), so importing
 *     again brings the rows back.
 *
 * Both runtimes compute a key with the one function here, for a stored source and for an incoming
 * row alike, so the two can never disagree. No key is stored.
 */
import { readImportDate } from './importDate';

/** Where a source came from. `backfill`: made by migration 0045 from a stored imported row. */
export const SOURCE_KINDS = ['sheet', 'csv', 'v1', 'email', 'mcp', 'bank_api', 'backfill'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/**
 * Which side of the transaction a source records. A sheet or ledger row names both accounts; a
 * row of one account's statement is one side: an outflow `from` it, an inflow `to` it.
 */
export type SourceSide = 'from' | 'to' | 'both';

/** The state the source gave the row, where it gives one. */
export type SourceState = 'pending' | 'booked' | 'reverted';

/**
 * `deleted`: its transaction was deleted, and the source stays so the row stays out. `held`: the
 * row waits at a balance check, not imported, with no transaction (L4a, shared/checkedPeriod.ts).
 */
export type SourceStatus = 'active' | 'deleted' | 'held';

/**
 * What a deleted row's source no longer keeps, and the value each column is cleared to (D1
 * migration 0047; IndexedDB version 16). The source of a deleted row stays so the next import
 * leaves the row out, and it keeps only the columns matching and the list of deleted rows read:
 *
 *   - kind, source_ref, external_id: the external-id pass (an id matches within its connection);
 *   - raw_fingerprint, occurrence: the raw pass (a hash of the line, never the line itself);
 *   - posted_date, raw_description, raw_currency, raw_account, raw_amount: the key pass
 *     (sourceKey and the amount), the pending-booking pass, and the list of deleted rows;
 *   - state: the pending-booking pass;
 *   - import_id, row_number: the list of deleted rows, and undoing the import, which removes the
 *     batch's sources by import_id;
 *   - side, status, created_at, updated_at: bookkeeping (updated_at says when the row was deleted).
 *
 * The matcher reads none of the columns below for a deleted source (the linking pass skips it),
 * and the list shows none of them, so they go: the row as the source gave it, its Type and
 * Category cells, and the other party it named.
 */
export const TOMBSTONE_CLEARED = {
  raw_row: null,
  raw_type: '',
  raw_category: '',
  raw_counterparty: '',
} as const;

/** A source as a deleted row's tombstone keeps it: the columns in TOMBSTONE_CLEARED cleared. */
export function minimalTombstone<T extends object>(source: T): T & typeof TOMBSTONE_CLEARED {
  return { ...source, ...TOMBSTONE_CLEARED };
}

/** A stored source a deleted row left that still holds a column TOMBSTONE_CLEARED clears. */
export function needsMinimizing(source: Record<string, unknown>): boolean {
  if (source.status !== 'deleted') return false;
  return (Object.keys(TOMBSTONE_CLEARED) as Array<keyof typeof TOMBSTONE_CLEARED>).some(
    (column) => source[column] !== TOMBSTONE_CLEARED[column]
  );
}

/** A source as both runtimes store it, column for column. */
export interface TransactionSourceRecord {
  id?: number;
  profile_id: number;
  transaction_id: number | null;
  side: SourceSide;
  kind: SourceKind;
  source_ref: string | null;
  external_id: string | null;
  posted_date: string;
  raw_amount: number;
  raw_currency: string;
  raw_description: string;
  raw_account: string;
  raw_counterparty: string;
  /**
   * The Type and Category cells as the row gave them (migration 0046; IndexedDB version 15):
   * unlinking reads the row again from them. Empty on a source made before, and on a backfill.
   */
  raw_type: string;
  raw_category: string;
  raw_row: string | null;
  /** The raw fingerprint of the row as the source gave it (`rawFingerprint`); null when none was kept. */
  raw_fingerprint: string | null;
  /** Which copy of identical lines in its file the row was, from 1 (`rawOccurrences`). */
  occurrence: number | null;
  state: SourceState | null;
  status: SourceStatus;
  import_id: string | null;
  row_number: number | null;
  created_at: string;
  updated_at: string;
}

/** The connection rows come from: the kind of source and its reference. */
export interface SourceConnection {
  kind: SourceKind;
  /** The sheet connection, uploaded file name or API token, when known. */
  ref: string | null;
  /**
   * The rows are one account's statement, read by a bank's adapter: each records one side of its
   * transaction. Every other source names both accounts as the sheet or file gives them.
   */
  statement?: boolean;
}

/** An import that names no connection: a file uploaded on the Import page. */
export const DEFAULT_SOURCE_CONNECTION: SourceConnection = { kind: 'csv', ref: null };

/** How long a pending row can take to book, in days after its pending date. */
export const PENDING_BOOKING_DAYS = 7;

const text = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
};

const keyOf = (value: unknown): string => text(value).trim().toLowerCase();

/** The worker's and the browser's normalizeCurrencyCode, which are the same function. */
export function sourceCurrencyOf(value: unknown, fallback: string): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (/^[A-Z]{3}$/.test(code)) return code;
  const fallbackCode = fallback.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(fallbackCode) ? fallbackCode : 'EUR';
}

/** The cells a key is made of, from a stored source or transaction, or an incoming row. */
export interface SourceKeyView {
  date: unknown;
  description: unknown;
  currency: unknown;
  meansOfPayment: unknown;
}

/**
 * A row's key: its date, its description lower case and trimmed, its currency and its Means of
 * Payment. Two rows match when their keys are equal and their amounts are within a cent
 * (`sourceAmountsMatch`). One function for a stored source and an incoming row, so the two can
 * never disagree.
 */
export function sourceKey(view: SourceKeyView, defaultCurrency: string): string {
  const date = readImportDate(view.date) || text(view.date);
  return [
    date,
    keyOf(view.description),
    sourceCurrencyOf(view.currency, defaultCurrency),
    keyOf(view.meansOfPayment),
  ].join('\x00');
}

/** A stored or incoming amount as matching compares it: its size, whatever its sign. */
export function sourceAmountOf(value: unknown): number {
  const amount = Math.abs(Number(value));
  return Number.isFinite(amount) ? amount : NaN;
}

/** Two amounts match when they are within a cent of each other. */
export function sourceAmountsMatch(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.01;
}

/**
 * A booked amount can move from its pending amount by up to 1.00, or by 10% of it when that is
 * more (a tip added, a hotel's hold settled). Compared in cents.
 */
export function bookedWithinPending(pendingAmount: number, bookedAmount: number): boolean {
  const tolerance = Math.max(1, 0.1 * Math.abs(pendingAmount));
  return (
    Math.round(Math.abs(Math.abs(bookedAmount) - Math.abs(pendingAmount)) * 100) <=
    Math.round(tolerance * 100)
  );
}

const STATE_WORDS: Readonly<Record<string, SourceState>> = {
  pending: 'pending',
  booked: 'booked',
  completed: 'booked',
  reverted: 'reverted',
  declined: 'reverted',
  failed: 'reverted',
};

/**
 * A State cell: pending; booked or completed; reverted, declined or failed. Any other value, and
 * none, says nothing about the row's state.
 */
export function readSourceState(value: unknown): SourceState | null {
  return STATE_WORDS[keyOf(value)] ?? null;
}

/** A stored source's state. */
export function storedSourceState(value: unknown): SourceState | null {
  return value === 'pending' || value === 'booked' || value === 'reverted' ? value : null;
}

/** The longest external id kept. A bank's transaction id or a mail's id is far shorter. */
export const EXTERNAL_ID_MAX = 255;

/** An External ID cell: the source's own id for the row, or null when the cell is empty. */
export function readExternalId(value: unknown): string | null {
  const id = text(value).trim();
  return id === '' ? null : id.slice(0, EXTERNAL_ID_MAX);
}

/** The longest reference kept for a connection: a file name, a sheet's id. */
export const SOURCE_REF_MAX = 200;

/** A connection's reference as a caller sends it: text, trimmed, or null. */
export function readSourceRef(value: unknown): string | null {
  const ref = typeof value === 'string' ? value.trim() : '';
  return ref === '' ? null : ref.slice(0, SOURCE_REF_MAX);
}

/** The source kind the Import page names: `sheet` for a Google Sheet, and `csv` for anything else. */
export function importPageSourceKind(value: unknown): SourceKind {
  return value === 'sheet' ? 'sheet' : 'csv';
}

/**
 * The connection the Import page names in its request, `{ kind, ref, statement }`, each part
 * optional: a Google Sheet says `sheet`, anything else is a file (`csv`), and a bank statement
 * read by an adapter is one account's rows, each recording one side.
 */
export function importPageSourceOf(value: unknown): SourceConnection {
  const sent =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    kind: importPageSourceKind(sent.kind),
    ref: readSourceRef(sent.ref),
    statement: sent.statement === true,
  };
}

// ---- The raw fingerprint ----------------------------------------------------------------------
//
// A row is fingerprinted as the source gave it, every cell, not as the mapping read it: a key over
// mapped fields changes when the mapping does. Cells are normalised only for white space and for
// the way a number is written, and identical lines in one file are told apart by their occurrence
// (1, 2, 3 in file order), so two equal coffees on one day are two rows, and the same file read
// again matches each once.

/**
 * A cell that reads as a number, in 1.234,56 style or 1,234.56 style, written one way: an optional
 * minus, the digits without grouping, and a decimal point before the fraction, with trailing zeros
 * dropped. Null for anything else. A single separator is read as the decimal one in either style,
 * so "1,234" and "1.234" read alike; separators that repeat group the digits in threes, so a date
 * like 05.10.2026 stays text. A whole number with a leading zero (an id like 007) stays text too.
 */
function canonicalNumber(cell: string): string | null {
  const match = /^([+-]?)(\d(?:[\d.,' ]*\d)?)$/.exec(cell);
  if (!match) return null;
  const sign = match[1];
  const body = match[2];
  const lastDot = body.lastIndexOf('.');
  const lastComma = body.lastIndexOf(',');
  let decimal: '.' | ',' | null = null;
  if (lastDot >= 0 && lastComma >= 0) decimal = lastDot > lastComma ? '.' : ',';
  else if (lastDot >= 0 && body.indexOf('.') === lastDot) decimal = '.';
  else if (lastComma >= 0 && body.indexOf(',') === lastComma) decimal = ',';
  const cut = decimal === null ? -1 : body.lastIndexOf(decimal);
  const whole = cut < 0 ? body : body.slice(0, cut);
  const fraction = cut < 0 ? '' : body.slice(cut + 1);
  if (!/^\d*$/.test(fraction)) return null;
  const groups = whole.split(/[.,' ]/);
  if (groups.length > 1) {
    if (!/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((group) => !/^\d{3}$/.test(group))) {
      return null;
    }
  }
  const digits = groups.join('');
  if (!/^\d+$/.test(digits) || (digits.length > 1 && digits.startsWith('0'))) return null;
  const decimals = fraction.replace(/0+$/, '');
  const zero = /^0+$/.test(digits) && decimals === '';
  return `${sign === '-' && !zero ? '-' : ''}${digits}${decimals ? `.${decimals}` : ''}`;
}

/** A cell as the raw fingerprint reads it: white space trimmed and runs of it made one space. */
export function normalizeRawCell(value: unknown): string {
  const cell = text(value).replace(/\s+/g, ' ').trim();
  return canonicalNumber(cell) ?? cell;
}

/** A row's cells as the caller received them: an array's items, an object's values, else none. */
export function rawCellsOf(row: unknown): readonly unknown[] | null {
  if (Array.isArray(row)) return row as unknown[];
  if (row && typeof row === 'object') return Object.values(row as Record<string, unknown>);
  return null;
}

/** cyrb53 (public domain): a 53-bit hash of a string, as fixed-width hex. */
function hash53(value: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * The raw fingerprint of a row: a hash of every cell as the source gave it (normalizeRawCell),
 * with the empty cells at the end left out, so a sheet that sends a short row and a file that pads
 * it read alike. Null for a row with no cells. `r1:` names this way of computing it.
 */
export function rawFingerprint(cells: readonly unknown[] | null): string | null {
  if (!cells) return null;
  const normalized = cells.map(normalizeRawCell);
  while (normalized.length > 0 && normalized[normalized.length - 1] === '') normalized.pop();
  if (normalized.length === 0) return null;
  const joined = normalized.join('\x1f');
  return `r1:${hash53(joined, 0)}${hash53(joined, 1)}`;
}

/**
 * Each row's occurrence among the identical lines of its file: 1, 2, 3 in file order, counted over
 * every row the file holds before any is left out, so a row left out never shifts another's.
 * Null where a row has no fingerprint.
 */
export function rawOccurrences(fingerprints: readonly (string | null)[]): (number | null)[] {
  const seen = new Map<string, number>();
  return fingerprints.map((fingerprint) => {
    if (fingerprint === null) return null;
    const next = (seen.get(fingerprint) ?? 0) + 1;
    seen.set(fingerprint, next);
    return next;
  });
}

/** The occurrences of a file's rows, each fingerprinted as the source gave it (rawOccurrences). */
export function rawOccurrencesOf(rows: readonly unknown[]): (number | null)[] {
  return rawOccurrences(rows.map((row) => rawFingerprint(rawCellsOf(row))));
}

/** One string per connection, so an external id is looked up only within its own. */
export function sourceConnectionKey(kind: unknown, ref: unknown): string {
  return `${text(kind)}\x00${text(ref)}`;
}

/** The other party a row names: who was paid for an expense, who paid for an income. */
export function sourceCounterparty(type: unknown, beneficiary: unknown, payor: unknown): string {
  const paid = text(beneficiary).trim();
  const payer = text(payor).trim();
  return type === 'income' ? payer || paid : paid || payer;
}

/**
 * The source migration 0045 gives a stored imported transaction, from its stored columns. A row
 * typed in the app (no import id) gets none. Local-first does the same at its version 14 upgrade,
 * and a restore of a backup made before sources does it for the rows it puts back.
 */
export function backfillSourceOf(
  transaction: Record<string, unknown>,
  now: string
): Omit<TransactionSourceRecord, 'id'> | null {
  const importId = transaction.import_id;
  if (typeof importId !== 'string' || importId === '') return null;
  const profileId = Number(transaction.profile_id);
  const transactionId = Number(transaction.id);
  if (!Number.isSafeInteger(profileId) || !Number.isSafeInteger(transactionId)) return null;
  const amount = Number(transaction.amount);
  return {
    profile_id: profileId,
    transaction_id: transactionId,
    side: 'both',
    kind: 'backfill',
    source_ref: null,
    external_id: null,
    posted_date: text(transaction.date),
    raw_amount: Number.isFinite(amount) ? amount : 0,
    raw_currency: text(transaction.currency),
    raw_description: text(transaction.description),
    raw_account: text(transaction.means_of_payment),
    raw_counterparty: sourceCounterparty(
      transaction.type,
      transaction.beneficiary,
      transaction.payor
    ),
    raw_type: '',
    raw_category: '',
    raw_row: null,
    // No row was kept before source records, so a backfilled source matches by its key only.
    raw_fingerprint: null,
    occurrence: null,
    state: null,
    status: 'active',
    import_id: importId,
    row_number: null,
    created_at: text(transaction.created_at) || now,
    updated_at: now,
  };
}

// ---- Restoring a deleted row's source ----------------------------------------------------------
//
// A deleted row's source keeps the row out of every later import: deleted stays deleted. Restoring
// the source is the way back. It deletes the source, so the next import of that row brings it in
// again with a fresh source, as undoing its import would. A status the matcher skips would keep the
// old record, but it would hold on to its external id (one source per id within a connection, so
// the fresh source could not be written) and add a third status to the matcher, to backups and to
// their checks on restore. The transfer reviews and decisions that name a restored source go with
// it: the row's next source is a new one, which no pair key names. "Delete all transactions"
// leaves no source to restore: it removes them, so the next import brings every row back.

/** How many deleted sources one page of the list holds by default, and at most. */
export const DELETED_SOURCES_PAGE = 100;
export const DELETED_SOURCES_MAX_PAGE = 500;

/** How many sources one restore names, at most. */
export const RESTORE_MAX_IDS = 500;

/** What a restore names: some deleted sources of the profile, or every one. */
export type RestoreRequest = { all: true } | { ids: number[] };

/** A restore request as both runtimes read it, or the sentence that refuses it. */
export function readRestoreRequest(body: unknown): RestoreRequest | { error: string } {
  const sent =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  if (sent.all === true && sent.ids === undefined) return { all: true };
  if (Array.isArray(sent.ids) && sent.all === undefined) {
    if (sent.ids.length === 0 || sent.ids.length > RESTORE_MAX_IDS) {
      return { error: `Name between 1 and ${RESTORE_MAX_IDS} sources to restore.` };
    }
    const ids: number[] = [];
    for (const id of sent.ids) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
        return { error: 'A source id is a positive whole number.' };
      }
      if (!ids.includes(id)) ids.push(id);
    }
    return { ids };
  }
  return {
    error:
      'Send { "ids": [...] } to restore some deleted sources, or { "all": true } to restore every one.',
  };
}

/** Why a restore naming a source the profile does not have is refused. */
export const restoreNotFound = (id: number): string => `This profile has no source ${id}.`;

/** Why a restore naming a source whose transaction is still there is refused. */
export const restoreActive = (id: number): string =>
  `Source ${id} still has its transaction, so there is nothing to restore.`;

/**
 * Which of `ids` a restore refuses, given the sources the profile has among them, or null when it
 * may restore them all: the first id the profile does not have (404), else the first whose
 * transaction is still there (409). All or nothing.
 */
export function restoreRefusal(
  ids: readonly number[],
  found: ReadonlyArray<{ id: unknown; status: unknown }>
): { status: 404 | 409; error: string } | null {
  const statusById = new Map(found.map((s) => [Number(s.id), s.status]));
  const missing = ids.find((id) => !statusById.has(id));
  if (missing !== undefined) return { status: 404, error: restoreNotFound(missing) };
  const active = ids.find((id) => statusById.get(id) !== 'deleted');
  if (active !== undefined) return { status: 409, error: restoreActive(active) };
  return null;
}

/** The page of deleted sources a list asks for: limit 1 to DELETED_SOURCES_MAX_PAGE, offset 0 up. */
export function readDeletedSourcesPage(
  limit: unknown,
  offset: unknown
): { limit: number; offset: number } {
  const asked = Number(limit);
  const from = Number(offset);
  return {
    limit:
      Number.isSafeInteger(asked) && asked > 0
        ? Math.min(asked, DELETED_SOURCES_MAX_PAGE)
        : DELETED_SOURCES_PAGE,
    offset: Number.isSafeInteger(from) && from > 0 ? from : 0,
  };
}

/**
 * The name of the Import page's list of deleted rows (frontend/src/features/import/DeletedRows.tsx),
 * where Import again lets a row back in. Every message that points to it uses this name.
 */
export const DELETED_ROWS_LIST = 'Deleted rows your imports skip';

/**
 * A deleted row's source as the list shows it, the same in both runtimes. Only columns a
 * tombstone keeps (TOMBSTONE_CLEARED): the other party the row named is cleared when the row is
 * deleted, so the list no longer carries it.
 */
export interface DeletedSourceItem {
  id: number;
  kind: string;
  source_ref: string | null;
  external_id: string | null;
  posted_date: string;
  raw_amount: number;
  raw_currency: string;
  raw_description: string;
  raw_account: string;
  state: SourceState | null;
  import_id: string | null;
  row_number: number | null;
  /** When its transaction was deleted. */
  deleted_at: string;
}

export function deletedSourceItem(row: Record<string, unknown>): DeletedSourceItem {
  const amount = Number(row.raw_amount);
  const rowNumber = Number(row.row_number);
  const nullable = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
  return {
    id: Number(row.id),
    kind: text(row.kind),
    source_ref: nullable(row.source_ref),
    external_id: nullable(row.external_id),
    posted_date: text(row.posted_date),
    raw_amount: Number.isFinite(amount) ? amount : 0,
    raw_currency: text(row.raw_currency),
    raw_description: text(row.raw_description),
    raw_account: text(row.raw_account),
    state: storedSourceState(row.state),
    import_id: nullable(row.import_id),
    row_number: Number.isSafeInteger(rowNumber) && rowNumber > 0 ? rowNumber : null,
    deleted_at: text(row.updated_at),
  };
}

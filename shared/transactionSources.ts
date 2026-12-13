/**
 * Source records: one per row an import brought in, kept beside the transaction the row became
 * (D1 `transaction_sources`, migration 0045; the local-first store of the same name, IndexedDB
 * version 14).
 *
 * Duplicate matching used to read the transaction as it is now, so an edited or deleted imported
 * row came back on the next import. A source keeps the row as it came, so the next import
 * recognises it whatever happened to the transaction since:
 *
 *   - a row is a repeat when its external id matches a source of the same connection, or its key
 *     matches any source of the profile, active or deleted;
 *   - matches are consumed one for one, so two identical lines in one file import twice, and that
 *     file imported again adds nothing;
 *   - deleting a transaction keeps its sources, marked `deleted`, so the row stays out. Undoing an
 *     import, clearing a profile and deleting a profile remove the sources instead (a purge), so
 *     importing again brings the rows back.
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

/** `deleted`: its transaction was deleted, and the source stays so the row stays out. */
export type SourceStatus = 'active' | 'deleted';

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
  raw_row: string | null;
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
    raw_row: null,
    state: null,
    status: 'active',
    import_id: importId,
    row_number: null,
    created_at: text(transaction.created_at) || now,
    updated_at: now,
  };
}

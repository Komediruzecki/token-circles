/**
 * The Transactions page's list, one page at a time: `GET /api/transactions?keyset=1`.
 *
 * WHY KEYSET. The page used to read every row and page them in the browser, and an offset is the
 * obvious way to read pages from the server instead. It is also the wrong one for a list that
 * changes while someone scrolls it: an import, a sync from another tab or a delete moves every row
 * after it by one, so the next `offset=` page repeats a row or skips one. A cursor names the last
 * row a page ended on, by the key the list is sorted on and its id, and the next page starts right
 * after that row wherever it now is. A row added above it, or one removed, changes nothing below.
 *
 * ONE CONTRACT, TWO RUNTIMES. The Worker answers it in SQL (worker/src/transaction-page.ts) and
 * local-first over IndexedDB rows with `selectTransactionPage` below. Both read the request with
 * `readTransactionPageQuery`, give cursors out with `encodeCursor` and order rows the same way:
 * shared/contract/scenarios/transactionPages.ts runs the same walks against each. Without
 * `keyset=1` the route answers exactly as it always has, so `/api/v1`, the MCP server and every
 * other caller of `limit` and `offset` see no change.
 *
 * Pure and runtime-neutral: no DOM, no Worker globals, nothing from the app.
 */
import { isExcludedCategory } from './dataScope';
import { isUncategorised } from './uncategorised';

/** The orders the list offers, by the names `GET /api/transactions` has always used for them. */
export type PageSort = 'date' | 'description' | 'category_name' | 'amount_abs';
export type PageOrder = 'asc' | 'desc';
export type PageType = 'income' | 'expense' | 'transfer';

const SORTS: readonly PageSort[] = ['date', 'description', 'category_name', 'amount_abs'];
const TYPES: readonly PageType[] = ['income', 'expense', 'transfer'];

/** What the page asks for when it gives no limit. */
export const PAGE_SIZE = 50;
/**
 * The most rows one answer carries. A page is 50; the bigger answers are the page refetching the
 * stretch of list it holds (at most a few hundred rows) after a write, in one request.
 */
export const PAGE_LIMIT_MAX = 500;
/** Ids one `ids=` request may name; the page asks in chunks of this. */
export const PAGE_IDS_MAX = 500;
/** Longest search the list takes. A longer one is cut, not refused. */
export const PAGE_SEARCH_MAX = 200;
/** Category, account and tag ids one filter may name. */
const FILTER_IDS_MAX = 200;

export interface TransactionPageQuery {
  /** Inclusive first day, `YYYY-MM-DD`. */
  from?: string;
  /** Inclusive last day, `YYYY-MM-DD`. */
  to?: string;
  type?: PageType;
  /**
   * Only the active profile's entries without a category of their own profile, transfers aside:
   * shared/uncategorised.ts, as the page's pill and the Getting started links count them.
   */
  uncategorised?: boolean;
  /** Search the words the list shows: see `searchHaystack`. Lower-cased, trimmed, never empty. */
  q?: string;
  categoryIds?: number[];
  /** A row moving money from or to any of these accounts. */
  accountIds?: number[];
  /** A row carrying any of these tags (its own profile's). */
  tagIds?: number[];
  /** `true` only reconciled rows, `false` only the rest. */
  reconciled?: boolean;
  /** Leave out rows in a category excluded from totals. */
  excludeExcluded?: boolean;
  /** Leave out both halves of a transfer between two of the profiles read. */
  netTransfers?: boolean;
  /** Only these rows: how the page checks which of the rows a person ticked still exist. */
  ids?: number[];
  sort: PageSort;
  order: PageOrder;
  limit: number;
  /** Start after this row (exclusive). */
  cursor?: string;
  /** Stop at this row (inclusive): how the page refetches a stretch it held before. */
  until?: string;
  /** Answer the totals the page's summary strip and pills show as well. */
  withSummary?: boolean;
  /** The base currency an estimate converts into (see `baseValueOf`). */
  base?: string;
}

/** A row's place in the order: the value it is sorted on, and its id to break ties. */
export interface PageKey {
  v: string | number;
  id: number;
}

/** One day's figures for the day header, over every row of that day the filters keep. */
export interface DayTotal {
  /** Income minus spending in the base currency. Transfers move nothing. */
  net: number;
  /** Whether the day has any income or spending at all (a day of transfers says so instead). */
  flow: boolean;
  /** Transfers that day. */
  transfers: number;
}

export interface PageSummary {
  /** Rows the filters keep. */
  count: number;
  income: number;
  expense: number;
  income_count: number;
  expense_count: number;
  transfer_count: number;
  /** The active profile's entries without a category, in the date range alone. */
  uncategorised: number;
  /** The same over all time. */
  uncategorised_all: number;
  /** Reconciled rows among every row read, whatever the filters. */
  reconciled: number;
  /** Every row read, whatever the filters: zero means there are no transactions yet. */
  scope_count: number;
}

export interface TransactionPageAnswer<T> {
  /** Marks a server that read `keyset=1`; one that did not answers its old shape without it. */
  keyset: true;
  rows: T[];
  /** Where the next page starts, or null when this one reached the end of what was asked. */
  next_cursor: string | null;
  /** The days of these rows, by `YYYY-MM-DD` (date order only). */
  day_totals?: Record<string, DayTotal>;
  summary?: PageSummary;
}

/** A refusal in words a caller can show, with the status both runtimes answer it with. */
export class PageQueryError extends Error {
  readonly status = 400;
}

// ── Reading and writing the request ─────────────────────────────────────────

function isIsoDate(value: string | null): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function flag(value: string | null): boolean {
  return value === '1' || value === 'true';
}

/** Positive integer ids from a comma list, deduplicated, in the order given. */
function idList(raw: string | null, max: number): number[] | undefined {
  if (!raw) return undefined;
  const seen = new Set<number>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!/^\d+$/.test(trimmed)) continue;
    const id = Number(trimmed);
    if (Number.isSafeInteger(id) && id > 0) seen.add(id);
    if (seen.size >= max) break;
  }
  return seen.size > 0 ? [...seen] : undefined;
}

/** True when the request asks for the keyset list rather than the route's old answer. */
export function wantsKeysetPage(params: URLSearchParams): boolean {
  return flag(params.get('keyset'));
}

/**
 * The request, read the same way in both runtimes. Throws `PageQueryError` for a cursor that is not
 * one this list gave out for this order; every other odd value falls back to the default.
 */
export function readTransactionPageQuery(params: URLSearchParams): TransactionPageQuery {
  const sortRaw = params.get('sort');
  const sort: PageSort = SORTS.includes(sortRaw as PageSort) ? (sortRaw as PageSort) : 'date';
  const order: PageOrder = params.get('order') === 'asc' ? 'asc' : 'desc';
  const limitRaw = Number.parseInt(params.get('limit') ?? '', 10);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(limitRaw, 1), PAGE_LIMIT_MAX)
    : PAGE_SIZE;
  const query: TransactionPageQuery = { sort, order, limit };

  const from = params.get('startDate');
  const to = params.get('endDate');
  if (isIsoDate(from)) query.from = from;
  if (isIsoDate(to)) query.to = to;
  const type = params.get('type');
  if (TYPES.includes(type as PageType)) query.type = type as PageType;
  if (flag(params.get('uncategorised'))) query.uncategorised = true;
  const q = (params.get('q') ?? '').trim().toLowerCase().slice(0, PAGE_SEARCH_MAX);
  if (q) query.q = q;
  const categoryIds = idList(params.get('category_ids'), FILTER_IDS_MAX);
  if (categoryIds) query.categoryIds = categoryIds;
  const accountIds = idList(params.get('account_ids'), FILTER_IDS_MAX);
  if (accountIds) query.accountIds = accountIds;
  const tagIds = idList(params.get('tag_ids'), FILTER_IDS_MAX);
  if (tagIds) query.tagIds = tagIds;
  const reconciled = params.get('reconciled');
  if (reconciled === '0' || reconciled === 'false') query.reconciled = false;
  if (reconciled === '1' || reconciled === 'true') query.reconciled = true;
  if (flag(params.get('exclude_excluded'))) query.excludeExcluded = true;
  if (flag(params.get('net_transfers'))) query.netTransfers = true;
  const ids = idList(params.get('ids'), PAGE_IDS_MAX);
  if (ids) query.ids = ids;
  if (flag(params.get('with_summary'))) query.withSummary = true;
  const base = (params.get('base') ?? '').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(base)) query.base = base;

  const cursor = params.get('cursor');
  if (cursor) {
    decodeCursorOrThrow(cursor, sort, order);
    query.cursor = cursor;
  }
  const until = params.get('until');
  if (until) {
    decodeCursorOrThrow(until, sort, order);
    query.until = until;
  }
  return query;
}

/** The query string for a request, by the names the route reads. */
export function transactionPageParams(query: TransactionPageQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set('keyset', '1');
  params.set('limit', String(query.limit));
  if (query.sort !== 'date') params.set('sort', query.sort);
  if (query.order !== 'desc') params.set('order', query.order);
  if (query.from) params.set('startDate', query.from);
  if (query.to) params.set('endDate', query.to);
  if (query.type) params.set('type', query.type);
  if (query.uncategorised) params.set('uncategorised', '1');
  const q = query.q?.trim();
  if (q) params.set('q', q);
  if (query.categoryIds?.length) params.set('category_ids', query.categoryIds.join(','));
  if (query.accountIds?.length) params.set('account_ids', query.accountIds.join(','));
  if (query.tagIds?.length) params.set('tag_ids', query.tagIds.join(','));
  if (query.reconciled !== undefined) params.set('reconciled', query.reconciled ? '1' : '0');
  if (query.excludeExcluded) params.set('exclude_excluded', '1');
  if (query.netTransfers) params.set('net_transfers', '1');
  if (query.ids?.length) params.set('ids', query.ids.join(','));
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.until) params.set('until', query.until);
  if (query.withSummary) params.set('with_summary', '1');
  if (query.base) params.set('base', query.base);
  return params;
}

// ── Cursors and order ───────────────────────────────────────────────────────

/**
 * `<sort>.<order>.<id>.<value>`: readable for a person debugging a request, and opaque to the app,
 * which only ever hands one back. The value goes last because it is the one part that can hold a
 * dot (a description, an amount).
 */
export function encodeCursor(sort: PageSort, order: PageOrder, key: PageKey): string {
  return `${sort}.${order}.${key.id}.${String(key.v)}`;
}

/** The row a cursor names, or null when it is malformed or was given out for another order. */
export function decodeCursor(raw: string, sort: PageSort, order: PageOrder): PageKey | null {
  const parts = raw.split('.');
  if (parts.length < 4) return null;
  const [s, o, idText] = parts;
  if (s !== sort || o !== order || !/^\d+$/.test(idText ?? '')) return null;
  const id = Number(idText);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const valueText = parts.slice(3).join('.');
  if (sort === 'amount_abs') {
    if (valueText.trim() === '') return null;
    const v = Number(valueText);
    return Number.isFinite(v) ? { v, id } : null;
  }
  return { v: valueText, id };
}

function decodeCursorOrThrow(raw: string, sort: PageSort, order: PageOrder): PageKey {
  const key = decodeCursor(raw, sort, order);
  if (!key) throw new PageQueryError('Malformed cursor.');
  return key;
}

/** What a row is sorted on: the value SQL orders by (worker/src/transaction-page.ts). */
export interface KeyedRow {
  id: number;
  date?: string | null;
  description?: string | null;
  category_name?: string | null;
  amount?: unknown;
  amount_local?: unknown;
}

/** `ABS(COALESCE(amount_local, amount))`, the Worker's base-currency magnitude. */
export function amountMagnitude(row: { amount?: unknown; amount_local?: unknown }): number {
  const local = row.amount_local;
  const raw = local === null || local === undefined ? row.amount : local;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.abs(n) : 0;
}

export function pageKeyOf(row: KeyedRow, sort: PageSort): PageKey {
  const id = Number(row.id);
  switch (sort) {
    case 'description':
      return { v: String(row.description ?? ''), id };
    case 'category_name':
      return { v: String(row.category_name ?? ''), id };
    case 'amount_abs':
      return { v: amountMagnitude(row), id };
    default:
      return { v: String(row.date ?? ''), id };
  }
}

export function cursorOf(row: KeyedRow, sort: PageSort, order: PageOrder): string {
  return encodeCursor(sort, order, pageKeyOf(row, sort));
}

/** SQLite's NOCASE: ASCII letters folded, every other character left as it is. */
export function foldNoCase(text: string): string {
  return text.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

/**
 * By code point, as SQLite compares UTF-8 text byte by byte. JavaScript's own `<` compares UTF-16
 * units, which puts an emoji before U+E000-U+FFFF where SQLite puts it after.
 */
export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0;
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();
  for (;;) {
    const x = ai.next();
    const y = bi.next();
    if (x.done) return y.done ? 0 : -1;
    if (y.done) return 1;
    const cx = (x.value as string).codePointAt(0) as number;
    const cy = (y.value as string).codePointAt(0) as number;
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
}

/** Two keys in ascending order: the sort value first, then the id. */
export function compareKeys(sort: PageSort, a: PageKey, b: PageKey): number {
  let cmp: number;
  if (sort === 'amount_abs') {
    cmp = Number(a.v) - Number(b.v);
    cmp = cmp < 0 ? -1 : cmp > 0 ? 1 : 0;
  } else if (sort === 'date') {
    cmp = compareCodePoints(String(a.v), String(b.v));
  } else {
    cmp = compareCodePoints(foldNoCase(String(a.v)), foldNoCase(String(b.v)));
  }
  if (cmp !== 0) return cmp;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

/** Negative when `a` comes before `b` in the list as ordered. */
export function compareInOrder(sort: PageSort, order: PageOrder, a: PageKey, b: PageKey): number {
  const cmp = compareKeys(sort, a, b);
  return order === 'asc' ? cmp : -cmp;
}

// ── Search ──────────────────────────────────────────────────────────────────

/**
 * The capitals to fold for a search in SQL, beyond ASCII, as `[capital, letter]` code points.
 *
 * SQLite's lower() folds ASCII letters only, so `lower(col)` keeps the Č of "ČOKOLADA", the way a
 * bank export spells it, and a search for "čokolada" would miss it. Replacing the capital of each
 * letter beyond ASCII in the needle as well makes the column match where `toLowerCase().includes()`
 * matches in the browser (`matchesSearch`), for every letter with a single capital form. The
 * Worker compares with instr(), not a LIKE or GLOB pattern: D1 refuses patterns over 50 bytes,
 * which a case-folding pattern reached at a dozen letters.
 */
export function searchFolds(needle: string): Array<[capital: number, letter: number]> {
  const folds = new Map<number, number>();
  for (const ch of needle.toLowerCase()) {
    const letter = ch.codePointAt(0)!;
    if (letter < 128) continue;
    const capital = ch.toUpperCase();
    if (capital !== ch && [...capital].length === 1) folds.set(capital.codePointAt(0)!, letter);
  }
  return [...folds];
}

/** Whether any of the texts contains the needle (already lower-cased), whatever their case. */
export function matchesSearch(needle: string, texts: ReadonlyArray<string | null | undefined>) {
  for (const text of texts) {
    if (text && text.toLowerCase().includes(needle)) return true;
  }
  return false;
}

// ── Money ───────────────────────────────────────────────────────────────────

/**
 * Approximate EUR value of one unit. Only a LAST-RESORT estimate for a foreign-currency row that
 * has no `amount_local`; the list marks those rows as estimates. Not a live feed.
 */
export const EUR_PER_UNIT: Readonly<Record<string, number>> = {
  EUR: 1,
  USD: 0.92,
  GBP: 1.17,
  JPY: 0.0062,
  CAD: 0.68,
  AUD: 0.61,
  CHF: 1.04,
  CNY: 0.13,
  INR: 0.011,
  BRL: 0.18,
  MXN: 0.054,
  SGD: 0.69,
  HKD: 0.12,
  KRW: 0.00069,
  SEK: 0.088,
  NOK: 0.087,
  DKK: 0.134,
  NZD: 0.57,
  ZAR: 0.051,
  PLN: 0.23,
  HRK: 0.1328, // pre-EUR Croatian kuna (~7.53 HRK/EUR)
};

/** An amount from one currency in another by the table above, or null for a currency it lacks. */
export function convertWithStaticRates(amount: number, from: string, to: string): number | null {
  const f = EUR_PER_UNIT[from.toUpperCase()];
  const t = EUR_PER_UNIT[to.toUpperCase()];
  if (!f || !t) return null;
  return (amount * f) / t;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * A row's value in the base currency, as the list shows it (frontend/src/core/currency.ts,
 * txBaseValue): `amount_local` when the row has one, else the amount, converted by the table when
 * it is in another currency.
 */
export function baseValueOf(
  row: { amount?: unknown; amount_local?: unknown; currency?: unknown },
  base: string
): number {
  const local = finite(row.amount_local);
  if (local !== null) return local;
  const amount = finite(row.amount) ?? 0;
  const currency = typeof row.currency === 'string' ? row.currency : '';
  if (!currency || currency === base) return amount;
  return convertWithStaticRates(amount, currency, base) ?? amount;
}

/**
 * What one unit of a summed `ABS(COALESCE(amount_local, amount))` is worth in the base currency,
 * for a group of rows the Worker summed by the currency it has to estimate from ('' for none).
 */
export function estimateFactor(currency: string, base: string): number {
  if (!currency || currency === base) return 1;
  return convertWithStaticRates(1, currency, base) ?? 1;
}

// ── Local-first: one page over rows in memory ───────────────────────────────

/** The fields of a stored row the filters and the order read. */
export interface PageRow extends KeyedRow {
  profile_id: number;
  type?: string | null;
  category_id?: number | null;
  account_id?: number | null;
  transfer_account_id?: number | null;
  reconciled?: unknown;
  transfer_group_id?: string | null;
  beneficiary?: string | null;
  payor?: string | null;
  notes?: string | null;
  means_of_payment?: string | null;
  currency?: unknown;
}

/** What the filters need to know about a row beyond its own fields. */
export interface PageLookups<T> {
  /** The only profile whose rows can count as uncategorised: the one a person can file them in. */
  activeProfileId: number;
  /** The row's category, when it is one of the row's own profile's. */
  categoryOf(row: T): { name?: string | null; exclude_from_totals?: unknown } | undefined;
  /** The name of one of the row's accounts, when its own profile has it. */
  accountName(row: T, accountId: number): string | undefined;
  /** The row's tags, its own profile's. */
  tagsOf(row: T): ReadonlyArray<{ id: number; name?: string | null }>;
  /** Transfer groups the netting leaves out. */
  nettedGroups: ReadonlySet<string>;
}

/** The texts the search looks in: what the list shows of a row, and what its drawer does. */
export function searchHaystack<T extends PageRow>(row: T, lookups: PageLookups<T>): string[] {
  const out = [
    String(row.description ?? ''),
    String(row.beneficiary ?? ''),
    String(row.payor ?? ''),
    String(row.notes ?? ''),
    String(row.means_of_payment ?? ''),
    String(lookups.categoryOf(row)?.name ?? ''),
  ];
  for (const id of [row.account_id, row.transfer_account_id]) {
    if (typeof id === 'number') out.push(lookups.accountName(row, id) ?? '');
  }
  for (const tag of lookups.tagsOf(row)) out.push(String(tag.name ?? ''));
  return out;
}

export function isPageUncategorised<T extends PageRow>(row: T, lookups: PageLookups<T>): boolean {
  if (row.profile_id !== lookups.activeProfileId) return false;
  return isUncategorised(row, () => lookups.categoryOf(row) !== undefined);
}

/** Every filter of the query but the cursor, the window and the ids. */
export function matchesPageFilters<T extends PageRow>(
  row: T,
  query: TransactionPageQuery,
  lookups: PageLookups<T>
): boolean {
  const date = String(row.date ?? '');
  if (query.from && date < query.from) return false;
  // `t.date <= endDate` in SQL: a stored date with a time after the day sorts after it, as here.
  if (query.to && date > query.to) return false;
  if (query.type && row.type !== query.type) return false;
  if (query.uncategorised && !isPageUncategorised(row, lookups)) return false;
  if (query.categoryIds && !query.categoryIds.includes(Number(row.category_id))) return false;
  if (query.accountIds) {
    const from = row.account_id;
    const to = row.transfer_account_id;
    const hit =
      (typeof from === 'number' && query.accountIds.includes(from)) ||
      (typeof to === 'number' && query.accountIds.includes(to));
    if (!hit) return false;
  }
  if (query.tagIds) {
    const wanted = query.tagIds;
    if (!lookups.tagsOf(row).some((tag) => wanted.includes(tag.id))) return false;
  }
  if (query.reconciled === true && Number(row.reconciled) !== 1) return false;
  if (query.reconciled === false && Boolean(Number(row.reconciled))) return false;
  if (query.excludeExcluded && isExcludedCategory(lookups.categoryOf(row) as never)) return false;
  if (
    query.netTransfers &&
    row.transfer_group_id &&
    lookups.nettedGroups.has(String(row.transfer_group_id))
  ) {
    return false;
  }
  if (query.ids && !query.ids.includes(Number(row.id))) return false;
  if (query.q && !matchesSearch(query.q, searchHaystack(row, lookups))) return false;
  return true;
}

function emptySums() {
  return { income: 0, expense: 0, income_count: 0, expense_count: 0, transfer_count: 0 };
}

/** The summary strip's figures over rows in memory (the Worker sums the same in SQL). */
export function summarise<T extends PageRow>(
  matching: readonly T[],
  every: readonly T[],
  query: TransactionPageQuery,
  lookups: PageLookups<T>,
  base: string
): PageSummary {
  const sums = emptySums();
  for (const row of matching) {
    const value = Math.abs(baseValueOf(row, base));
    if (row.type === 'income') {
      sums.income += value;
      sums.income_count += 1;
    } else if (row.type === 'expense') {
      sums.expense += value;
      sums.expense_count += 1;
    } else if (row.type === 'transfer') {
      sums.transfer_count += 1;
    }
  }
  let uncategorised = 0;
  let uncategorisedAll = 0;
  let reconciled = 0;
  for (const row of every) {
    if (Number(row.reconciled) === 1) reconciled += 1;
    if (!isPageUncategorised(row, lookups)) continue;
    uncategorisedAll += 1;
    const date = String(row.date ?? '');
    if ((!query.from || date >= query.from) && (!query.to || date <= query.to)) uncategorised += 1;
  }
  return {
    count: matching.length,
    ...sums,
    uncategorised,
    uncategorised_all: uncategorisedAll,
    reconciled,
    scope_count: every.length,
  };
}

/** The day of a stored date: its first ten characters, as the list groups rows. */
export function dayOf(date: unknown): string {
  return String(date ?? '').slice(0, 10);
}

/** Each of these days' figures over the rows the filters keep. */
export function dayTotalsFor<T extends PageRow>(
  matching: readonly T[],
  days: ReadonlySet<string>,
  base: string
): Record<string, DayTotal> {
  const out: Record<string, DayTotal> = {};
  for (const day of days) out[day] = { net: 0, flow: false, transfers: 0 };
  for (const row of matching) {
    const total = out[dayOf(row.date)];
    if (!total) continue;
    if (row.type === 'income') {
      total.net += Math.abs(baseValueOf(row, base));
      total.flow = true;
    } else if (row.type === 'expense') {
      total.net -= Math.abs(baseValueOf(row, base));
      total.flow = true;
    } else if (row.type === 'transfer') {
      total.transfers += 1;
    }
  }
  return out;
}

/**
 * One page over `every` (all rows of the profiles read), as the Worker cuts it in SQL: filtered,
 * ordered by the sort key then the id, started after the cursor, stopped at `until`, `limit` long.
 */
export function selectTransactionPage<T extends PageRow>(
  every: readonly T[],
  query: TransactionPageQuery,
  lookups: PageLookups<T>,
  base: string
): TransactionPageAnswer<T> {
  const { sort, order } = query;
  // A row's category name is its own profile's category's, as the Worker's join reads it.
  const keyOf = (row: T): PageKey =>
    sort === 'category_name'
      ? { v: String(lookups.categoryOf(row)?.name ?? ''), id: Number(row.id) }
      : pageKeyOf(row, sort);
  const matching = every.filter((row) => matchesPageFilters(row, query, lookups));
  const keyed = matching.map((row) => ({ row, key: keyOf(row) }));
  keyed.sort((a, b) => compareInOrder(sort, order, a.key, b.key));

  const after = query.cursor ? decodeCursor(query.cursor, sort, order) : null;
  const until = query.until ? decodeCursor(query.until, sort, order) : null;
  let start = 0;
  if (after) {
    // The first row strictly after the cursor's: binary search over the ordered keys.
    let lo = 0;
    let hi = keyed.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compareInOrder(sort, order, keyed[mid]!.key, after) <= 0) lo = mid + 1;
      else hi = mid;
    }
    start = lo;
  }
  const window: typeof keyed = [];
  for (let i = start; i < keyed.length && window.length <= query.limit; i++) {
    const item = keyed[i]!;
    if (until && compareInOrder(sort, order, item.key, until) > 0) break;
    window.push(item);
  }
  const more = window.length > query.limit;
  const kept = more ? window.slice(0, query.limit) : window;
  const rows = kept.map((item) => item.row);
  const last = kept[kept.length - 1];
  const answer: TransactionPageAnswer<T> = {
    keyset: true,
    rows,
    next_cursor: more && last ? encodeCursor(sort, order, last.key) : null,
  };
  if (sort === 'date') {
    answer.day_totals = dayTotalsFor(matching, new Set(rows.map((row) => dayOf(row.date))), base);
  }
  if (query.withSummary) answer.summary = summarise(matching, every, query, lookups, base);
  return answer;
}

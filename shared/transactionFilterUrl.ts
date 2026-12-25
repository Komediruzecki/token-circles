/**
 * transactionFilterUrl — standardized deep-link builder & parser for `#transactions?...`.
 *
 * Pure and runtime-neutral so both frontend components (TraceDrawer, Dashboard,
 * Analytics, Transactions) and any shared link builders produce and consume the
 * exact same query contract.
 *
 * Standardized params:
 *   from=YYYY-MM-DD
 *   to=YYYY-MM-DD
 *   period=all
 *   type=income|expense|transfer
 *   categoryId=<id>        (or legacy `category=<name>`)
 *   accountId=<id>         (or legacy `account=<id[,id2]>`)
 *   tag=<id[,id2]>
 *   q=<search>             (pre-fills the Transactions search input)
 *   uncategorised=1
 *   trace=<label>          (shows "Opened from: <label>" on Transactions)
 */

export type TransactionFilterType = 'income' | 'expense' | 'transfer';

export interface TransactionFilterParams {
  from?: string;
  to?: string;
  period?: 'all';
  type?: TransactionFilterType;
  categoryId?: number;
  category?: string;
  /** Every category of the name in `category`, for the API. The address keeps the name. */
  categoryIds?: number[];
  accountId?: number;
  accountIds?: number[];
  tag?: number;
  tagIds?: number[];
  search?: string;
  uncategorised?: boolean;
  excludeExcluded?: boolean;
  netTransfers?: boolean;
  trace?: string;
}

export interface TransactionsApiQueryOptions {
  /** Sort by absolute base-currency amount descending (used by TraceDrawer top contributors). */
  sortByAmountAbs?: boolean;
  /** Request `{ rows, total }` envelope in local-first mode as well as Worker mode. */
  withTotal?: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES = new Set<string>(['income', 'expense', 'transfer']);
const MAX_TRACE_LABEL_LEN = 120;

function isIsoDate(value: string | undefined): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value);
}

function toPositiveInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseIdList(raw: string | null): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  for (const part of raw.split(',')) {
    const id = toPositiveInt(part.trim());
    if (id !== null) seen.add(id);
  }
  return [...seen];
}

/** Build a canonical `#transactions?...` hash URL from filter parameters. */
export function buildTransactionFilterHash(params: TransactionFilterParams): string {
  const qs = new URLSearchParams();

  if (params.period === 'all') {
    qs.set('period', 'all');
  } else if (isIsoDate(params.from) && isIsoDate(params.to)) {
    qs.set('from', params.from);
    qs.set('to', params.to);
  }

  if (params.type && VALID_TYPES.has(params.type)) {
    qs.set('type', params.type);
  }

  const catId = toPositiveInt(params.categoryId);
  if (catId !== null) {
    qs.set('categoryId', String(catId));
  } else if (typeof params.category === 'string' && params.category.trim().length > 0) {
    qs.set('category', params.category.trim());
  }

  const accountIds = new Set<number>();
  const singleAcc = toPositiveInt(params.accountId);
  if (singleAcc !== null) accountIds.add(singleAcc);
  for (const id of params.accountIds ?? []) {
    const valid = toPositiveInt(id);
    if (valid !== null) accountIds.add(valid);
  }
  if (accountIds.size === 1) {
    qs.set('accountId', String([...accountIds][0]));
  } else if (accountIds.size > 1) {
    qs.set('account', [...accountIds].join(','));
  }

  const tagIds = new Set<number>();
  const singleTag = toPositiveInt(params.tag);
  if (singleTag !== null) tagIds.add(singleTag);
  for (const id of params.tagIds ?? []) {
    const valid = toPositiveInt(id);
    if (valid !== null) tagIds.add(valid);
  }
  if (tagIds.size > 0) {
    qs.set('tag', [...tagIds].join(','));
  }

  if (typeof params.search === 'string' && params.search.trim().length > 0) {
    qs.set('q', params.search.trim().slice(0, MAX_TRACE_LABEL_LEN));
  }

  if (params.uncategorised) {
    qs.set('uncategorised', '1');
  }

  if (params.excludeExcluded) {
    qs.set('excludeExcluded', '1');
  }

  if (params.netTransfers) {
    qs.set('netTransfers', '1');
  }

  if (typeof params.trace === 'string' && params.trace.trim().length > 0) {
    qs.set('trace', params.trace.trim().slice(0, MAX_TRACE_LABEL_LEN));
  }

  const query = qs.toString();
  return query ? `#transactions?${query}` : '#transactions';
}

/**
 * Parse a `#transactions?...` hash fragment into normalized filter params.
 * Returns `null` if the hash does not target `#transactions` or contains no
 * recognized filter params.
 */
export function parseTransactionFilterHash(rawHash: string): TransactionFilterParams | null {
  const trimmed = rawHash.replace(/^#/, '');
  const qIdx = trimmed.indexOf('?');
  if (qIdx < 0) return null;
  const route = trimmed.slice(0, qIdx);
  if (route !== 'transactions') return null;

  const qs = new URLSearchParams(trimmed.slice(qIdx + 1));
  const out: TransactionFilterParams = {};
  let found = false;

  if (qs.get('period') === 'all') {
    out.period = 'all';
    found = true;
  } else {
    const from = qs.get('from') ?? undefined;
    const to = qs.get('to') ?? undefined;
    if (isIsoDate(from) && isIsoDate(to)) {
      out.from = from;
      out.to = to;
      found = true;
    }
  }

  const rawType = qs.get('type');
  if (rawType && VALID_TYPES.has(rawType)) {
    out.type = rawType as TransactionFilterType;
    found = true;
  }

  const catId = toPositiveInt(qs.get('categoryId'));
  if (catId !== null) {
    out.categoryId = catId;
    found = true;
  }
  const catName = qs.get('category')?.trim();
  if (catName) {
    out.category = catName;
    found = true;
  }

  const accIds = [...parseIdList(qs.get('accountId')), ...parseIdList(qs.get('account'))];
  const uniqueAccIds = [...new Set(accIds)];
  if (uniqueAccIds.length > 0) {
    out.accountIds = uniqueAccIds;
    if (uniqueAccIds.length === 1) out.accountId = uniqueAccIds[0];
    found = true;
  }

  const tagIds = parseIdList(qs.get('tag'));
  if (tagIds.length > 0) {
    out.tagIds = tagIds;
    if (tagIds.length === 1) out.tag = tagIds[0];
    found = true;
  }

  const q = qs.get('q')?.trim();
  if (q) {
    out.search = q.slice(0, MAX_TRACE_LABEL_LEN);
    found = true;
  }

  const uncat = qs.get('uncategorised');
  if (uncat === '1' || uncat === 'true') {
    out.uncategorised = true;
    found = true;
  }

  const excl = qs.get('excludeExcluded');
  if (excl === '1' || excl === 'true') {
    out.excludeExcluded = true;
    found = true;
  }

  const net = qs.get('netTransfers');
  if (net === '1' || net === 'true') {
    out.netTransfers = true;
    found = true;
  }

  const trace = qs.get('trace')?.trim();
  if (trace) {
    out.trace = trace.slice(0, MAX_TRACE_LABEL_LEN);
    found = true;
  }

  return found ? out : null;
}

/**
 * Build a `/api/transactions?...` URL matching the filter params supported
 * server-side by both the Worker and local-first handlers.
 * Callers only need client-side narrowing for `category` by name (when
 * `categoryId` and `categoryIds` are omitted) or multi-account selections (`accountIds.length > 1`).
 */
export function buildTransactionsApiQuery(
  params: TransactionFilterParams,
  limit = 200,
  opts: TransactionsApiQueryOptions = {}
): string {
  const qs = new URLSearchParams();
  if (params.period !== 'all' && isIsoDate(params.from) && isIsoDate(params.to)) {
    qs.set('startDate', params.from);
    qs.set('endDate', params.to);
  }
  if (params.type && VALID_TYPES.has(params.type)) {
    qs.set('type', params.type);
  }
  if (typeof params.search === 'string' && params.search.trim().length > 0) {
    qs.set('q', params.search.trim().slice(0, MAX_TRACE_LABEL_LEN));
  }

  if (params.uncategorised) {
    qs.set('uncategorised', '1');
  } else {
    const catId = toPositiveInt(params.categoryId);
    const catIds = catId !== null ? [catId] : (params.categoryIds ?? []);
    if (catIds.length > 0) {
      qs.set('category_ids', catIds.join(','));
    }
  }
  const singleAcc =
    toPositiveInt(params.accountId) ??
    (params.accountIds && params.accountIds.length === 1
      ? toPositiveInt(params.accountIds[0])
      : null);
  if (singleAcc !== null) {
    qs.set('account_id', String(singleAcc));
  }
  const tagIds = new Set<number>();
  const singleTag = toPositiveInt(params.tag);
  if (singleTag !== null) tagIds.add(singleTag);
  for (const id of params.tagIds ?? []) {
    const valid = toPositiveInt(id);
    if (valid !== null) tagIds.add(valid);
  }
  if (tagIds.size === 1) {
    qs.set('tagId', String([...tagIds][0]));
  } else if (tagIds.size > 1) {
    qs.set('tag_ids', [...tagIds].join(','));
  }
  if (params.excludeExcluded) {
    qs.set('exclude_excluded', '1');
  }
  if (params.netTransfers) {
    qs.set('net_transfers', '1');
  }
  if (opts.sortByAmountAbs) {
    qs.set('sort', 'amount_abs');
    qs.set('order', 'desc');
  }
  if (opts.withTotal) {
    qs.set('with_total', '1');
  }
  if (Number.isInteger(limit) && limit > 0) {
    qs.set('limit', String(Math.min(limit, 1000)));
  }
  const query = qs.toString();
  return query ? `/api/transactions?${query}` : '/api/transactions';
}

/** True when a filter payload specifies any narrowing filter or trace context. */
export function hasTraceFilterCriteria(params: TransactionFilterParams | undefined): boolean {
  if (!params) return false;
  return Boolean(
    params.period === 'all' ||
    (isIsoDate(params.from) && isIsoDate(params.to)) ||
    params.type ||
    toPositiveInt(params.categoryId) !== null ||
    (params.category && params.category.trim().length > 0) ||
    toPositiveInt(params.accountId) !== null ||
    (params.accountIds && params.accountIds.length > 0) ||
    toPositiveInt(params.tag) !== null ||
    (params.tagIds && params.tagIds.length > 0) ||
    (params.search && params.search.trim().length > 0) ||
    params.uncategorised
  );
}

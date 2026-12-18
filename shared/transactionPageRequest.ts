/**
 * What the app needs at start to ask for a page of transactions and to price a row: the request's
 * query string and the last-resort exchange rates. Kept apart from transactionPage.ts, so the
 * entry chunk, which loads before any page, does not carry the page selector and cursors with it:
 * a module imported from the entry lands there whole, with everything any page uses from it.
 */
import type { TransactionPageQuery } from './transactionPage';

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

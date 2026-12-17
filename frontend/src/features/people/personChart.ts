/**
 * What the balance chart in a person's open row draws: the balance with them after each row, in
 * one currency at a time, and the sentence that says so. Pure, so it is tested on its own.
 *
 * A row's `open_after` is the balance in that row's currency right after it: above zero they owe
 * you, below zero you owe them (shared/peopleLedger.ts).
 */
import { formatDate } from '../../../../shared/dateFormat'
import type { CurrencyOpenBalance, PersonLedgerRow } from '../../../../shared/peopleLedger'
import type { LinePoint } from '../../components/charts/LineChart'

/** The fewest rows in a currency that make a line worth drawing. */
export const MIN_CHART_ROWS = 2

/**
 * The currencies of a person's rows: those still open first, the largest first (the order the
 * balances come in), then the settled ones, the most recently used first.
 */
export function ledgerCurrencies(
  rows: readonly PersonLedgerRow[],
  balances: readonly CurrencyOpenBalance[]
): string[] {
  const order: string[] = []
  for (const balance of balances)
    if (!order.includes(balance.currency)) order.push(balance.currency)
  for (let i = rows.length - 1; i >= 0; i--) {
    const currency = rows[i]!.currency
    if (!order.includes(currency)) order.push(currency)
  }
  return order
}

/** The rows in `currency`, in the order they came in (date order). */
export function rowsIn(rows: readonly PersonLedgerRow[], currency: string): PersonLedgerRow[] {
  return rows.filter((row) => row.currency === currency)
}

/** The balance after each row in `currency`: one point per row, labelled with its day. */
export function balancePoints(rows: readonly PersonLedgerRow[], currency: string): LinePoint[] {
  return rowsIn(rows, currency).map((row) => ({
    label: formatDate(row.date, 'dayMonth'),
    value: row.open_after,
    tooltipTitle: row.description
      ? `${formatDate(row.date)}, ${row.description}`
      : formatDate(row.date),
  }))
}

/** How to read the chart: which side of zero means what. */
export function balanceKey(name: string): string {
  return `Above zero, ${name} owes you. Below zero, you owe ${name}.`
}

/** The chart's accessible name: what it draws, over which days, and how to read it. */
export function balanceSentence(
  name: string,
  currency: string,
  rows: readonly PersonLedgerRow[]
): string {
  const inCurrency = rowsIn(rows, currency)
  const count = inCurrency.length
  const first = inCurrency[0]
  const last = inCurrency[count - 1]
  const span =
    first && last && first.date !== last.date
      ? `, ${formatDate(first.date)} to ${formatDate(last.date)}`
      : first
        ? `, on ${formatDate(first.date)}`
        : ''
  const after = count === 1 ? 'after its one row' : `after each of the ${count} rows`
  return `Your balance with ${name} in ${currency} ${after}${span}. ${balanceKey(name)}`
}

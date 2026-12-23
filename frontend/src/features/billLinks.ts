/**
 * The charges that pay a bill or a loan, as GET /api/bills/linked-transactions answers them: read
 * by the subscription scan and, through billLinksLoad.ts, by the badge snapshot Getting started
 * counts from. A module of its own, importing nothing: the badge store is in the app's entry chunk, and
 * reaching this through scanTracking.ts pulled the bill matcher, the schedule and the payee rules
 * in with it (about 5 kB gzip, over the entry budget).
 */

/** What a charge pays already: a bill, by its id, or a loan, by its name. */
export type PaidBy = number | string

/**
 * The charges that pay a bill or a loan already, each with what it pays, from
 * GET /api/bills/linked-transactions. Anything else (an older runtime, a failed read) is none: the
 * scan goes on by names and payee words.
 */
export function linksOf(reply: unknown): Map<number, PaidBy> {
  const links = new Map<number, PaidBy>()
  const { links: bills, loans } = (reply ?? {}) as { links?: unknown; loans?: unknown }
  for (const row of rowsOf(loans)) {
    if (Number.isInteger(row.transaction_id) && typeof row.name === 'string') {
      links.set(Number(row.transaction_id), row.name)
    }
  }
  for (const row of rowsOf(bills)) {
    if (Number.isInteger(row.transaction_id) && Number.isInteger(row.bill_id)) {
      links.set(Number(row.transaction_id), Number(row.bill_id))
    }
  }
  return links
}

const rowsOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? (value as Record<string, unknown>[]) : []

/**
 * The charges that pay a bill, as GET /api/bills/linked-transactions answers them: read by the
 * subscription scan and by the badge snapshot Getting started counts from. A module of its own,
 * which the badge store loads on demand: that store is in the app's entry chunk, and reaching this
 * through scanTracking.ts pulled the bill matcher, the schedule and the payee rules in with it
 * (about 5 kB gzip, over the entry budget).
 */
import { apiGet } from '../core/api'

/**
 * The charges that pay a bill, each with the bill it pays, from GET /api/bills/linked-transactions.
 * Anything else (an older runtime, a failed read) is none: the scan goes on by names and payee
 * words.
 */
export function linksOf(reply: unknown): Map<number, number> {
  const links = new Map<number, number>()
  const rows = (reply as { links?: unknown } | null)?.links
  if (!Array.isArray(rows)) return links
  for (const row of rows as { bill_id?: unknown; transaction_id?: unknown }[]) {
    if (Number.isInteger(row.transaction_id) && Number.isInteger(row.bill_id)) {
      links.set(Number(row.transaction_id), Number(row.bill_id))
    }
  }
  return links
}

/** The active profile's charges that pay a bill. A failed read is none: what reads them goes on. */
export async function loadBillLinks(): Promise<Map<number, number>> {
  try {
    return linksOf(await apiGet('/api/bills/linked-transactions'))
  } catch {
    return new Map()
  }
}

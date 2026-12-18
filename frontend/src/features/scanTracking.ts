/**
 * Which bill a find of the subscription scan already is, by its payee rather than its name. People
 * name bills for what they pay ("Rent", "Phone Plan"), and the bank names the payee ("BRAMBLE
 * LETTINGS LTD"), so a bill's name alone left its own charges offered as a new find.
 *
 * A find is tracked when one of its charges pays a bill (GET /api/bills/linked-transactions), or
 * when one matches the payee words a bill keeps (payee_pattern, matched as the bill payments
 * matcher matches them: shared/payeeText.ts matchesPayeePattern). A bill's name words are not
 * read here: the scan's own name check does that, and a word of a name in a charge is not enough
 * to call the charge the bill's.
 *
 * A find that is not tracked may still look like a bill that has no payee words yet: an active
 * bill of the same period, whose amount the find's fits in the base currency (shared/billMatcher.ts
 * amountFits) and
 * whose schedule has a date near the find's latest charge. The scan asks the person rather than
 * deciding. Pure, no signals and no fetching.
 */
import { amountFits } from '../../../shared/billMatcher'
import { occurrenceNear } from '../../../shared/billSchedule'
import { matchesPayeePattern } from '../../../shared/payeeText'
import type { PayeeTexts } from '../../../shared/payeeText'
import type { DetectedFrequency } from './chargePatterns'
import type { ExistingBillLike } from './subscriptionDetection'

/**
 * The charges that pay a bill: their ids, or each id with the bill it pays, which lets a find say
 * by which bill it is tracked.
 */
export type LinkedTransactions = ReadonlySet<number> | ReadonlyMap<number, number>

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

/** A charge of a find as these rules read it: its id and what it says about who it paid. */
export interface TrackedCharge {
  id?: number
  texts: PayeeTexts
}

/** A bill a find is, or looks like. */
export interface BillRef {
  id: number
  name: string
}

/** Whether a find is tracked by a bill, and by which, when that is known. */
export interface Tracking {
  tracked: boolean
  by?: BillRef
}

const refOf = (bill: ExistingBillLike): BillRef | undefined =>
  typeof bill.id === 'number' ? { id: bill.id, name: bill.name } : undefined

const patternOf = (bill: ExistingBillLike): string =>
  typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : ''

/**
 * Whether the charges are a bill's already: one pays a bill, or one matches a bill's payee words.
 * A link wins over the words, as it is what the person or the matcher decided.
 */
export function trackingOf(
  charges: readonly TrackedCharge[],
  bills: readonly ExistingBillLike[],
  linked: LinkedTransactions | undefined
): Tracking {
  if (linked) {
    for (const charge of charges) {
      if (charge.id === undefined || !linked.has(charge.id)) continue
      const billId = 'get' in linked ? linked.get(charge.id) : undefined
      const bill = bills.find((b) => b.id === billId)
      return bill === undefined ? { tracked: true } : { tracked: true, by: refOf(bill) }
    }
  }
  for (const bill of bills) {
    const pattern = patternOf(bill)
    if (pattern === '') continue
    if (charges.some((charge) => matchesPayeePattern(pattern, charge.texts))) {
      return { tracked: true, by: refOf(bill) }
    }
  }
  return { tracked: false }
}

const isActive = (bill: ExistingBillLike) => bill.is_active !== 0 && bill.is_active !== false

/** The bill's period as the schedule reads it: monthly when it says none. */
const frequencyOf = (bill: ExistingBillLike): string =>
  typeof bill.frequency === 'string' && bill.frequency.trim() !== ''
    ? bill.frequency.trim().toLowerCase()
    : 'monthly'

/** What `looksLikeBill` reads of a find. */
export interface FindShape {
  amount: number
  /** The latest charge's amount in the base currency, the one bills are kept in. */
  baseAmount?: number
  frequency: DetectedFrequency
  lastDate: string
}

/**
 * The bill a find not tracked looks like: an active bill with no payee words, of the find's period,
 * whose amount the find's fits, with a date whose charge window holds the find's latest charge.
 * The bill's first due date is not a limit here: a bill set up today has its first date ahead of
 * the charges that came before it. Of several, the nearest amount wins, then the lower id. A bill
 * in `claimed` tracks another find already and is not offered.
 */
export function looksLikeBill(
  find: FindShape,
  bills: readonly ExistingBillLike[],
  claimed: ReadonlySet<number> = new Set()
): ExistingBillLike | undefined {
  // Bills, and the matcher, read amounts in the base currency: a find charged in another currency
  // is compared at its converted amount, as the matcher compares its charges.
  const base = find.baseAmount ?? find.amount
  const fits = bills.filter((bill) => {
    if (typeof bill.id !== 'number' || claimed.has(bill.id)) return false
    if (!isActive(bill) || patternOf(bill) !== '') return false
    if (frequencyOf(bill) !== find.frequency) return false
    const amount = Number(bill.amount)
    if (!Number.isFinite(amount)) return false
    if (!amountFits({ amount, amount_min: bill.amount_min, amount_max: bill.amount_max }, base)) {
      return false
    }
    return occurrenceNear(bill, find.lastDate, { beforeFirstDue: true }) !== null
  })
  const apart = (bill: ExistingBillLike) => Math.abs(Math.abs(Number(bill.amount)) - base)
  return fits.sort((a, b) => apart(a) - apart(b) || Number(a.id) - Number(b.id))[0]
}

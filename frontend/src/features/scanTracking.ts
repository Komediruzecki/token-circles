/**
 * Which bill a find of the subscription scan already is, by its payee rather than its name. People
 * name bills for what they pay ("Rent", "Phone Plan"), and the bank names the payee ("BRAMBLE
 * LETTINGS LTD"), so a bill's name alone left its own charges offered as a new find.
 *
 * A find is tracked when one of its charges pays a bill or is linked to a loan
 * (GET /api/bills/linked-transactions), or when one matches the payee words a bill keeps (payee_pattern, matched as the bill payments
 * matcher matches them: shared/payeeText.ts matchesPayeePattern). A bill's name words are not
 * read here: the scan's own name check does that, and a word of a name in a charge is not enough
 * to call the charge the bill's.
 *
 * A find that is not tracked may still be a bill that has no payee words yet: an active bill of the
 * same period, whose amount the find's fits in the base currency (shared/billMatcher.ts amountFits)
 * and whose schedule has a date near the find's latest charge (billsItCouldBe). The scan offers it
 * on its own only when its name shares a word with the find (looksLikeBill); any other is one the
 * person picks. It asks rather than deciding. Pure, no signals and no fetching.
 */
import { amountFits } from '../../../shared/billMatcher'
import { occurrenceNear } from '../../../shared/billSchedule'
import { matchesPayeePattern, normalizeMerchantText } from '../../../shared/payeeText'
import { besideTheBill, keptPattern } from '../../../shared/payeeWords'
import type { PayeeTexts } from '../../../shared/payeeText'
import type { PayeeWordStats } from '../../../shared/payeeWords'
import type { PaidBy } from './billLinks'
import type { DetectedFrequency } from './chargePatterns'
import type { ExistingBillLike } from './subscriptionDetection'

/**
 * The charges that pay a bill or a loan: their ids, or each id with what it pays (the bill's id, the
 * loan's name), which lets a find say what tracks it.
 */
export type LinkedTransactions = ReadonlySet<number> | ReadonlyMap<number, PaidBy>

/** A charge of a find as these rules read it: its id and what it says about who it paid. */
export interface TrackedCharge {
  id?: number
  texts: PayeeTexts
  /** YYYY-MM-DD: which months its find shares with a bill's own charges (besideTheBill). */
  date?: string
}

/** A bill a find is, or looks like. */
export interface BillRef {
  id: number
  name: string
}

/**
 * How a bill tracks a find, for "Not <bill>" on its row: the find's charges that pay the bill
 * (each a link to take back), and whether the bill's payee words match its charges (words to
 * forget).
 */
export interface TrackedHow {
  charges: number[]
  words: boolean
}

/** Whether a find is tracked by a bill, and by which and how, when that is known, or by a loan. */
export interface Tracking {
  tracked: boolean
  by?: BillRef
  how?: TrackedHow
  /** The name of the loan it pays. */
  loan?: string
}

const refOf = (bill: ExistingBillLike): BillRef | undefined =>
  typeof bill.id === 'number' ? { id: bill.id, name: bill.name } : undefined

/**
 * The payee words a bill goes by: none when it keeps none, or when they name no payee on the
 * profile (shared/payeeWords.ts keptPattern: the runtime's verdict, or `words` read from the scan's
 * own rows). Words that name nobody track nothing.
 */
const patternOf = (bill: ExistingBillLike, words?: PayeeWordStats): string =>
  keptPattern(bill, words)

/**
 * Whether the charges are a bill's already: one pays a bill, or one matches a bill's payee words.
 * A link wins over the words, as it is what the person or the matcher decided.
 */
export function trackingOf(
  charges: readonly TrackedCharge[],
  bills: readonly ExistingBillLike[],
  linked: LinkedTransactions | undefined,
  words?: PayeeWordStats,
  /**
   * The find's amount (in the base currency) and period. A bill's words track its charges on
   * their own unless they fall in the same months as the bill's own charges, two months or more
   * (shared/payeeWords.ts besideTheBill): a second plan at the bill's payee is its own find, the
   * bill's only when its amount and period are the find's too (billFits). `always`: amount and
   * period must fit whatever the months (one price of a payee that sells several things).
   * `foreign`: a bill named for another known service than the find's, whose words never track it.
   * `run`: the find's own charges, when `charges` holds the payee's others too. A link tracks
   * regardless.
   */
  fit?: {
    amount: number
    frequency: string
    always?: boolean
    foreign?: (bill: ExistingBillLike) => boolean
    run?: readonly TrackedCharge[]
  }
): Tracking {
  const howOf = (bill: ExistingBillLike): TrackedHow => {
    const pattern = patternOf(bill, words)
    return {
      charges: charges.flatMap((charge) =>
        charge.id !== undefined && linked && 'get' in linked && linked.get(charge.id) === bill.id
          ? [charge.id]
          : []
      ),
      words: pattern !== '' && charges.some((c) => matchesPayeePattern(pattern, c.texts)),
    }
  }
  const trackedBy = (bill: ExistingBillLike): Tracking => {
    const ref = refOf(bill)
    return ref === undefined ? { tracked: true } : { tracked: true, by: ref, how: howOf(bill) }
  }
  if (linked) {
    for (const charge of charges) {
      if (charge.id === undefined || !linked.has(charge.id)) continue
      const paid = 'get' in linked ? linked.get(charge.id) : undefined
      if (typeof paid === 'string') return { tracked: true, loan: paid }
      const bill = bills.find((b) => b.id === paid)
      return bill === undefined ? { tracked: true } : trackedBy(bill)
    }
  }
  for (const bill of bills) {
    const pattern = patternOf(bill, words)
    if (pattern === '' || fit?.foreign?.(bill) === true) continue
    if (fit !== undefined && !billFits(bill, fit)) {
      const days = (fit.run ?? charges).flatMap((c) =>
        typeof c.date === 'string' && c.date.length >= 10
          ? [{ ...(c.id === undefined ? {} : { id: c.id }), day: c.date.slice(0, 10) }]
          : []
      )
      const fitsBill = (amount: number) =>
        amountFits(
          { amount: Number(bill.amount), amount_min: bill.amount_min, amount_max: bill.amount_max },
          amount
        )
      if (fit.always === true) continue
      if (words !== undefined && besideTheBill(pattern, days, fitsBill, words)) continue
    }
    if (charges.some((charge) => matchesPayeePattern(pattern, charge.texts))) {
      return trackedBy(bill)
    }
  }
  return { tracked: false }
}

const isActive = (bill: ExistingBillLike) => bill.is_active !== 0 && bill.is_active !== false

/** Whether a bill is of this amount (in the base currency) and period. */
export function billFits(
  bill: ExistingBillLike,
  fit: { amount: number; frequency: string }
): boolean {
  const amount = Number(bill.amount)
  return (
    Number.isFinite(amount) &&
    frequencyOf(bill) === fit.frequency &&
    amountFits({ amount, amount_min: bill.amount_min, amount_max: bill.amount_max }, fit.amount)
  )
}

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
  /**
   * The words the find goes by: its name, the payee's, and its charges' texts, as
   * normalizeMerchantText writes them. A bill shares a word with the find when one of its name's
   * words is here (sharesWords).
   */
  words?: ReadonlySet<string>
}

/** Words in a bill's name that say nothing about who it pays. */
const SAYS_NOTHING = new Set([
  'and',
  'annual',
  'bill',
  'for',
  'monthly',
  'payment',
  'plan',
  'subscription',
  'the',
  'yearly',
])

/** The words of `text` that can name a payee: normalised, three letters or more, not a number. */
export function nameWords(text: string): string[] {
  return normalizeMerchantText(text)
    .split(' ')
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word) && !SAYS_NOTHING.has(word))
}

/** Whether a word of the bill's name is one of the find's words. */
export function sharesWords(find: FindShape, bill: ExistingBillLike): boolean {
  const words = find.words
  return words !== undefined && nameWords(bill.name).some((word) => words.has(word))
}

/**
 * The bills a find not tracked could be: active bills with no payee words (or words that name no
 * payee), of the find's period, whose amount the find's fits, with a date whose charge window holds
 * the find's latest charge. The bill's first due date is not a limit here: a bill set up today has
 * its first date ahead of the charges that came before it. The nearest amount first, then the
 * lower id. A bill in `claimed` tracks another find already and is not among them.
 */
export function billsItCouldBe(
  find: FindShape,
  bills: readonly ExistingBillLike[],
  claimed: ReadonlySet<number> = new Set(),
  words?: PayeeWordStats
): ExistingBillLike[] {
  // Bills, and the matcher, read amounts in the base currency: a find charged in another currency
  // is compared at its converted amount, as the matcher compares its charges.
  const base = find.baseAmount ?? find.amount
  const fits = bills.filter((bill) => {
    if (typeof bill.id !== 'number' || claimed.has(bill.id)) return false
    if (!isActive(bill) || patternOf(bill, words) !== '') return false
    if (frequencyOf(bill) !== find.frequency) return false
    const amount = Number(bill.amount)
    if (!Number.isFinite(amount)) return false
    if (!amountFits({ amount, amount_min: bill.amount_min, amount_max: bill.amount_max }, base)) {
      return false
    }
    return occurrenceNear(bill, find.lastDate, { beforeFirstDue: true }) !== null
  })
  const apart = (bill: ExistingBillLike) => Math.abs(Math.abs(Number(bill.amount)) - base)
  return fits.sort((a, b) => apart(a) - apart(b) || Number(a.id) - Number(b.id))
}

/**
 * The bill the scan offers a find not tracked on its own ("Looks like your Spotify bill"): the
 * first it could be (billsItCouldBe) whose name shares a word with the find. A bill that fits by
 * amount and date alone is never offered: a link to it teaches the bill the find's words, which may
 * be anyone's, such as a find grouped under the account holder's own name. Such a bill is one the
 * person picks themselves.
 */
export function looksLikeBill(
  find: FindShape,
  bills: readonly ExistingBillLike[],
  claimed: ReadonlySet<number> = new Set(),
  words?: PayeeWordStats
): ExistingBillLike | undefined {
  return billsItCouldBe(find, bills, claimed, words).find((bill) => sharesWords(find, bill))
}

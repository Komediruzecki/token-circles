/**
 * The recurring-payment finder: regular payments to a payee the subscription catalogue and the
 * brand registry have no name for, like a local gym, the landlord or the water company.
 *
 * `detectSubscriptions` runs it after the named match, on the expenses that match left over, so a
 * payment is found by one of the two at most. Transfers are not payments: an entry filed under a
 * transfer or account category, or under Transfers (where the bank import files a transfer whose
 * other account it could not tell), or inside one of those, is skipped (`holdsTransfers`, the rule
 * the guidance's facts use too). So is a cash withdrawal (`isCashWithdrawal`): cash taken out on a
 * regular day is not a payment to anyone. So is an entry filed under a category that holds loans
 * (`filedUnderLoans`): money lent to or paid back to a person is on the People page's ledger
 * already, so a monthly repayment to a friend is never proposed as a bill. A bank loan on Loans
 * has no such category, and its monthly payment is still found.
 *
 * The rest are grouped by payee: the beneficiary, else the description, normalised and without
 * digits, so reference and card numbers do not split one payee in many. A text that is the account
 * holder's own name (shared/payeeWords.ts) is skipped for the next one: a sheet that writes the
 * holder in the beneficiary column of most rows no longer makes one payee of all their spending. A group is a regular
 * payment when three or more of its charges keep to one amount (`pickAmountCluster`), the median
 * gap between them has a cadence (`cadenceFromGapDays`), at least three gaps in four have that
 * cadence too, and the last charge is at most one and a half periods old. Four or more charges
 * at a monthly or longer cadence make it likely. Three charges, or a weekly or fortnightly cadence,
 * make it a guess, which `worthTracking` leaves unticked and Getting started does not count: what
 * is paid every week or two is a habit (the Saturday bakery, the gym class paid at the door) far
 * more often than a bill.
 *
 * Why the gaps rule: the median alone takes everyday shopping for a regular payment. A cafe paid
 * one price on random days has a median gap of about a week. On 200 invented years of shopping (a
 * supermarket, a bakery, a cafe, a petrol station, a drugstore and a restaurant on random days,
 * beside a gym and the rent), the median alone proposed 413 such payments as likely; with the
 * rule, 1. It kept every gym and rent the median found, a paused month included.
 *
 * It is a subscription when its charges are filed under subscriptions or leisure, and a bill
 * otherwise: a monthly payment to a person, a pharmacy co-pay, the rent. Pure, no signals and no
 * fetching.
 */
import { baseAmountOf } from '../../../shared/billPayments'
import { isLoanCategory } from '../../../shared/dataScope'
import { categoryLookup, effectiveKind, holdsTransfers } from '../../../shared/guidance/kinds'
import { payeeKey, payeePatternOf, payeeText } from '../../../shared/payeeText'
import { wordsToLearn } from '../../../shared/payeeWords'
import {
  cadenceFromGapDays,
  chargeEvidence,
  commonCurrency,
  dayGap,
  gapDays,
  idsOf,
  isSteady,
  median,
  nextDueDate,
  normalizeMerchantText,
  parseDay,
  pickAmountCluster,
} from './chargePatterns'
import { trackingOf } from './scanTracking'
import type { BillType } from '../../../shared/billSchema'
import type { CategoryLookup, Kind, KindedCategory } from '../../../shared/guidance/kinds'
import type { PayeeWordStats } from '../../../shared/payeeWords'
import type { DetectedFrequency, GroupTxn } from './chargePatterns'
import type { LinkedTransactions } from './scanTracking'
import type {
  DetectableTransaction,
  DetectedSubscription,
  ExistingBillLike,
} from './subscriptionDetection'

/** The kinds whose regular payments are subscriptions. Any other kind, or none, makes a bill. */
export const SUBSCRIPTION_KINDS: ReadonlySet<Kind> = new Set<Kind>(['subscriptions', 'leisure'])

/** The cadences a likely regular payment can have: a bill comes monthly or less often. */
const LIKELY_CADENCES: ReadonlySet<DetectedFrequency> = new Set<DetectedFrequency>([
  'monthly',
  'yearly',
])

/** The fewest charges that make a regular payment, and the fewest that make it likely. */
export const RECURRING_FEWEST = 3
export const RECURRING_LIKELY = 4

/** A payment still runs while its last charge is at most this many periods old. */
export const RUNNING_PERIODS = 1.5

/** The share of the gaps between the charges that must have the payment's cadence. */
export { STEADY_SHARE } from './chargePatterns'

/** Each cadence's period, in days. */
const PERIOD_DAYS: Record<DetectedFrequency, number> = {
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  yearly: 365,
}

/** The longest name a payee is proposed under. */
const NAME_MOST = 60

export interface FindRecurringOptions {
  /** Today, as `parseDay` reads a day. */
  todayMs: number
  /** The profile's categories: the kind and the type of what the charges are filed under. */
  categories?: readonly KindedCategory[]
  /** The charges that pay a bill or a loan already: a payee with one of them is tracked. */
  linkedTransactionIds?: LinkedTransactions
  /**
   * What the profile's rows say about payee words (shared/payeeWords.ts): the account holder's own
   * name is no payee, so charges are grouped by the next text, and words that name no payee are
   * neither kept nor tracked by.
   */
  payeeWords?: PayeeWordStats
}

interface PayeeCharge extends GroupTxn {
  /** The payee as the entry names it. */
  payee: string
  /** What the entry says about who it paid, for the payee words a bill keeps. */
  texts: DetectableTransaction
  categoryId: number | null
}

// Who an expense paid and the key its charges group by, as the bill payments matcher reads them in
// both runtimes (shared/payeeText.ts).
export { payeeKey, payeeText }

/**
 * Whether a word of a payee's text is a number rather than a name: it has no letters, or it has
 * at least four digits and more digits than letters, like a reference or an account number.
 * "FIT24", "O2" and "4B" are names.
 */
function isNumberWord(word: string): boolean {
  const letters = (word.match(/\p{L}/gu) ?? []).length
  if (letters === 0) return true
  const digits = (word.match(/\d/g) ?? []).length
  return digits >= 4 && digits > letters
}

/**
 * The name a payee is proposed under: its text as the entry writes it, without the words that are
 * numbers (`isNumberWord`: reference numbers, dates, card and account numbers), cut to NAME_MOST
 * characters at a word.
 */
export function payeeName(text: string): string {
  const words = text.trim().split(/\s+/)
  const plain = words.filter((word) => !isNumberWord(word))
  let name = ''
  for (const word of plain.length > 0 ? plain : words) {
    const longer = name === '' ? word : `${name} ${word}`
    if (longer.length > NAME_MOST) break
    name = longer
  }
  return name === '' ? text.trim().slice(0, NAME_MOST) : name
}

/**
 * Words that say an entry took cash out, as the banks the import reads write it in a statement's
 * text: "ATM", "cash withdrawal" and Revolut's "Cash at ...", German "Geldautomat",
 * "Bargeldauszahlung" and the "GA NR..." of a Sparkasse or DKB withdrawal, Dutch "geldautomaat",
 * Croatian "bankomat" and "isplata gotovine". Matched on the normalised text, as whole words.
 */
const CASH_WITHDRAWAL: readonly RegExp[] = [
  /\b(atms?|cash withdrawals?|cash at)\b/,
  /\b(geldautomat(en)?|geldautomaat|bargeld\w*|ga nr\w*)\b/,
  /\b(bankomat\w*|isplata gotovine|gotovinska isplata)\b/,
]

/** Whether an entry's text says it is a cash withdrawal: its beneficiary, description or payor. */
export function isCashWithdrawal(txn: DetectableTransaction): boolean {
  return [txn.beneficiary, txn.description, txn.payor].some(
    (text) =>
      typeof text === 'string' &&
      CASH_WITHDRAWAL.some((words) => words.test(normalizeMerchantText(text)))
  )
}

/**
 * Whether an entry is filed under a category that holds loans (shared/dataScope.ts
 * `isLoanCategory`). The scan leaves such an entry out, before the named match and here: the
 * People page tracks it.
 */
export function filedUnderLoans(txn: DetectableTransaction, lookup: CategoryLookup): boolean {
  const categoryId = Number.isInteger(txn.category_id) ? Number(txn.category_id) : null
  return categoryId !== null && isLoanCategory(lookup(categoryId))
}

/** The category most of the charges are filed under; of two as common, the later charge's. */
function commonCategory(charges: readonly PayeeCharge[]): number | null {
  const counts = new Map<number, number>()
  let best: number | null = null
  // Latest first, so that of two categories as common, the one seen first is the later charge's.
  for (const charge of [...charges].reverse()) {
    if (charge.categoryId === null) continue
    const count = (counts.get(charge.categoryId) ?? 0) + 1
    counts.set(charge.categoryId, count)
    if (best === null || count > (counts.get(best) ?? 0)) best = charge.categoryId
  }
  return best
}

function billTypeOf(categoryId: number | null, lookup: CategoryLookup): BillType {
  const category = categoryId === null ? undefined : lookup(categoryId)
  const kind = category === undefined ? null : effectiveKind(category, lookup)
  return kind !== null && SUBSCRIPTION_KINDS.has(kind) ? 'subscription' : 'bill'
}

/** The ids of the bills whose name tracks a payee's key or its proposed name's, as a find keeps them. */
function nameTrackers(
  tracked: ReadonlyMap<string, number[]>,
  key: string,
  nameKey: string
): { nameTrackedBy?: number[] } {
  const ids = [
    ...new Set([
      ...(tracked.get(key) ?? []),
      ...(nameKey === '' ? [] : (tracked.get(nameKey) ?? [])),
    ]),
  ]
  return ids.length > 0 ? { nameTrackedBy: ids } : {}
}

/**
 * The regular payments among `expenses`: the expenses the named match left over, each a dated
 * expense with a non-zero amount.
 */
export function findRecurringPayments(
  expenses: readonly DetectableTransaction[],
  existingBills: readonly ExistingBillLike[],
  opts: FindRecurringOptions
): DetectedSubscription[] {
  const lookup = categoryLookup(opts.categories ?? [])
  // The bills each name key tracks, by id: those bills have their payee already.
  const tracked = new Map<string, number[]>()
  for (const bill of existingBills) {
    const key = payeeKey(bill.name)
    tracked.set(key, [
      ...(tracked.get(key) ?? []),
      ...(typeof bill.id === 'number' ? [bill.id] : []),
    ])
  }

  const payees = new Map<string, PayeeCharge[]>()
  for (const txn of expenses) {
    const categoryId = Number.isInteger(txn.category_id) ? Number(txn.category_id) : null
    if (categoryId !== null && holdsTransfers(lookup(categoryId), lookup)) continue
    if (filedUnderLoans(txn, lookup)) continue
    if (isCashWithdrawal(txn)) continue
    const payee = payeeText(txn, opts.payeeWords)
    const key = payeeKey(payee)
    if (key === '') continue
    let charges = payees.get(key)
    if (!charges) {
      charges = []
      payees.set(key, charges)
    }
    charges.push({
      amount: Math.abs(txn.amount),
      dateMs: parseDay(txn.date),
      date: txn.date.slice(0, 10),
      currency: txn.currency ?? null,
      raw: (txn.description || payee).trim(),
      payee,
      texts: txn,
      categoryId,
      ...idsOf(txn),
    })
  }

  const found: DetectedSubscription[] = []
  for (const [key, charges] of payees) {
    if (charges.length < RECURRING_FEWEST) continue
    const run = pickAmountCluster([...charges].sort((a, b) => a.dateMs - b.dateMs))
    if (run === null || run.length < RECURRING_FEWEST) continue
    const gaps = gapDays(run)
    const cadence = gaps.length > 0 ? cadenceFromGapDays(median(gaps)) : null
    if (cadence === null) continue
    if (!isSteady(gaps, cadence)) continue
    const latest = run[run.length - 1]
    if (dayGap(latest.dateMs, opts.todayMs) > RUNNING_PERIODS * PERIOD_DAYS[cadence]) continue

    const categoryId = commonCategory(run)
    const name = payeeName(latest.payee)
    const nameKey = payeeKey(name)
    // Every charge to the payee, the ones at another amount too: one paying a bill makes the payee
    // that bill's, whatever the bill is called.
    const tracking = trackingOf(
      charges,
      existingBills,
      opts.linkedTransactionIds,
      opts.payeeWords,
      {
        amount: baseAmountOf(latest.texts),
        frequency: cadence,
        run,
      }
    )
    const pattern = wordsToLearn(payeePatternOf(run.map((t) => t.payee)), opts.payeeWords)
    found.push({
      key: `recurring:${key}`,
      name,
      amount: Math.round(latest.amount * 100) / 100,
      currency: commonCurrency(run),
      frequency: cadence,
      confidence: run.length >= RECURRING_LIKELY && LIKELY_CADENCES.has(cadence) ? 'medium' : 'low',
      occurrences: run.length,
      firstDate: run[0].date,
      lastDate: latest.date,
      baseAmount: Math.round(baseAmountOf(latest.texts) * 100) / 100,
      suggestedDueDate: nextDueDate(latest.dateMs, cadence, opts.todayMs),
      categoryHints: [],
      // A bill made from this proposal has the name it was proposed under, which can be shorter
      // than the payee's text (cut at NAME_MOST, numbers left out), so its key is checked too.
      alreadyTracked:
        tracked.has(key) || (nameKey !== '' && tracked.has(nameKey)) || tracking.tracked,
      ...nameTrackers(tracked, key, nameKey),
      ...(tracking.by ? { trackedBy: tracking.by } : {}),
      ...(tracking.how ? { trackedHow: tracking.how } : {}),
      ...(tracking.loan === undefined ? {} : { paysLoan: tracking.loan }),
      ...(pattern === null ? {} : { payeePattern: pattern }),
      matchedVia: 'recurring',
      billType: billTypeOf(categoryId, lookup),
      ...(categoryId === null ? {} : { categoryId }),
      sampleDescriptions: [...new Set(run.map((t) => t.raw))].slice(-3),
      evidence: chargeEvidence(run, charges, cadence),
    })
  }
  return found
}

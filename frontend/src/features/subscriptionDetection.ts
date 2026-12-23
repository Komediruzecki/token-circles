/**
 * Subscription auto-detection — scans transactions for charges that look like
 * entries from the subscription catalogue / brand registry ("Netflix",
 * "Google One", "Claude", ...) and proposes them as subscriptions with the
 * price, cadence, and next due date inferred from the actual charges.
 *
 * Pure module (no signals, no fetching): callers pass transactions + existing
 * bills and render the returned proposals. Matching is deliberately stricter
 * than `matchBrand` (which is presentation-only substring matching): text is
 * tokenized, single-word keys must match a whole token (with a bounded edit
 * distance for typos like "NETFLX"), and bare mega-retailer tokens such as
 * "amazon" or "google" — which mostly mean one-off shopping, not a plan — are
 * only accepted with a stable, recurring amount.
 */

import { baseAmountOf } from '../../../shared/billPayments'
import { addDays, daysBetween } from '../../../shared/calendarMonths'
import { categoryLookup } from '../../../shared/guidance/kinds'
import { compareText } from '../../../shared/i18n/format'
import { namesBillByWords, payeePatternOf, sellsSeveral } from '../../../shared/payeeText'
import { wordsToLearn } from '../../../shared/payeeWords'
import { localToday } from '../utils/period'
import {
  addPeriod,
  cadenceFromGapDays,
  carriesOn,
  chargeEvidence,
  commonCurrency,
  gapDays,
  idsOf,
  isSteady,
  median,
  nextDueDate,
  normalizeMerchantText,
  parseDay,
  PERIOD_DAYS,
  pickAmountCluster,
  RUNNING_PERIODS,
  sameAmount,
  stillRunning,
  toIsoDate,
} from './chargePatterns'
import {
  filedUnderLoans,
  findRecurringPayments,
  payeeKey,
  payeeName,
  payeeText,
} from './recurringPayments'
import { billFits, billsItCouldBe, nameWords, sharesWords, trackingOf } from './scanTracking'
import { BRANDS, SHARED_WORDS } from './subscriptionBrands'
import { CATALOG_ITEMS } from './subscriptionCatalog'
import type { BillType } from '../../../shared/billSchema'
import type { KindedCategory } from '../../../shared/guidance/kinds'
import type { PayeeWordStats } from '../../../shared/payeeWords'
import type { ChargeEvidence, DetectedFrequency, EvidenceCharge, GroupTxn } from './chargePatterns'
import type { BillRef, LinkedTransactions, TrackedHow } from './scanTracking'
import type { CatalogItem, CatalogPlan } from './subscriptionCatalog'

export { cadenceFromGapDays, normalizeMerchantText }
export type { ChargeEvidence, DetectedFrequency }
export type { EvidenceCharge } from './chargePatterns'

export interface DetectableTransaction {
  description?: string | null
  beneficiary?: string | null
  payor?: string | null
  notes?: string | null
  amount: number
  /** ISO date, YYYY-MM-DD (extra time suffix tolerated). */
  date: string
  type?: string | null
  currency?: string | null
  /** The category the entry is filed under: the finder reads its kind, and skips transfers. */
  category_id?: number | null
  /** The transaction's id: the evidence behind a find links to it. */
  id?: number | null
  /** The account it was paid from: the evidence names it. */
  account_id?: number | null
  /** The amount in the base currency, for a charge in another one: what bills are compared in. */
  amount_local?: number | null
}

/**
 * A bill the profile has, as the scan reads it. The name alone says whether a find is tracked by
 * name; the rest says whether it is tracked by its payee, or looks like the bill (scanTracking.ts).
 */
export interface ExistingBillLike {
  name: string
  type?: string | null
  id?: number
  amount?: number | null
  frequency?: string | null
  due_date?: string | null
  day_of_month?: number | null
  /** The payee words the bill's charges carry, once it has learned them. */
  payee_pattern?: string | null
  /** The runtime's verdict that those words name no payee (shared/payeeWords.ts): read as none. */
  payee_words_inert?: boolean | number | null
  /** The range an amount that varies stays in: both or neither. */
  amount_min?: number | null
  amount_max?: number | null
  profile_id?: number | null
  is_active?: number | boolean | null
}

export type DetectionConfidence = 'high' | 'medium' | 'low'

export interface DetectedSubscription {
  /** Stable grouping key (normalized display name). */
  key: string
  /** Proposed subscription name, e.g. "Netflix" or "Google One". */
  name: string
  /** Proposed price: the most recent charge amount (absolute). */
  amount: number
  /** That amount in the base currency (amount_local when the charge has one), as bills keep theirs. */
  baseAmount?: number
  currency: string | null
  frequency: DetectedFrequency
  confidence: DetectionConfidence
  occurrences: number
  firstDate: string
  lastDate: string
  /** Next expected charge (last charge + period, rolled forward to >= today). */
  suggestedDueDate: string
  /** Category names to try, most specific first (existing categories win). */
  categoryHints: string[]
  /**
   * A subscription/bill with this brand already exists, or one of the find's charges pays a bill or
   * a loan, or matches the payee words a bill keeps.
   */
  alreadyTracked: boolean
  /** The bill a charge pays, or whose payee words a charge matches, when the scan knows which. */
  trackedBy?: BillRef
  /** How `trackedBy` tracks it: what "Not <bill>" takes back (scanTracking.ts TrackedHow). */
  trackedHow?: TrackedHow
  /** The name of the loan a charge is linked to: its payments are Loans' to review. */
  paysLoan?: string
  /** The ids of the bills whose name tracks the find: their payee is this one. */
  nameTrackedBy?: number[]
  /**
   * A catalogue or brand find whose name names its latest charge as whole words
   * (shared/payeeText.ts namesBillByWords). A bill added under that name finds its charges by its
   * name, so the add gives it no payee words, as the matcher's first link teaches none
   * (billMatcher.ts patternToLearn): "netflix com" would miss a later "PAYPAL *NETFLIX".
   */
  namesItsCharges?: true
  /**
   * For a find not tracked: the bill it looks like, one with no payee words of the same period,
   * amount and day (scanTracking.ts looksLikeBill). The scan offers to link it, in its profile.
   */
  looksLike?: BillRef & { profile_id: number | null }
  /**
   * For a find not tracked: the other bills it could be (scanTracking.ts billsItCouldBe), whose
   * names share no word with it. Never offered on their own; the person can pick one to link.
   */
  couldBe?: (BillRef & { profile_id: number | null })[]
  /**
   * The payee words of the find's charges (shared/payeeText.ts payeePatternOf): what a bill made
   * from it, or linked to it, keeps so the matcher finds its charges whatever the bill is called.
   * None when they name no payee on the profile (shared/payeeWords.ts): the holder's own name, or
   * words on charges to many payees. Such a find is never offered a link.
   */
  payeePattern?: string
  /**
   * What found it: the catalogue or the brand registry by name, or the recurring-payment finder
   * (recurringPayments.ts), for a payee neither has a name for.
   */
  matchedVia: 'catalog' | 'brand' | 'recurring'
  /**
   * The bill it adds: a subscription, or a bill for a regular payment the finder files under
   * housing, utilities, insurance, debt or childcare.
   */
  billType: BillType
  /** The category the finder's charges are filed under; the named finds go by `categoryHints`. */
  categoryId?: number
  /** Up to 3 raw transaction descriptions behind the proposal. */
  sampleDescriptions: string[]
  /**
   * The payee as the latest charge names it, for a catalogue or brand name it does not contain:
   * "Example Gym" behind "Gym membership", none behind "Netflix" for "NETFLIX.COM AMSTERDAM"
   * (review M13). The row shows it beside the name; the bill keeps the name.
   */
  statementName?: string
  /**
   * Its last charge is more than RUNNING_PERIODS of its periods before the newest row the scan
   * read: a plan that stopped. Listed, never ticked (worthTracking).
   */
  stopped?: true
  /** The catalogue entry backing this proposal, when one exists. */
  catalogItem?: CatalogItem
  /** The catalogue plan whose price matches the observed amount, if any. */
  matchedPlan?: CatalogPlan
  /** The charges the find was built from, with the gaps and the amounts its confidence reads. */
  evidence: ChargeEvidence
}

export interface DetectSubscriptionsOptions {
  /** "Today" for due-date rolling — injectable for tests. Defaults to now. */
  today?: string
  /** The profile's categories: the finder reads the type and the kind of a charge's category. */
  categories?: readonly KindedCategory[]
  /**
   * The charges that pay a bill or a loan already (GET /api/bills/linked-transactions): their ids,
   * or each with what it pays. A find with one of them is tracked.
   */
  linkedTransactionIds?: LinkedTransactions
  /**
   * What the profile's rows say about payee words (shared/payeeWords.ts payeeWordStats, on
   * payeeWordSample of its transactions): the holder's own name is no payee, and words that name
   * no payee are neither learned nor tracked by.
   */
  payeeWords?: PayeeWordStats
}

// Bare tokens that overwhelmingly mean one-off purchases (or common words), not
// a plan: only propose these when the charge repeats with a stable amount.
const AMBIGUOUS_TOKENS = new Set([
  'amazon',
  'google',
  'apple',
  'microsoft',
  'xbox',
  'max',
  'medium',
  'calm',
  'steam',
  'kindle',
  'internet',
  'mobile',
  'gym',
  // Common English words that are also service names: only propose them when the
  // charge repeats with a stable amount, never off a single ambiguous line.
  'resend',
  'render',
  'linear',
  'runway',
])

// Catalogue entries with no brand keywords of their own get minimal aliases so
// common statement wordings still hit them.
const CATALOG_ALIASES: Record<string, string[]> = {
  'Gym membership': ['gym', 'fitness'],
  Internet: ['internet'],
  'Mobile plan': ['mobile'],
}

/**
 * How far back a scan reads: enough history for a yearly cadence to show up twice, without
 * chewing through decades of imported data.
 */
export const SCAN_WINDOW_DAYS = 750

/**
 * The transactions a scan reads: those dated on one of the SCAN_WINDOW_DAYS days that end on
 * `today`, the person's date (localToday). Counted on the calendar: the window used to end at the
 * instant of the scan, so its first day was UTC's and not the person's.
 */
export function recentForScan<T extends { date: string }>(transactions: T[], today: string): T[] {
  const first = addDays(today, 1 - SCAN_WINDOW_DAYS)
  if (first === '') return []
  return transactions.filter((t) => {
    const day = (t.date || '').slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= first
  })
}

/**
 * Whether a proposal is worth adding: not a bill yet, not like one the person has, and more than a
 * low-confidence guess. The scan ticks these, and Getting started counts them.
 */
export function worthTracking(found: DetectedSubscription): boolean {
  // One that looks like a bill the person has is asked about first ("Link to <Bill>"), not added,
  // and so is one that could be a bill it shares no word with ("Link to a bill"): ticked, it added
  // a second bill for the payments the person tracks already.
  // Nor one that stopped charging: a plan cancelled in May came back ticked in December.
  return (
    !found.alreadyTracked &&
    found.confidence !== 'low' &&
    !found.looksLike &&
    (found.couldBe?.length ?? 0) === 0 &&
    found.stopped !== true
  )
}

/**
 * Whether the scan has no period to go on for a find: one charge, and no catalogue plan at its
 * price. A single charge has no gap to read a cadence from, so the row asks rather than adding it
 * as monthly, which it did for a yearly renewal found once. A catalogue plan's price is a monthly
 * one.
 */
export function periodUnknown(found: Pick<DetectedSubscription, 'occurrences' | 'matchedPlan'>) {
  return found.occurrences === 1 && !found.matchedPlan
}

/**
 * The first due date a find adds with, at the price and the period its row shows. As found, the
 * date the scan worked out. With either changed, the charge in its evidence whose amount is closest
 * to the row's price (the latest of two as close), one period of the row's on, rolled forward so it
 * is never before today. A find guessed monthly from a small store charge and set to yearly at the
 * renewal's price adds with the renewal's next date: it added the monthly guess's, 25 days out.
 */
export function dueDateForRow(
  found: Pick<DetectedSubscription, 'amount' | 'frequency' | 'suggestedDueDate' | 'evidence'>,
  price: number | null,
  frequency: DetectedFrequency,
  todayMs: number
): string {
  const target = price ?? found.amount
  if (target === found.amount && frequency === found.frequency) return found.suggestedDueDate
  const cents = (amount: number) => Math.round(Math.abs(amount - target) * 100)
  const closest = [...found.evidence.charges].sort(
    (a, b) => cents(a.amount) - cents(b.amount) || b.date.localeCompare(a.date)
  )[0]
  if (!closest) return found.suggestedDueDate
  return nextDueDate(parseDay(closest.date), frequency, todayMs)
}

/**
 * The charge a row's bill starts from: the find's latest charge, when the row's date is one period
 * of the row's after it, not rolled forward to today, so that charge pays the current period. The
 * scan adds the bill due on that charge's day and links the charge to it, so the bill reads paid
 * from the start and falls due next on the row's date. None when the latest charge is older than a
 * period, or has no id to link.
 */
export function anchorChargeForRow(
  found: Pick<DetectedSubscription, 'evidence'>,
  rowDate: string,
  frequency: DetectedFrequency
): EvidenceCharge | undefined {
  const charges = found.evidence.charges
  const latest = charges[charges.length - 1]
  if (latest?.id === undefined) return undefined
  return toIsoDate(addPeriod(parseDay(latest.date), frequency)) === rowDate ? latest : undefined
}

/** Bounded Levenshtein distance (small inputs only). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

/** Two rows of the distance table, reused by every call (grown when a longer word arrives). */
let rowA = new Int32Array(64)
let rowB = new Int32Array(64)

/**
 * Whether `a` and `b` are at most `max` edits apart: editDistance(a, b) <= max, without finishing
 * the table once every cell in a row is already over `max` (a row's minimum never falls later),
 * and without allocating a row per call.
 */
export function withinEditDistance(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  if (a === b) return true
  const n = b.length
  if (rowA.length <= n) {
    rowA = new Int32Array(n + 1)
    rowB = new Int32Array(n + 1)
  }
  let prev = rowA
  let cur = rowB
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let rowMin = i
    const ca = a.charCodeAt(i - 1)
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      cur[j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return false
    const swap = prev
    prev = cur
    cur = swap
  }
  return prev[n] <= max
}

/**
 * Whole-token match with a typo budget scaled to the keyword length, for a statement that drops or
 * swaps a letter of a name ("NETFLX"). The budget is never spent on a common word (AMBIGUOUS_TOKENS:
 * a near miss of "internet" is "interest" far more often than a typo), nor on a token that starts
 * with another letter: "motion" is not "notion", nor "cloud" "icloud".
 */
function tokenMatches(token: string, keyword: string): boolean {
  // eslint-disable-next-line security/detect-possible-timing-attacks -- merchant text vs catalog keyword; nothing secret
  if (token === keyword) return true
  if (AMBIGUOUS_TOKENS.has(keyword) || token.charAt(0) !== keyword.charAt(0)) return false
  const budget = keyword.length >= 8 ? 2 : keyword.length >= 5 ? 1 : 0
  return budget > 0 && withinEditDistance(token, keyword, budget)
}

/**
 * A keyword as matching reads it: normalised, and split into tokens. Every catalogue name, alias
 * and brand keyword is prepared once, when the module loads (MERCHANT_KEYS), not once per
 * transaction: a scan of a few thousand entries used to normalise the whole catalogue for each one.
 */
export interface PreparedKeyword {
  /** The keyword normalised (normalizeMerchantText); empty never matches. */
  norm: string
  /** `norm` split on spaces. */
  tokens: string[]
}

export function prepareKeyword(keyword: string): PreparedKeyword {
  const norm = normalizeMerchantText(keyword)
  return { norm, tokens: norm.split(' ') }
}

/**
 * Match a normalized text against a keyword. Multi-word keywords match as a
 * phrase (or all tokens present); single-word keywords must match a whole
 * token — never a substring, so "max" can't hit "MAXIMA MARKET".
 */
function textMatchesKeyword(normText: string, tokens: string[], key: PreparedKeyword): boolean {
  const { norm: normKey, tokens: keyTokens } = key
  if (!normKey) return false
  if (keyTokens.length > 1) {
    if (` ${normText} `.includes(` ${normKey} `)) return true
    return keyTokens.every((kt) => tokens.some((t) => tokenMatches(t, kt)))
  }
  return tokens.some((t) => tokenMatches(t, normKey))
}

interface MerchantMatch {
  name: string
  matchedVia: 'catalog' | 'brand'
  /** The keyword that hit — ambiguity is judged on this, not the brand. */
  keyword: string
  categoryHints: string[]
  catalogItem?: CatalogItem
}

const catalogByName = new Map(CATALOG_ITEMS.map((item) => [normalizeMerchantText(item.name), item]))

/** Catalogue entry for a display name ("Netflix" → the Netflix item), if any. */
function catalogItemFor(name: string): CatalogItem | undefined {
  return catalogByName.get(normalizeMerchantText(name))
}

/**
 * Every key matchMerchant tries, prepared once (prepareKeyword), in the order it tries them:
 * each catalogue entry's name then its aliases, and each brand's keywords longest first, in
 * registry order. A test holds this to preparing the catalogue and the registry on the spot.
 */
export const MERCHANT_KEYS = {
  catalog: CATALOG_ITEMS.map((item) => ({
    item,
    keys: [item.name, ...(CATALOG_ALIASES[item.name] ?? [])].map(prepareKeyword),
  })),
  brands: BRANDS.map((brand) => ({
    brand,
    keys: [...brand.keywords].sort((a, b) => b.length - a.length).map(prepareKeyword),
    catalogItem: catalogItemFor(brand.displayName),
  })),
}

/**
 * Resolve a transaction's merchant text to a catalogue/brand identity.
 * Catalogue names win over brand keywords (a "GOOGLE ONE" charge should
 * surface as "Google One", not "Google"); within each source, more specific
 * (longer) keys win.
 */
export function matchMerchant(text: string): MerchantMatch | null {
  const normText = normalizeMerchantText(text)
  if (!normText) return null
  const tokens = normText.split(' ')

  // 1) Catalogue names + aliases, longest name first so "YouTube Premium"
  //    beats "YouTube Music"'s shared prefix and multiword names beat tokens.
  const catalogCandidates: { key: string; item: CatalogItem }[] = []
  for (const { item, keys } of MERCHANT_KEYS.catalog) {
    for (const key of keys) {
      if (textMatchesKeyword(normText, tokens, key)) {
        catalogCandidates.push({ key: key.norm, item })
        break
      }
    }
  }
  if (catalogCandidates.length > 0) {
    // A shared word ("Medium", "Linear") loses to any other name in the text, then longest wins.
    const shared = (key: string) => (SHARED_WORDS.has(key) ? 1 : 0)
    catalogCandidates.sort((a, b) => shared(a.key) - shared(b.key) || b.key.length - a.key.length)
    const best = catalogCandidates[0]
    return {
      name: best.item.name,
      matchedVia: 'catalog',
      keyword: best.key,
      categoryHints: [...best.item.categoryHints],
      catalogItem: best.item,
    }
  }

  // 2) Brand registry keywords (registry order = specificity contract, e.g.
  //    OneDrive before Microsoft), longest keyword within a brand first. A shared word
  //    (SHARED_WORDS) is tried only once no brand's own keyword hit: "ANTHROPIC MAX" is Claude,
  //    not HBO Max, though HBO Max comes first in the registry.
  for (const sharedPass of [false, true]) {
    for (const { brand, keys, catalogItem } of MERCHANT_KEYS.brands) {
      for (const key of keys) {
        if (SHARED_WORDS.has(key.norm) !== sharedPass) continue
        if (textMatchesKeyword(normText, tokens, key)) {
          return {
            name: brand.displayName,
            matchedVia: 'brand',
            keyword: key.norm,
            categoryHints: [brand.defaultCategory],
            catalogItem,
          }
        }
      }
    }
  }
  return null
}

interface MatchGroup {
  match: MerchantMatch
  ambiguous: boolean
  txns: (GroupTxn & { payee: string; texts: DetectableTransaction })[]
}

/** The price a group charges now: its latest charge of the run it keeps to, else its latest. */
function currentCharge(group: MatchGroup): GroupTxn {
  const byDay = [...group.txns].sort((a, b) => a.dateMs - b.dateMs)
  const run = pickAmountCluster(byDay, { preferSteady: true }) ?? byDay
  return run[run.length - 1]
}

/**
 * One plan, one find: a group a brand named ("YouTube") joins the one catalogue plan that starts
 * with the brand's name ("YouTube Premium") when both charge the same price in the same currency.
 * A statement that stops writing the plan's name used to split one subscription in two finds. A
 * brand with two such plans, or one at another price, stays apart.
 */
function mergeBrandIntoPlan(groups: Map<string, MatchGroup>): void {
  for (const [key, group] of [...groups]) {
    if (group.match.matchedVia !== 'brand') continue
    const plans = [...groups.entries()].filter(
      ([other, g]) => g.match.matchedVia === 'catalog' && other.startsWith(`${key} `)
    )
    if (plans.length !== 1) continue
    const [, plan] = plans[0]
    const mine = currentCharge(group)
    const theirs = currentCharge(plan)
    if ((mine.currency ?? '') !== (theirs.currency ?? '')) continue
    if (!sameAmount(mine.amount, theirs.amount)) continue
    plan.txns.push(...group.txns)
    plan.ambiguous = plan.ambiguous && group.ambiguous
    groups.delete(key)
  }
}

function isExpense(txn: DetectableTransaction): boolean {
  if (typeof txn.type === 'string' && txn.type !== '') return txn.type === 'expense'
  return txn.amount < 0
}

function merchantText(txn: DetectableTransaction): string {
  return [txn.description, txn.beneficiary, txn.payor, txn.notes].filter(Boolean).join(' ')
}

/** The plan (or base price) whose price matches the amount, within tolerance. */
function planForAmount(item: CatalogItem | undefined, amount: number): CatalogPlan | undefined {
  if (!item) return undefined
  const tolerance = (price: number) => Math.max(0.5, price * 0.03)
  const plans: CatalogPlan[] = item.plans?.length
    ? item.plans
    : [{ label: item.tier ?? 'Standard', price: item.price }]
  return plans.find((p) => Math.abs(p.price - amount) <= tolerance(p.price))
}

/**
 * Give each find that is not tracked the bill it looks like (scanTracking.ts looksLikeBill), if
 * any. A bill that tracks a find already has its payee and is not offered for another, whether a
 * charge, its payee words or its name tracks it: "Netflix", offered for EXAMPLE CLOUD while its own
 * charges had risen in price, learned 'example cloud' and was paid by the wrong charges.
 */
function proposeLookalikes(
  found: DetectedSubscription[],
  existingBills: readonly ExistingBillLike[],
  payeeWords?: PayeeWordStats
): void {
  const claimed = new Set(
    found.flatMap((f) => [...(f.trackedBy ? [f.trackedBy.id] : []), ...(f.nameTrackedBy ?? [])])
  )
  // The service a bill's name names, if any ("Spotify"): such a bill is found by its name, and is
  // no lookalike for a find of another service or of a payee with no service name. NordVPN's
  // charges of 11.99 were offered as the example data's Spotify bill of 11.99.
  const serviceOf = new Map(
    existingBills.map((bill) => [bill, matchMerchant(bill.name)?.name ?? null] as const)
  )
  for (const find of found) {
    if (find.alreadyTracked) continue
    const service = find.matchedVia === 'recurring' ? null : normalizeMerchantText(find.name)
    const candidates = existingBills.filter((bill) => {
      const named = serviceOf.get(bill) ?? null
      return named === null || normalizeMerchantText(named) === service
    })
    // The words a bill's name has to share with the find to be offered on its own: the find's
    // name, the payee's as the statement writes it, and its payee words.
    const shape = {
      ...find,
      words: new Set(
        [find.name, find.statementName ?? '', find.payeePattern ?? ''].flatMap(nameWords)
      ),
    }
    const ref = (bill: ExistingBillLike) => ({
      id: bill.id!,
      name: bill.name,
      profile_id: bill.profile_id ?? null,
    })
    const could = billsItCouldBe(shape, candidates, claimed, payeeWords)
    const offered = could.find((bill) => sharesWords(shape, bill))
    if (offered) find.looksLike = ref(offered)
    const others = could.filter((bill) => bill !== offered)
    if (others.length > 0) find.couldBe = others.map(ref)
  }
}

/**
 * A payee that sells several things (shared/payeeText.ts sellsSeveral: Apple, Google, Amazon...)
 * charges several subscriptions under one name: APPLE.COM/BILL for 2.99, 10.99 and 19.95 a month.
 * Each steady price that still runs is its own find (`split`), keyed by its currency and price.
 * One find for all of them read every price as tracked by the one bill saved for any. A payee of
 * one price, or with no second steady price still running, stays one find.
 */
function byPrice(
  key: string,
  group: MatchGroup
): { key: string; group: MatchGroup; split: boolean }[] {
  if (group.match.matchedVia !== 'brand' || !sellsSeveral(group.match.name)) {
    return [{ key, group, split: false }]
  }
  let rest = [...group.txns].sort((a, b) => a.dateMs - b.dateMs)
  const runs: (typeof rest)[] = []
  while (rest.length >= 2) {
    const run = pickAmountCluster(rest, { preferSteady: true })
    if (run === null || run.length < 2) break
    runs.push(run)
    const taken = new Set(run)
    rest = rest.filter((t) => !taken.has(t))
  }
  // A price that stopped is no plan of its own (stillRunning), and a run another carries on at a new
  // price (carriesOn) is that one's: a plan that moved from 2.99 to 3.99, or ended in May, was
  // offered beside the one that runs, ticked.
  const latestMs = Math.max(...group.txns.map((t) => t.dateMs))
  const live = runs.filter(
    (run) =>
      stillRunning(run, latestMs) && !runs.some((next) => next !== run && carriesOn(run, next))
  )
  if (live.length < 2) return [{ key, group, split: false }]
  return live.map((run) => {
    const latest = run[run.length - 1]!
    return {
      // The currency too: 9.99 in euros and 9.99 in dollars are two plans, and two rows.
      key: `${key} ${latest.currency ?? ''} ${Math.round(latest.amount * 100)}`,
      group: { ...group, txns: run },
      split: true,
    }
  })
}

/**
 * Scan transactions and propose subscriptions.
 *
 * Grouping is by resolved identity; per group the amount is the latest charge,
 * cadence is bucketed from the median day-gap between charges (monthly when
 * there's only one charge), and confidence reflects how recurring/stable the
 * evidence is. Groups whose only evidence is an ambiguous bare token (e.g. one
 * "AMAZON.DE" charge) are dropped rather than proposed as noise.
 *
 * The expenses no name matches go on to the recurring-payment finder (recurringPayments.ts), which
 * proposes the regular ones by payee. Each expense is read by one of the two, so a payment is
 * never proposed twice.
 */
export function detectSubscriptions(
  transactions: DetectableTransaction[],
  existingBills: ExistingBillLike[] = [],
  opts: DetectSubscriptionsOptions = {}
): DetectedSubscription[] {
  const todayMs = parseDay(opts.today ?? localToday())

  // Identities already tracked as a bill/subscription, by normalized name and
  // by resolved merchant identity (a bill named "Netflix Premium" tracks the
  // Netflix brand).
  // Each key keeps the ids of the bills behind it: those bills have their payee, so none is offered
  // as another find's lookalike (proposeLookalikes).
  const trackedKeys = new Map<string, number[]>()
  const trackBy = (key: string, bill: ExistingBillLike) => {
    const ids = trackedKeys.get(key) ?? []
    if (typeof bill.id === 'number') ids.push(bill.id)
    trackedKeys.set(key, ids)
  }
  for (const bill of existingBills) {
    trackBy(normalizeMerchantText(bill.name), bill)
    const resolved = matchMerchant(bill.name)
    if (resolved) trackBy(normalizeMerchantText(resolved.name), bill)
  }

  // The service each bill's name names, normalised, or null: a bill named for one service is never
  // another service's by its words.
  const billServices = new Map(
    existingBills.map((bill) => {
      const service = matchMerchant(bill.name)?.name
      return [bill, service === undefined ? null : normalizeMerchantText(service)] as const
    })
  )

  const groups = new Map<string, MatchGroup>()
  // The expenses no name matched: the finder's to read.
  const leftovers: DetectableTransaction[] = []
  const lookup = categoryLookup(opts.categories ?? [])

  for (const txn of transactions) {
    if (!txn.date || !Number.isFinite(txn.amount) || txn.amount === 0) continue
    if (!isExpense(txn)) continue
    // Money lent to or paid back to a person is on the People page already, whatever it says.
    if (filedUnderLoans(txn, lookup)) continue
    const text = merchantText(txn)
    if (!text.trim()) continue
    const match = matchMerchant(text)
    if (!match) {
      leftovers.push(txn)
      continue
    }
    const key = normalizeMerchantText(match.name)
    let group = groups.get(key)
    if (!group) {
      group = { match, ambiguous: true, txns: [] }
      groups.set(key, group)
    }
    // A group is ambiguous only while every hit came via an ambiguous token; a
    // single specific hit ("google one") legitimizes the whole group.
    if (!AMBIGUOUS_TOKENS.has(match.keyword)) {
      group.ambiguous = false
      // Prefer the most specific match for naming/category (catalog > brand).
      if (match.matchedVia === 'catalog' && group.match.matchedVia !== 'catalog') {
        group.match = match
      }
    }
    group.txns.push({
      amount: Math.abs(txn.amount),
      dateMs: parseDay(txn.date),
      date: txn.date.slice(0, 10),
      currency: txn.currency ?? null,
      raw: (txn.description || text).trim(),
      payee: payeeText(txn, opts.payeeWords),
      texts: txn,
      ...idsOf(txn),
    })
  }

  mergeBrandIntoPlan(groups)

  const results: DetectedSubscription[] = []

  for (const [nameKey, whole] of groups)
    for (const { key, group, split } of byPrice(nameKey, whole)) {
      const all = [...group.txns].sort((a, b) => a.dateMs - b.dateMs)
      // The subscription evidence: the dominant repeating-amount cluster when one
      // exists, else everything (single charges, or nothing repeated).
      const cluster = pickAmountCluster(all, { preferSteady: true })
      const txns = cluster ?? all
      const stable = cluster !== null

      // Cadence from the median gap between distinct charge days.
      const gaps = gapDays(txns)
      const cadence = gaps.length > 0 ? cadenceFromGapDays(median(gaps)) : null

      const latest = txns[txns.length - 1]
      const amount = Math.round(latest.amount * 100) / 100
      const matchedPlan = planForAmount(group.match.catalogItem, amount)

      // One amount (pickAmountCluster keeps a run within 5% of its median, in one currency), on gaps
      // that keep to one cadence.
      const firm = stable && isSteady(gaps, cadence)

      // Ambiguous-only evidence must actually look like a plan: three or more charges at a stable
      // amount on a steady cadence. Two orders at a similar price are shopping, not a subscription.
      if (group.ambiguous && !(firm && txns.length >= 3)) continue

      // High needs all of it: a run of charges, one amount, gaps on one cadence. Two charges are
      // enough only at a catalogue price. Charges with no cadence between them are a guess.
      let confidence: DetectionConfidence = 'low'
      if (firm && (txns.length >= 3 || (txns.length >= 2 && matchedPlan))) {
        confidence = 'high'
      } else if ((txns.length >= 2 && stable && cadence) || (txns.length === 1 && matchedPlan)) {
        confidence = 'medium'
      }

      const frequency: DetectedFrequency = cadence ?? 'monthly'
      const said = payeeName(latest.payee)
      const saysMore = payeeKey(said) !== '' && !payeeKey(said).includes(payeeKey(group.match.name))
      // Every charge the name grouped, the ones at another price too: one paying a bill makes the
      // payee that bill's. A find of one price of a payee that sells several things is a bill's only
      // by a charge of its own linked to it, or by the bill's words with its amount and period.
      // A bill named for another service than this find's is never its bill by words: an Apple bill
      // of 9.99 whose words are on Audible's charges at 9.95 too is no Audible bill.
      // A payee that sells several things bills for services of its own ("iCloud storage" from
      // APPLE.COM/BILL): its finds are a bill's by amount and period instead (`always`).
      const seller = sellsSeveral(group.match.name)
      const fit = {
        amount: baseAmountOf(latest.texts),
        frequency,
        always: split,
        run: txns,
        foreign: (bill: ExistingBillLike) => {
          const service = billServices.get(bill)
          return !seller && service !== null && service !== undefined && service !== nameKey
        },
      }
      const tracking = trackingOf(
        group.txns,
        existingBills,
        opts.linkedTransactionIds,
        opts.payeeWords,
        fit
      )
      const named = (trackedKeys.get(nameKey) ?? []).filter((id) => {
        if (!split) return true
        const bill = existingBills.find((b) => b.id === id)
        return bill !== undefined && billFits(bill, fit)
      })
      const pattern = wordsToLearn(payeePatternOf(txns.map((t) => t.payee)), opts.payeeWords)
      const namesItsCharges = namesBillByWords(group.match.name, latest.texts)

      results.push({
        key,
        name: group.match.name,
        amount,
        currency: commonCurrency(txns),
        frequency,
        confidence,
        occurrences: txns.length,
        firstDate: txns[0].date,
        lastDate: latest.date,
        baseAmount: Math.round(baseAmountOf(latest.texts) * 100) / 100,
        // Next expected charge, rolled forward so it's never in the past.
        suggestedDueDate: nextDueDate(latest.dateMs, frequency, todayMs),
        categoryHints: group.match.categoryHints,
        alreadyTracked: (split ? named.length > 0 : trackedKeys.has(nameKey)) || tracking.tracked,
        ...(named.length > 0 ? { nameTrackedBy: named } : {}),
        ...(namesItsCharges ? { namesItsCharges: true as const } : {}),
        ...(tracking.by ? { trackedBy: tracking.by } : {}),
        ...(tracking.how ? { trackedHow: tracking.how } : {}),
        ...(tracking.loan === undefined ? {} : { paysLoan: tracking.loan }),
        ...(pattern === null ? {} : { payeePattern: pattern }),
        matchedVia: group.match.matchedVia,
        billType: 'subscription',
        sampleDescriptions: [...new Set(txns.map((t) => t.raw))].slice(-3),
        ...(saysMore ? { statementName: said } : {}),
        catalogItem: group.match.catalogItem,
        matchedPlan,
        evidence: chargeEvidence(txns, all, cadence),
      })
    }

  results.push(
    ...findRecurringPayments(leftovers, existingBills, {
      todayMs,
      categories: opts.categories,
      linkedTransactionIds: opts.linkedTransactionIds,
      payeeWords: opts.payeeWords,
    })
  )
  proposeLookalikes(results, existingBills, opts.payeeWords)
  // A plan whose last charge is more than RUNNING_PERIODS of its periods before the newest row
  // stopped. From the newest row, not today: statements that end in October keep their finds.
  const newest = transactions.reduce((latest, t) => {
    const day = typeof t.date === 'string' ? t.date.slice(0, 10) : ''
    return day > latest ? day : latest
  }, '')
  for (const found of results) {
    const reach = RUNNING_PERIODS * PERIOD_DAYS[found.frequency]
    if (newest !== '' && daysBetween(found.lastDate, newest) > reach) found.stopped = true
  }

  const confidenceRank: Record<DetectionConfidence, number> = { high: 0, medium: 1, low: 2 }
  return results.sort(
    (a, b) =>
      Number(a.alreadyTracked) - Number(b.alreadyTracked) ||
      confidenceRank[a.confidence] - confidenceRank[b.confidence] ||
      b.occurrences - a.occurrences ||
      compareText(a.name, b.name)
  )
}

/**
 * The facts Getting started reads (shared/orientation.ts), from what the last badge evaluation
 * already loaded (achievementsStore's snapshot), so the steps cost no request of their own and
 * read the same rows in both storage modes.
 *
 * Each count comes from the function its own page uses, so a step never disagrees with the page
 * it links to: tracked months from the badges (shared/trackedMonths.ts), subscriptions from the
 * scan's window and tick rule, and the month and the category from the Progress page's advice
 * (achievements/monthFacts.ts). The month and the category are the last full month's, because a
 * fresh import leaves the current month empty; the category's budget is this month's, as the
 * advice reads it, so one that lapsed does not count and one set now does. The cushion is the
 * circles' own (shared/guidance/facts.ts `cushionOf`), from the accounts the snapshot holds.
 */
import { cushionOf } from '../../../shared/guidance/facts'
import { lastFullMonth } from '../../../shared/orientation'
import { trackedMonthsInYearWindow } from '../../../shared/trackedMonths'
import { isUncategorised } from '../../../shared/uncategorised'
import {
  detectSubscriptions,
  recentForScan,
  worthTracking,
} from '../features/subscriptionDetection'
import { bucketByMonth } from './achievements/evaluate'
import { biggestUnbudgeted, monthInTheRed } from './achievements/monthFacts'
import { monthOf } from './achievements/months'
import type { FactsAccount } from '../../../shared/guidance/facts'
import type { KindedCategory } from '../../../shared/guidance/kinds'
import type { OrientationFacts } from '../../../shared/orientation'
import type { PaidBy } from '../features/billLinks'
import type { DetectableTransaction, ExistingBillLike } from '../features/subscriptionDetection'
import type { Transaction } from '../types/models'
import type { BudgetRow } from './achievements/budgets'
import type { EvaluateInput, Evaluation } from './achievements/evaluate'

/** What the facts are read from: the parts of the achievements snapshot they need. */
export interface OrientationSource {
  /** YYYY-MM-DD the evaluation used. */
  today: string
  evaluation: Pick<Evaluation, 'trackedMonths'>
  /** Whole rows: the scan reads their text, and the cushion the accounts they move. */
  transactions: Array<
    EvaluateInput['transactions'][number] &
      DetectableTransaction &
      Partial<Pick<Transaction, 'account_id' | 'transfer_account_id'>>
  >
  /** Which month each is for, so one that lapsed does not count (achievements/budgets.ts). */
  budgets: BudgetRow[]
  bills: Array<ExistingBillLike & { category_id?: number | null }>
  /**
   * Whole rows: the scan reads the type and the kind of what charges are filed under, and the
   * sums of money which are excluded from totals.
   */
  categories: Array<{ id: number; name: string; exclude_from_totals?: unknown } & KindedCategory>
  loans: unknown[]
  /** The charges that pay a bill or a loan, with what each pays: the scan reads finds of theirs as tracked. */
  billLinks?: ReadonlyMap<number, PaidBy>
  /** Null, or left out, when they could not be read. */
  accounts?: readonly FactsAccount[] | null
}

/** The facts for `source`, with the scan's window ending on its `today`. */
export function orientationFacts(source: OrientationSource): OrientationFacts {
  const { today, transactions } = source
  const filedUnder = new Set(source.categories.map((c) => c.id))
  const last = lastFullMonth(today)
  const lastMonth = bucketByMonth(transactions).get(last) ?? []
  // Spent in the last full month, budgeted this month: the step goes once the budget is set.
  const top = biggestUnbudgeted(
    lastMonth,
    monthOf(today),
    source.budgets,
    source.bills,
    source.categories
  )
  const nameOf = (id: number | undefined) =>
    id === undefined ? undefined : source.categories.find((c) => c.id === id)?.name
  const name = nameOf(top?.categoryId)
  const notCounting = nameOf(top?.notCounting)
  const spotted = detectSubscriptions(recentForScan(transactions, today), source.bills, {
    today,
    categories: source.categories,
    linkedTransactionIds: source.billLinks,
  }).filter(worthTracking)
  const cushion = cushionOf({
    today,
    transactions,
    categories: source.categories,
    accounts: source.accounts ?? null,
  })
  return {
    today,
    trackedMonthsInYear: trackedMonthsInYearWindow(source.evaluation.trackedMonths, today),
    subscriptionsSpotted: spotted.length,
    billsSpotted: spotted.filter((found) => found.billType === 'bill').length,
    entries: transactions.filter((t) => t.type !== 'transfer').length,
    // One under a category the profile no longer has counts too, as circle 1 and the Transactions
    // filter this step links to read it (shared/uncategorised.ts).
    uncategorised: transactions.filter((t) => isUncategorised(t, (id) => filedUnder.has(id)))
      .length,
    topUnbudgeted:
      top !== null && name !== undefined
        ? {
            categoryId: top.categoryId,
            name,
            ...(notCounting === undefined ? {} : { notCounting }),
          }
        : null,
    heavyMonth: monthInTheRed(lastMonth, source.categories) === null ? null : last,
    loans: source.loans.length,
    cushionMonths: cushion.months,
    cushionAgainst: cushion.against,
  }
}

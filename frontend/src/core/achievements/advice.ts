/**
 * Advice: what the profile's own numbers say is worth a look this month. Pure and ranked, so
 * the page renders it and the tests pin it. Every card names the figure it was built from and
 * points at the page that shows it; none of it is computed anywhere but on this device.
 */
import { billsByCategory } from '../../../../shared/billsDue'
import { forecastSpending } from '../../../../shared/budgetForecast'
import { daysInMonth } from '../../../../shared/calendarMonths'
import { countedInTotals } from '../../../../shared/dataScope'
import { dayOfMoment, formatDate, monthName } from '../../../../shared/dateFormat'
import { isTrackedMonth, TRACKED_MONTH_MIN_TRANSACTIONS } from '../../../../shared/trackedMonths'
import { PAGES } from '../pages.messages'
import { slots } from '../richText'
import { ADVICE } from './advice.messages'
import { BADGES } from './badges.messages'
import { budgetsForMonth } from './budgets'
import { bucketByMonth, sumTypes } from './evaluate'
import { biggestUnbudgeted, monthInTheRed, uncategorisedIn } from './monthFacts'
import { addMonths, monthOf } from './months'
import type { ArticleId } from '../../../../shared/articles'
import type { CircleNumber } from '../../../../shared/guidance/circles'
import type { EvaluateInput, Tx } from './evaluate'

export type AdviceKind =
  | 'budget-drift'
  | 'goal-pace'
  | 'in-the-red'
  | 'uncategorised'
  | 'unbudgeted-category'
  | 'streak-at-risk'

export interface AdviceCard {
  /** Stable across runs of the same data, so a dismissal sticks. */
  id: string
  kind: AdviceKind
  /** The circle the advice serves (ADVICE_CIRCLES); the card's Why opens it. */
  circle: CircleNumber
  tone: 'warn' | 'info'
  title: string
  detail: string
  /** The number the card is built from, already formatted. */
  figure: string
  link?: { page: string; label: string }
  /** The article on about.tokencircles.com that answers the card's question (shared/articles.ts). */
  article?: ArticleId
  /** Ranking weight within a tone; bigger is more urgent. */
  weight: number
  /** About a month already finished. Ranked after what is still happening this month. */
  past?: boolean
  /** The same advice as a row: what it is about on the left, the figure on the right. */
  row: AdviceRow
}

/** A card said in a row's few words, in whole amounts; `detail` waits in its fold. */
export interface AdviceRow {
  /** What it is about: a category, a goal, a month. */
  name: string
  /** The figure, and the words it stands in, with `{amount}` left for it: "€692", "{amount} of €750". */
  amount: string
  says?: string
  /**
   * The line under them, with `{over}` left for the part of it that is over, where it has one:
   * "On course for €975, {over}", "€225 over". That part stands alone where there is no line.
   */
  say?: string
  over?: string
  /** What the fold adds. */
  more: string
  /** A budget drawn to scale: spent and where the month is heading, against its limit. */
  gauge?: { spent: number; limit: number; ahead: number | null }
}

/**
 * The circle each kind of advice serves (circles part 2, design.md commit 11): sorting and keeping
 * the months going build Clear picture; a month in the red and spending past a budget, or with
 * none, are Paying your way; a goal's pace is Breathing room, where money is first put by.
 */
export const ADVICE_CIRCLES: Readonly<Record<AdviceKind, CircleNumber>> = {
  uncategorised: 1,
  'streak-at-risk': 1,
  'in-the-red': 2,
  'budget-drift': 2,
  'unbudgeted-category': 2,
  'goal-pace': 3,
}

/** A card as each kind words it, before the circle it serves is added. */
type Advice = Omit<AdviceCard, 'circle'>

export interface AdviceInput extends EvaluateInput {
  categories: Array<{ id: number; name: string; exclude_from_totals?: unknown }>
  /**
   * The profile's bills: a detected charge one of them covers is not advised again, and what they
   * still ask this month counts in a budget's forecast (shared/budgetForecast.ts).
   */
  bills: Array<{
    category_id?: number | null
    amount?: number
    name?: string
    frequency?: string | null
    due_date?: string | null
    last_paid_date?: string | null
    is_active?: number | boolean | null
  }>
  dismissed: string[]
  /** Formats an amount of money in the base currency. Plain digits when not given. */
  money?: (amount: number) => string
  /** The same in whole units, for the rows. */
  whole?: (amount: number) => string
  /** True on a shared profile the person cannot edit: hides streak nudges and write-actionable prompts. */
  readOnly?: boolean
}

const MONTH_NAME = (month: string): string => formatDate(month, 'monthLong')

const round = (n: number): string => n.toFixed(n % 1 === 0 ? 0 : 2)
const wholeOf = (input: AdviceInput): ((n: number) => string) =>
  input.whole ?? ((n) => String(Math.round(n)))
/** How far past something is, in whole units: never 0 while it is past. */
const past = (n: number): number => Math.max(1, Math.round(n))
/** The places Look.tsx fills with the figure and with what is over, each drawn its own way. */
const AMOUNT = slots('amount')
const OVER = slots('over')

function categoryName(input: AdviceInput, id: number | null): string {
  return input.categories.find((c) => c.id === id)?.name ?? ADVICE.noCategory
}

function budgetDrift(input: AdviceInput, byMonth: Map<string, Tx[]>): Advice[] {
  const month = monthOf(input.today)
  const list = byMonth.get(month) ?? []
  if (list.length === 0) return []
  const money = input.money ?? round
  const [year, mon] = input.today.split('-').map(Number)
  const day = Number(input.today.slice(8, 10))
  const days = daysInMonth(year, mon)
  const bills = billsByCategory(input.bills, input.today)
  const whole = wholeOf(input)
  const left = days - day
  const monthIs = monthName(month, 'long')
  const toGo =
    left === 0 ? ADVICE.lastDay({ month: monthIs }) : ADVICE.daysToGo(left, { month: monthIs })
  const cards: Advice[] = []
  for (const b of budgetsForMonth(input.budgets, month)) {
    // The amount the Budgets card shows (amount, and remaining as amount less spent). The summary
    // also works out a budget with rollover (effective_budget, shared/budgetRollover.ts), but no
    // page shows it, so advice judged by it would call a category fine that Budgets shows as over.
    if (b.amount <= 0) continue
    // As Budgets reads it: a category excluded from totals spends nothing against its budget.
    const spent = sumTypes(
      countedInTotals(list, input.categories).filter((t) => t.category_id === b.category_id),
      ['expense']
    )
    if (spent === 0) continue
    // The month-end forecast Budgets shows: a bill paid is not carried forward, one still due is
    // counted once, and only the rest goes at its pace.
    const { projected } = forecastSpending({
      spent,
      bills: b.category_id === null ? null : bills.get(b.category_id),
      day,
      daysInMonth: days,
    })
    const over = spent > b.amount
    if (!over && projected <= b.amount) continue
    const name = categoryName(input, b.category_id)
    cards.push({
      id: `budget-drift:${b.category_id}:${month}`,
      kind: 'budget-drift',
      tone: 'warn',
      title: over ? ADVICE.overBudget({ name }) : ADVICE.runningHot({ name }),
      detail: over
        ? ADVICE.overBudgetAbout({ name })
        : ADVICE.runningHotAbout({ name, amount: money(projected) }),
      figure: ADVICE.spentOf({ amount: money(spent), limit: money(b.amount) }),
      link: { page: 'budgets', label: PAGES.budgets },
      weight: over ? spent - b.amount : projected - b.amount,
      row: {
        name,
        amount: whole(spent),
        says: ADVICE.spentOf({ ...AMOUNT, limit: whole(b.amount) }),
        ...(over ? {} : { say: ADVICE.onCourse({ amount: whole(projected), ...OVER }) }),
        over: ADVICE.over({
          amount: whole(past(over ? spent - b.amount : projected - b.amount)),
        }),
        more:
          over || left === 0
            ? toGo
            : ADVICE.leftFor(left, { amount: whole(Math.floor(b.amount - spent)) }),
        gauge: { spent, limit: b.amount, ahead: over ? null : projected },
      },
    })
  }
  return cards
}

function goalPace(input: AdviceInput): Advice[] {
  const money = input.money ?? round
  const whole = wholeOf(input)
  const cards: Advice[] = []
  for (const g of input.goals) {
    if (!g.deadline || g.target_amount <= 0) continue
    const remaining = g.target_amount - g.current_amount
    if (remaining <= 0) continue
    const months = monthsBetween(monthOf(input.today), monthOf(g.deadline))
    if (months <= 0) continue
    const needed = remaining / months
    const contributed = g.current_amount
    // The month the goal began on the person's calendar: created_at is an instant, and its first
    // seven characters are UTC's month, which at 00:30 on 1 August in Zagreb is still July.
    const began = dayOfMoment(g.created_at) || g.created_at
    const sinceStart = Math.max(1, monthsBetween(monthOf(began), monthOf(input.today)))
    const pace = contributed / sinceStart
    if (pace >= needed) continue
    const name = g.name || ADVICE.noGoal
    const month = MONTH_NAME(monthOf(g.deadline))
    cards.push({
      // Kept with a dismissal, so the same in every language.
      id: `goal-pace:${g.name || 'a savings goal'}:${g.deadline}`,
      kind: 'goal-pace',
      tone: 'warn',
      title: ADVICE.willMiss({ name }),
      detail: ADVICE.willMissAbout({ month }),
      figure: ADVICE.pace({ needed: money(needed), pace: money(pace) }),
      link: { page: 'goals', label: PAGES.goals },
      weight: needed - pace,
      row: {
        name,
        amount: whole(pace),
        says: ADVICE.paceOf({ ...AMOUNT, needed: whole(Math.ceil(needed)) }),
        over: ADVICE.setToMiss({ month }),
        more: ADVICE.toGoIn(months, { amount: whole(Math.ceil(remaining)) }),
      },
    })
  }
  return cards
}

function monthsBetween(from: string, to: string): number {
  let n = 0
  let m = from
  while (m < to && n < 600) {
    m = addMonths(m, 1)
    n++
  }
  return n
}

function inTheRed(input: AdviceInput, byMonth: Map<string, Tx[]>): Advice[] {
  const last = addMonths(monthOf(input.today), -1)
  const red = monthInTheRed(byMonth.get(last), input.categories)
  if (!red) return []
  const { income, out } = red
  const money = input.money ?? round
  return [
    {
      id: `in-the-red:${last}`,
      kind: 'in-the-red',
      tone: 'warn',
      title: ADVICE.inTheRed({ month: MONTH_NAME(last) }),
      detail: ADVICE.inTheRedAbout,
      figure: ADVICE.over({ amount: money(out - income) }),
      link: { page: 'analytics', label: PAGES.analytics },
      article: 'red-month',
      weight: out - income,
      past: true,
      row: {
        name: MONTH_NAME(last),
        amount: wholeOf(input)(past(out - income)),
        says: ADVICE.moreOut(AMOUNT),
        say: ADVICE.cameInAndWent({
          income: wholeOf(input)(income),
          spent: wholeOf(input)(out),
        }),
        more: ADVICE.inTheRedShort,
      },
    },
  ]
}

function uncategorised(input: AdviceInput, byMonth: Map<string, Tx[]>): Advice[] {
  const month = monthOf(input.today)
  const n = uncategorisedIn(byMonth.get(month) ?? [])
  if (n === 0) return []
  const badge = BADGES.name('named-everything')
  const sort = n === 1 ? ADVICE.sortOne({ badge }) : ADVICE.sortSome({ badge })
  return [
    {
      id: `uncategorised:${month}`,
      kind: 'uncategorised',
      tone: 'info',
      title: n === 1 ? ADVICE.oneUnsorted : ADVICE.someUnsorted,
      detail: sort,
      figure: ADVICE.toSort(n),
      link: { page: 'transactions', label: PAGES.transactions },
      weight: n,
      row: {
        name: ADVICE.unsorted,
        amount: ADVICE.entries(n),
        say: MONTH_NAME(month),
        more: sort,
      },
    },
  ]
}

/**
 * The biggest category spent on this month with no budget and no bill behind it. Named
 * `unbudgeted-category` for what it flags; it was `unbudgeted-subscription`, and a dismissal
 * stored under that name still applies (parseDismissed in records.ts).
 */
function unbudgetedCategory(input: AdviceInput, byMonth: Map<string, Tx[]>): Advice[] {
  const month = monthOf(input.today)
  const top = biggestUnbudgeted(
    byMonth.get(month) ?? [],
    month,
    input.budgets,
    input.bills,
    input.categories
  )
  if (!top) return []
  const money = input.money ?? round
  /** The category left out of the count, where one was. */
  const but =
    top.notCounting === undefined ? null : { category: categoryName(input, top.notCounting) }
  return [
    {
      id: `unbudgeted-category:${top.categoryId}:${month}`,
      kind: 'unbudgeted-category',
      tone: 'info',
      title: ADVICE.noBudget({ name: categoryName(input, top.categoryId) }),
      detail: but ? ADVICE.noBudgetNext(but) : ADVICE.noBudgetAbout,
      figure: money(top.spent),
      link: { page: 'budgets', label: PAGES.budgets },
      weight: top.spent,
      row: {
        name: categoryName(input, top.categoryId),
        amount: wholeOf(input)(top.spent),
        say: ADVICE.noBudgetYet,
        more: but ? ADVICE.biggestNext(but) : ADVICE.biggest,
      },
    },
  ]
}

const LATE_IN_MONTH_DAYS = 8

function streakAtRisk(input: AdviceInput, byMonth: Map<string, Tx[]>, streak: number): Advice[] {
  if (streak < 2) return []
  const month = monthOf(input.today)
  const have = (byMonth.get(month) ?? []).length
  if (isTrackedMonth(have)) return []
  const [y, m] = input.today.split('-').map(Number)
  const daysLeft = daysInMonth(y, m) - Number(input.today.slice(8, 10))
  if (daysLeft > LATE_IN_MONTH_DAYS) return []
  const need = TRACKED_MONTH_MIN_TRANSACTIONS - have
  const counts = ADVICE.monthCounts(TRACKED_MONTH_MIN_TRANSACTIONS)
  return [
    {
      id: `streak-at-risk:${month}`,
      kind: 'streak-at-risk',
      tone: 'warn',
      title: ADVICE.streakNeeds(streak),
      detail: counts,
      figure: ADVICE.entriesToGo(need),
      link: { page: 'transactions', label: PAGES.transactions },
      weight: streak,
      row: {
        name: BADGES.streak(streak),
        amount: ADVICE.entries(need),
        says: ADVICE.toGo(AMOUNT),
        say: daysLeft === 0 ? ADVICE.lastDayOfMonth : ADVICE.daysLeft(daysLeft),
        more: counts,
      },
    },
  ]
}

const TONE_ORDER: Record<AdviceCard['tone'], number> = { warn: 0, info: 1 }

/**
 * Everything worth saying, most urgent first, minus what the user dismissed. Warnings rank before
 * information, and within each, what is happening this month before a month already finished.
 * Two cards with the same id are one card, the first in that order; the id names what a card is
 * about (a category, a goal, a month), so two categories that share a name stay two cards and
 * dismissing one leaves the other.
 */
export function buildAdvice(input: AdviceInput, streak = 0): AdviceCard[] {
  const byMonth = bucketByMonth(input.transactions)
  const dismissed = new Set(input.dismissed)
  const said = new Set<string>()
  return [
    ...budgetDrift(input, byMonth),
    ...goalPace(input),
    ...inTheRed(input, byMonth),
    ...(input.readOnly ? [] : streakAtRisk(input, byMonth, streak)),
    ...(input.readOnly ? [] : uncategorised(input, byMonth)),
    ...(input.readOnly ? [] : unbudgetedCategory(input, byMonth)),
  ]
    .sort(
      (a, b) =>
        TONE_ORDER[a.tone] - TONE_ORDER[b.tone] ||
        Number(a.past ?? false) - Number(b.past ?? false) ||
        b.weight - a.weight
    )
    .filter((c) => {
      if (said.has(c.id)) return false
      said.add(c.id)
      return true
    })
    .filter((c) => !dismissed.has(c.id))
    .map((c) => ({ ...c, circle: ADVICE_CIRCLES[c.kind] }))
}

/**
 * What the Loans page's comparison says: template names, preset labels, and the sentence that says
 * what a what-if changes. The numbers come from shared/loanScenarios.ts and the words from
 * loanCopy.messages.ts; this file picks between them, so the sentence is tested against the same
 * facts the page shows.
 *
 * Copy follows the product-voice rules (plan 05): no em dashes, none of the banned words, and
 * nothing the page does not do. Money is in the app's currency; totals in a sentence are whole
 * units, installments keep their cents because they are what gets paid.
 */
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { formatMoney, formatNumber, formatPercent } from '../../../../shared/i18n/format'
import { LOAN_COPY } from './loanCopy.messages'
import type { ScenarioFacts, TemplateId, WhatIfChoice } from '../../../../shared/loanScenarios'
import type { ScenarioMode } from './loanRoute'
import type { LoanTimeline } from './loanTimeline'

/** How a number or a month reads. The page passes the app's currency; tests pass their own. */
export interface Formats {
  /** To the cent: an installment. */
  money: (amount: number) => string
  /** In whole units: a total in a sentence. */
  wholeMoney: (amount: number) => string
}

/** Formats for a currency, in the app's language. */
export function formatsFor(currency: string): Formats {
  return {
    money: (n) => formatMoney(n, currency),
    wholeMoney: (n) =>
      formatMoney(n, currency, { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
  }
}

/** "October 2034" for a YYYY-MM-DD date; "month 106" for a loan whose dates cannot be read. */
export function monthLong(date: string | null | undefined, month: number): string {
  const m = date ? /^\d{4}-\d{2}/.exec(date) : null
  return m ? formatDate(m[0], 'monthLong') : LOAN_COPY.monthNumber({ n: month })
}

/** "Oct 2034", or "Month 106" without dates: for a table cell. */
export function monthShort(date: string | null | undefined, month: number): string {
  const m = date ? /^\d{4}-\d{2}/.exec(date) : null
  return m ? formatDate(m[0], 'month') : LOAN_COPY.monthNumberAlone({ n: month })
}

/** "January", for a month of the year from 1 to 12. */
export function monthOfYearName(month: number): string {
  return monthName(month, 'long') || LOAN_COPY.monthNumber({ n: month })
}

/** A yearly rate as the loan has it: "3.45%". */
export function yearlyRate(annual: number): string {
  return formatPercent(annual, { maximumFractionDigits: 10 })
}

// ── Names ────────────────────────────────────────────────────────────────────

export const templateName = (template: TemplateId): string => LOAN_COPY.template(template)

export const modeName = (mode: ScenarioMode): string => LOAN_COPY.mode(mode)

/**
 * A span of months in the unit a person says it in: "a month", "14 months", "a year", "2 years".
 * Each sentence with a span in it has one form in months and one in years.
 */
function inSpan(
  months: number,
  said: { months: (n: number) => string; years: (n: number) => string }
): string {
  const n = Math.abs(months)
  return n > 0 && n % 12 === 0 ? said.years(n / 12) : said.months(n)
}

/** "14 months sooner", "a year later": how far a loan's end moves. */
export function movedBy(months: number): string {
  return months >= 0
    ? inSpan(months, { months: LOAN_COPY.soonerMonths, years: LOAN_COPY.soonerYears })
    : inSpan(months, { months: LOAN_COPY.laterMonths, years: LOAN_COPY.laterYears })
}

/** When a one-off payment is made, from now: the value of `inMonths`. */
export function inMonthsLabel(inMonths: number): string {
  if (inMonths === 1) return LOAN_COPY.nextPayment
  return inSpan(inMonths, { months: LOAN_COPY.inMonths, years: LOAN_COPY.inYears })
}

export function pointsLabel(points: number): string {
  const n = Math.abs(points)
  const said = { n: formatNumber(n) }
  return points > 0 ? LOAN_COPY.pointsHigher(n, said) : LOAN_COPY.pointsLower(n, said)
}

export function yearsEarlierLabel(years: number): string {
  return movedBy(years * 12)
}

/**
 * A what-if in a few words, for a column heading: "€50 more each month", "€10,000 in a year".
 * `installment` is the installment as it stands, which two templates are measured from.
 */
export function choiceTitle(choice: WhatIfChoice, f: Formats, installment: number | null): string {
  switch (choice.template) {
    case 'more-each-month':
      return LOAN_COPY.moreEachMonth({ amount: f.wholeMoney(choice.amount) })
    case 'round-up':
      return installment === null
        ? LOAN_COPY.roundUp({ amount: f.wholeMoney(choice.target) })
        : LOAN_COPY.roundUpFrom({
            amount: f.wholeMoney(choice.target),
            installment: f.money(installment),
          })
    case 'one-payment': {
      const amount = f.wholeMoney(choice.amount)
      if (choice.inMonths === 1) return LOAN_COPY.onceNext({ amount })
      return inSpan(choice.inMonths, {
        months: (n) => LOAN_COPY.onceInMonths(n, { amount }),
        years: (n) => LOAN_COPY.onceInYears(n, { amount }),
      })
    }
    case 'yearly-bonus':
      return LOAN_COPY.bonus({
        amount: f.wholeMoney(choice.amount),
        month: monthOfYearName(choice.monthOfYear),
      })
    case 'extra-installment':
      return LOAN_COPY.extraInstallment({ month: monthOfYearName(choice.monthOfYear) })
    case 'done-by':
      return inSpan(choice.yearsEarlier * 12, {
        months: LOAN_COPY.doneMonths,
        years: LOAN_COPY.doneYears,
      })
    case 'rate-change': {
      const n = Math.abs(choice.points)
      const said = { n: formatNumber(n) }
      return choice.points > 0 ? LOAN_COPY.rateHigher(n, said) : LOAN_COPY.rateLower(n, said)
    }
  }
}

// ── What changed ─────────────────────────────────────────────────────────────

/** Rows before the last payment, which is only what is left: the installments proper. */
function fullRows(s: ScenarioFacts): number {
  return s.payoffMonth !== null ? s.rows.length - 1 : s.rows.length
}

/** The first month from `from` on in which B's installment is not A's, with both. */
interface InstallmentShift {
  month: number
  date: string | null
  a: number
  b: number
  /** B's installment changes again later, on its own: it moves with each extra payment. */
  keepsMoving: boolean
  /** B's installment after its last change of its own, and when that is. */
  last: { month: number; date: string | null; installment: number }
}

function installmentShift(
  a: ScenarioFacts,
  b: ScenarioFacts,
  from: number
): InstallmentShift | null {
  const end = Math.min(fullRows(a), fullRows(b))
  for (let i = Math.max(0, from - 1); i < end; i++) {
    const [ra, rb] = [a.rows[i], b.rows[i]]
    if (Math.abs(ra.payment - rb.payment) <= 0.005) continue
    const own = new Set(a.installmentChanges.map((c) => c.month))
    const later = b.installmentChanges.filter((c) => c.month > rb.month && !own.has(c.month))
    const last = later[later.length - 1]
    return {
      month: rb.month,
      date: rb.date || null,
      a: ra.payment,
      b: rb.payment,
      keepsMoving: later.length > 0,
      last: last
        ? { month: last.month, date: last.date, installment: last.installment }
        : { month: rb.month, date: rb.date || null, installment: rb.payment },
    }
  }
  return null
}

/** Everything the sentence needs about one comparison. */
export interface ComparisonInput {
  a: ScenarioFacts
  b: ScenarioFacts
  /** The month the comparison is seen from: the next payment's. */
  from: number
  /** When B is never repaid: the rate and the date of the month it stops being repaid in. */
  never?: { rate: number | null; date: string | null } | null
  /** A is the loan as planned, rather than a pick pinned with "Use as A". */
  aIsPlan: boolean
}

const changesNothing = (cmp: { interest: number; extra: number; months: number }) =>
  Math.abs(cmp.interest) < 0.005 && Math.abs(cmp.extra) < 0.005 && cmp.months === 0

/**
 * Round up names the amount paid each month. One that does not go over the installment as it
 * stands adds nothing, and the comparison would otherwise blame the loan's end for that. Null for
 * every other what-if.
 */
export function roundUpAddsNothing(
  choice: WhatIfChoice,
  installment: number | null,
  f: Formats
): string | null {
  if (choice.template !== 'round-up' || installment === null || choice.target > installment) {
    return null
  }
  return LOAN_COPY.roundUpAddsNothing({
    target: f.wholeMoney(choice.target),
    installment: f.money(installment),
  })
}

/**
 * What B changes against A, in a sentence or two: what it costs, then when the loan ends or what
 * the installment becomes. A loan that is never repaid says so instead.
 */
export function compareSentence(input: ComparisonInput, f: Formats): string {
  const { a, b, from } = input
  if (b.neverPaysOffFrom !== null) {
    const when = monthLong(input.never?.date, b.neverPaysOffFrom)
    const rate = input.never?.rate
    return rate !== null && rate !== undefined
      ? LOAN_COPY.neverAtRate({ rate: formatRate(rate), when })
      : LOAN_COPY.neverFrom({ when })
  }
  if (a.neverPaysOffFrom !== null) {
    return LOAN_COPY.rescued(input.aIsPlan ? 'planned' : 'pinned', {
      when: monthLong(b.payoffDate, b.payoffMonth ?? 0),
    })
  }
  const months = (a.payoffMonth ?? 0) - (b.payoffMonth ?? 0)
  const interest = a.totalInterest - b.totalInterest
  const extra = b.totalExtra - a.totalExtra
  const shift = installmentShift(a, b, from)
  if (changesNothing({ interest, extra, months }) && !shift) {
    return LOAN_COPY.changesNothing
  }

  const parts = [costLine(extra, interest, f)]
  if (months !== 0) {
    parts.push(doneLine(monthLong(b.payoffDate, b.payoffMonth ?? 0), months))
  } else if (shift) {
    parts.push(installmentLine(shift, f))
  }
  return parts.join(' ')
}

function formatRate(rate: number): string {
  return formatPercent(rate, { maximumFractionDigits: 3 })
}

/** When the loan ends now, and how many months sooner (or, below zero, later) that is. */
function doneLine(when: string, months: number): string {
  return months > 0
    ? inSpan(months, {
        months: (n) => LOAN_COPY.doneInMonthsSooner(n, { when }),
        years: (n) => LOAN_COPY.doneInYearsSooner(n, { when }),
      })
    : inSpan(months, {
        months: (n) => LOAN_COPY.doneInMonthsLater(n, { when }),
        years: (n) => LOAN_COPY.doneInYearsLater(n, { when }),
      })
}

function costLine(extra: number, interest: number, f: Formats): string {
  const less = interest >= 0 ? 'less' : 'more'
  const saved = Math.round(Math.abs(interest)) === 0 ? 'same' : less
  const said = { interest: f.wholeMoney(Math.abs(interest)) }
  if (extra > 0.005) return LOAN_COPY.paysExtra(saved, { ...said, extra: f.wholeMoney(extra) })
  if (extra < -0.005) {
    return LOAN_COPY.paysLessExtra(saved, { ...said, extra: f.wholeMoney(-extra) })
  }
  return LOAN_COPY.pays(saved, said)
}

function installmentLine(shift: InstallmentShift, f: Formats): string {
  const when = monthLong(shift.date, shift.month)
  if (!shift.keepsMoving) {
    return LOAN_COPY.installmentIs({ when, now: f.money(shift.b), before: f.money(shift.a) })
  }
  return LOAN_COPY.installmentMoves(shift.last.installment < shift.a ? 'falls' : 'rises', {
    when,
    last: f.money(shift.last.installment),
    lastWhen: monthLong(shift.last.date, shift.last.month),
  })
}

/**
 * The trade-off between the two modes of the same what-if: finishing sooner saves more interest,
 * paying less each month frees money every month.
 */
export function bothModesSentence(
  plan: ScenarioFacts,
  sooner: ScenarioFacts,
  lower: ScenarioFacts,
  from: number,
  f: Formats
): string {
  if (sooner.neverPaysOffFrom !== null || lower.neverPaysOffFrom !== null) {
    return LOAN_COPY.neitherRepaid
  }
  const extraInterest = lower.totalInterest - sooner.totalInterest
  const months = (plan.payoffMonth ?? 0) - (sooner.payoffMonth ?? 0)
  const shift = installmentShift(plan, lower, from)
  if (months === 0 && !shift) {
    return LOAN_COPY.neitherChanges
  }
  const when = monthLong(sooner.payoffDate, sooner.payoffMonth ?? 0)
  const first =
    Math.round(extraInterest) > 0
      ? LOAN_COPY.soonerSaves({ interest: f.wholeMoney(extraInterest), when })
      : LOAN_COPY.soonerSame({ when })
  if (!shift) return first
  const freed = shift.a - (shift.keepsMoving ? shift.last.installment : shift.b)
  const second = shift.keepsMoving
    ? LOAN_COPY.lowerFreesMore({
        amount: f.money(freed),
        when: monthLong(shift.last.date, shift.last.month),
      })
    : LOAN_COPY.lowerFrees({
        amount: f.money(freed),
        when: monthLong(shift.date, shift.month),
      })
  return `${first} ${second}`
}

/**
 * The difference in one short line, for the bar that stays in view on a phone:
 * "14 months sooner · €5,236 less interest".
 */
export function differenceLine(
  a: ScenarioFacts,
  b: ScenarioFacts,
  from: number,
  f: Formats
): string {
  if (b.neverPaysOffFrom !== null) return LOAN_COPY.neverRepaid
  if (a.neverPaysOffFrom !== null) {
    return LOAN_COPY.repaidBy({ when: monthLong(b.payoffDate, b.payoffMonth ?? 0) })
  }
  const months = (a.payoffMonth ?? 0) - (b.payoffMonth ?? 0)
  const interest = a.totalInterest - b.totalInterest
  const shift = installmentShift(a, b, from)
  const parts: string[] = []
  if (months !== 0) parts.push(movedBy(months))
  else if (shift) {
    const installment = shift.keepsMoving ? shift.last.installment : shift.b
    parts.push(LOAN_COPY.aMonth({ amount: f.money(installment) }))
  }
  if (Math.round(Math.abs(interest)) > 0) {
    parts.push(
      LOAN_COPY.interest(interest > 0 ? 'less' : 'more', {
        amount: f.wholeMoney(Math.abs(interest)),
      })
    )
  }
  return parts.length > 0 ? parts.join(' · ') : LOAN_COPY.noChange
}

// ── The chart under a card ───────────────────────────────────────────────────

/** The extra payments made so far, added up. */
function extraMade(t: LoanTimeline): number {
  return t.extras.reduce((sum, e) => (e.made ? sum + e.amount : sum), 0)
}

/**
 * What the chart under a loan's card shows, in a sentence above it: how far along the payments
 * are and when the last one is due. Extra payments made so far are added in.
 */
export function timelineSentence(t: LoanTimeline, f: Formats): string {
  const count = t.rows.length
  if (count === 0) return LOAN_COPY.noPayments
  if (t.neverPaysOffFrom !== null) {
    return LOAN_COPY.chartStops({ n: t.neverPaysOffFrom })
  }
  if (!t.dated) return LOAN_COPY.undated(count)
  const last = monthLong(t.payoffDate, t.payoffMonth ?? count)
  const paidExtra = extraMade(t)
  const extra = paidExtra > 0 ? f.wholeMoney(paidExtra) : null
  if (t.paidOff) {
    return extra === null
      ? LOAN_COPY.paidOff(count, { last })
      : LOAN_COPY.paidOffWithExtra(count, { last, extra })
  }
  if (t.made === 0) {
    return count === 1
      ? LOAN_COPY.oneDue({ last })
      : LOAN_COPY.noneMade({ first: monthLong(t.rows[0].date, 1), last })
  }
  return extra === null
    ? LOAN_COPY.someMade(count, { made: t.made, last })
    : LOAN_COPY.someMadeWithExtra(count, { made: t.made, last, extra })
}

/**
 * The chart's description for a screen reader: where the balance goes, where today is on it and
 * each extra payment. Money to the cent, as the card shows it.
 */
export function timelineDescription(t: LoanTimeline, f: Formats): string {
  const count = t.rows.length
  if (count === 0) return LOAN_COPY.nothingToShow
  const parts: string[] = []
  if (t.neverPaysOffFrom !== null) {
    parts.push(LOAN_COPY.balanceNever({ amount: f.money(t.principal), n: t.neverPaysOffFrom }))
  } else {
    parts.push(
      LOAN_COPY.balanceFalls({
        amount: f.money(t.principal),
        n: count,
        when: monthLong(t.payoffDate, count),
      })
    )
  }
  if (t.dated && !t.paidOff) {
    parts.push(
      t.made === 0
        ? LOAN_COPY.todayNoneMade({ owed: f.money(t.owed) })
        : LOAN_COPY.todayAfter({ n: t.made, owed: f.money(t.owed) })
    )
  }
  for (const e of t.extras) {
    parts.push(
      LOAN_COPY.extraPayment(e.made ? 'made' : 'planned', {
        amount: f.money(e.amount),
        n: e.month,
        when: monthLong(e.date, e.month),
      })
    )
  }
  return parts.join(' ')
}

/**
 * The words of the Costs tab: what the loan costs, its effective rate, and what each extra payment
 * saves, each sum said with what it is made of, for the "i" beside it. The figures are
 * shared/loanCosts.ts's; this only words them.
 */
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import type { ExtraPaymentSaving, LoanCosts, Premium } from '../../../../shared/loanCosts'
import type { Formats } from './loanCopy'
import type { EventCopy } from './loanEventCopy'

const day = (date: string | null): string => (date && calendarDay(date) ? formatDate(date) : '')

const count = (n: number, one: string, many: string): string =>
  n === 1 ? `1 ${one}` : `${n} ${many}`

/** A rate a year, to two decimals, as the page shows it: 3.86%. */
export function ratePercent(rate: number, decimals = 2): string {
  return `${(rate * 100).toFixed(decimals)}%`
}

/** "Property 10 × €240.00, Life 10 × €180.00": premiums by policy, in the order they come. */
function byPolicy(premiums: readonly Premium[], f: Formats): string {
  const groups = new Map<string, { n: number; amount: number }>()
  for (const premium of premiums) {
    const group = groups.get(premium.policy) ?? { n: 0, amount: premium.amount }
    group.n += 1
    groups.set(premium.policy, group)
  }
  return [...groups.entries()]
    .map(([name, group]) => `${name} ${group.n} × ${f.money(group.amount)}`)
    .join(', ')
}

/** The total paid, and what it is made of. */
export function totalCopy(costs: LoanCosts, f: Formats): EventCopy {
  const lines = [
    `Installments: ${f.money(costs.installments)}, ${count(costs.payments, 'payment', 'payments')} up to ${day(costs.to)}, interest included.`,
  ]
  if (costs.extraPayments > 0) lines.push(`Extra payments: ${f.money(costs.extraPayments)}.`)
  if (costs.interim > 0) lines.push(`Interim interest: ${f.money(costs.interim)}.`)
  lines.push(
    costs.premiums.length > 0
      ? `Insurance: ${f.money(costs.insurance)}, ${count(costs.premiums.length, 'premium', 'premiums')}: ${byPolicy(costs.premiums, f)}.`
      : 'Insurance: none added.'
  )
  lines.push(costs.fees > 0 ? `Fees: ${f.money(costs.fees)}.` : 'Fees: none added.')
  lines.push(
    `Less the ${f.money(costs.principal)} borrowed, the loan costs ${f.money(costs.costOfCredit)}.`
  )
  return { title: `Total paid: ${f.money(costs.totalPaid)}`, lines }
}

/** The effective rate from the payout, and how it is worked out. */
export function rateCopy(costs: LoanCosts, f: Formats): EventCopy {
  const rate = costs.effectiveRate
  return {
    title:
      rate === null
        ? 'Effective rate from the payout: none'
        : `Effective rate from the payout: ${ratePercent(rate, 4)}`,
    lines: [
      `The yearly rate at which the ${f.money(costs.principal)} paid out on ${day(costs.from)} equals all that is paid back, each amount counted on its date: installments, extra payments, interim interest, insurance and fees.`,
      'Time is counted in years: a month is 1/12 of one, and the days of a part month count at 30.42 to the month, as EU Directive 2014/17/EU sets it.',
    ],
  }
}

/** The effective rate from today: what a bank prints on each new plan. */
export function todayRateCopy(costs: LoanCosts, f: Formats): EventCopy {
  const rate = costs.todayRate
  if (rate === null || costs.today === null || costs.owedToday === null) {
    return {
      title: 'Effective rate from today: none',
      lines: ['Nothing is left to pay on this loan, so there is no rate from today.'],
    }
  }
  return {
    title: `Effective rate from today: ${ratePercent(rate, 4)}`,
    lines: [
      "Banks print this rate on each new repayment plan, so it's the one to compare with your latest plan.",
      `It starts from the ${f.money(costs.owedToday)} owed on ${day(costs.today)} and counts every payment after that day: installments, planned extra payments, insurance and fees.`,
    ],
  }
}

/** The effective rate without extra payments, and what it counts. */
export function withoutExtrasCopy(costs: LoanCosts): EventCopy {
  const rate = costs.withoutExtrasRate
  return {
    title:
      rate === null
        ? 'Rate without extra payments: none'
        : `Rate without extra payments: ${ratePercent(rate, 4)}`,
    lines: [
      'The effective rate from the payout of the same loan with none of its extra payments, and none of the fees paid for them.',
      'Everything else stays in: its rate changes, interim interest, insurance and its other fees.',
    ],
  }
}

/** What one extra payment saves, each part with its sum. */
export function savingCopy(saving: ExtraPaymentSaving, f: Formats): EventCopy {
  const title =
    saving.net === null
      ? `Extra payment of ${f.money(saving.amount)} on ${day(saving.date)}`
      : `Extra payment of ${f.money(saving.amount)} on ${day(saving.date)}: ${f.money(saving.net)} saved`
  if (saving.interestSaved === null) {
    return {
      title,
      lines: ['The loan is never repaid, with or without it, so nothing can be said to be saved.'],
    }
  }
  const months = saving.monthsEarlier ?? 0
  const lines = [
    `Without it the last payment would be on ${day(saving.endWithout)}, with ${f.money(saving.interestWithout!)} of interest. With it, ${day(saving.endWith)} and ${f.money(saving.interestWith!)}: ${months === 0 ? 'the same month' : `${count(months, 'month', 'months')} sooner`}, ${f.money(saving.interestSaved)} less interest.`,
  ]
  lines.push(
    saving.premiumsSaved.length > 0
      ? `Insurance that stops with the loan: ${count(saving.premiumsSaved.length, 'premium', 'premiums')} no longer paid (${saving.premiumsSaved.map((p) => `${p.policy} ${f.money(p.amount)}, ${day(p.date)}`).join('; ')}).`
      : 'No insurance premium is saved: none stops with the loan before its old last payment.'
  )
  lines.push(
    saving.fees.length > 0
      ? `Fees for it: ${f.money(saving.feesPaid)} (${saving.fees.map((fee) => [fee.note, day(fee.date)].filter(Boolean).join(', ')).join('; ')}).`
      : 'Fees for it: none in its installment period.'
  )
  lines.push(
    `Net: ${f.money(saving.interestSaved)} + ${f.money(saving.insuranceSaved)} − ${f.money(saving.feesPaid)} = ${f.money(saving.net!)}.`
  )
  lines.push(
    "Each extra payment is compared on its own, so these rows don't add up exactly to all of them together."
  )
  return { title, lines }
}

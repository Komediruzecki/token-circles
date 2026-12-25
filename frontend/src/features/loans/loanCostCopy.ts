/**
 * The words of the Costs tab: what the loan costs, its effective rate, and what each extra payment
 * saves, each sum said with what it is made of, for the "i" beside it. The figures are
 * shared/loanCosts.ts's; this only words them.
 */
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { formatPercent } from '../../../../shared/i18n/format'
import { LOAN_COST } from './loanCost.messages'
import type { ExtraPaymentSaving, LoanCosts, Premium } from '../../../../shared/loanCosts'
import type { Formats } from './loanCopy'
import type { EventCopy } from './loanEventCopy'

const day = (date: string | null): string => (date && calendarDay(date) ? formatDate(date) : '')

/** A rate a year, to two decimals, as the page shows it: 3.86%. */
export function ratePercent(rate: number, decimals = 2): string {
  // Rounded as toFixed does, which Intl does not (shared/i18n/format.ts formatFixed).
  return formatPercent(Number((rate * 100).toFixed(decimals)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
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
    .map(([policy, group]) =>
      LOAN_COST.premiums(group.n, { policy, amount: f.money(group.amount) })
    )
    .join(', ')
}

/** The total paid, and what it is made of. */
export function totalCopy(costs: LoanCosts, f: Formats): EventCopy {
  const lines = [
    LOAN_COST.installments(costs.payments, {
      amount: f.money(costs.installments),
      day: day(costs.to),
    }),
  ]
  if (costs.extraPayments > 0) {
    lines.push(LOAN_COST.extras({ amount: f.money(costs.extraPayments) }))
  }
  if (costs.interim > 0) lines.push(LOAN_COST.interim({ amount: f.money(costs.interim) }))
  lines.push(
    costs.premiums.length > 0
      ? LOAN_COST.insurance(costs.premiums.length, {
          amount: f.money(costs.insurance),
          policies: byPolicy(costs.premiums, f),
        })
      : LOAN_COST.noInsurance
  )
  lines.push(costs.fees > 0 ? LOAN_COST.fees({ amount: f.money(costs.fees) }) : LOAN_COST.noFees)
  lines.push(
    LOAN_COST.cost({ principal: f.money(costs.principal), cost: f.money(costs.costOfCredit) })
  )
  return { title: LOAN_COST.total({ amount: f.money(costs.totalPaid) }), lines }
}

/** The effective rate from the payout, and how it is worked out. */
export function rateCopy(costs: LoanCosts, f: Formats): EventCopy {
  const rate = costs.effectiveRate
  return {
    title:
      rate === null ? LOAN_COST.noFromPayout : LOAN_COST.fromPayout({ rate: ratePercent(rate, 4) }),
    lines: [
      LOAN_COST.fromPayoutIs({ principal: f.money(costs.principal), day: day(costs.from) }),
      LOAN_COST.countedInYears,
    ],
  }
}

/** The effective rate from today: what a bank prints on each new plan. */
export function todayRateCopy(costs: LoanCosts, f: Formats): EventCopy {
  const rate = costs.todayRate
  if (rate === null || costs.today === null || costs.owedToday === null) {
    return {
      title: LOAN_COST.noFromToday,
      lines: [LOAN_COST.nothingLeft],
    }
  }
  return {
    title: LOAN_COST.fromToday({ rate: ratePercent(rate, 4) }),
    lines: [
      LOAN_COST.banksPrint,
      LOAN_COST.fromTodayIs({ owed: f.money(costs.owedToday), day: day(costs.today) }),
    ],
  }
}

/** The effective rate without extra payments, and what it counts. */
export function withoutExtrasCopy(costs: LoanCosts): EventCopy {
  const rate = costs.withoutExtrasRate
  return {
    title:
      rate === null
        ? LOAN_COST.noWithoutExtras
        : LOAN_COST.withoutExtras({ rate: ratePercent(rate, 4) }),
    lines: [LOAN_COST.withoutExtrasIs, LOAN_COST.withoutExtrasKeeps],
  }
}

/** What one extra payment saves, each part with its sum. */
export function savingCopy(saving: ExtraPaymentSaving, f: Formats): EventCopy {
  const extra = { amount: f.money(saving.amount), day: day(saving.date) }
  const title =
    saving.net === null
      ? LOAN_COST.extra(extra)
      : LOAN_COST.extraSaves({ ...extra, net: f.money(saving.net) })
  if (saving.interestSaved === null) {
    return { title, lines: [LOAN_COST.neverRepaid] }
  }
  const months = saving.monthsEarlier ?? 0
  const ends = {
    without: day(saving.endWithout),
    interestWithout: f.money(saving.interestWithout!),
    with: day(saving.endWith),
    interestWith: f.money(saving.interestWith!),
    saved: f.money(saving.interestSaved),
  }
  const lines = [months === 0 ? LOAN_COST.sameMonth(ends) : LOAN_COST.sooner(months, ends)]
  lines.push(
    saving.premiumsSaved.length > 0
      ? LOAN_COST.premiumsStop(saving.premiumsSaved.length, {
          premiums: saving.premiumsSaved
            .map(({ policy, amount, date }) =>
              LOAN_COST.premium({ policy, amount: f.money(amount), day: day(date) })
            )
            .join('; '),
        })
      : LOAN_COST.noPremiumsStop
  )
  lines.push(
    saving.fees.length > 0
      ? LOAN_COST.feesForIt({
          amount: f.money(saving.feesPaid),
          fees: saving.fees
            .map((fee) => [fee.note, day(fee.date)].filter(Boolean).join(', '))
            .join('; '),
        })
      : LOAN_COST.noFeesForIt
  )
  lines.push(
    LOAN_COST.net({
      interest: f.money(saving.interestSaved),
      insurance: f.money(saving.insuranceSaved),
      fees: f.money(saving.feesPaid),
      net: f.money(saving.net!),
    }),
    LOAN_COST.onItsOwn
  )
  return { title, lines }
}

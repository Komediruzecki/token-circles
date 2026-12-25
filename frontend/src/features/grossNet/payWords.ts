/** The words behind each i, and the laws every number comes from. Each amount is the answer's own. */
import { formatList, formatPercent } from '../../../../shared/i18n/format'
import { HR_DEPENDANT_INCOME, pensionCap } from '../../../../shared/pay/hr'
import { GROSS_NET } from './grossNet.messages'
import { euro, roundEuro } from './payForm'
import { PAY_TIPS } from './payTips.messages'
import type { PayTown } from '../../../../shared/pay/hrTowns'
import type { BasisPoints, Cents, PayPart, PayRules } from '../../../../shared/pay/types'
import type { MonthPay } from '../../../../shared/salary'
import type { PlanIncome } from './inApp'
import type { PayAnswer } from './payForm'

export const percent = (rate: BasisPoints): string =>
  formatPercent(rate / 100, { maximumFractionDigits: 2 })

/** A town's two rates as the page writes them: "23% / 33%". */
export const ratePair = (rates: readonly BasisPoints[]): string => rates.map(percent).join(' / ')

/** "Rovinj" for "Rovinj – Rovigno": the list shows both names, a line of text the first. */
export const townName = (town: PayTown): string => town.name.split(' – ')[0] ?? town.name

/** With a capital at its start. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

const sentences = (...parts: (string | false)[]): string => parts.filter(Boolean).join(' ')

const capped = (part: PayPart, gross: Cents): string | false =>
  part.base + part.relief < gross && PAY_TIPS.capped({ amount: euro(part.base + part.relief) })

export function pillarTip(answer: PayAnswer, part: PayPart | undefined): string {
  if (!answer.month || !part) return ''
  const { gross } = answer.month
  if (part.id === 'pillar2') {
    return sentences(PAY_TIPS.pillar2({ percent: percent(part.rate) }), capped(part, gross))
  }
  const relief = answer.person.otherGross > 0 ? PAY_TIPS.reliefTogether : PAY_TIPS.relief
  return sentences(
    PAY_TIPS.pillar1({ percent: percent(part.rate) }),
    part.relief > 0 &&
      relief({
        limit: roundEuro(answer.rules.kinds.salary.withheld.both[0]?.relief?.to ?? 0),
        base: euro(part.base),
        gross: euro(gross),
      }),
    capped(part, gross)
  )
}

/** Whether the town's half of the monthly tax counts: it does for a salary, not for a contract. */
export const isHalved = ({ town, rules, person }: PayAnswer): boolean =>
  town.half && rules.kinds[person.kind].placeCut

export function taxTip(answer: PayAnswer): string {
  const { month, person, town } = answer
  if (!month) return ''
  const bands = month.bands.filter((band) => band.base > 0)
  return sentences(
    person.kind === 'contract'
      ? PAY_TIPS.taxContract({ income: euro(month.income) })
      : PAY_TIPS.taxSalary({ income: euro(month.income), allowance: euro(month.allowance) }),
    bands.length === 0
      ? PAY_TIPS.nothingToTax
      : PAY_TIPS.bands({
          bands: formatList(
            bands.map((band) =>
              PAY_TIPS.band({ percent: percent(band.rate), amount: euro(band.base) })
            )
          ),
          tax: euro(month.taxBeforeCut),
        }),
    isHalved(answer) && month.taxBeforeCut > 0 && PAY_TIPS.halved({ town: townName(town) })
  )
}

export function costTip(answer: PayAnswer): string {
  if (!answer.month) return ''
  const health = answer.month.onTop[0]
  if (!health) return PAY_TIPS.costAlone
  return PAY_TIPS.cost({ amount: euro(health.amount), percent: percent(health.rate) })
}

export const dependantTip = (rules: PayRules): string =>
  PAY_TIPS.dependant({
    limit: roundEuro(HR_DEPENDANT_INCOME),
    amount: roundEuro((rules.allowance.month * rules.allowance.dependant) / 10),
  })

/** Which net the page compares with: one job's or both's, and in the year view a month's. */
export type NetName = 'one' | 'both' | 'oneMonthly' | 'bothMonthly'

/** What arrived beside a net: how many payments when more than one, and the difference. */
export function gapWords(pay: MonthPay, net: Cents, netName: NetName): string {
  const between = pay.cents - net
  const amount = euro(Math.abs(between))
  const gap =
    between === 0
      ? GROSS_NET.gapNone(netName)
      : (between > 0 ? GROSS_NET.gapMore : GROSS_NET.gapLess)(netName, { amount })
  return capital(pay.payments > 1 ? GROSS_NET.payments(pay.payments, { gap }) : gap)
}

/** The plan's monthly income as it is. Its Simple does not count one, its Advanced does. */
export const planNow = ({ cents, counts }: PlanIncome): string =>
  (counts ? GROSS_NET.planNow : GROSS_NET.advancedNow)({ amount: euro(cents) })

/** What a change to it says, there and back. */
export function planSaved({ cents, counts }: PlanIncome, way: 'now' | 'back'): string {
  const amount = euro(cents)
  if (way === 'back') {
    return (counts ? GROSS_NET.planBack : GROSS_NET.advancedBack)({ amount })
  }
  return (counts ? GROSS_NET.planSaved : GROSS_NET.advancedSaved)({ amount })
}

const GAZETTE = 'https://narodne-novine.nn.hr/clanci/sluzbeni/'
const TAX_OFFICE = 'https://porezna-uprava.gov.hr/hr/'
const contributions = () => ({
  href: `${TAX_OFFICE}oporezivanje-rada/4747`,
  link: PAY_TIPS.taxOffice,
})

/** An issue of the state's own paper, Narodne novine, by its number and year. */
const gazette = (issue: string): string => PAY_TIPS.gazette({ issue })

/**
 * The orders that state a year's own numbers: the address of each, and its issue. The rest hold for
 * every year the page has.
 */
const YEAR_SOURCES: Record<number, { cap: [string, string]; minimum: [string, string] }> = {
  2026: {
    cap: [`${GAZETTE}2025_12_150_2237.html`, '150/25'],
    minimum: [`${GAZETTE}2025_10_132_1931.html`, '132/25'],
  },
  2027: {
    cap: [`${GAZETTE}2026_11_136_1684.html`, '136/26'],
    minimum: [`${GAZETTE}2026_10_124_1481.html`, '124/26'],
  },
}
const orderOf = (order: [string, string] | undefined) => ({
  href: order?.[0] ?? '',
  link: order ? gazette(order[1]) : '',
})

export interface PaySource {
  name: string
  value: string
  from: string
  href: string
  link: string
}

/** When the laws and tables were last read. */
export const SOURCES_READ = '2026-12-22'

/** Every number the page counts with for a year, and where it stands in law (docs/pay-rules.md). */
export function paySources(answer: PayAnswer): PaySource[] {
  const { rules, town, townYear } = answer
  const { withheld, onTop } = rules.kinds.salary
  const [first, second] = withheld.both
  const relief = first?.relief
  const own = YEAR_SOURCES[rules.year]
  const act = { href: `${GAZETTE}2024_12_152_2505.html`, link: gazette('152/24') }
  const rates = town.rates[townYear]
  // The tables write an issue as "NN 157/23".
  const decision = (rates?.decision ?? '').replace(/^NN /, '')
  return [
    {
      name: GROSS_NET.pillar1,
      value: percent(first?.rate ?? 0),
      from: PAY_TIPS.contributionsAct({ article: '13' }),
      ...contributions(),
    },
    {
      name: GROSS_NET.pillar2,
      value: percent(second?.rate ?? 0),
      from: PAY_TIPS.contributionsAct({ article: '17' }),
      ...contributions(),
    },
    {
      name: PAY_TIPS.reliefName({ amount: roundEuro(relief?.to ?? 0) }),
      value: PAY_TIPS.reliefValue({ amount: roundEuro(relief?.full ?? 0) }),
      from: PAY_TIPS.contributionsAct({ article: '21.a' }),
      href: `${GAZETTE}2023_10_114_1611.html`,
      link: gazette('114/23'),
    },
    {
      name: PAY_TIPS.capName({ year: rules.year }),
      value: roundEuro(pensionCap(rules)),
      from: rules.capIsDerived ? PAY_TIPS.capDerived : PAY_TIPS.capOrder({ year: rules.year }),
      ...orderOf(own?.cap),
    },
    {
      name: PAY_TIPS.allowanceName,
      value: PAY_TIPS.aMonth({ amount: roundEuro(rules.allowance.month) }),
      from: PAY_TIPS.incomeTaxAct({ article: '14' }),
      ...act,
    },
    {
      name: PAY_TIPS.higherRate,
      value: PAY_TIPS.overAMonth({ amount: roundEuro(rules.bands[0]?.month ?? 0) }),
      from: PAY_TIPS.incomeTaxAct({ article: '24' }),
      ...act,
    },
    {
      name: PAY_TIPS.townRates({ town: townName(town), year: townYear }),
      value: ratePair(rates?.rates ?? []),
      from: PAY_TIPS.townDecision({ gazette: gazette(decision) }),
      href: `${TAX_OFFICE}porezne-stope-godisnjeg-poreza-na-dohodak/4764`,
      link: PAY_TIPS.taxOffice,
    },
    {
      name: PAY_TIPS.health,
      value: percent(onTop[0]?.rate ?? 0),
      from: PAY_TIPS.contributionsAct({ article: '14' }),
      ...contributions(),
    },
    {
      name: PAY_TIPS.minimumPay({ year: rules.year }),
      value: roundEuro(rules.minimumWage),
      from: PAY_TIPS.decree,
      ...orderOf(own?.minimum),
    },
  ]
}

/** What Advanced adds to them. */
export function advancedSources({ rules }: PayAnswer): PaySource[] {
  const { allowance, kinds, settlement } = rules
  const { withheld, onTop } = kinds.contract
  const share = (tenths: number) => roundEuro((allowance.month * tenths) / 10)
  const incomeTax = { href: `${GAZETTE}2024_12_152_2505.html`, link: gazette('152/24') }
  const [first, second] = withheld.both
  return [
    {
      name: PAY_TIPS.contractName,
      value: PAY_TIPS.contractValue({
        first: percent(first?.rate ?? 0),
        second: percent(second?.rate ?? 0),
        health: percent(onTop[0]?.rate ?? 0),
      }),
      from: PAY_TIPS.contributionsActs,
      ...contributions(),
    },
    {
      name: PAY_TIPS.firstPillarOnly,
      value: percent(kinds.salary.withheld.first[0]?.rate ?? 0),
      from: PAY_TIPS.contributionsAct({ article: '13' }),
      ...contributions(),
    },
    {
      name: PAY_TIPS.firstJobName,
      value: PAY_TIPS.noHealth,
      from: PAY_TIPS.contributionsAct({ article: '20' }),
      href: `${GAZETTE}2024_12_152_2506.html`,
      link: gazette('152/24'),
    },
    {
      name: PAY_TIPS.otherDependant,
      value: PAY_TIPS.aMonth({ amount: share(allowance.dependant) }),
      from: PAY_TIPS.dependantFrom({ amount: roundEuro(HR_DEPENDANT_INCOME) }),
      ...incomeTax,
    },
    {
      name: PAY_TIPS.disability,
      value: PAY_TIPS.disabilityValue({
        partial: share(allowance.disability.partial),
        full: share(allowance.disability.full),
      }),
      from: PAY_TIPS.disabilityFrom,
      ...incomeTax,
    },
    {
      name: PAY_TIPS.ageBack,
      value: PAY_TIPS.ageBackValue({
        to25: percent(settlement.to25),
        to30: percent(settlement.to30),
      }),
      from: PAY_TIPS.ageBackFrom,
      ...incomeTax,
    },
    {
      name: PAY_TIPS.returnedBack,
      value: PAY_TIPS.returnedValue,
      from: PAY_TIPS.incomeTaxAct({ article: '46' }),
      ...incomeTax,
    },
    {
      name: PAY_TIPS.extras,
      value: PAY_TIPS.extrasValue,
      from: PAY_TIPS.extrasFrom,
      href: `${GAZETTE}2025_01_16_148.html`,
      link: gazette('16/25'),
    },
  ]
}

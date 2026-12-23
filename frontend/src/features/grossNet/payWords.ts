/** The words behind each i, and the laws every number comes from. Each amount is the answer's own. */
import { formatPercent } from '../../../../shared/i18n/format'
import { HR_DEPENDANT_INCOME, pensionCap } from '../../../../shared/pay/hr'
import { euro, roundEuro } from './payForm'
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

const sentences = (...parts: (string | false)[]): string => parts.filter(Boolean).join(' ')

export const YEAR_TIP =
  "Tax goes by the day you're paid. December's pay that arrives in January follows January's rules."

const capped = (part: PayPart, gross: Cents): string | false =>
  part.base + part.relief < gross && `Charged on ${euro(part.base + part.relief)} at most.`

export function pillarTip(answer: PayAnswer, part: PayPart | undefined): string {
  if (!answer.month || !part) return ''
  const { gross } = answer.month
  if (part.id === 'pillar2') {
    return sentences(`${percent(part.rate)} into your own pension fund.`, capped(part, gross))
  }
  return sentences(
    `${percent(part.rate)} for the state pension.`,
    part.relief > 0 &&
      `${answer.person.otherGross > 0 ? 'Two jobs under' : 'Gross under'} ${roundEuro(answer.rules.kinds.salary.withheld.both[0]?.relief?.to ?? 0)}${answer.person.otherGross > 0 ? ' together are' : ' is'} charged on less: ${euro(part.base)} instead of ${euro(gross)}.`,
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
      ? `${euro(month.income)} after pensions. A contract for work has no untaxed allowance.`
      : `${euro(month.income)} after pensions, less the untaxed ${euro(month.allowance)}.`,
    bands.length === 0
      ? 'Nothing is left to tax.'
      : `${bands.map((band) => `${percent(band.rate)} of ${euro(band.base)}`).join(' and ')} is ${euro(month.taxBeforeCut)}.`,
    isHalved(answer) &&
      month.taxBeforeCut > 0 &&
      `People who live in ${townName(town)} pay half of it.`
  )
}

export function costTip(answer: PayAnswer): string {
  if (!answer.month) return ''
  const health = answer.month.onTop[0]
  if (!health) return 'The gross alone: no health insurance on top for up to a year.'
  return `The gross and ${euro(health.amount)} for health insurance (${percent(health.rate)}), paid on top.`
}

export const FIRST_JOB_TIP =
  'For someone who never had a permanent contract, the employer pays no health contribution for up to a year. Your net stays the same.'

export const dependantTip = (rules: PayRules): string =>
  `A partner or parent you support who earns up to ${roundEuro(HR_DEPENDANT_INCOME)} a year. Each adds ${roundEuro((rules.allowance.month * rules.allowance.dependant) / 10)} a month to the untaxed allowance.`

export const AGE_TIP =
  'The age you reach during the year. Up to 25 the lower-rate tax on pay comes back in full, from 26 to 30 half of it. It comes after the year, not on the payslip.'

export const RETURNED_TIP =
  'Croatian citizens who lived abroad for two years or more get the tax on their pay back for five years.'

export const SETTLED_TIP =
  'The tax administration adds the year up and returns what was paid over. Months without pay, a second job and your age all count.'

/** The untaxed extras, by the id they have in shared/pay/hr.ts. */
export const EXTRA_NAMES: Record<string, string> = {
  award: 'Performance award',
  bonus: 'Christmas and holiday bonus',
  meals: 'Meals',
  holiday: 'Holiday services',
  home: 'Work from home',
  gift: 'Gifts for children up to 15',
}

export const SECOND_JOB_TIP =
  'Taxed from the first euro: the untaxed allowance is used at the job above.'

export const SALARY_TIP =
  'Income filed under Salary or Wages that month. Meals, travel and bonuses often arrive with the pay, so it can be more than the net.'

/** What arrived beside a net: how many payments when more than one, and the difference. */
export function gapWords(pay: MonthPay, net: Cents, netName: string): string {
  const gap = pay.cents - net
  const beside =
    gap === 0
      ? `equal to ${netName}`
      : `${euro(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than ${netName}`
  const words = pay.payments > 1 ? `${pay.payments} payments, ${beside}` : beside
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The plan's monthly income as it is. Its Simple does not count one, its Advanced does. */
export const planNow = ({ cents, counts }: PlanIncome): string =>
  `Monthly income ${counts ? 'there' : 'in its Advanced'} now: ${euro(cents)}`

/** What a change to it says, there and back. */
export const planSaved = ({ cents, counts }: PlanIncome, way: 'now' | 'back'): string =>
  `Monthly income in ${counts ? 'Retirement' : "Retirement's Advanced"} is ${way === 'now' ? 'now' : 'back to'} ${euro(cents)}.`

const GAZETTE = 'https://narodne-novine.nn.hr/clanci/sluzbeni/'
const TAX_OFFICE = 'https://porezna-uprava.gov.hr/hr/'
const CONTRIBUTIONS = { href: `${TAX_OFFICE}oporezivanje-rada/4747`, link: 'Tax administration' }

/** An issue of the state's own paper, Narodne novine, by its number and year. */
const gazette = (issue: string): string => `Official Gazette ${issue}`

/** The orders that state a year's own numbers. The rest hold for every year the page has. */
const YEAR_SOURCES: Record<number, { cap: [string, string]; minimum: [string, string] }> = {
  2026: {
    cap: [`${GAZETTE}2025_12_150_2237.html`, gazette('150/25')],
    minimum: [`${GAZETTE}2025_10_132_1931.html`, gazette('132/25')],
  },
  2027: {
    cap: [`${GAZETTE}2026_11_136_1684.html`, gazette('136/26')],
    minimum: [`${GAZETTE}2026_10_124_1481.html`, gazette('124/26')],
  },
}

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
      name: 'Pension, first pillar',
      value: percent(first?.rate ?? 0),
      from: 'Contributions Act, article 13',
      ...CONTRIBUTIONS,
    },
    {
      name: 'Pension, second pillar',
      value: percent(second?.rate ?? 0),
      from: 'Contributions Act, article 17',
      ...CONTRIBUTIONS,
    },
    {
      name: `Low-pay relief, gross under ${roundEuro(relief?.to ?? 0)}`,
      value: `up to ${roundEuro(relief?.full ?? 0)} less`,
      from: 'Contributions Act, article 21.a',
      href: `${GAZETTE}2023_10_114_1611.html`,
      link: gazette('114/23'),
    },
    {
      name: `Highest monthly pension base, ${rules.year}`,
      value: roundEuro(pensionCap(rules)),
      from: rules.capIsDerived
        ? 'Six average pays, worked out: the order is due in January'
        : `Order on the bases for ${rules.year}`,
      href: own?.cap[0] ?? '',
      link: own?.cap[1] ?? '',
    },
    {
      name: 'Untaxed allowance',
      value: `${roundEuro(rules.allowance.month)} a month`,
      from: 'Income Tax Act, article 14',
      ...act,
    },
    {
      name: 'Higher tax rate',
      value: `over ${roundEuro(rules.bands[0]?.month ?? 0)} a month`,
      from: 'Income Tax Act, article 24',
      ...act,
    },
    {
      name: `Tax rates, ${townName(town)}, ${townYear}`,
      value: ratePair(rates?.rates ?? []),
      from: `Town decision, ${gazette(decision)}`,
      href: `${TAX_OFFICE}porezne-stope-godisnjeg-poreza-na-dohodak/4764`,
      link: 'Tax administration',
    },
    {
      name: 'Health, paid by the employer',
      value: percent(onTop[0]?.rate ?? 0),
      from: 'Contributions Act, article 14',
      ...CONTRIBUTIONS,
    },
    {
      name: `Minimum pay, full time, ${rules.year}`,
      value: roundEuro(rules.minimumWage),
      from: 'Government decree',
      href: own?.minimum[0] ?? '',
      link: own?.minimum[1] ?? '',
    },
  ]
}

/** What Advanced adds to them. */
export function advancedSources({ rules }: PayAnswer): PaySource[] {
  const { allowance, kinds, settlement } = rules
  const { withheld, onTop } = kinds.contract
  const share = (tenths: number) => roundEuro((allowance.month * tenths) / 10)
  const incomeTax = { href: `${GAZETTE}2024_12_152_2505.html`, link: gazette('152/24') }
  return [
    {
      name: 'Contract for work',
      value: `${withheld.both.map((c) => percent(c.rate)).join(' and ')} off, ${percent(onTop[0]?.rate ?? 0)} on top`,
      from: 'Contributions Act, articles 13, 14 and 17',
      ...CONTRIBUTIONS,
    },
    {
      name: 'First pillar only',
      value: percent(kinds.salary.withheld.first[0]?.rate ?? 0),
      from: 'Contributions Act, article 13',
      ...CONTRIBUTIONS,
    },
    {
      name: 'First permanent job',
      value: 'no health on top',
      from: 'Contributions Act, article 20',
      href: `${GAZETTE}2024_12_152_2506.html`,
      link: gazette('152/24'),
    },
    {
      name: 'Other dependant',
      value: `${share(allowance.dependant)} a month`,
      from: `Income Tax Act, articles 14 and 17: earning up to ${roundEuro(HR_DEPENDANT_INCOME)} a year`,
      ...incomeTax,
    },
    {
      name: 'Disability',
      value: `${share(allowance.disability.partial)} or ${share(allowance.disability.full)} a month`,
      from: 'Income Tax Act, article 14: partial or full',
      ...incomeTax,
    },
    {
      name: 'Tax back, to 25 and 26 to 30',
      value: `${percent(settlement.to25)} and ${percent(settlement.to30)}`,
      from: 'Income Tax Act, article 46: of the lower-rate tax',
      ...incomeTax,
    },
    {
      name: 'Tax back, moved back to Croatia',
      value: 'all, five years',
      from: 'Income Tax Act, article 46',
      ...incomeTax,
    },
    {
      name: 'Untaxed extras',
      value: 'up to a limit each',
      from: 'Income tax rulebook, article 7',
      href: `${GAZETTE}2025_01_16_148.html`,
      link: gazette('16/25'),
    },
  ]
}

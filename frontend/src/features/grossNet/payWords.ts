/** The words behind each i, and the laws every number comes from. Each amount is the answer's own. */
import { pensionCap } from '../../../../shared/pay/hr'
import { euro } from './payForm'
import type { PayTown } from '../../../../shared/pay/hrTowns'
import type { BasisPoints, Cents, PayPart } from '../../../../shared/pay/types'
import type { PayAnswer } from './payForm'

export const percent = (rate: BasisPoints): string => `${rate / 100}%`

/** A town's two rates as the page writes them: "23% / 33%". */
export const ratePair = (rates: readonly BasisPoints[]): string => rates.map(percent).join(' / ')

/** "Rovinj" for "Rovinj – Rovigno": the list shows both names, a line of text the first. */
export const townName = (town: PayTown): string => town.name.split(' – ')[0] ?? town.name

const wholeEuro = (cents: Cents): string => euro(cents).replace(/\.00$/, '')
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
    `${percent(part.rate)} for the state pension (HZMO).`,
    part.relief > 0 &&
      `Gross under ${wholeEuro(answer.rules.kinds.salary.withheld.both[0]?.relief?.to ?? 0)} is charged on less: ${euro(part.base)} instead of ${euro(gross)}.`,
    capped(part, gross)
  )
}

export function taxTip(answer: PayAnswer): string {
  const { month, town } = answer
  if (!month) return ''
  const bands = month.bands.filter((band) => band.base > 0)
  return sentences(
    `${euro(month.income)} after pensions, less the untaxed ${euro(month.allowance)}.`,
    bands.length === 0
      ? 'Nothing is left to tax.'
      : `${bands.map((band) => `${percent(band.rate)} of ${euro(band.base)}`).join(' and ')} is ${euro(month.taxBeforeCut)}.`,
    town.half && month.taxBeforeCut > 0 && `People who live in ${townName(town)} pay half of it.`
  )
}

export function costTip(answer: PayAnswer): string {
  const health = answer.month?.onTop[0]
  if (!health) return ''
  return `The gross and ${euro(health.amount)} for health insurance (${percent(health.rate)}), paid on top.`
}

const GAZETTE = 'https://narodne-novine.nn.hr/clanci/sluzbeni/'
const TAX_OFFICE = 'https://porezna-uprava.gov.hr/hr/'
const CONTRIBUTIONS = { href: `${TAX_OFFICE}oporezivanje-rada/4747`, link: 'Tax administration' }

/** The orders that state a year's own numbers. The rest hold for every year the page has. */
const YEAR_SOURCES: Record<number, { cap: [string, string]; minimum: [string, string] }> = {
  2026: {
    cap: [`${GAZETTE}2025_12_150_2237.html`, 'NN 150/25'],
    minimum: [`${GAZETTE}2025_10_132_1931.html`, 'NN 132/25'],
  },
  2027: {
    cap: [`${GAZETTE}2026_11_136_1684.html`, 'NN 136/26'],
    minimum: [`${GAZETTE}2026_10_124_1481.html`, 'NN 124/26'],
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
  const act = { href: `${GAZETTE}2024_12_152_2505.html`, link: 'NN 152/24' }
  const rates = town.rates[townYear]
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
      name: `Lower first-pillar base, gross under ${wholeEuro(relief?.to ?? 0)}`,
      value: `up to ${wholeEuro(relief?.full ?? 0)} less`,
      from: 'Contributions Act, article 21.a',
      href: `${GAZETTE}2023_10_114_1611.html`,
      link: 'NN 114/23',
    },
    {
      name: `Highest monthly pension base, ${rules.year}`,
      value: wholeEuro(pensionCap(rules)),
      from: rules.capIsDerived
        ? 'Six average pays, worked out: the order is due in January'
        : `Order on the bases for ${rules.year}`,
      href: own?.cap[0] ?? '',
      link: own?.cap[1] ?? '',
    },
    {
      name: 'Untaxed allowance',
      value: `${wholeEuro(rules.allowance.month)} a month`,
      from: 'Income Tax Act, article 14',
      ...act,
    },
    {
      name: 'Higher tax rate',
      value: `over ${wholeEuro(rules.bands[0]?.month ?? 0)} a month`,
      from: 'Income Tax Act, article 24',
      ...act,
    },
    {
      name: `Tax rates, ${townName(town)}, ${townYear}`,
      value: ratePair(rates?.rates ?? []),
      from: `Town decision, ${rates?.decision ?? ''}`,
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
      value: wholeEuro(rules.minimumWage),
      from: 'Government decree',
      href: own?.minimum[0] ?? '',
      link: own?.minimum[1] ?? '',
    },
  ]
}

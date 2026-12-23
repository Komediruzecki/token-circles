/**
 * What the Car Costs page says about a car: the parts' names, where each figure comes from, and
 * money by the month and by the kilometre.
 */
import { energyOf, USUAL_CAR } from '../../../../shared/carCosts/typical'
import { formatDate } from '../../../../shared/dateFormat'
import { convertWithStaticRates } from '../../../../shared/transactionPageRequest'
import { formatCurrency, formatWholeCurrency } from '../../core/api'
import { writeNumber } from '../../core/typedNumber'
import { bandedScale } from '../../utils/sliderScale'
import type { Car, CarFigures, CarPart, CarPartKey } from '../../../../shared/carCosts/model'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { Basis, CarPower, Source } from '../../../../shared/carCosts/typical'
import type { SliderScale } from '../../utils/sliderScale'

/** A car without a name is the person's car. */
export const carName = (plan: Pick<CarPlan, 'name'>): string => plan.name || 'Your car'

export const POWER_NAMES: Record<CarPower, string> = {
  petrol: 'Petrol',
  diesel: 'Diesel',
  hybrid: 'Hybrid',
  electric: 'Electric',
}

const PART_NAMES: Record<CarPartKey, string> = {
  energy: 'Fuel',
  insurance: 'Insurance',
  registration: 'Registration',
  service: 'Service and repairs',
  tyres: 'Tyres',
  parking: 'Parking',
  tolls: 'Tolls',
  interest: 'Loan interest',
  value: 'Value lost',
  tied: 'Money tied up',
}

/** Names short enough for a few dashes of road. */
const SHORT_NAMES: Partial<Record<CarPartKey, string>> = {
  service: 'Service',
  interest: 'Interest',
  value: 'Value',
  tied: 'Tied up',
}

export function partName(key: CarPartKey, power: CarPower): string {
  return key === 'energy' && power === 'electric' ? 'Charging' : PART_NAMES[key]
}

/** The names a part can take over the road, the longest first. */
export function roadNames(key: CarPartKey, power: CarPower): string[] {
  const short = SHORT_NAMES[key]
  return short ? [partName(key, power), short] : [partName(key, power)]
}

// ── Money ────────────────────────────────────────────────────────────────────

/** Whole units: "€414". */
export const whole = (units: number, currency: string): string =>
  formatWholeCurrency(units, currency)

/** Cents as whole units: the figures of a sentence, which stand in no column. */
export const wholeCents = (cents: number, currency: string): string =>
  formatWholeCurrency(Math.round(cents / 100), currency)

/** An amount as typed: "€40", "€39.50". */
export const asTyped = (amount: number, currency: string): string =>
  Number.isInteger(amount)
    ? formatWholeCurrency(amount, currency)
    : formatCurrency(amount, currency)

/** A litre's or a kWh's price, which can have a tenth of a cent when it is typed. */
export function unitPrice(price: number, currency: string): string {
  const base = new Intl.NumberFormat('en-US', { style: 'currency', currency })
  const digits = base.resolvedOptions().maximumFractionDigits ?? 2
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: Math.max(digits, 4),
  }).format(price)
}

/** The minor unit people price a kilometre in, where the currency has one they use. */
const MINOR: Record<string, { one: string; many: string; short: string } | undefined> = {
  ...Object.fromEntries(
    ['EUR', 'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'ZAR'].map((code) => [
      code,
      { one: 'cent', many: 'cents', short: 'c' },
    ])
  ),
  GBP: { one: 'penny', many: 'pence', short: 'p' },
}

export interface KmWords {
  /** The heading's: "41 cents". */
  long: (steps: number) => string
  /** A row's and the road's: "41 c". */
  short: (steps: number) => string
}

/**
 * How a kilometre's cost is written. Cents up to a euro, money beyond it and in a currency without a
 * minor unit in use. One way for the whole column, chosen by its total, so the rows read like it.
 */
export function kmWords(km: CarFigures['km'], currency: string): KmWords {
  const minor = km.step === 1 && km.total < 100 ? MINOR[currency] : undefined
  if (minor) {
    return {
      long: (steps) => `${steps} ${steps === 1 ? minor.one : minor.many}`,
      short: (steps) => `${steps} ${minor.short}`,
    }
  }
  // A currency without cents still shows a tenth where the step is one: "¥70.2".
  const own =
    new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  const decimals = km.step >= 100 ? 0 : Math.max(own, km.step >= 10 ? 1 : 2)
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  const write = (steps: number) => money.format((steps * km.step) / 100)
  return { long: write, short: write }
}

// ── Where a figure comes from ────────────────────────────────────────────────

export const energyUnit = (power: CarPower): string => (power === 'electric' ? 'kWh' : 'l')
export const energyUnitLong = (power: CarPower): string => (power === 'electric' ? 'kWh' : 'litre')

/** The page a figure was read on, named by its site. */
export const sourceLink = (source: Source): { url: string; name: string } | undefined =>
  source.url
    ? { url: source.url, name: new URL(source.url).hostname.replace(/^www\./, '') }
    : undefined

const BASIS: Record<Basis, string> = {
  published: 'From',
  secondHand: 'From',
  workedOut: 'Worked out from',
  chosen: 'A round figure: no published one was found',
}

/** "From informator.hr, …. In force from 1 Oct 2026, checked 22 Dec 2026." */
export function sourceWords(source: Source): string {
  const origin = source.source
    ? `${BASIS[source.basis]} ${source.source}.`
    : `${BASIS[source.basis]}.`
  const checked = formatDate(source.checked)
  const dates =
    source.from === null
      ? `Checked ${checked}.`
      : `As of ${formatDate(source.from)}, checked ${checked}.`
  return [origin, source.note, dates].filter(Boolean).join(' ')
}

/** The small line of a part's row: what its figure is made from. */
export function partLine(part: CarPart, car: Car, plan: CarPlan, currency: string): string {
  const power = plan.power ?? 'petrol'
  const typed = part.key in plan.costs ? plan.costs[part.key as keyof CarPlan['costs']] : undefined
  if (typed) return `Your figure, ${asTyped(typed.amount, currency)} a ${typed.per}`
  if (part.source === 'missing') return 'Not in yet'
  switch (part.key) {
    case 'energy': {
      const { use, price } = energyOf(power)
      const used = `${writeNumber(plan.use ?? use.value, 2)} ${energyUnit(power)}`
      const paid = unitPrice(plan.energyPrice ?? typicalPrice(power, currency), currency)
      const dated =
        plan.energyPrice === null && price.from ? ` on ${formatDate(price.from, 'dayMonth')}` : ''
      const usual = plan.use === null && plan.energyPrice === null ? 'Typical, ' : ''
      return `${usual}${used} at ${paid}${dated}`
    }
    case 'insurance':
      return 'Typical, compulsory only'
    case 'registration': {
      const kw =
        plan.powerKw ?? (power === 'electric' ? USUAL_CAR.electricPowerKw : USUAL_CAR.powerKw)
      const engine =
        power === 'electric' ? '' : `${writeNumber(plan.engineCc ?? USUAL_CAR.engineCc)} cc, `
      return `By the fees, ${engine}${writeNumber(kw)} kW`
    }
    case 'service':
    case 'tyres':
      return `Typical for ${writeNumber(car.kmPerYear)} km a year`
    case 'interest':
      return plan.owed
        ? `${writeNumber(plan.owed.rate, 2)}% on ${asTyped(plan.owed.amount, currency)}`
        : ''
    case 'value': {
      const now = wholeCents(car.worth, currency)
      const next = wholeCents(car.worth - part.cents, currency)
      return `${part.source === 'typical' ? 'Typical, ' : ''}${now} to ${next} in a year`
    }
    case 'tied': {
      // Only the person's own money: what a bank lent could not sit in a deposit.
      const own = wholeCents(Math.max(0, car.worth - car.owed), currency)
      return car.depositPercent > 0
        ? `${writeNumber(car.depositPercent, 2)}% on ${own}`
        : 'Not counted'
    }
    default:
      return ''
  }
}

/** One euro in `currency`, by the app's approximate rates, or null when it has none. */
const perEuro = (currency: string): number | null => convertWithStaticRates(1, 'EUR', currency)

/** Whether the typical figures, which are euros, can be said in `currency`. */
export const hasRate = (currency: string): boolean => perEuro(currency) !== null

/** The typical price of a litre or a kWh in `currency`, to its own decimals. */
export function typicalPrice(power: CarPower, currency: string): number {
  const digits =
    new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  const times = 10 ** digits
  return Math.round(energyOf(power).price.value * (perEuro(currency) ?? 1) * times) / times
}

// ── The sliders ──────────────────────────────────────────────────────────────

const WORTH = [
  { to: 10_000, step: 250, page: 1_000 },
  { to: 30_000, step: 500, page: 5_000 },
  { to: 60_000, step: 1_000, page: 10_000 },
]

/** What a car is worth, in the currency's own size: a won's steps are a thousand times a euro's. */
export function worthScale(currency: string): SliderScale {
  const times = 10 ** Math.round(Math.log10(perEuro(currency) ?? 1))
  return bandedScale(
    0,
    WORTH.map((band) => ({
      to: band.to * times,
      step: band.step * times,
      page: band.page * times,
    }))
  )
}

export const DISTANCE_SCALE = bandedScale(1_000, [
  { to: 20_000, step: 500, page: 5_000 },
  { to: 50_000, step: 1_000, page: 10_000 },
])

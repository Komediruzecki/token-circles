/**
 * What the Car Costs page says about a car: the parts' names, where each figure comes from, and
 * money by the month and by the kilometre.
 */
import { energyOf, USUAL_CAR } from '../../../../shared/carCosts/typical'
import { TYPICAL } from '../../../../shared/carCosts/typical.messages'
import { formatDate } from '../../../../shared/dateFormat'
import { currencyDigits, formatMoney, formatPercent } from '../../../../shared/i18n/format'
import { convertWithStaticRates } from '../../../../shared/transactionPageRequest'
import { formatCurrency, formatWholeCurrency } from '../../core/api'
import { writeNumber } from '../../core/typedNumber'
import { bandedScale } from '../../utils/sliderScale'
import { CAR_WORDS } from './carWords.messages'
import type { Car, CarFigures, CarPart, CarPartKey } from '../../../../shared/carCosts/model'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { CarPower, Source } from '../../../../shared/carCosts/typical'
import type { SliderScale } from '../../utils/sliderScale'

/** A car without a name is the person's car. */
export const carName = (plan: Pick<CarPlan, 'name'>): string => plan.name || CAR_WORDS.yourCar

export function partName(key: CarPartKey, power: CarPower): string {
  return CAR_WORDS.part(key === 'energy' && power === 'electric' ? 'charging' : key)
}

/** The parts whose name can be shorter over the road. */
const SHORTER = ['service', 'interest', 'value', 'tied'] as const

/** The names a part can take over the road, the longest first. */
export function roadNames(key: CarPartKey, power: CarPower): string[] {
  const shorter = SHORTER.find((one) => one === key)
  const name = partName(key, power)
  return shorter ? [name, CAR_WORDS.partShort(shorter)] : [name]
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
  return formatMoney(price, currency, {
    maximumFractionDigits: Math.max(currencyDigits(currency), 4),
  })
}

/** The currencies whose cents people price a kilometre in; the pound has pence. */
const WITH_CENTS = ['EUR', 'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'ZAR']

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
  if (km.step === 1 && km.total < 100) {
    if (WITH_CENTS.includes(currency)) {
      return { long: (n) => CAR_WORDS.cents(n), short: (n) => CAR_WORDS.centsShort({ n }) }
    }
    if (currency === 'GBP') {
      return { long: (n) => CAR_WORDS.pence(n), short: (n) => CAR_WORDS.penceShort({ n }) }
    }
  }
  // A currency without cents still shows a tenth where the step is one: "¥70.2".
  const decimals = km.step >= 100 ? 0 : Math.max(currencyDigits(currency), km.step >= 10 ? 1 : 2)
  const write = (steps: number) =>
    formatMoney((steps * km.step) / 100, currency, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  return { long: write, short: write }
}

// ── Where a figure comes from ────────────────────────────────────────────────

/** What a car uses for 100 km, in its own unit: "6.5 l", "18 kWh". */
export const usedWords = (power: CarPower, used: number): string => {
  const n = writeNumber(used, 2)
  return power === 'electric' ? CAR_WORDS.kwh({ n }) : CAR_WORDS.litres({ n })
}

export const km = (value: number): string => CAR_WORDS.km({ n: writeNumber(value) })
/** "5.37%": a rate, as it is typed. */
export const rateWords = (rate: number): string => formatPercent(rate, { maximumFractionDigits: 2 })

/** The page a figure was read on, named by its site. */
export const sourceLink = (source: Source): { url: string; name: string } | undefined =>
  source.url
    ? { url: source.url, name: new URL(source.url).hostname.replace(/^www\./, '') }
    : undefined

/** "From nafta.hr, the regulated prices. As of 15 Dec 2026, checked 22 Dec 2026." */
export function sourceWords(source: Source): string {
  const date = formatDate(source.checked)
  return [
    source.source ? TYPICAL.source(source.source) : TYPICAL.noSource,
    source.note ? TYPICAL.note(source.note) : '',
    source.from === null
      ? TYPICAL.checked({ date })
      : TYPICAL.asOf({ from: formatDate(source.from), date }),
  ]
    .filter(Boolean)
    .join(' ')
}

/** The small line of a part's row: what its figure is made from. */
export function partLine(part: CarPart, car: Car, plan: CarPlan, currency: string): string {
  const power = plan.power ?? 'petrol'
  const typed = part.key in plan.costs ? plan.costs[part.key as keyof CarPlan['costs']] : undefined
  if (typed) {
    const amount = asTyped(typed.amount, currency)
    return typed.per === 'month' ? CAR_WORDS.yourMonth({ amount }) : CAR_WORDS.yourYear({ amount })
  }
  if (part.source === 'missing') return CAR_WORDS.notIn
  switch (part.key) {
    case 'energy': {
      const { use, price: paid } = energyOf(power)
      const used = usedWords(power, plan.use ?? use.value)
      const price = unitPrice(plan.energyPrice ?? typicalPrice(power, currency), currency)
      if (plan.energyPrice !== null) return CAR_WORDS.usedAt({ used, price })
      const date = formatDate(paid.from ?? paid.checked, 'dayMonth')
      return plan.use === null
        ? CAR_WORDS.usuallyUsed({ used, price, date })
        : CAR_WORDS.usedAtOn({ used, price, date })
    }
    case 'insurance':
      return CAR_WORDS.compulsoryOnly
    case 'registration': {
      const kw =
        plan.powerKw ?? (power === 'electric' ? USUAL_CAR.electricPowerKw : USUAL_CAR.powerKw)
      const size = CAR_WORDS.kw({ n: writeNumber(kw) })
      if (power === 'electric') return CAR_WORDS.byTheFeesElectric({ power: size })
      const engine = CAR_WORDS.cc({ n: writeNumber(plan.engineCc ?? USUAL_CAR.engineCc) })
      return CAR_WORDS.byTheFees({ engine, power: size })
    }
    case 'service':
    case 'tyres':
      return CAR_WORDS.typicalFor({ distance: km(car.kmPerYear) })
    case 'interest':
      return plan.owed
        ? CAR_WORDS.rateOn({
            rate: rateWords(plan.owed.rate),
            amount: asTyped(plan.owed.amount, currency),
          })
        : ''
    case 'value': {
      const now = wholeCents(car.worth, currency)
      const next = wholeCents(car.worth - part.cents, currency)
      return part.source === 'typical'
        ? CAR_WORDS.typicalInAYear({ now, next })
        : CAR_WORDS.inAYear({ now, next })
    }
    case 'tied': {
      // Only the person's own money: what a bank lent could not sit in a deposit.
      const own = wholeCents(Math.max(0, car.worth - car.owed), currency)
      return car.depositPercent > 0
        ? CAR_WORDS.rateOn({ rate: rateWords(car.depositPercent), amount: own })
        : CAR_WORDS.notCounted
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
  const times = 10 ** currencyDigits(currency)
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

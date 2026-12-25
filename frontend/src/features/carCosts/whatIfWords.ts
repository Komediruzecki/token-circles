/**
 * What What if and Afford say: the choices' names, the lines that open, and the two sides of a
 * comparison in whole units that add up on the page.
 */
import { typical, USUAL_MIX } from '../../../../shared/carCosts/typical'
import { formatList, formatPercent } from '../../../../shared/i18n/format'
import { writeNumber } from '../../core/typedNumber'
import {
  asTyped,
  hasRate,
  km,
  rateWords,
  typicalPrice,
  unitPrice,
  usedWords,
  whole,
  wholeCents,
} from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { WHAT_IF } from './whatIf.messages'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { City } from '../../../../shared/carCosts/typical'
import type { Bought, Compared, Mix, Need, Owning, Side } from '../../../../shared/carCosts/whatIf'

/** A city keeps its own name. */
export const CITY_NAMES: Record<City, string> = {
  zagreb: 'Zagreb',
  split: 'Split',
  rijeka: 'Rijeka',
}

export const yearsWords = (years: number): string => CAR_WORDS.years(years)

/** One side in whole units of the currency: an average month, and all the years. */
export interface ShownSide {
  month: number
  /** Of the month, what is lost without a payment. */
  lost: number
  leaves: number
  total: number
  worth: number | null
}

const units = (cents: number): number => Math.round(cents / 100)

function shownSide(side: Side, years: number): ShownSide {
  const months = years * 12
  const month = units(side.total / months)
  return {
    month,
    lost: Math.min(month, units(side.lost / months)),
    leaves: units(side.leaves),
    total: units(side.total),
    worth: side.worth === null ? null : units(side.worth),
  }
}

/** Both sides as the page shows them, and the gaps between the shown figures. */
export interface Shown {
  keep: ShownSide
  instead: ShownSide
  /** What the change saves, a month and over the years; below zero when it costs more. */
  month: number
  total: number
  today: number | null
}

export function shownOf({ keep, instead, today }: Compared, years: number): Shown {
  const [a, b] = [shownSide(keep, years), shownSide(instead, years)]
  return {
    keep: a,
    instead: b,
    month: a.month - b.month,
    total: a.total - b.total,
    today: today === null ? null : units(today),
  }
}

/** "−€136", "+€40", "€0": what a choice does to the month. */
export function change(saved: number, currency: string): string {
  const amount = whole(Math.abs(saved), currency)
  if (saved === 0) return amount
  return `${saved > 0 ? '−' : '+'}${amount}`
}

/** "Waiting for the price of a pass and the price of a taxi." */
export const waitingWords = (needs: readonly Need[]): string =>
  WHAT_IF.waiting({ what: formatList(needs.map((need) => WHAT_IF.need(need))) })

// ── The lines that open ──────────────────────────────────────────────────────

export function passLine(mix: Mix, plan: CarPlan, currency: string): string {
  if (mix.pass === null) return WHAT_IF.noPrice
  const { passPrice, passCity } = plan.whatIf
  const amount = asTyped(mix.pass / 100, currency)
  return passPrice === null
    ? WHAT_IF.passCity({ city: CITY_NAMES[passCity ?? USUAL_MIX.city], amount })
    : WHAT_IF.passEach({ amount })
}

export function taxiLine(mix: Mix, currency: string): string {
  if (mix.taxiPrice === null) return WHAT_IF.noPrice
  const perKm = CAR_WORDS.aKm({ amount: asTyped(mix.taxiPrice / 100, currency) })
  if (!mix.taxiStart || mix.rides === 0) return perKm
  const amount = asTyped(mix.taxiStart / 100, currency)
  return WHAT_IF.taxiRides(mix.rides, { n: writeNumber(mix.rides), perKm, amount })
}

export function rentLine(mix: Mix, currency: string): string {
  if (mix.rentPrice === null) return WHAT_IF.noPrice
  const amount = asTyped(mix.rentPrice / 100, currency)
  // Without a price for the petrol, the days are counted without it.
  return hasRate(currency)
    ? WHAT_IF.rentDayFuel({ amount, distance: km(USUAL_MIX.kmPerRentDay) })
    : WHAT_IF.rentDay({ amount })
}

/** "13 years old, 12,000 km a year" */
export const drivenLine = ({ car }: Bought): string =>
  [
    car.age === 0 ? WHAT_IF.newThisYear : WHAT_IF.yearsOld(car.age),
    CAR_WORDS.aYear({ amount: km(car.kmPerYear) }),
  ].join(', ')

/** "€2,400 down, 4 years at 5.37%" */
export function loanLine({ down, car }: Bought, rate: number, currency: string): string {
  if (car.owed === 0) return WHAT_IF.paidAtOnce
  return WHAT_IF.loanLine({
    amount: wholeCents(down, currency),
    years: yearsWords(car.debt.length / 12),
    rate: rateWords(rate),
  })
}

/** "18 kWh at €0.18", what an electric car runs on. */
export function chargeLine(plan: CarPlan, currency: string): string {
  const { use, energyPrice } = plan.whatIf.electric
  const used = usedWords('electric', use ?? typical('electricUse').value)
  if (energyPrice === null && !hasRate(currency)) return WHAT_IF.usesFor({ used })
  const price = energyPrice ?? typicalPrice('electric', currency)
  return WHAT_IF.usesAt({ used, price: unitPrice(price, currency) })
}

/** "from 231 km a month" */
export function owningWords(owning: Owning): string {
  if (owning === null) return WHAT_IF.never
  if ('upTo' in owning) return WHAT_IF.upTo({ distance: km(owning.upTo) })
  return owning.from === 0 ? WHAT_IF.anyDistance : WHAT_IF.from({ distance: km(owning.from) })
}

/** "7.5%": a share of net pay, to a tenth while it is small. */
export const percentWords = (percent: number): string =>
  formatPercent(percent, { maximumFractionDigits: percent < 100 ? 1 : 0 })

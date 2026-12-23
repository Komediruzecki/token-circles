/**
 * What What if and Afford say: the choices' names, the lines that open, and the two sides of a
 * comparison in whole units that add up on the page.
 */
import { typical, USUAL_MIX } from '../../../../shared/carCosts/typical'
import { writeNumber } from '../../core/typedNumber'
import {
  asTyped,
  energyUnit,
  hasRate,
  typicalPrice,
  unitPrice,
  whole,
  wholeCents,
} from './carWords'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { City } from '../../../../shared/carCosts/typical'
import type {
  Bought,
  Choice,
  Compared,
  Mix,
  Need,
  Owning,
  Side,
} from '../../../../shared/carCosts/whatIf'

export const CHOICE_NAMES: Record<Choice, string> = {
  sell: 'Sell it',
  cheaper: 'Cheaper car',
  electric: 'Electric',
  less: 'Drive less',
}

export const CITY_NAMES: Record<City, string> = {
  zagreb: 'Zagreb',
  split: 'Split',
  rijeka: 'Rijeka',
}

export const km = (value: number): string => `${writeNumber(value)} km`
export const yearsWords = (years: number): string => `${years} ${years === 1 ? 'year' : 'years'}`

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

/** "less" or "more", after an amount that has no sign. */
export const lessOrMore = (saved: number): string => (saved < 0 ? 'more' : 'less')

const NEEDS: Record<Need, string> = {
  car: 'this car’s costs',
  price: 'the other car’s price',
  charge: 'the price of a kWh',
  pass: 'the price of a pass',
  taxi: 'the price of a taxi',
  rent: 'the price of a rented car',
}
const listed = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' })

/** "Waiting for the price of a pass and the price of a taxi." */
export const waitingWords = (needs: readonly Need[]): string =>
  `Waiting for ${listed.format(needs.map((need) => NEEDS[need]))}.`

// ── The lines that open ──────────────────────────────────────────────────────

const NO_PRICE = 'No price yet'

export function passLine(mix: Mix, plan: CarPlan, currency: string): string {
  if (mix.pass === null) return NO_PRICE
  const { passPrice, passCity } = plan.whatIf
  const each = `${asTyped(mix.pass / 100, currency)} each`
  return passPrice === null ? `${CITY_NAMES[passCity ?? USUAL_MIX.city]}, ${each}` : each
}

export function taxiLine(mix: Mix, currency: string): string {
  if (mix.taxiPrice === null) return NO_PRICE
  const perKm = `${asTyped(mix.taxiPrice / 100, currency)} a km`
  if (!mix.taxiStart || mix.rides === 0) return perKm
  const rides = `${writeNumber(mix.rides)} ${mix.rides === 1 ? 'ride' : 'rides'}`
  return `${perKm}, ${rides} at ${asTyped(mix.taxiStart / 100, currency)}`
}

export function rentLine(mix: Mix, currency: string): string {
  if (mix.rentPrice === null) return NO_PRICE
  const day = `${asTyped(mix.rentPrice / 100, currency)} a day`
  // Without a price for the petrol, the days are counted without it.
  return hasRate(currency) ? `${day}, ${km(USUAL_MIX.kmPerRentDay)} of fuel each` : day
}

/** "13 years old, 12,000 km a year" */
export const drivenLine = ({ car }: Bought): string =>
  `${car.age === 0 ? 'New this year' : `${yearsWords(car.age)} old`}, ${km(car.kmPerYear)} a year`

/** "€2,400 down, 4 years at 5.37%" */
export function loanLine({ down, car }: Bought, rate: number, currency: string): string {
  if (car.owed === 0) return 'Paid at once'
  return `${wholeCents(down, currency)} down, ${yearsWords(car.debt.length / 12)} at ${writeNumber(rate, 2)}%`
}

/** "18 kWh at €0.18", what an electric car runs on. */
export function chargeLine(plan: CarPlan, currency: string): string {
  const { use, energyPrice } = plan.whatIf.electric
  const used = `${writeNumber(use ?? typical('electricUse').value, 2)} ${energyUnit('electric')}`
  if (energyPrice === null && !hasRate(currency)) return `${used} for 100 km`
  const price = energyPrice ?? typicalPrice('electric', currency)
  return `${used} for 100 km at ${unitPrice(price, currency)}`
}

/** "from 231 km a month" */
export function owningWords(owning: Owning): string {
  if (owning === null) return 'never'
  if ('upTo' in owning) return `up to ${km(owning.upTo)} a month`
  return owning.from === 0 ? 'at any distance' : `from ${km(owning.from)} a month`
}

/** "7.5%": a share of net pay, to a tenth while it is small. */
export const percentWords = (percent: number): string =>
  `${writeNumber(percent, percent < 100 ? 1 : 0)}%`

/**
 * What Car costs calls the parts of a car's cost, its measures, and what a figure is made from: the
 * words all three tabs share.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // A car without a name of its own.
  yourCar: 'Your car',
  power: select({ petrol: 'Petrol', diesel: 'Diesel', hybrid: 'Hybrid', electric: 'Electric' }),
  // `charging` is an electric car's fuel.
  part: select({
    energy: 'Fuel',
    charging: 'Charging',
    insurance: 'Insurance',
    registration: 'Registration',
    service: 'Service and repairs',
    tyres: 'Tyres',
    parking: 'Parking',
    tolls: 'Tolls',
    interest: 'Loan interest',
    value: 'Value lost',
    tied: 'Money tied up',
  }),
  // Short enough for a few dashes of road.
  partShort: select({
    service: 'Service',
    interest: 'Interest',
    value: 'Value',
    tied: 'Tied up',
  }),

  // Measures. `{n}` is written with its thousands and decimals.
  km: '{n} km',
  litres: '{n} l',
  kwh: '{n} kWh',
  kw: '{n} kW',
  cc: '{n} cc',
  grams: '{n} g',
  years: plural({ one: '{n} year', other: '{n} years' }),
  aYear: '{amount} a year',
  aMonth: '{amount} a month',
  aKm: '{amount} a km',
  // What a kilometre costs, in the minor unit of a currency that has one: in full, and in a row.
  cents: plural({ one: '{n} cent', other: '{n} cents' }),
  centsShort: '{n} c',
  pence: plural({ one: '{n} penny', other: '{n} pence' }),
  penceShort: '{n} p',

  // An answer nobody has given: "Typical, 2018".
  typically: 'Typical, {answer}',
  notTyped: 'Not typed',

  // The small line of a part, by what its figure is made from.
  yourMonth: 'Your figure, {amount} a month',
  yourYear: 'Your figure, {amount} a year',
  notIn: 'Not in yet',
  usedAt: '{used} at {price}',
  usedAtOn: '{used} at {price} on {date}',
  usuallyUsed: 'Typical, {used} at {price} on {date}',
  compulsoryOnly: 'Typical, compulsory only',
  byTheFees: 'By the fees, {engine}, {power}',
  byTheFeesElectric: 'By the fees, {power}',
  typicalFor: 'Typical for {distance} a year',
  rateOn: '{rate} on {amount}',
  notCounted: 'Not counted',
  inAYear: '{now} to {next} in a year',
  typicalInAYear: 'Typical, {now} to {next} in a year',
} as const

export type CarWordsMessages = typeof EN
export const CAR_WORDS = /* @__PURE__ */ defineCopy('i18n:carWords', EN)

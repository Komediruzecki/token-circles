/** What the calculators share: their two modes, their sliders, years, and money in short. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  simple: 'Simple',
  advanced: 'Advanced',
  resetDefaults: 'Reset defaults',
  retry: 'Retry',
  assumptions: 'Assumptions',
  timeHorizon: 'Time horizon',
  todaysMoney: "Today's money",

  // {label} is what the slider sets.
  slider: '{label} slider',
  // What a slider reads aloud: a currency's sign with its amount, and a number with its unit.
  amountRead: '{symbol}{amount}',
  unitRead: '{amount} {unit}',

  // Money where there is little room: "€12k", "€1.25M".
  ones: '{symbol}{n}',
  thousands: '{symbol}{n}k',
  millions: '{symbol}{n}M',

  // The unit beside a field.
  yearUnit: plural({ one: 'yr', other: 'yrs' }),
  years: plural({ one: '{n} yr', other: '{n} yrs' }),
  // A year on a chart: on its axis, and as the title of what is read there.
  yearTick: 'Yr {year}',
  year: 'Year {year}',
} as const

export type CalculatorsMessages = typeof EN
export const CALCULATORS = /* @__PURE__ */ defineCopy('i18n:calculators', EN)

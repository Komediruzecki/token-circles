/** What if and Afford: the car beside selling it, another car, driving less, and net pay. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  choices: 'Instead of this car',
  choice: select({
    sell: 'Sell it',
    cheaper: 'Cheaper car',
    electric: 'Electric',
    less: 'Drive less',
  }),
  keep: 'Keep it',
  typicalCar: 'Typical car',
  waiting: 'Waiting for {what}.',
  need: select({
    car: 'this car’s costs',
    price: 'the other car’s price',
    charge: 'the price of a kWh',
    pass: 'the price of a pass',
    taxi: 'the price of a taxi',
    rent: 'the price of a rented car',
  }),

  // The answer. The first three stand beside a figure of their own.
  lessMonth: 'less a month',
  moreMonth: 'more a month',
  month: 'a month',
  same: 'The same',
  lessOver: '{amount} less over {years}',
  moreOver: '{amount} more over {years}',
  choiceMonth: '{choice}, a month',
  over: 'Over {years}',
  yearsCompared: 'Years compared',
  aboutComparison: 'About the comparison',
  comparisonTip:
    "Both sides are counted alike over the years chosen, in today's money: what you pay, the value lost, and what the money in the car would earn in a term deposit. A used car bought from a person has a fee, which is in here too.",
  strip: '{name}, {paid} a month paid',
  stripLost: '{name}, {paid} a month paid and {lost} lost',

  // Both sides in figures. The table is named by its two columns.
  sides: select({
    sell: '{now}, or sell it',
    cheaper: '{now}, or cheaper car',
    electric: '{now}, or electric',
    less: '{now}, or drive less',
  }),
  costsMonth: 'Costs you, average month',
  leavesNow: 'Leaves your account now',
  putIn: 'Put in today',
  freed: 'Money freed today',
  worthIn: 'Car worth in {years}',

  // Getting around without a car.
  pass: 'Monthly pass',
  passLess: 'Less, monthly pass',
  passMore: 'More, monthly pass',
  taxi: 'Taxi',
  taxiLess: 'Less, taxi',
  taxiMore: 'More, taxi',
  rent: 'Rented car',
  rentLess: 'Less, rented car',
  rentMore: 'More, rented car',
  days: plural({ one: '{n} day', other: '{n} days' }),
  noPrice: 'No price yet',
  passCosts: 'What a pass costs',
  passEach: '{amount} each',
  passCity: '{city}, {amount} each',
  city: 'City',
  passPrice: 'A pass a month',
  taxiCosts: 'What a taxi costs',
  taxiPrice: 'A kilometre',
  taxiStart: 'Each ride starts at',
  taxiRides: plural({
    one: '{perKm}, {n} ride at {amount}',
    other: '{perKm}, {n} rides at {amount}',
  }),
  rentCosts: 'What a rented car costs',
  rentPrice: 'A day',
  rentDay: '{amount} a day',
  rentDayFuel: '{amount} a day, {distance} of fuel each',

  // Driving less.
  now: 'Now {distance}',
  lessSlider: 'Distance a year driving less, slider',

  // Another car, and what its line says.
  otherCar: select({
    cheaper: 'The cheaper car',
    electric: 'The electric one',
    another: 'The other car',
  }),
  otherSlider: select({
    cheaper: 'The cheaper car, slider',
    electric: 'The electric one, slider',
    another: 'Price of the other car, slider',
  }),
  price: 'Price',
  newThisYear: 'New this year',
  yearsOld: plural({ one: '{n} year old', other: '{n} years old' }),
  paidAtOnce: 'Paid at once',
  loanLine: '{amount} down, {years} at {rate}',
  usesFor: '{used} for 100 km',
  usesAt: '{used} for 100 km at {price}',
  down: 'Down payment',
  loan: 'Loan',
  insurance: 'Insurance a year',
  usedFee: 'Fee for buying it used',

  // Each i, by what it is about.
  about: select({
    passPrice: 'About a pass a month',
    taxiPrice: 'About a kilometre',
    taxiStart: 'About each ride starts at',
    rentPrice: 'About a day',
    loanRate: 'About yearly rate',
    usedFee: 'About fee for buying it used',
    pay: 'About net pay a month',
  }),

  owning: 'When owning costs less',
  aboutOwning: 'About when owning costs less',
  owningTip:
    'The distance a month from which the car is the cheaper way. As it grows, the taxis and rented days of your mix grow with it, and the passes stay.',
  againstTaxis: 'Against taxis alone',
  againstMix: 'Against this mix',
  youDrive: 'You drive',
  never: 'never',
  anyDistance: 'at any distance',
  upTo: 'up to {distance} a month',
  from: 'from {distance} a month',

  // Afford.
  payTitle: 'This car in your pay',
  payTitleTypical: 'A typical car in your pay',
  netPay: 'Net pay a month',
  payAverage: plural({ one: 'Average of {n} month', other: 'Average of {n} months' }),
  payMedian: 'Typical, the median',
  youKeep: 'You keep now',
  ofPay: '{percent} of net pay',
  // The ruler: its two marks, each with a short name for where the long one has no room.
  costsYou: 'Costs you',
  costsShort: 'Costs',
  leaves: 'Leaves your account',
  leavesShort: 'Leaves',
  rangeRule: '15 to 20 rule',
  ruler:
    'Costs you {costs}, Leaves your account {leaves} of net pay. The rules of thumb are at 10%, and from 15 to 20%.',
  anotherCar: 'Another car instead',
  costsYouMonth: 'Costs you a month',
  leavesFor: 'Leaves your account, {years}',
  wouldKeep: 'You would keep',
  aboutWouldKeep: 'About you would keep',
  wouldKeepTip:
    'What you keep now, plus what your entries hold for this car, less what would leave your account for the other.',
  rules: 'Where the rules land',
  aboutRules: 'About where the rules land',
  rulesTip:
    'The dearest car whose loan and running costs stay within that share, with a fifth paid at once and the rest over 4 years at {rate}. 20/4/10 is an American rule and goes by pay before tax. Here it goes by net pay, so it allows less.',
  rule: select({
    '20/4/10': '20/4/10, on net pay',
    '15': '15% of net pay',
    '20': '20% of net pay',
  }),
  carOf: 'a car of {amount}',
  noCar: 'no car',
} as const

export type WhatIfMessages = typeof EN
export const WHAT_IF = /* @__PURE__ */ defineCopy('i18n:carWhatIf', EN)

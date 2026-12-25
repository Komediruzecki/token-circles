/** The Costs tab of Car costs: the figure, its parts, and the questions about the car. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  tab: select({ costs: 'Costs', 'what-if': 'What if', afford: 'Afford' }),
  saving: 'Saving',
  saved: 'Saved',
  totalsOnly: 'Totals only: nothing here is saved',
  viewOnly: 'View only: nothing here is saved',
  notSaved: "Couldn't save your car.",
  entriesUnread: "Couldn't read your entries.",

  soFar: 'So far',
  soFarTypical: 'So far, with typical costs',
  // Under the figure, which stands alone.
  perMonth: 'a month',
  aboutMonth: 'About the figure a month',
  monthTip:
    "The twelve months ahead, divided by twelve: what you pay for the car, the interest on what you owe, the value it loses, and what your money in it would earn in a term deposit. Repaying a loan isn't counted, because it buys a car you own.",
  aKilometre: '{amount} a kilometre',
  // Beside the figures in the bar at the top of a phone.
  month: 'A month',
  kilometre: 'A kilometre',

  // The road, and a month in dashes.
  road: 'One kilometre costs {total}: {parts}',
  paid: 'Paid',
  lost: 'Lost',
  dash: '1 dash, {amount}',
  dashMonth: '1 dash, {amount} a month',

  readings: 'Two ways to read the year',
  aboutReadings: 'About the two ways to read the year',
  readingsTip:
    "Repaying a loan leaves your account but buys a car you own, so it isn't a cost. The value the car loses is a cost, and no payment shows it.",
  leaves: '{amount} leaves your account',
  costs: '{amount} costs you',
  kept: '{amount} pays off the loan and stays yours',
  unseen: '{amount} never shows on the account',

  // What the month is made of.
  parts: 'What it is made of',
  lostUnpaid: 'Lost without a payment',
  add: 'Add',
  under: 'under {amount}',
  underAKm: 'under {amount} a km',
  yourFigure: select({ month: 'Your figure, a month', year: 'Your figure, a year' }),
  each: select({ month: 'each month', year: 'each year' }),
  useBill: 'Use your bill',
  useEntries: 'Use your entries',
  leaveOut: 'Leave it out',
  useTypical: 'Use the typical figure',
  chooseCounts: 'Choose what counts',
  priceLitre: 'Typical price {price} a litre',
  priceKwh: 'Typical price {price} a kWh',
  useLitres: 'Typical use {n} litres for 100 km',
  useKwh: 'Typical use {n} kWh for 100 km',
  croatiaInsurance: 'Typical in Croatia: {amount} a year, compulsory only',
  croatiaKm: 'Typical in Croatia: {amount} a km',
  croatiaYear: 'Typical in Croatia: {amount} a year',
  registration: 'Registration in Croatia, a year',
  charge: select({
    station: 'Inspection and papers',
    roadFee: 'Road fee',
    environment: 'Environment charge',
    vehicleTax: 'Vehicle tax',
  }),
  willBeWorth: 'It will be worth',
  within: 'In',
  typicalAge: 'Typical at this age: {rate} a year',
  depositPays: 'A term deposit pays',

  // Each i, by what it is about.
  about: select({
    price: 'About the price',
    use: 'About the use',
    insurance: 'About insurance',
    service: 'About service',
    tyres: 'About tyres',
    value: 'About the value lost',
    deposit: 'About term deposits',
    station: 'About inspection and papers',
    roadFee: 'About road fee',
    environment: 'About environment charge',
    vehicleTax: 'About vehicle tax',
    uses: 'About uses for 100 km',
    litre: 'About price of a litre',
    kwh: 'About price of a kWh',
  }),

  // The questions about the car.
  worth: 'Worth today',
  worthSlider: 'Worth today, slider',
  worthFrom: 'From {date}',
  distance: 'Distance a year',
  distanceSlider: 'Distance a year, slider',
  fuelBuys: 'Your fuel buys about {distance}.',
  chargingBuys: 'Your charging buys about {distance}.',
  useIt: 'Use it',
  registered: 'First registered',
  runsOn: 'Runs on',
  typicalPetrol: 'Typical, petrol',
  owed: 'Still owed',
  owesNothing: 'Nothing',
  owesSome: 'An amount',
  amount: 'Amount',
  yearlyRate: 'Yearly rate',
  paymentsLeft: 'Payments left',
  // What a field could hold: "like 36".
  like: 'like {example}',
  advanced: 'Advanced',
  typed: plural({ other: '{n} typed' }),
  name: 'Name',
  uses: 'Uses for 100 km',
  priceOfLitre: 'Price of a litre',
  priceOfKwh: 'Price of a kWh',
  engineSize: 'Engine size',
  enginePower: 'Engine power',
  co2: 'CO2 a kilometre',
} as const

export type CarCostsMessages = typeof EN
export const CAR_COSTS = /* @__PURE__ */ defineCopy('i18n:carCosts', EN)

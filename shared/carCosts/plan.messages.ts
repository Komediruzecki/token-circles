/**
 * Why something typed about a car is refused, in both runtimes (./plan.ts): the page shows it under
 * the field, a summary joins several.
 */
import { defineCopy } from '../i18n/copy';

const EN = {
  // MAX_CARS.
  cars: 'Send a list of up to 10 cars.',
  // MAX_NAME.
  name: 'Use a name of up to 40 letters.',
  worth: 'Enter what the car would sell for today, like 9500, or 0.',
  registeredYear: 'Enter the year it was first registered, like 2018.',
  kmPerYear: 'Enter the kilometres a year, from 100 to 500000, like 12000.',
  power: 'Choose petrol, diesel, hybrid or electric.',
  owedAmount: 'Enter what is still owed, more than zero, like 4000.',
  owedRate: 'Enter the yearly rate from 0 to 50 percent, like 5.4.',
  owedMonths: 'Enter how many payments are left, from 1 to 600.',
  use: 'Enter what it uses for 100 km, from 0.1 to 100, like 6.5.',
  energyPrice: 'Enter the price of a litre or a kWh, more than zero, like 1.56.',
  engineCc: 'Enter the engine size in cubic centimetres, like 1500.',
  powerKw: 'Enter the engine power in kilowatts, like 77.',
  co2: 'Enter the CO2 in grams a kilometre, from 0 to 1000, like 125.',
  laterWorth: 'Enter what it will be worth then: 0 or more, and not above what it is worth today.',
  laterYears: 'Enter in how many years, from 1 to 20.',
  depositRate: 'Enter the yearly interest from 0 to 50 percent, like 1.55.',
  cost: 'Enter the amount as a number of zero or more, like 40.',
  per: 'Choose a month or a year.',
  // MAX_PICKS.
  picks: 'Send a list of up to 300 choices, each with what it is and what it pays for.',
  price: 'Enter what it costs to buy, more than zero, like 12000.',
  down: 'Enter what you would pay at once, like 2400, or 0.',
  loanYears: 'Choose a loan of 1 to 10 years.',
  times: 'Enter a whole number, like 2.',
  passCity: 'Choose Zagreb, Split or Rijeka, or enter a price.',
  pay: 'Enter your net pay a month, more than zero, like 1345.',
  cents: 'Use at most two decimal places, like 2.75.',
  day: 'Enter the day as year, month and day, like 2026-12-22.',
} as const;

export type CarCostsMessages = typeof EN;
export const CAR_COSTS_MESSAGES = /* @__PURE__ */ defineCopy('i18n:carCostsPlan', EN);

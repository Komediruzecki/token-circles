/** What stands behind each i in Gross to net, and the laws every number of it comes from. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  year: "Tax goes by the day you're paid. December's pay that arrives in January follows January's rules.",

  pillar1: '{percent} for the state pension.',
  pillar2: '{percent} into your own pension fund.',
  // A low gross is charged on less than all of it.
  relief: 'Gross under {limit} is charged on less: {base} instead of {gross}.',
  reliefTogether: 'Two jobs under {limit} together are charged on less: {base} instead of {gross}.',
  capped: 'Charged on {amount} at most.',

  taxContract: '{income} after pensions. A contract for work has no untaxed allowance.',
  taxSalary: '{income} after pensions, less the untaxed {allowance}.',
  nothingToTax: 'Nothing is left to tax.',
  // {bands} is a list of these: "20% of €900.00 and 30% of €50.00".
  band: '{percent} of {amount}',
  bands: '{bands} is {tax}.',
  halved: 'People who live in {town} pay half of it.',

  costAlone: 'The gross alone: no health insurance on top for up to a year.',
  cost: 'The gross and {amount} for health insurance ({percent}), paid on top.',
  firstJob:
    'For someone who never had a permanent contract, the employer pays no health contribution for up to a year. Your net stays the same.',
  dependant:
    'A partner or parent you support who earns up to {limit} a year. Each adds {amount} a month to the untaxed allowance.',
  age: 'The age you reach during the year. Up to 25 the lower-rate tax on pay comes back in full, from 26 to 30 half of it. It comes after the year, not on the payslip.',
  returned:
    'Croatian citizens who lived abroad for two years or more get the tax on their pay back for five years.',
  settled:
    'The tax administration adds the year up and returns what was paid over. Months without pay, a second job and your age all count.',
  secondJob: 'Taxed from the first euro: the untaxed allowance is used at the job above.',
  salary:
    'Income filed under Salary or Wages that month. Meals, travel and bonuses often arrive with the pay, so it can be more than the net.',

  // Where a number is written.
  taxOffice: 'Tax administration',
  gazette: 'Official Gazette {issue}',
  contributionsAct: 'Contributions Act, article {article}',
  contributionsActs: 'Contributions Act, articles 13, 14 and 17',
  incomeTaxAct: 'Income Tax Act, article {article}',
  readOn: 'Read on {date}.',

  // The numbers themselves: the name of each, what stands beside it, and what it comes from.
  reliefName: 'Low-pay relief, gross under {amount}',
  reliefValue: 'up to {amount} less',
  capName: 'Highest monthly pension base, {year}',
  capDerived: 'Six average pays, worked out: the order is due in January',
  capOrder: 'Order on the bases for {year}',
  allowanceName: 'Untaxed allowance',
  aMonth: '{amount} a month',
  higherRate: 'Higher tax rate',
  overAMonth: 'over {amount} a month',
  townRates: 'Tax rates, {town}, {year}',
  townDecision: 'Town decision, {gazette}',
  health: 'Health, paid by the employer',
  minimumPay: 'Minimum pay, full time, {year}',
  decree: 'Government decree',

  contractName: 'Contract for work',
  contractValue: '{first} and {second} off, {health} on top',
  firstPillarOnly: 'First pillar only',
  firstJobName: 'First permanent job',
  noHealth: 'no health on top',
  otherDependant: 'Other dependant',
  dependantFrom: 'Income Tax Act, articles 14 and 17: earning up to {amount} a year',
  disability: 'Disability',
  disabilityValue: '{partial} or {full} a month',
  disabilityFrom: 'Income Tax Act, article 14: partial or full',
  ageBack: 'Tax back, to 25 and 26 to 30',
  ageBackValue: '{to25} and {to30}',
  ageBackFrom: 'Income Tax Act, article 46: of the lower-rate tax',
  returnedBack: 'Tax back, moved back to Croatia',
  returnedValue: 'all, five years',
  extras: 'Untaxed extras',
  extrasValue: 'up to a limit each',
  extrasFrom: 'Income tax rulebook, article 7',
} as const

export type PayTipsMessages = typeof EN
export const PAY_TIPS = /* @__PURE__ */ defineCopy('i18n:payTips', EN)

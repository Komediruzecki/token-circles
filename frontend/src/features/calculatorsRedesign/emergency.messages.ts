/** Emergency fund: how long the savings last, and when they reach the target. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // {why} is a sentence.
  notRead: "Your spending and savings didn't load. {why}",

  // The line beside the title. {basis} is one of the two after it.
  fromProfile: 'From profile · {basis}',
  average: '{n} mo expense avg',
  noFullMonth: 'No full month yet',
  simulated: 'Simulated · Custom values',
  restore: 'Profile baseline',

  currentRunway: 'Current runway',
  gapToTarget: 'Gap to target',
  runway: 'Runway',
  // {n} is a number of months, with a decimal where it is a runway.
  months: '{n} mo',
  noSpend: 'No spend',
  target: 'Target {n} mo',
  spend: 'Monthly spend',
  averageShort: '{n} mo avg',
  simulatedShort: 'Simulated',
  cash: 'Emergency cash',
  setSpend: 'Set monthly spend',
  met: 'Target met',
  left: '{amount} left',

  simulate: 'Simulate runway',
  aboutSimulate: 'About Simulate runway',
  simulateText:
    'Pre-filled from your savings accounts and what you spend in an average month, over up to 12 full months, as Progress counts it.',
  expenses: 'Monthly expenses',
  savings: 'Emergency savings',
  coverage: 'Target coverage',
  targetAmount: 'Target {amount}',
  targetPresets: 'Target runway months',
  topUp: 'Monthly top-up',

  coverageRunway: 'Coverage runway',
  enterExpenses: 'Enter monthly expenses',
  funded: 'Fully funded',
  reaches: 'Reaches {target} mo in {n} mo',
  addTopUp: 'Add top-up to project',

  // How it stands, in a sentence. {runway} is a number of months with a decimal, {target} a whole one.
  leadNoSpend: 'Enter your monthly expenses to measure emergency runway and funding targets.',
  leadFunded: 'Your {cash} covers {runway} months, clearing your {target}-month target.',
  leadOverdrawn:
    'Your savings are overdrawn by {overdrawn}. Saving {topUp}/mo closes the {gap} gap.',
  leadOverdrawnIn: plural({
    one: 'Your savings are overdrawn by {overdrawn}. Saving {topUp}/mo closes the {gap} gap in {n} month.',
    other:
      'Your savings are overdrawn by {overdrawn}. Saving {topUp}/mo closes the {gap} gap in {n} months.',
  }),
  leadSaving: 'Current cash covers {runway} months. Saving {topUp}/mo closes the {gap} gap.',
  leadSavingIn: plural({
    one: 'Current cash covers {runway} months. Saving {topUp}/mo closes the {gap} gap in {n} month.',
    other:
      'Current cash covers {runway} months. Saving {topUp}/mo closes the {gap} gap in {n} months.',
  }),

  // The gauge. {runway} is `months` or `noSpend`.
  gaugeSays: 'Emergency runway covers {runway} toward your {target}-month target of {amount}.',
  gauge: 'Emergency fund coverage runway gauge',
  gaugeTick: '{n}m',
  gaugeTarget: 'Target {n}m ({amount})',

  // The chart.
  chart: 'Emergency fund funding trajectory chart',
  now: 'Now',
  monthTick: '+{n}m',
  goalLine: '{n}m goal',
  goalTag: 'Goal in {n} mo',
  today: 'Today',
  inMonths: plural({ one: 'In {n} month', other: 'In {n} months' }),
  todayRead: 'Today: balance {amount}',
  monthRead: plural({
    one: 'In {n} month: balance {amount}',
    other: 'In {n} months: balance {amount}',
  }),
  tipBalance: 'Fund balance',
  projected: 'Projected fund balance',
  threshold: 'Target threshold',
  crossing: 'Target crossing',

  tiers: 'Coverage tiers',
  tier: select({ starter: 'Starter', standard: 'Standard', conservative: 'Conservative' }),
  tierTarget: 'Target',
  tierMonths: plural({ other: '{n} months' }),
  tierFunded: 'Funded',
} as const

export type EmergencyMessages = typeof EN
export const EMERGENCY = /* @__PURE__ */ defineCopy('i18n:emergency', EN)

/**
 * Tours: the path of guided tours, the money basics beside it, and the words in the basics' pictures
 * (TourSelectionModal.tsx, TourPath.tsx, MoneyBasics.tsx, TourArt.tsx). The tours' own names are in
 * core/pages.messages.ts.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Tours',
  /** Beside the title: 5 of 16 done. */
  done: '{n} of {all} done',
  appTours: 'App tours',
  moneyBasics: 'Money basics',
  /** What the two above are, together, to a screen reader. */
  tabs: 'Tours and visual guides',

  /** The three dots, and what is in them. */
  more: 'More actions',
  runSetup: 'Run setup again',
  resetAll: 'Reset all tours',
  resetSure: 'Reset all tours?',
  resetHere: 'All tours count as new again in this browser.',
  resetOnAccount: 'All tours count as new again, on every device you sign in on.',

  /** The path's chapters, in order, and the crest at its end. */
  chapter: select({
    start: 'Start here',
    daily: 'Daily control',
    grow: 'Build and grow',
    mastery: 'Mastery',
  }),
  master: 'App master',
  /** Under a tour's name: how long it is, or how it stands. */
  steps: plural({ one: '{n} step', other: '{n} steps' }),
  tourDone: 'Done',
  nextUp: 'Next up',

  /** What a tour shows, once it is chosen. */
  about: select({
    dashboard: 'Review net worth, cash flow, and period totals at a glance.',
    accounts: 'Map bank, savings, investment, cash, and credit accounts.',
    transactions: 'Search, filter, categorize, and edit your daily entries.',
    import: 'Bring in Google Sheets, CSV, or bank statements cleanly.',
    categories: 'Organize income and expense categories with icons and rules.',
    budgets: 'Assign monthly category targets and watch spending against plan.',
    bills: 'Track recurring bills, subscriptions, and upcoming due dates.',
    counterparties: 'See who you pay most and who owes whom across entries.',
    goals: 'Set savings targets with deadlines and track funding progress.',
    loans: 'Track remaining principal, payoff dates, and What-if scenarios.',
    portfolio: 'Monitor stocks, ETFs, cost basis, and live market prices.',
    analytics: 'Explore monthly trends, daily spending heatmaps, and cash flow.',
    progress: 'Track your seven circles, monthly streak, and yearly prints.',
    retirement: 'Project long-term net worth, inflation, and withdrawal runway.',
    calculators: 'Model compound interest, emergency cushion, rent vs buy, and housing.',
    settings: 'Configure theme, base currency, exports, API tokens, and billing.',
  }),
  guideOf: 'Guide: {guide}',
  start: 'Start tour',
  full: 'Take the full tour',

  guideTitle: select({
    'net-worth': 'Net worth explained',
    budgets: 'Zero-based budgets',
    'emergency-fund': 'Emergency fund cushion',
    loans: 'Loans and amortization',
    investments: 'Investment types',
    'seven-circles': 'The seven circles',
  }),
  guideText: select({
    'net-worth': 'What you own minus what you owe, and why tracking it monthly matters.',
    budgets: 'Give every unit a job before the month starts and catch overspending early.',
    'emergency-fund':
      'How many months of essential expenses keep unexpected bills from turning into debt.',
    loans: 'How interest front-loads early payments and how small extra payments cut years off.',
    investments:
      'Stocks and ETFs, real estate, gold and metals, cash, and how diversification balances risk.',
    'seven-circles': 'From Clear picture to Work optional: how your own entries measure progress.',
  }),
  /** Opens the page the guide is about. */
  guideOpens: select({
    'net-worth': 'Open Accounts',
    budgets: 'Open Budgets',
    'emergency-fund': 'Open calculator',
    loans: 'Open Loans',
    investments: 'Open Portfolio',
    'seven-circles': 'Open Progress',
  }),
  readGuide: 'Read guide',

  /** The one guide with a text of its own. */
  back: 'Back to Money basics',
  circlesTitle: 'How the seven circles work',
  circlesLead:
    'The seven circles are milestones worked out privately on your device from your own accounts, entries, loans, and bills. Each circle builds on the one before it so Your next step matches where you stand right now.',
  circlesInOrder: 'The seven circles in order',
  circle: select({
    '1': 'Twelve months of tracked entries with at least 90% of spending sorted into categories.',
    '2': 'Your own monthly income covers your average monthly spending without relying on temporary support.',
    '3': 'One month of essential expenses saved in accessible cash or savings so payday is not a deadline.',
    '4': 'Three to six months of essentials set aside, yearly bills planned for, and no high-interest debt at 10% or more.',
    '5': 'Two years of annual spending set aside across investments and cash beyond your six-month cushion.',
    '6': 'Enough invested that your planned yearly withdrawal rate could cover your regular annual spending.',
    '7': 'Your own personal annual spending target for life beyond the basics, with no default.',
  }),
  ideas: 'Key ideas behind the checks',
  ideaTitle: select({
    cushions: 'Emergency cushions (1, 3, and 6 months)',
    debt: 'High-interest debt (10% rule of thumb)',
    pension: 'Employer and state pension top-ups',
    yearly: 'Yearly bills and Circle 7',
  }),
  idea: select({
    cushions:
      'Counts money you can reach quickly (savings, cash, and current-account floor balances) against essential monthly expenses. One month stops surprises from turning into debt; three to six months absorbs bigger shocks like a job change.',
    debt: 'Personal-finance guides generally treat debt at 10% interest or higher as urgent because it grows faster than typical long-term returns. Adding the interest rate on each credit account or loan keeps this check accurate.',
    pension:
      'Where an employer match or state bonus rewards voluntary pension savings, claiming that available top-up appears in Circle 4 before extra debt payoff because an immediate bonus is hard to beat.',
    yearly:
      'Annual bills such as insurance or taxes can disrupt a monthly budget unless you divide them by twelve and save monthly. Once you reach Circle 6, Circle 7 asks for your own annual target.',
  }),
  progressTour: 'Start Progress tour',

  /** The words in the guides' pictures. */
  inPicture: select({
    assets: 'Assets',
    liabilities: 'Liabilities',
    income: 'Income',
    needs: 'Needs',
    plans: 'Plans',
    savings: 'Savings',
    standard: 'Standard',
    extraPay: 'Extra pay',
    stocks: 'Stocks & ETFs',
    realEstate: 'Real estate',
    cash: 'Cash & bonds',
    gold: 'Gold & metals',
  }),
  /** There too, a number of months: 3m. */
  months: '{n}m',
} as const

export type ToursMessages = typeof EN
export const TOURS = /* @__PURE__ */ defineCopy('i18n:tours', EN)

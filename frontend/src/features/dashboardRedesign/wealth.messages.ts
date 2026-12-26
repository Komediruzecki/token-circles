/**
 * Dashboard's Wealth (WealthView.tsx), net worth's parts under its figure and in its drawer
 * (netWorthParts.ts), and the question whether loans count in it (NetWorthAsk.tsx). An amount comes
 * written, as "€1,234.50".
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  netWorth: 'Net worth',
  noHistory: 'No net worth history recorded yet.',
  // Over the chart, and what it reads aloud. {n} is the months it draws.
  now: 'Current net worth stands at {amount}.',
  level: plural({
    one: 'Net worth stands at {amount} across the last {n} month.',
    other: 'Net worth stands at {amount} across the last {n} months.',
  }),
  up: plural({
    one: 'Net worth is {amount}, up {change} over the last {n} month.',
    other: 'Net worth is {amount}, up {change} over the last {n} months.',
  }),
  down: plural({
    one: 'Net worth is {amount}, down {change} over the last {n} month.',
    other: 'Net worth is {amount}, down {change} over the last {n} months.',
  }),
  // Money lent and borrowed. {open} lists the two below, for each currency.
  notCounted: 'Not counted in net worth: {open}.',
  owedToYou: '{amount} owed to you',
  youOwe: '{amount} you owe',
  whoOwesWhom: 'Who owes whom',

  accounts: 'Accounts',
  noAccounts: 'No accounts added yet.',
  addAccounts: 'Add checking, savings, or investment accounts on the Accounts page.',
  accountsTotal: plural({
    one: 'Total across {n} account',
    other: 'Total across {n} accounts',
  }),
  openAccounts: 'Open Accounts',
  // What kind of account a row is.
  accountType: select({
    giro: 'Giro',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit card',
    property: 'Property',
  }),
  account: 'Account',

  holdings: 'Holdings',
  holding: 'Holding',
  holdingsTotal: plural({
    one: '{amount} across {n} holding at cost basis.',
    other: '{amount} across {n} holdings at cost basis.',
  }),
  holdingsChart: 'Portfolio holdings totalling {amount}.',
  noHoldings: 'No portfolio holdings recorded yet.',
  addHoldings: 'Add holdings on the Portfolio page to track positions here.',
  openPortfolio: 'Open Portfolio',

  // The line under net worth: "Property €230,000 · Loans −€172,343".
  propertyPart: 'Property {amount}',
  loansPart: 'Loans {amount}',
  loansLeftOut: 'Loans of {amount} not counted',
  leftOut: '{amount} not counted',
  // The lists behind the figure.
  money: 'Money',
  property: 'Property',
  loans: 'Loans',
  yours: '{amount} of it yours',
  // The part of profiles shared as Totals only, by their names.
  totalsOnly: '{profiles} · Totals only',
  addHome: "Add your home's value",
  loansNote: 'Loans of {amount} not counted.',

  // The question, for one loan and for several.
  ask: plural({
    one: 'Count your loan in net worth?',
    other: 'Count your loans in net worth?',
  }),
  count: plural({ one: 'Count it', other: 'Count them' }),
  closeAsk: plural({
    one: 'Close, and leave the loan out',
    other: 'Close, and leave the loans out',
  }),
} as const

export type WealthMessages = typeof EN
export const WEALTH = /* @__PURE__ */ defineCopy('i18n:dashboard-wealth', EN)

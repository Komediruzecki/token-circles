/** The app's pages by name, as the menu has them. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  dashboard: 'Dashboard',
  budgets: 'Budgets',
  transactions: 'Transactions',
  categories: 'Categories',
  accounts: 'Accounts',
  loans: 'Loans',
  retirement: 'Retirement',
  goals: 'Savings goals',
  analytics: 'Analytics',
  progress: 'Progress',
  counterparties: 'Counterparties',
  compound: 'Compound interest',
  emergency: 'Emergency fund',
  grossNet: 'Gross to net',
  carCosts: 'Car costs',
  rentBuy: 'Rent vs buy',
  bills: 'Bills',
  portfolio: 'Portfolio',
  tags: 'Tags',
  housing: 'Housing',
  settings: 'Settings',
  import: 'Import',
  importData: 'Import data',
  transferReviews: 'Transfers to check',
  people: 'Who owes whom',
  // The pages that work something out, as one group.
  calculators: 'Calculators',
} as const

export type PagesMessages = typeof EN
export const PAGES = /* @__PURE__ */ defineCopy('i18n:pages', EN)

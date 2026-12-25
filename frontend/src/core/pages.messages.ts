/** The app's pages by name, as the menu has them. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  budgets: 'Budgets',
  transactions: 'Transactions',
  categories: 'Categories',
  accounts: 'Accounts',
  loans: 'Loans',
  retirement: 'Retirement',
  goals: 'Savings goals',
  analytics: 'Analytics',
  progress: 'Progress',
  compound: 'Compound interest',
  emergency: 'Emergency fund',
  grossNet: 'Gross to net',
} as const

export type PagesMessages = typeof EN
export const PAGES = /* @__PURE__ */ defineCopy('i18n:pages', EN)

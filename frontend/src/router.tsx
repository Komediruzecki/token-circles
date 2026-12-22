/**
 * Router - Route-based code splitting with SolidJS lazy() + Suspense
 */
import { lazy } from 'solid-js'
import { withinTime } from './core/loadFailure'
import type { PageComponent, PageName } from './types/models.js'

export type { PageName, PageComponent }

/**
 * How long a page's code may take to arrive. A chunk that never comes would hold the page's
 * "Loading..." for good; past this it fails with LoadTimeoutError, and the page's boundary says it
 * didn't load, with Try again, which asks for the chunk again (PageFailure, App.tsx). The import
 * itself carries on, so Try again after it lands is at once. Thirty seconds is a page's chunk over a
 * slow phone connection with room to spare; the service worker usually has it at hand.
 */
export const PAGE_CODE_DEADLINE_MS = 30_000

/** A page's chunk, given PAGE_CODE_DEADLINE_MS to arrive. */
function inTime<T>(chunk: Promise<T>): Promise<T> {
  return withinTime(chunk, PAGE_CODE_DEADLINE_MS)
}

// Each page is its own chunk, loaded on demand
export const pages: Record<PageName, PageComponent> = {
  dashboard: lazy(() => inTime(import('./features/dashboardRedesign/DashboardRedesign.tsx'))),
  transactions: lazy(() =>
    inTime(import('./features/transactionsRedesign/TransactionsRedesign.tsx'))
  ),
  budgets: lazy(() => inTime(import('./features/budgetsRedesign/BudgetsRedesign.tsx'))),
  loans: lazy(() => inTime(import('./features/Loans.tsx'))),
  goals: lazy(() => inTime(import('./features/goalsRedesign/GoalsRedesign.tsx'))),
  bills: lazy(() => inTime(import('./features/billsRedesign/BillsRedesign.tsx'))),
  progress: lazy(() => inTime(import('./features/Progress.tsx'))),
  rentBuy: lazy(() => inTime(import('./features/calculatorsRedesign/RentBuyRedesign.tsx'))),
  grossNet: lazy(() => inTime(import('./features/grossNet/GrossNet.tsx'))),
  compound: lazy(() => inTime(import('./features/calculatorsRedesign/CompoundRedesign.tsx'))),
  emergency: lazy(() => inTime(import('./features/calculatorsRedesign/EmergencyFundRedesign.tsx'))),
  carCosts: lazy(() => inTime(import('./features/carCosts/CarCosts.tsx'))),
  import: lazy(() => inTime(import('./features/Import.tsx'))),
  accounts: lazy(() => inTime(import('./features/accountsRedesign/AccountsRedesign.tsx'))),
  categories: lazy(() => inTime(import('./features/categoriesRedesign/CategoriesRedesign.tsx'))),
  settings: lazy(() => inTime(import('./features/Settings.tsx'))),
  retirement: lazy(() => inTime(import('./features/retirementRedesign/RetirementRedesign.tsx'))),
  housing: lazy(() => inTime(import('./features/Housing.tsx'))),
  analytics: lazy(() => inTime(import('./features/analyticsRedesign/AnalyticsRedesign.tsx'))),
  counterparties: lazy(() =>
    inTime(import('./features/counterpartiesRedesign/CounterpartiesRedesign.tsx'))
  ),
  people: lazy(() => inTime(import('./features/people/PeoplePage.tsx'))),
  portfolio: lazy(() => inTime(import('./features/portfolioRedesign/PortfolioRedesign.tsx'))),
  tags: lazy(() => inTime(import('./features/Tags.tsx'))),
  transferReviews: lazy(() => inTime(import('./features/TransferReviews.tsx'))),
  notFound: lazy(() => inTime(import('./features/NotFound.tsx'))),
}

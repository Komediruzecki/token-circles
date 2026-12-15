/**
 * Router - Route-based code splitting with SolidJS lazy() + Suspense
 */
import { lazy } from 'solid-js'
import type { PageComponent, PageName } from './types/models.js'

export type { PageName, PageComponent }

// Each page is its own chunk, loaded on demand
export const pages: Record<PageName, PageComponent> = {
  dashboard: lazy(() => import('./features/dashboardRedesign/DashboardRedesign.tsx')),
  transactions: lazy(() => import('./features/transactionsRedesign/TransactionsRedesign.tsx')),
  budgets: lazy(() => import('./features/budgetsRedesign/BudgetsRedesign.tsx')),
  loans: lazy(() => import('./features/Loans.tsx')),
  goals: lazy(() => import('./features/goalsRedesign/GoalsRedesign.tsx')),
  bills: lazy(() => import('./features/billsRedesign/BillsRedesign.tsx')),
  progress: lazy(() => import('./features/Progress.tsx')),
  rentBuy: lazy(() => import('./features/calculatorsRedesign/RentBuyRedesign.tsx')),
  compound: lazy(() => import('./features/calculatorsRedesign/CompoundRedesign.tsx')),
  emergency: lazy(() => import('./features/calculatorsRedesign/EmergencyFundRedesign.tsx')),
  import: lazy(() => import('./features/Import.tsx')),
  accounts: lazy(() => import('./features/accountsRedesign/AccountsRedesign.tsx')),
  categories: lazy(() => import('./features/categoriesRedesign/CategoriesRedesign.tsx')),
  settings: lazy(() => import('./features/Settings.tsx')),
  retirement: lazy(() => import('./features/retirementRedesign/RetirementRedesign.tsx')),
  housing: lazy(() => import('./features/Housing.tsx')),
  analytics: lazy(() => import('./features/analyticsRedesign/AnalyticsRedesign.tsx')),
  counterparties: lazy(
    () => import('./features/counterpartiesRedesign/CounterpartiesRedesign.tsx')
  ),
  people: lazy(() => import('./features/people/PeoplePage.tsx')),
  portfolio: lazy(() => import('./features/portfolioRedesign/PortfolioRedesign.tsx')),
  tags: lazy(() => import('./features/Tags.tsx')),
  transferReviews: lazy(() => import('./features/TransferReviews.tsx')),
  notFound: lazy(() => import('./features/NotFound.tsx')),
}

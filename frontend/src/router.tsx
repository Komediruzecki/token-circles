/**
 * Router - Route-based code splitting with SolidJS lazy() + Suspense
 */
import { lazy } from 'solid-js'
import { redesignShown } from './core/redesignGate'
import type { PageComponent, PageName } from './types/models.js'

export type { PageName, PageComponent }

// Spelled out in this file so Vite folds it at compile time and omits the redesigned dashboard
// chunk altogether from a production build with the gate closed.
const CAN_LOAD_REDESIGN =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'

// Each page is its own chunk, loaded on demand
export const pages: Record<PageName, PageComponent> = {
  dashboard: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/dashboardRedesign/DashboardRedesign.tsx')
      : import('./features/Dashboard.tsx')
  ),
  transactions: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/transactionsRedesign/TransactionsRedesign.tsx')
      : import('./features/Transactions.tsx')
  ),
  budgets: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/budgetsRedesign/BudgetsRedesign.tsx')
      : import('./features/Budgets.tsx')
  ),
  loans: lazy(() => import('./features/Loans.tsx')),
  goals: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/goalsRedesign/GoalsRedesign.tsx')
      : import('./features/Goals.tsx')
  ),
  bills: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/billsRedesign/BillsRedesign.tsx')
      : import('./features/Bills.tsx')
  ),
  progress: lazy(() => import('./features/Progress.tsx')),
  rentBuy: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/calculatorsRedesign/RentBuyRedesign.tsx')
      : import('./features/RentBuyCalculator.tsx')
  ),
  compound: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/calculatorsRedesign/CompoundRedesign.tsx')
      : import('./features/CompoundInterestCalculator.tsx')
  ),
  emergency: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/calculatorsRedesign/EmergencyFundRedesign.tsx')
      : import('./features/EmergencyFundCalculator.tsx')
  ),
  import: lazy(() => import('./features/Import.tsx')),
  accounts: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/accountsRedesign/AccountsRedesign.tsx')
      : import('./features/Accounts.tsx')
  ),
  categories: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/categoriesRedesign/CategoriesRedesign.tsx')
      : import('./features/Categories.tsx')
  ),
  settings: lazy(() => import('./features/Settings.tsx')),
  retirement: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/retirementRedesign/RetirementRedesign.tsx')
      : import('./features/Retirement.tsx')
  ),
  housing: lazy(() => import('./features/Housing.tsx')),
  analytics: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/analyticsRedesign/AnalyticsRedesign.tsx')
      : import('./features/Analytics.tsx')
  ),
  counterparties: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/counterpartiesRedesign/CounterpartiesRedesign.tsx')
      : import('./features/Counterparties.tsx')
  ),
  portfolio: lazy(() =>
    CAN_LOAD_REDESIGN && redesignShown()
      ? import('./features/portfolioRedesign/PortfolioRedesign.tsx')
      : import('./features/Portfolio.tsx')
  ),
  tags: lazy(() => import('./features/Tags.tsx')),
  notFound: lazy(() => import('./features/NotFound.tsx')),
}

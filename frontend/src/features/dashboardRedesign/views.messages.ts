/**
 * What the Dashboard shows: Views, the cards to switch on and off (HeaderPanel.tsx), and the filter by a
 * tag beside its button (DashboardTagFilter.tsx).
 */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Views',
  close: 'Close Views',
  /** Beside the title: 13 of 16 on. */
  on: '{n} of {all} on',
  /** The three dots, and what is in them. */
  more: 'More actions',
  refresh: 'Refresh data',
  reset: 'Reset to defaults',
  wasReset: 'Back to defaults.',

  /** A card, by the id it is saved under (core/dashboardWidgets.ts). */
  card: select({
    'next-step': 'Your next step',
    badges: 'Badges',
    metrics: 'Summary',
    'savings-gauge': 'Savings rate',
    'deck-sankey': 'Cash flow',
    'deck-heatmap': 'Spending heatmap',
    'deck-radar': 'Budget radar',
    'deck-trends': 'Trends',
    'deck-portfolio': 'Portfolio',
    'deck-transactions': 'Transactions',
    'category-chart': 'Spending by category',
    'recent-transactions': 'Recent transactions',
    'upcoming-bills': 'Upcoming bills',
    'budget-alerts': 'Budget alerts',
    'recurring-insights': 'Recurring insights',
    'income-vs-expenses': 'Income vs expenses',
  }),

  filterByTag: 'Filter Dashboard by tag',
  allTags: 'All tags',
} as const

export type ViewsMessages = typeof EN
export const VIEWS = /* @__PURE__ */ defineCopy('i18n:dashboard-views', EN)

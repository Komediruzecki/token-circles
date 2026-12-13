/**
 * The name each Dashboard widget shows above a failure in its place (components/WidgetBoundary).
 * The ids are the Views ids (core/dashboardWidgets.ts) plus the parts of the page outside Views:
 * the next step, the two classic charts and the calculation drawer.
 */
export const DASHBOARD_WIDGET_TITLES: Record<string, string> = {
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
  'next-step': 'Your next step',
  'chart-net-worth': 'Net worth over time',
  'chart-cash-flow': 'Cash flow (12 months)',
  trace: 'Calculation details',
}

export const widgetTitle = (id: string): string => DASHBOARD_WIDGET_TITLES[id] ?? 'This card'

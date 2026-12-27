/**
 * What a guided tour says at each step, by the `data-tour` anchor it points at, and the buttons under it
 * (Spotlight.tsx). Which steps a tour has is in core/spotlightStore.ts. The words load with
 * Spotlight.tsx, once the first screen is up.
 */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: select({
    'dashboard-header': 'Dashboard',
    'dashboard-period': 'Time period',
    'dashboard-metrics': 'Summary metrics',
    'dashboard-charts': 'Charts',
    'progress-header': 'Progress',
    'progress-next-step': 'Your next step',
    'progress-circles': 'Your seven circles',
    'progress-prints': 'Prints',
    'transactions-header': 'Transactions',
    'transactions-add': 'Add a transaction',
    'transactions-filters': 'Smart filters',
    'transactions-table': 'Transaction table',
    'accounts-header': 'Accounts',
    'accounts-summary': 'Balances',
    'accounts-list': 'Your accounts',
    'accounts-add': 'Add an account',
    'portfolio-header': 'Portfolio',
    'portfolio-holdings': 'Holdings',
    'portfolio-refresh': 'Refresh prices',
    'budgets-header': 'Budgets',
    'budgets-month': 'Month',
    'budgets-summary': 'Summary',
    'budgets-allocations': 'Category allocations',
    'goals-header': 'Savings goals',
    'goals-add': 'Add a goal',
    'goals-list': 'Your goals',
    'loans-header': 'Loans',
    'loans-add': 'Add a loan',
    'loans-list': 'Your loans',
    'loans-what-if': 'What if',
    'bills-header': 'Bills',
    'bills-add': 'Add a bill',
    'bills-tabs': 'Bills, subscriptions & calendar',
    'categories-header': 'Categories',
    'categories-add': 'Add a category',
    'categories-list': 'Your categories',
    'import-header': 'Import data',
    'import-methods': 'Import methods',
    'counterparties-header': 'Counterparties',
    'counterparties-content': 'Balances & table',
    'analytics-header': 'Analytics',
    'analytics-trends': 'Category trends',
    'analytics-heatmap': 'Spending heatmap',
    'analytics-sankey': 'Cash flow',
    'retirement-header': 'Retirement',
    'retirement-add': 'Add a goal',
    'retirement-planner': 'Your assumptions',
    'retirement-goals': 'Your retirement goals',
    'calc-compound': 'Compound interest',
    'calc-emergency': 'Emergency fund',
    'calc-rentbuy': 'Rent vs buy',
    'calc-grossnet': 'Gross to net',
    'calc-car': 'Car costs',
    'calc-housing': 'Housing',
    'settings-header': 'Settings',
    'settings-tabs': 'Settings tabs',
    'settings-currency': 'Currency',
    'settings-theme': 'Theme',
    'settings-storage': 'Storage mode',
  }),
  says: select({
    'dashboard-header':
      'Your financial command center: income, expenses, and net balance at a glance.',
    'dashboard-period':
      'Switch timeframe with the period arrows or open the period picker. Charts update instantly.',
    'dashboard-metrics':
      'Net worth, income, expenses, and kept balance for the selected period. Pick a row to update the chart.',
    'dashboard-charts':
      'Your net worth over time and 12 months of income, expenses, and savings. Pick a metric in Summary to switch views, and hover for details.',
    'progress-header':
      'Your seven circles, your years and your badges, all worked out from your own entries.',
    'progress-next-step':
      'The one step your circles point to now, with the reason in your own figures.',
    'progress-circles':
      'From Clear picture out to More than enough, each with your own figure. Open one to see what it checks.',
    'progress-prints':
      'Twelve tracked months in a row make a print: your year drawn as a seal, petal by petal.',
    'transactions-header': 'View, add, edit, and delete every transaction in one place.',
    'transactions-add': 'Open the quick-add form here, or press Ctrl+Shift+T from anywhere.',
    'transactions-filters':
      'Filter by category, account, tags, type, or reconciled status, or search descriptions and counterparties.',
    'transactions-table':
      'Entries grouped by date with category icons, account flow, and amounts. Select entries to reveal bulk actions.',
    'accounts-header': 'Manage your bank, savings, investment, and cash accounts in one view.',
    'accounts-summary':
      'Total balance across all accounts, split into cash, savings and investments, and credit.',
    'accounts-list':
      'Accounts grouped by role with current balances and latest activity. Select any account to inspect its history.',
    'accounts-add':
      'Create giro, savings, investment, or cash accounts with a starting balance and date.',
    'portfolio-header': 'Track your stock and ETF holdings with live prices from Yahoo Finance.',
    'portfolio-holdings':
      'Ticker, shares, cost basis, current price, market value, and gain/loss for each holding.',
    'portfolio-refresh': 'Pull the latest prices from Yahoo Finance; gain/loss recalculates live.',
    'budgets-header':
      'Zero-based budgeting: plan monthly category limits and track budgeted vs. actual spending.',
    'budgets-month': 'Move between months, or copy last month to start with your previous limits.',
    'budgets-summary':
      'Income, allocated, spent, remaining, and unallocated totals across all categories.',
    'budgets-allocations':
      'Per-category monthly limits and spending pace bars. Edit any limit inline to recalculate your pace live.',
    'goals-header': 'Set financial targets with deadlines and track progress toward each one.',
    'goals-add':
      'Create a savings goal with a target amount, an optional deadline, and a starting balance.',
    'goals-list': 'Each card shows the name, target, progress ring, and projected completion date.',
    'loans-header':
      'Every loan you are paying off: what is still owed, what goes out each month and which one ends next.',
    'loans-add':
      'Enter the amount borrowed, the rate, the term in months and when the first payment is due.',
    'loans-list':
      'Each card shows how much is repaid, what is still owed and when the loan is done. Open one to see it in full. The arrow on its edge shows its payments with today marked, and its three-dot menu adds an extra payment or lists every payment.',
    'loans-what-if':
      'Try a bit more each month or a one-off payment, and see how much sooner the loan is done and how much interest that saves.',
    'bills-header': 'Track recurring bills and subscriptions with due dates and payment status.',
    'bills-add':
      'Create a recurring bill or subscription with an amount, frequency, due date, and category.',
    'bills-tabs':
      'Switch between regular bills, a subscriptions overview with monthly totals, and a due-date calendar.',
    'categories-header':
      'Manage income and expense categories with colors, icons, and tax-deductible flags.',
    'categories-add': 'Create a category with a name, color, icon, and type (income or expense).',
    'categories-list':
      'Each row shows the color, icon, name, type, spending, and linked monthly budget limit.',
    'import-header':
      'Bring in transactions from a bank statement, CSV/XLSX file, pasted CSV, or Google Sheets.',
    'import-methods':
      'Pick a source (bank statement, file upload, pasted CSV, or Google Sheets URL), then map columns and preview before importing.',
    'counterparties-header':
      'See who owes who, aggregated from the beneficiary and payor fields across your transactions.',
    'counterparties-content':
      'Review net balances and activity across people, organizations, and shops, with a sortable directory below.',
    'analytics-header':
      'Deep-dive your spending with annual charts, a calendar heatmap, and a cash-flow diagram.',
    'analytics-trends':
      'Compare monthly income and expenses across the selected year and inspect category totals.',
    'analytics-heatmap':
      'Daily spending intensity across the year. Darker cells mean higher spending, and clicking a day lists its entries.',
    'analytics-sankey':
      'Where the money of the period you picked came from and where it went. Press a row for its entries.',
    'retirement-header': 'Project your retirement savings and track progress toward your target.',
    'retirement-add':
      'Set your current age, target age, monthly contribution, and expected return.',
    'retirement-planner':
      'Every figure here is editable, and the chart redraws as you change it. What we could work out from your accounts and transactions is filled in already.',
    'retirement-goals':
      'Each card shows the target, current savings, and progress toward dedicated retirement pots.',
    'calc-compound':
      'Model investment growth by adjusting principal, monthly contribution, rate, and years.',
    'calc-emergency': 'Size an emergency fund based on your monthly expenses.',
    'calc-rentbuy': 'Compare renting against buying a home with detailed financial projections.',
    'calc-grossnet':
      'What reaches your account from a Croatian gross pay, or the gross a net takes.',
    'calc-car':
      'What your car costs you by the month, the kilometre and the year, with the value it loses.',
    'calc-housing': 'Find affordable housing costs from your income, expenses, and savings goals.',
    'settings-header': 'Your preferences, your account, your profiles and your data.',
    'settings-tabs':
      'General: appearance, currency and reminders. Account: email and security. Plan & billing: your plan and subscription. Household: profiles and sharing. Data: backups, exports, storage and API access. About: version and tours.',
    'settings-currency': 'Set the display currency used throughout the app.',
    'settings-theme': 'Choose one of four, or let this device decide between dark and light.',
    'settings-storage': 'In Data: switch between your account (cloud) and this browser only.',
  }),
  /** In place of that, on a page with nothing on it yet. */
  empty: select({
    'dashboard-metrics':
      'Your net worth, income, expenses, and savings appear here as soon as you add an account or transaction.',
    'dashboard-charts':
      'Your 12-month history and net worth trend plot here once you record transactions or account balances.',
    'transactions-table':
      'Your transactions appear here grouped by date once you add an entry or import a bank statement.',
    'accounts-list':
      'Add your first checking, savings, investment, cash, or credit account here to track balances and history.',
    'portfolio-holdings':
      'Add your first stock, ETF, bond, or commodity holding here to track shares, cost basis, and live market value.',
    'budgets-allocations':
      'Add expense categories or build a starter plan from recent spending to set monthly category limits here.',
    'goals-list':
      'Add your first savings goal here to track progress rings, monthly contributions, and projected completion dates.',
    'loans-list':
      'Add your first loan here to track payoff dates, remaining balance, and test extra payments with What if.',
    'categories-list':
      'Add your first income or expense category here to organize transactions and link monthly budget limits.',
    'counterparties-content':
      'Transactions with a beneficiary or payor appear here once recorded, grouped into people, organizations, and shops.',
    'analytics-trends':
      'Record or import transactions for this year to populate monthly trends, the daily spending heatmap, and the cash-flow diagram.',
    'retirement-goals':
      'Add dedicated retirement goals such as an early retirement fund or pension bridge to track them alongside your projection.',
  }),

  notHere:
    "This step's feature isn't visible on the current page. Click Next to continue, or navigate to the relevant page and the highlight will appear.",
  stepOf: 'Step {step} of {steps}',
  end: 'End tour',
  back: 'Back',
  next: 'Next',
  finish: 'Finish',
} as const

export type TourStepsMessages = typeof EN
export type TourAnchor = keyof TourStepsMessages['title']['cases']
export const TOUR_STEPS = /* @__PURE__ */ defineCopy('i18n:tour-steps', EN)

/** Whether a step says something else on a page with nothing on it yet. */
export const saysWhenEmpty = (
  anchor: TourAnchor
): anchor is TourAnchor & keyof TourStepsMessages['empty']['cases'] =>
  Object.hasOwn(EN.empty.cases, anchor)

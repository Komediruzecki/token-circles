/**
 * Finance Manager TypeScript Type Definitions
 * Based on database schema and API responses
 */
import type { AccountType as SharedAccountType } from '../../../shared/accountSchema'
import type { MissedPayment } from '../../../shared/billMissed'
import type { DataScopeSummary } from '../../../shared/dataScope'
import type { FiledBy } from '../../../shared/filedBy'

// ============ BASIC TYPES ============
export type ProfileId = number
export type TransactionId = number
export type CategoryId = number
export type AccountId = number
export type LoanId = number
export type GoalId = number
export type BillId = number

// Common codes kept for autocomplete; the column is free-form TEXT (imports /
// restores can hold any code), so any string is accepted.
export type Currency = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'JPY' | (string & {})
export type TransactionType = 'income' | 'expense' | 'transfer' | 'deduction'
export type BudgetPeriod = 'monthly' | 'weekly' | 'yearly'
/** The types the app has: `ACCOUNT_TYPES` in shared/accountSchema.ts. */
export type AccountType = SharedAccountType

export type PageName =
  | 'dashboard'
  | 'transactions'
  | 'budgets'
  | 'loans'
  | 'goals'
  | 'bills'
  | 'progress'
  | 'import'
  | 'accounts'
  | 'categories'
  | 'settings'
  | 'retirement'
  | 'housing'
  | 'analytics'
  | 'compound'
  | 'emergency'
  | 'rentBuy'
  | 'grossNet'
  | 'carCosts'
  | 'counterparties'
  | 'people'
  | 'portfolio'
  | 'tags'
  | 'transferReviews'
  | 'notFound'

// ============ PROFILE ============
export interface Profile {
  id: ProfileId
  name: string
  created_at: string
  household_id?: number | null
  visibility?: string
  is_owner?: boolean
  household_name?: string | null
  /** Its base currency, or null while none was chosen. */
  currency?: string | null
}

// ============ TRANSACTIONS ============
/**
 * An entry as the badges, the circles and Getting started read it (GET /api/transactions/essentials):
 * what they count, and the words the subscription scan matches on. Not the names, tags and the rest
 * the full list joins in.
 */
export type TransactionEssential = Pick<
  Transaction,
  | 'id'
  | 'profile_id'
  | 'date'
  | 'type'
  | 'amount'
  | 'amount_local'
  | 'currency'
  | 'category_id'
  | 'account_id'
  | 'transfer_account_id'
  | 'reconciled'
> & {
  /** As stored: an import can leave any of them empty. */
  description: string | null
  beneficiary: string | null
  payor: string | null
  notes: string | null
}

export interface Transaction {
  id: TransactionId
  description: string
  amount: number
  date: string
  beneficiary: string
  payor: string
  category_id: CategoryId | null
  currency: Currency
  amount_local: number | null
  exchange_rate: number
  type: TransactionType
  notes: string
  created_at: string
  updated_at: string
  profile_id: ProfileId
  account_id?: number | null
  transfer_account_id?: number | null
  category_name?: string | null
  category_color?: string | null
  reconciled?: boolean
  means_of_payment?: string | null
  tags?: Array<{ id: number; name: string; color: string }>
  receipt_id?: number | null
  receipt_name?: string | null
  transfer_group_id?: string | null
  transfer_role?: string | null
  person_id?: number | null
  person_name?: string | null
  loan_role?: 'lent' | 'borrowed' | 'repaid' | null
  /** Set on a forgive row: the person whose loan it closes ("Forgive the rest"). */
  forgives_person_id?: number | null
  category_holds_loans?: boolean
  /** The batch an import stamped the row with; none on a row typed in the app. */
  import_id?: string | null
  /** Number of active imported source rows merged into this transaction (2+ = linked transfer). */
  source_count?: number
  /** The bank lines (or sheet rows) joined to it, a payment the person added (shared/joinedLines.ts). */
  joined_lines?: Array<{
    source_id: number
    date: string
    description: string
    amount: number
    currency: string
    label: 'Bank line' | 'Sheet row'
  }>
  /** Arrival date on the destination account when it differs from `date`. */
  transfer_date?: string | null
  /** What the app filed it by, while the category is still the one it chose (shared/filedBy.ts). */
  filed_by?: FiledBy | null
  filed_category_id?: number | null
  filed_at?: string | null
}

// ============ TAGS ============

export interface Tag {
  id: number
  name: string
  color: string
  created_at?: string
}

/** Per-type totals a tag accumulates over the selected period. */
export interface TagTypeTotals {
  income: number
  expense: number
  transfer: number
  deduction: number
  count: number
}

/** A tag plus its totals — the Tags page list row. */
export interface TagSummary extends Tag, TagTypeTotals {
  net: number
  rule_count: number
}

export interface TagCategoryBreakdown {
  category_id: number | null
  name: string
  color: string
  type: string
  total: number
  count: number
}

export interface TagDetailSummary {
  tag: Tag
  totals: TagTypeTotals & { net: number }
  monthly: Array<TagTypeTotals & { month: string }>
  categories: TagCategoryBreakdown[]
}

export type TagRuleMatchMode = 'all' | 'any'
export type TagRuleTextMode = 'contains' | 'equals' | 'starts_with' | 'ends_with'

/** Mirrors shared/tagRules.ts — the single definition both runtimes evaluate. */
export interface TagRuleCriteria {
  match: TagRuleMatchMode
  types: TransactionType[]
  categoryIds: number[]
  accountIds: number[]
  description: string
  descriptionMode: TagRuleTextMode
  counterparty: string
  counterpartyMode: TagRuleTextMode
  notes: string
  notesMode: TagRuleTextMode
  meansOfPayment: string
  meansOfPaymentMode: TagRuleTextMode
  amountMin: number | null
  amountMax: number | null
  dateFrom: string | null
  dateTo: string | null
}

export interface TagRule {
  id: number
  tag_id: number
  name: string
  auto_apply: boolean
  criteria: TagRuleCriteria
}

/** Dry-run result for a rule, shown before any bulk write happens. */
export interface TagRulePreview {
  matched: number
  already_tagged: number
  new_matches: number
  scanned: number
  truncated: boolean
  sample: Array<{
    id: number
    description: string
    amount: number
    date: string
    type: string
  }>
  /** How many rows each individual condition matched — explains a 0-match rule. */
  conditions?: Array<{ key: string; label: string; matched: number }>
}

// ============ CATEGORIES ============
export interface Category {
  id: CategoryId
  name: string
  color: string
  icon: string
  type: TransactionType | 'account'
  parent_id: CategoryId | null
  tax_deductible: boolean
  /** When true, excluded from income/expense totals and charts by default. */
  exclude_from_totals?: boolean
  /** When true, rows in this category are tracked in Who owes whom; keeps exclude_from_totals on. */
  holds_loans?: boolean
  /** What an expense category holds (shared/guidance/kinds.ts), or null: the name decides. */
  kind?: string | null
  /** Whether it is needed every month, once the person says; null while the kind decides. */
  essential?: boolean | null
  created_at: string
  profile_id: ProfileId
  parent_name?: string | null
}

export interface CategoryMapping {
  id: number
  pattern: string
  category_id: CategoryId
  confidence: number
  use_count: number
  profile_id: ProfileId
  category_name?: string
  category_color?: string
}

// ============ ACCOUNTS ============
export interface Account {
  id: AccountId
  name: string
  bank_name?: string | null
  /**
   * One of the types the app has, or a type this build does not have (a later build's), kept as
   * it is and shown as a plain account (core/accountTypes.ts).
   */
  type: AccountType | (string & {})
  /** Profile base currency. Account balances never mix native currency units. */
  currency: Currency
  /** Current balance in the profile base currency. */
  balance: number
  notes?: string | null
  profile_id: ProfileId
  /** Opening balance in the profile base currency. */
  starting_balance?: number | null
  starting_date?: string | null
  /**
   * How much a credit card lets you owe, or how far below zero a Giro account's overdraft goes, in
   * the profile base currency. Null for none given.
   */
  credit_limit?: number | null
  /** The yearly percentage charged on money owed on the account. Null for none given. */
  credit_rate?: number | null
  /** A property's switch (migration 0075): 0 leaves it, and the loans that name it, out of net worth. */
  in_net_worth?: number | null
}

// ============ BUDGETS ============
export interface Budget {
  id: number
  category_id: CategoryId
  amount: number
  period: BudgetPeriod
  start_date: string
  end_date: string | null
  created_at: string
  profile_id: ProfileId
  // The worker stores rollover_enabled as 0/1; the schema coerces it to a boolean.
  rollover_enabled?: boolean
  rollover_amount?: number
  rollover_used?: number
}

export interface CategoryAllocation {
  category_id: CategoryId
  category_name: string
  category_color: string
  category_icon: string | null
  budgeted: number
  spent: number
  remaining_budget: number
  percent_used: number
  status: 'ok' | 'warning' | 'over'
  can_allocate: boolean
  is_budgeted: boolean
  is_fully_allocated: boolean
}

export interface BudgetImprovement {
  month: string
  adherence_pct: number
  total_budget: number
  total_spent: number
}

export interface ZeroBasedAllocation {
  category_id: CategoryId
  category_name: string
  category_color: string
  amount: number
  allocated: number
  spent: number
  remaining: number
  percent_used: number
  status: 'ok' | 'warning' | 'over'
  is_fully_allocated: boolean
}

export interface BudgetSummaryResponse {
  total_budget: number
  total_spent: number
  total_remaining: number
  adherence_pct: number
  allocations: ZeroBasedAllocation[]
}

export interface ZeroBasedResponse {
  allocations: ZeroBasedAllocation[]
  categories: ZeroBasedAllocation[]
  summary: BudgetSummaryResponse
}

// ============ SAVINGS GOALS ============
export interface SavingsGoal {
  id: GoalId
  name: string
  target_amount: number
  current_amount: number
  deadline: string | null
  notes?: string | null
  created_at: string
  profile_id: ProfileId
}

// ============ LOANS ============
export interface Loan {
  id: LoanId
  name: string
  principal: number
  interest_rate: number
  start_date: string
  term_months: number
  created_at: string
  profile_id: ProfileId
  /** Where the loan stands today (loanStatus in shared/loanSchedule.ts), on the list route too. */
  remaining_balance?: number
  current_rate?: number
  /** Present on GET /loans/:id, absent from the list route. */
  rate_periods?: Array<{ rate: number; start_month: number; end_month: number | null }>
  prepayments?: Array<{ month: number; amount: number }>
  /** 1 counts what it owes in net worth, 0 leaves it out, null is not answered yet (0075). */
  in_net_worth?: number | null
  /** The property account it paid for, or none. */
  property_account_id?: number | null
}

export interface LoanRatePeriod {
  id: number
  loan_id: LoanId
  rate: number
  start_month: number
  end_month: number | null
}

export interface LoanPrepayment {
  id: number
  loan_id: LoanId
  month: number
  amount: number
  note: string
}

export interface LoanDetail extends Loan {
  prepayments: LoanPrepayment[]
  rate_periods: LoanRatePeriod[]
  monthly_payment: number
  remaining_balance: number
  total_paid: number
  total_interest: number
}

// ============ RECURRING TRANSACTIONS ============
export interface RecurringTransaction {
  id: number
  description: string
  amount: number
  type: TransactionType
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'
  next_date: string | null
  category_id: CategoryId | null
  category_name: string | null
  category_color: string | null
  day_of_month: number | null
  /** Source account: money moves out (expense/transfer) or in (income). Null = reminder only. */
  account_id?: number | null
  /** Destination account for a Transfer (money moves in). Null for non-transfers. */
  transfer_account_id?: number | null
  notes: string | null
  profile_id: ProfileId
}

// ============ BILLS ============
export interface Bill {
  id: BillId
  name: string
  amount: number
  due_date: string
  category_id: CategoryId | null
  recurring: boolean
  last_paid_date: string | null
  next_due_date: string | null
  profile_id: ProfileId
  /** weekly, biweekly, monthly or yearly. */
  frequency?: string | null
  /** 0 or false when paused. */
  is_active?: number | boolean | null
  /** bill or subscription; none reads as bill. */
  type?: string | null
  /** 1 or true when the bill is paid automatically. */
  autopay?: number | boolean | null
  /** The owning profile's name, where a list of several profiles' bills carries it (Upcoming). */
  profile_name?: string | null
  /** The payee's words its bank charges carry (shared/billMatcher.ts), or null until learned. */
  payee_pattern?: string | null
  /** The range an amount that varies stays in: both or neither. */
  amount_min?: number | null
  amount_max?: number | null
  /** The last due date autopay recorded (shared/billAutopay.ts), or null. */
  autopay_through?: string | null
  /** The day a paused bill was resumed (shared/billMissed.ts), or null. */
  resumed_on?: string | null
  /** The loan this bill pays (a loan payment), or null for any other bill. */
  loan_id?: number | null
  /**
   * A date gone by with no payment once its grace ran out, or one the import hasn't reached yet
   * (shared/billMissed.ts), as GET /api/bills answers it. Null when there is neither.
   */
  missed_payment?: MissedPayment | null
}

// ============ SETTINGS ============
export interface Setting {
  key: string
  value: string
  profile_id: ProfileId | null
}

export interface Settings {
  local_currency?: Currency
  theme?: 'light' | 'dark'
  [key: string]: unknown
}

export interface NotificationSettings {
  email: string
  emailNotifications: boolean
  budgetAlerts: boolean
  billsReminders: boolean
  /** Subscriptions in the bills email too; off by default. */
  billsSubscriptions?: boolean
  spendingReport: boolean
  /** The account unsubscribed by the link in a reminder mail; a save with a reminder on lifts it. */
  unsubscribed?: boolean
}

// ============ EMERGENCY FUND ============
export interface EmergencyFundConfig {
  monthly_expenses: number
  profile_id: ProfileId
}

// ============ IMPORT / EXPORT ============
export interface ImportResult {
  success: boolean
  transactions: number
  errors: ImportError[]
}

export interface ImportError {
  row: number
  description: string
  fields?: Record<string, string>
}

// ============ RESPONSE TYPES ============
export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  perPage: number
}

// ============ DASHBOARD METRICS ============
export interface DashboardMetrics {
  totalIncome: number
  totalExpenses: number
  /** Net worth today: money + property - what the counted loans owe (shared/netWorth.ts). */
  balance: number
  /** Its parts, and the loans not answered yet with what each owes. */
  netWorth?: NetWorthParts & {
    unanswered: { id: number; name: string; owed: number; profile_id: number }[]
  }
  incomeByCategory: CategoryBalance[]
  expenseByCategory: CategoryBalance[]
  recentTransactions: Transaction[]
  upcomingBills: Bill[]
  // Month-over-month deltas: null for a range or all time, which are compared with nothing.
  momIncomeDelta?: number | null
  momExpenseDelta?: number | null
  momBalanceDelta?: number | null
  /**
   * The days income and expenses were compared with (shared/periodComparison.ts): the same days of
   * the month before while a month runs, all of it once the month is over, null before it starts.
   */
  comparedWith?: { from: string; to: string; partial: boolean } | null
  dataScope?: DataScopeSummary
  peopleLoans?: {
    owedToYou: number
    youOwe: number
    net: number
    byCurrency: Array<{ currency: string; owedToYou: number; youOwe: number; net: number }>
  }
}

export interface DashboardMonthMetrics {
  month: string
  income: number
  expenses: number
  balance: number
  incomeByCategory: CategoryBalance[]
  expenseByCategory: CategoryBalance[]
}

export interface DashboardChartData {
  /** The charts' months (YYYY-MM), each present once it holds an entry. */
  months?: { month: string; income: number; expense: number }[]
  /** Net-worth timeline labels (full history). */
  labels: string[]
  /** Labels for the income/expenses series (true monthly stats, last 12). */
  monthlyLabels: string[]
  income: number[]
  expenses: number[]
  netWorth: number[]
  /** The net-worth timeline's months (YYYY-MM), beside `labels`. */
  netWorthMonths?: string[]
}

export interface DashboardChartsResponse {
  monthly: { month: string; income: number; expense: number }[]
  cashFlow: { month: string; income: number; expense: number; cumulative: number }[]
  currency: string
  dataScope?: DataScopeSummary
}

/** Net worth's parts (shared/netWorth.ts): `total = money + property - loans`. */
export interface NetWorthParts {
  money: number
  property: number
  /** What the counted loans owe, as a positive sum. */
  loans: number
  /** What the loans left out or not answered yet owe. */
  leftOut: number
}

/** A property's line behind the figure: its value, and what its counted loans owe. */
export interface NetWorthPropertyLine {
  id: number
  name: string
  value: number
  counts: boolean
  owed: number
  /** Its value less what its counted loans owe; null without such a loan. */
  yours: number | null
}

/** A loan's line behind the figure. */
export interface NetWorthLoanLine {
  id: number
  name: string
  owed: number
  status: 'counted' | 'left_out' | 'unanswered'
  property_account_id: number | null
  /** The loan's own answer: 1, 0 or null. A loan answered 1 moves with its property's switch. */
  answer?: 1 | 0 | null
  /** The loan's profile: a change to it, or a home for it, goes there. */
  profile_id?: number
}

export interface NetWorthResponse extends Partial<NetWorthParts> {
  totalNetWorth: number
  /** The accounts of the profiles whose rows the caller reads, property included. */
  accounts?: Array<
    Pick<Account, 'id' | 'name' | 'type' | 'currency' | 'balance'> &
      Partial<Pick<Account, 'profile_id' | 'in_net_worth'>>
  >
  timeline: { month: string; balance: number; netChange: number }[]
  propertyLines?: NetWorthPropertyLine[]
  loanLines?: NetWorthLoanLine[]
  /** A housing loan counts and there is no property: the Property part asks for the home. */
  asksForHome?: boolean
  peopleLoans?: {
    owedToYou: number
    youOwe: number
    net: number
    byCurrency: Array<{ currency: string; owedToYou: number; youOwe: number; net: number }>
  }
}

export interface CategoryBalance {
  category_id: CategoryId
  category_name: string
  category_color: string
  amount: number
  /** Returned by /api/dashboard (both Worker D1 and local IndexedDB) in place of `amount`. */
  total?: number
}

// ============ ANALYTICS ============
export interface AnalyticsSummary {
  monthlySpending: MonthData[]
  categoryBreakdown: { category_name: string; amount: number; color: string }[]
  transactionCount: number
  totalIncome: number
  totalExpense: number
}

export interface MonthData {
  month: string
  income: number
  expense: number
}

// ============ RETIREMENT ============
export interface RetirementProjection {
  currentAge: number
  retirementAge: number
  lifeExpectancy: number
  currentSavings: number
  monthlyContribution: number
  currentAnnualIncome: number
  annualReturn: number
  inflationRate: number
  monthlyExpenses: number
  expectedRetirementYears: number
  retirementSavings: number
  monthlyWithdrawal: number
  current_amount: number
  projected_total: number
}

// ============ HOUSING CALCULATOR ============
export interface HousingCalculation {
  grossIncome: number
  livingExpenses: number
  transportCost: number
  utilitiesCost: number
  savingsTarget: number
  housingRatio: number
  affordableRent: number
  recommendedRent: number
  monthlySpendingBreakdown: HousingCategory[]
}

export interface HousingCategory {
  name: string
  amount: number
  percentage: number
}

// ============ BALANCE HISTORY ============
export interface BalanceHistory {
  id: number
  account_id: AccountId
  balance: number
  recorded_at: string
  notes?: string
}

// ============ RECEIPTS ============
export interface Receipt {
  id: number
  transaction_id: TransactionId | null
  filename: string
  original_name: string
  file_type: string
  file_size: number
  storage_path: string
  uploaded_at: string
  profile_id: ProfileId
  transaction?: Transaction
}

// ============ PORTFOLIO ============
export interface PortfolioHolding {
  id: number
  ticker: string
  shares: number
  // Stored columns are snake_case (the API returns raw DB rows since the backend
  // no longer camelCases responses).
  purchase_price: number
  purchase_date: string
  notes: string
  created_at: string
  profile_id: ProfileId
  // Computed by the backend at read time — these stay camelCase.
  currentPrice?: number
  marketValue?: number
  costBasis?: number
  gain?: number
  gainPercent?: number
}

export interface PortfolioSummary {
  totalValue: number
  totalCostBasis: number
  totalGain: number
  totalGainPercent: number
  holdings: PortfolioHolding[]
  allocation: { ticker: string; value: number; shares: number; percentage: number }[]
}

export interface StockPrice {
  price: number
  change: number
  changePercent: number
  dayHigh?: number
  dayLow?: number
  name?: string
}

// ============ ANALYTICS RESPONSES ============
export interface CategoryTrendItem {
  category_name: string
  category_color: string
  total: number
  count: number
  month?: string
}

export interface WeeklyTrendItem {
  week_start: string
  income: number
  expense: number
  count: number
}

export interface TransactionSummaryItem {
  type: string
  total: number
  count: number
}

export interface SankeyData {
  nodes: Array<{ name: string; category: string; color?: string }>
  links: Array<{ source: string | number; target: string | number; value: number }>
}

export interface AnalyticsApiResponse {
  weeks?: WeeklyTrendItem[]
  trends?: CategoryTrendItem[]
  categories?: CategoryTrendItem[]
  summary?: TransactionSummaryItem[]
  monthly?: Array<Record<string, unknown>>
  items?: Transaction[]
  transactions?: Transaction[]
  sankey?: SankeyData
  [key: string]: unknown
}

// ============ COMPONENT TYPES ============
import type { Component } from 'solid-js'

export type PageComponent = Component

/**
 * Storage Adapter Interface
 * Abstracts storage operations to support multiple backends (localStorage, SQLite, etc.)
 */

import type { RelabelledAccount } from '../../../shared/accountCurrency'
import type { BalanceEntryData } from './data.js'

export interface StorageAdapter {
  // Profile management
  getCurrentProfileId(): Promise<number>
  createProfile(name: string): Promise<number>
  updateProfile(id: number, name: string): Promise<void>
  deleteProfile(id: number): Promise<void>

  // Transaction management
  listTransactions(filters?: TransactionFilters): Promise<Transaction[]>
  createTransaction(tx: Transaction): Promise<number>
  updateTransaction(id: number, tx: Partial<Transaction>): Promise<void>
  deleteTransaction(id: number): Promise<void>
  /** Deletes the rows named, and answers how many it deleted. */
  bulkDeleteTransactions(ids: number[]): Promise<number>
  deleteAllTransactions(): Promise<void>

  // Category management
  listCategories(type?: 'income' | 'expense'): Promise<Category[]>
  createCategory(category: Category): Promise<number>
  updateCategory(id: number, category: Partial<Category>): Promise<void>
  deleteCategory(id: number): Promise<void>
  deleteAllCategories(): Promise<void>

  // Account management
  listAccounts(): Promise<Account[]>
  createAccount(account: Account): Promise<number>
  updateAccount(id: number, account: Partial<Account>): Promise<void>
  deleteAccount(id: number): Promise<void>

  // Budget management
  listBudgets(): Promise<Budget[]>
  createBudget(budget: Budget): Promise<number>
  updateBudget(id: number, budget: Partial<Budget>): Promise<void>
  deleteBudget(id: number): Promise<void>

  // Savings goal management
  listGoals(): Promise<Goal[]>
  createGoal(goal: Goal): Promise<number>
  updateGoal(id: number, goal: Partial<Goal>): Promise<void>
  deleteGoal(id: number): Promise<void>

  // Loan management
  listLoans(): Promise<Loan[]>
  createLoan(loan: Loan): Promise<number>
  updateLoan(id: number, loan: Partial<Loan>): Promise<void>
  deleteLoan(id: number): Promise<void>

  // Transaction history (accounts)
  getBalanceHistory(accountId: number): Promise<BalanceEntry[]>
  recordBalance(accountId: number, balance: number): Promise<number>

  // Settings
  getSettings(): Promise<Settings>
  updateSettings(settings: Partial<Settings>): Promise<void>

  // Transaction (ACID)
  transaction<T>(callback: (tx: StorageAdapter) => Promise<T>): Promise<T>

  // Export/Import
  exportData(): Promise<ExportData>
  /**
   * `open` names the profile to open afterwards; the first one opens when the file has none of that
   * name. `null` opens none: a move restores on the side the app is not on yet.
   */
  importData(data: ExportData, open?: string | null): Promise<RestoreOutcome>

  // Cleanup
  clearAllData(): Promise<void>
}

/** What a backup is taken from and restored to: this browser, or the signed-in account. */
export type BackupAdapter = Pick<StorageAdapter, 'exportData' | 'importData'>

export interface TransactionFilters {
  date_from?: string
  date_to?: string
  category_id?: number
  type?: 'income' | 'expense' | 'transfer'
  search?: string
}

export interface Transaction {
  id: number
  profile_id: number
  type: 'income' | 'expense' | 'transfer'
  description: string
  amount: number
  currency: string
  local_currency?: string
  exchange_rate?: number
  category_id?: number
  account_id?: number
  transfer_account_id?: number
  beneficiary: string
  payor: string
  date: string
  means: string
  notes: string
  tags: string[]
  tag_ids?: number[]
  reconciled?: number
  reconciled_at?: string
  person_id?: number | null
  loan_role?: 'lent' | 'borrowed' | 'repaid' | null
  /** Set on a forgive row: the person whose loan it closes ("Forgive the rest"). */
  forgives_person_id?: number | null
}

export interface Category {
  id: number
  profile_id: number
  type: 'income' | 'expense'
  name: string
  color: string
  icon: string
  tax_deductible: boolean
  exclude_from_totals?: boolean
  holds_loans?: boolean
}

export interface Account {
  id: number
  profile_id: number
  name: string
  type: 'giro' | 'ib' | 'savings'
  currency: string
  balance: number
  notes: string
  starting_balance?: number
  starting_date?: string
  /** The drift an anchor may have before it is flagged; null for the default of 0.01. */
  drift_tolerance?: number | null
  /** 1 checks new anchors for drift, 0 does not (decision 11: brokerage accounts start at 0). */
  drift_check?: number
}

export interface Budget {
  id: number
  profile_id: number
  category_id: number
  amount: number
  period: 'monthly' | 'weekly' | 'yearly'
  start_date: string
  end_date?: string
  rollover_enabled: boolean
  rollover_amount: number
}

export interface Goal {
  id: number
  profile_id: number
  name: string
  target_amount: number
  current_amount: number
  deadline: string
  notes: string
}

export interface Loan {
  id: number
  profile_id: number
  name: string
  principal: number
  start_date: string
  term_months: number
  rate_periods: LoanRatePeriod[]
  prepayments: LoanPrepayment[]
  /** Its insurance policies and one-off fees (migration 0067): none on an older record. */
  insurances?: Record<string, unknown>[]
  fees?: Record<string, unknown>[]
}

export interface LoanRatePeriod {
  rate: number
  start_month: number
  end_month?: number
}

export interface LoanPrepayment {
  month: number
  amount: number
  note: string
}

export interface BalanceEntry {
  id: number
  account_id: number
  balance: number
  date: string
  notes: string
}

export interface Settings {
  theme: 'light' | 'dark'
  currency: string
  primary_currency: string
  local_currency?: string
  [key: string]: unknown
}

export interface ExportData {
  version: string
  export_date: string
  storage_mode: 'serverless' | 'self-hosted'

  profiles: ExportProfile[]
  categories: ExportCategory[]
  people?: Record<string, unknown>[]
  transactions: ExportTransaction[]
  accounts: ExportAccount[]
  budgets: ExportBudget[]
  goals: ExportGoal[]
  loans: ExportLoan[]
  retirementGoals?: Record<string, unknown>[]
  portfolioHoldings?: ExportPortfolioHolding[]

  // User-created stores that were previously omitted from backups, causing silent
  // data loss on export/restore and on storage-mode migration (audit D11). Typed
  // loosely because these round-trip verbatim through the local adapter.
  bills?: Record<string, unknown>[]
  recurring?: Record<string, unknown>[]
  tags?: Record<string, unknown>[]
  tagRules?: Record<string, unknown>[]
  housings?: Record<string, unknown>[]
  categoryMappings?: Record<string, unknown>[]
  receipts?: Record<string, unknown>[]
  receiptFiles?: ExportReceiptFile[]
  balanceHistoryRows?: Record<string, unknown>[]
  importLogs?: Record<string, unknown>[]
  /** Saved import sources, config, mapping and category types as objects. Older files have none. */
  importSources?: Record<string, unknown>[]
  /**
   * The choices each sheet tab's import made (shared/importChoices.ts), each choice an object.
   * Older files have none.
   */
  importChoices?: Record<string, unknown>[]

  // Canonical v3 backup domains. Some are Worker-native and are preserved as
  // opaque extension data while a backup is held in browser-only mode.
  budgetsZeroBased?: Record<string, unknown>[]
  emergencyFundConfig?: Record<string, unknown>[]
  bankImportRules?: Record<string, unknown>[]
  loanRatePeriods?: Record<string, unknown>[]
  loanPrepayments?: Record<string, unknown>[]
  loanInsurances?: Record<string, unknown>[]
  loanFees?: Record<string, unknown>[]
  transactionTags?: Record<string, unknown>[]
  /**
   * Where each imported row came from (shared/transactionSources.ts), deleted rows' sources
   * included. Files made before source records have none; a restore then backfills them.
   */
  transactionSources?: Record<string, unknown>[]
  /**
   * Transfers to check and decisions on pairs of rows (shared/transferReviews.ts), each naming its
   * rows and their sources. Files made before them have none.
   */
  transferReviews?: Record<string, unknown>[]
  /**
   * Balance anchors (shared/balanceAnchors.ts), each naming its account by the file's id. A file
   * made before anchors has none: a restore gives each account the opening anchor the upgrade to
   * anchors gave it (anchorStore.ts writeOpeningAnchors), so no balance changes.
   */
  accountAnchors?: Record<string, unknown>[]
  /**
   * Each bill's payments (shared/billPayments.ts), each naming its bill and the transaction that
   * paid it (none when paid outside the app) by the file's ids. A file made before them has none:
   * a restore gives each paid bill the rows the upgrade to them gave it (legacyPaymentRows).
   */
  billPayments?: Record<string, unknown>[]
  /**
   * The charges a person said are not a bill's ("Not this one", "Keep both"), each naming its bill
   * and its transaction by the file's ids. A file made before them has none.
   */
  billMatchDecisions?: Record<string, unknown>[]
  /**
   * The transactions linked to each loan's history (shared/loanHistory), each naming its loan and
   * the transaction that paid it (none when paid another way) by the file's ids. Older files have none.
   */
  loanPayments?: Record<string, unknown>[]
  /** The transactions a person said are not a loan's ("Not this loan"). Older files have none. */
  loanMatchDecisions?: Record<string, unknown>[]
  customReports?: Record<string, unknown>[]
  settingsRows?: Record<string, unknown>[]
  /**
   * The cloud account's own state (the setup wizard's record, tours, the Getting started card),
   * as the Worker stores it in `user_state`. Local-first keeps that state in the browser, so its
   * files carry none and its restore leaves this out.
   */
  userState?: Record<string, unknown>[]

  settings: ExportSettings

  balanceHistory?: Record<number, BalanceEntryData>
}

export interface ExportReceiptFile {
  receipt_id: number
  content_type: string
  data_base64: string
}

export interface ExportProfile {
  id: number
  name: string
  created_at: string
  updated_at: string
  /** Who the profile is shared with, in a cloud file (shared/householdSchema.ts). */
  visibility?: string
  household_id?: number | null
}

/** What a restore says beyond the data it put back (worker/src/backup.ts RestoreSummary). */
export interface RestoreOutcome {
  /** The new id of each profile, in the file's order. Empty when the account's answer was cut. */
  profile_ids: number[]
  /**
   * The profiles a household no longer sees, private from here on (worker/src/backup.ts says when).
   * Always empty in local-first, which has no households.
   */
  profiles_made_private: string[]
  /** The receipts whose file came back with no bytes, by their names: the file had none. */
  receipts_without_file: string[]
  /** The accounts the backup has in another currency than the one they count in here. */
  accounts_relabelled: RelabelledAccount[]
}

export interface ExportCategory {
  id: number
  profile_id: number
  type: 'income' | 'expense'
  name: string
  color: string
  tax_deductible: boolean
  exclude_from_totals?: boolean
  holds_loans?: boolean
}

export type ExportTransaction = Transaction

export type ExportAccount = Account

export type ExportBudget = Budget

export type ExportGoal = Goal

export type ExportLoan = Loan

export interface ExportPortfolioHolding {
  id: number
  ticker: string
  shares: number
  purchase_price: number
  purchase_date: string
  notes: string
  created_at: string
  profile_id: number
}

export type ExportSettings = Settings

export interface LogEntry {
  id: number
  timestamp: string
  level: string
  source: string
  error: string
  stack?: string | null
  request?: Record<string, unknown> | null
}

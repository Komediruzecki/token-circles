/**
 * Pure helpers for the redesigned Transactions page:
 * - Date grouping with relative Today/Yesterday labels (all formatted through shared/dateFormat.ts)
 * - Daily net calculations (transfers excluded from net spending/income)
 * - Period KPI metrics and flat income/expense ratio bar widths
 * - Filtering, sorting, active filter counts, and account/flow labels
 */
import { internalTransferGroupIds } from '../../../../shared/crossProfileTransfer'
import { isExcludedCategory } from '../../../../shared/dataScope'
import { formatDate } from '../../../../shared/dateFormat'
import { compareText } from '../../../../shared/i18n/format'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { txBaseValue } from '../../core/currency'
import { isoDate, localToday, parseLocalDate } from '../../utils/period'
import { LIST } from './transactionList.messages'
import type { PageSummary } from '../../../../shared/transactionPage'
import type { Category, Transaction } from '../../types/models'

export type TypeFilter = 'all' | 'expense' | 'income' | 'transfer'
export type SortField = 'date' | 'description' | 'category' | 'amount'
export type SortOrder = 'asc' | 'desc'

export interface DateTransactionGroup {
  date: string
  label: string
  dailyNet: number
  hasIncomeOrExpense: boolean
  transferCount: number
  transactions: Transaction[]
}

export interface PeriodMetrics {
  income: number
  expenses: number
  net: number
  count: number
  incomeCount: number
  expenseCount: number
  transferCount: number
  incomeSharePct: number
  expenseSharePct: number
  savingsRatePct: number | null
}

export interface TransactionFilterOptions {
  transactions: readonly Transaction[]
  categories: readonly Category[]
  accountsById: ReadonlyMap<number, string>
  filterType: TypeFilter
  uncategorisedOnly: boolean
  isUncategorised: (tx: Transaction) => boolean
  periodRange: { from: string; to: string } | null
  searchTerm: string
  selectedCategories: readonly number[]
  selectedAccountIds: readonly number[]
  selectedTags: readonly number[]
  showReconciled: boolean
  traceExcludeExcluded: boolean
  traceNetTransfers: boolean
  householdProfileIds: readonly number[]
  sortField: SortField
  sortOrder: SortOrder
}

/** Local-calendar yesterday in YYYY-MM-DD relative to `todayIso` (avoids UTC shifts). */
export function yesterdayOf(todayIso: string): string {
  const parsed = parseLocalDate(todayIso)
  if (Number.isNaN(parsed.getTime())) return ''
  parsed.setDate(parsed.getDate() - 1)
  return isoDate(parsed)
}

/** Human-friendly group heading for an ISO date (`YYYY-MM-DD`) using shared/dateFormat.ts. */
export function dayGroupLabel(dateIso: string, todayIso: string = localToday()): string {
  const key = dateIso.slice(0, 10)
  if (!key) return LIST.undated
  if (key === todayIso) return LIST.today({ date: formatDate(key, 'dayMonth') })
  if (key === yesterdayOf(todayIso)) return LIST.yesterday({ date: formatDate(key, 'dayMonth') })
  const todayYear = todayIso.slice(0, 4)
  if (key.slice(0, 4) === todayYear) return formatDate(key, 'dayMonth')
  return formatDate(key, 'day')
}

/**
 * Group an ordered list of transactions into contiguous calendar-day sections.
 * Daily net sums income minus expenses in base currency; transfers never inflate spending or income.
 */
export function groupTransactionsByDate(
  transactions: readonly Transaction[],
  todayIso: string = localToday()
): DateTransactionGroup[] {
  const groups: DateTransactionGroup[] = []
  let current: DateTransactionGroup | null = null

  for (const tx of transactions) {
    const key = (tx.date || '').slice(0, 10)
    if (!current || current.date !== key) {
      current = {
        date: key,
        label: dayGroupLabel(key, todayIso),
        dailyNet: 0,
        hasIncomeOrExpense: false,
        transferCount: 0,
        transactions: [],
      }
      groups.push(current)
    }
    current.transactions.push(tx)
    if (tx.type === 'income') {
      current.dailyNet += Math.abs(txBaseValue(tx))
      current.hasIncomeOrExpense = true
    } else if (tx.type === 'expense') {
      current.dailyNet -= Math.abs(txBaseValue(tx))
      current.hasIncomeOrExpense = true
    } else if (tx.type === 'transfer') {
      current.transferCount += 1
    }
  }

  return groups
}

/** Signed currency label for net flow / daily net (`+€2,140.00`, `-€86.40`, `€0.00`). */
export function formatSignedMoney(amount: number, currency: string = getLocalCurrency()): string {
  const rounded = Math.abs(amount) < 0.005 ? 0 : amount
  if (rounded > 0) return `+${formatCurrency(rounded, currency)}`
  if (rounded < 0) return `-${formatCurrency(Math.abs(rounded), currency)}`
  return formatCurrency(0, currency)
}

/** Right-aligned label on a day group divider: net flow, or transfer count on transfer-only days. */
export function dayGroupNetLabel(
  group: Pick<DateTransactionGroup, 'dailyNet' | 'hasIncomeOrExpense' | 'transferCount'>,
  currency: string = getLocalCurrency()
): string {
  if (!group.hasIncomeOrExpense && group.transferCount > 0) {
    return LIST.transfers(group.transferCount)
  }
  return formatSignedMoney(group.dailyNet, currency)
}

/** Period KPI metrics computed from the currently filtered transactions in base currency. */
export function computePeriodMetrics(transactions: readonly Transaction[]): PeriodMetrics {
  let income = 0
  let expenses = 0
  let incomeCount = 0
  let expenseCount = 0
  let transferCount = 0

  for (const tx of transactions) {
    const base = Math.abs(txBaseValue(tx))
    if (tx.type === 'income') {
      income += base
      incomeCount += 1
    } else if (tx.type === 'expense') {
      expenses += base
      expenseCount += 1
    } else if (tx.type === 'transfer') {
      transferCount += 1
    }
  }

  const net = income - expenses
  const volume = income + expenses
  const incomeSharePct = volume > 0 ? Math.round((income / volume) * 1000) / 10 : 0
  const expenseSharePct = volume > 0 ? Math.max(0, Math.round((100 - incomeSharePct) * 10) / 10) : 0
  const savingsRatePct = income > 0 ? Math.round((net / income) * 1000) / 10 : null

  return {
    income,
    expenses,
    net,
    count: transactions.length,
    incomeCount,
    expenseCount,
    transferCount,
    incomeSharePct,
    expenseSharePct,
    savingsRatePct,
  }
}

/**
 * The same KPI figures from the server's summary of the whole filtered list (shared/transactionPage.ts),
 * which the page no longer holds in full. No summary yet reads as an empty period.
 */
export function summaryMetrics(summary: PageSummary | null | undefined): PeriodMetrics {
  const income = summary?.income ?? 0
  const expenses = summary?.expense ?? 0
  const net = income - expenses
  const volume = income + expenses
  const incomeSharePct = volume > 0 ? Math.round((income / volume) * 1000) / 10 : 0
  const expenseSharePct = volume > 0 ? Math.max(0, Math.round((100 - incomeSharePct) * 10) / 10) : 0
  const savingsRatePct = income > 0 ? Math.round((net / income) * 1000) / 10 : null
  return {
    income,
    expenses,
    net,
    count: summary?.count ?? 0,
    incomeCount: summary?.income_count ?? 0,
    expenseCount: summary?.expense_count ?? 0,
    transferCount: summary?.transfer_count ?? 0,
    incomeSharePct,
    expenseSharePct,
    savingsRatePct,
  }
}

/** What a forgive row shows where other rows show their account, as the entry's sheet has it. */
export const FORGIVEN_LOAN_LABEL = 'Forgiven loan'

/** Readable account / transfer-flow label without arrow characters. */
export function accountFlowLabel(
  tx: Pick<Transaction, 'type' | 'account_id' | 'transfer_account_id' | 'means_of_payment'> &
    Pick<Partial<Transaction>, 'forgives_person_id'>,
  accountsById: ReadonlyMap<number, string>
): string {
  // A row that forgives the rest of a loan is spending on no account, and is kept off accounts:
  // "Unassigned" would ask for an account it cannot take.
  if ((tx.forgives_person_id ?? null) !== null) return LIST.forgiven
  const hasAccountId = typeof tx.account_id === 'number'
  const fromName =
    (hasAccountId ? accountsById.get(tx.account_id as number) : undefined) ||
    tx.means_of_payment?.trim() ||
    ''
  if (tx.type === 'transfer') {
    const toName =
      (typeof tx.transfer_account_id === 'number'
        ? accountsById.get(tx.transfer_account_id)
        : undefined) || ''
    if (fromName && toName) return LIST.fromTo({ from: fromName, to: toName })
    if (fromName) return LIST.from({ from: fromName })
    if (toName) return LIST.to({ to: toName })
    return LIST.transfer
  }
  if (!fromName && hasAccountId && accountsById.size === 0) return ''
  return fromName || LIST.noAccount
}

/** Count of secondary filters active (used for the mobile Filters button badge). */
export function countSecondaryFilters(params: {
  selectedCategories: readonly number[]
  selectedAccountIds: readonly number[]
  selectedTags: readonly number[]
  showReconciled: boolean
}): number {
  let count = 0
  if (params.selectedCategories.length > 0) count += 1
  if (params.selectedAccountIds.length > 0) count += 1
  if (params.selectedTags.length > 0) count += 1
  if (!params.showReconciled) count += 1
  return count
}

/** Pure filter + sort pipeline matching legacy Transactions semantics and adding richer search. */
export function filterTransactionsList(opts: TransactionFilterOptions): Transaction[] {
  const excludedCatIds = opts.traceExcludeExcluded
    ? new Set(opts.categories.filter((c) => isExcludedCategory(c)).map((c) => c.id))
    : null
  const nettedGroups =
    opts.traceNetTransfers && opts.householdProfileIds.length > 1
      ? internalTransferGroupIds([...opts.transactions], [...opts.householdProfileIds])
      : null

  const query = opts.searchTerm.trim().toLowerCase()

  const filtered = opts.transactions.filter((tx) => {
    if (opts.uncategorisedOnly && !opts.isUncategorised(tx)) return false
    if (excludedCatIds && tx.category_id && excludedCatIds.has(tx.category_id)) return false
    if (nettedGroups && tx.transfer_group_id && nettedGroups.has(tx.transfer_group_id)) {
      return false
    }
    if (opts.filterType !== 'all' && tx.type !== opts.filterType) return false

    const pr = opts.periodRange
    if (pr && (tx.date < pr.from || tx.date > pr.to)) return false

    if (query) {
      const descHit = (tx.description || '').toLowerCase().includes(query)
      const benHit = (tx.beneficiary || '').toLowerCase().includes(query)
      const payorHit = (tx.payor || '').toLowerCase().includes(query)
      const notesHit = (tx.notes || '').toLowerCase().includes(query)
      const catHit = (tx.category_name || '').toLowerCase().includes(query)
      const accHit = accountFlowLabel(tx, opts.accountsById).toLowerCase().includes(query)
      const tagHit = Boolean(tx.tags?.some((t) => t.name.toLowerCase().includes(query)))
      if (!descHit && !benHit && !payorHit && !notesHit && !catHit && !accHit && !tagHit) {
        return false
      }
    }

    if (
      opts.selectedCategories.length > 0 &&
      !opts.selectedCategories.includes(tx.category_id || 0)
    ) {
      return false
    }

    if (
      opts.selectedAccountIds.length > 0 &&
      !opts.selectedAccountIds.includes(tx.account_id ?? -1) &&
      !opts.selectedAccountIds.includes(tx.transfer_account_id ?? -1)
    ) {
      return false
    }

    if (
      opts.selectedTags.length > 0 &&
      (!tx.tags || !opts.selectedTags.some((id) => tx.tags?.some((t) => t.id === id)))
    ) {
      return false
    }

    if (!opts.showReconciled && tx.reconciled) return false

    return true
  })

  const dir = opts.sortOrder === 'asc' ? 1 : -1
  filtered.sort((a, b) => {
    let cmp = 0
    switch (opts.sortField) {
      case 'date':
        cmp = (a.date || '').localeCompare(b.date || '')
        if (cmp === 0) cmp = a.id - b.id
        break
      case 'description':
        cmp = compareText(a.description || '', b.description || '')
        break
      case 'category':
        cmp = compareText(a.category_name || '', b.category_name || '')
        break
      case 'amount':
        cmp = Math.abs(txBaseValue(a)) - Math.abs(txBaseValue(b))
        break
    }
    return cmp * dir
  })

  return filtered
}

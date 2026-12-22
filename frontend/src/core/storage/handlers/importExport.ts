/**
 * ExportImport handlers — IndexedDB-backed implementations
 */
import { periodBalanceChange } from '../../../../../shared/balanceAnchors'
import { addDays } from '../../../../../shared/calendarMonths'
import { excludeInternalTransferPairs } from '../../../../../shared/crossProfileTransfer'
import { monthsSpanned } from '../../../../../shared/dateWindow'
import { EXPORT_MESSAGES, exportFile, isExportKind } from '../../../../../shared/exportColumns'
import { toCents } from '../../../../../shared/money'
import {
  isMoneyAccount,
  largestOwedFirst,
  moneyToday,
  monthPointDay,
} from '../../../../../shared/netWorth'
import { periodComparison } from '../../../../../shared/periodComparison'
import { localToday } from '../../../utils/period'
import { ANCHORS_STORE, anchorsOfAccount, localEffects } from '../anchorStore'
import { validateBackupForLocalRestore } from '../backup'
import {
  ExampleResetBusyError,
  ExampleResetReleasedError,
  getDB,
  NotAnExampleProfileError,
  resetExampleProfiles,
} from '../idb'
import { dashboardBillsFirst, dashboardUpcomingBills } from './bills'
import {
  computeLocalDataScope,
  excludedCategoryIds,
  filterExcludedTransactions,
  includeExcludedFromQuery,
} from './dataScope'
import {
  adapter,
  getAmount,
  json,
  monthEnd,
  monthStart,
  nextMonth,
  ok,
  prevMonth,
  refuse,
  targetProfileIdsFromHeaders,
} from './helpers'
import { loadLocalNetWorth } from './netWorth'
import { computeLocalPeopleLoansNetWorth } from './people'
import { filterTransactionsByTag, tagIdFromQuery } from './tagFilter'
import type { RowEffect } from '../../../../../shared/balanceAnchors'
import type { ExportKind } from '../../../../../shared/exportColumns'
import type { StoredRow } from '../anchorStore'

export async function exportAll(query?: URLSearchParams, headers?: HeadersInit): Promise<Response> {
  const pids = targetProfileIdsFromHeaders(headers)
  const data = await adapter.exportData(pids)
  const pretty = query?.get('pretty') === 'true'
  return json(data, 200, pretty)
}

type Row = Record<string, unknown>

/** The rows of a store that belong to one of these profiles, in id order. */
async function profileRows(store: string, pids: readonly number[]): Promise<Row[]> {
  const db = await getDB()
  const rows = (
    await (db as unknown as { getAll(name: string): Promise<Row[]> }).getAll(store)
  ).filter((row) => pids.includes(row.profile_id as number))
  return rows.sort((a, b) => (a.id as number) - (b.id as number))
}

/**
 * A stored value, or, for a field the row was never given, what D1 stores for a column a row is
 * added without (its DEFAULT). A null the row holds stays null, as it does in D1.
 */
const or = (value: unknown, fallback: unknown): unknown => (value === undefined ? fallback : value)

/** One kind's rows with the columns the Worker reads them with (shared/exportColumns.ts). */
async function exportRows(kind: ExportKind, pids: readonly number[]): Promise<Row[]> {
  switch (kind) {
    case 'transactions': {
      const categories = await profileRows('categories', pids)
      const nameOf = (tx: Row) =>
        categories.find((c) => c.id === tx.category_id && c.profile_id === tx.profile_id)?.name ??
        null
      const rows = await profileRows('transactions', pids)
      const day = (tx: Row) => (typeof tx.date === 'string' ? tx.date : '')
      rows.sort((a, b) => day(b).localeCompare(day(a)) || (b.id as number) - (a.id as number))
      return rows.map((tx) => ({
        ...tx,
        means_of_payment: or(tx.means_of_payment, ''),
        beneficiary: or(tx.beneficiary, ''),
        payor: or(tx.payor, ''),
        notes: or(tx.notes, ''),
        category: nameOf(tx),
      }))
    }
    case 'categories':
      return (await profileRows('categories', pids)).map((c) => ({
        ...c,
        color: or(c.color, '#6b7280'),
        icon: or(c.icon, 'tag'),
        type: or(c.type, 'expense'),
      }))
    case 'accounts':
      return (await profileRows('accounts', pids)).map((a) => ({ ...a, notes: or(a.notes, '') }))
    case 'budgets': {
      const categories = await profileRows('categories', pids)
      return (await profileRows('budgets', pids)).flatMap((b) => {
        const category = categories.find(
          (c) => c.id === b.category_id && c.profile_id === b.profile_id
        )
        if (!category) return []
        return [
          {
            ...b,
            period: or(b.period, 'monthly'),
            rollover_enabled: or(b.rollover_enabled, 0),
            rollover_amount: or(b.rollover_amount, 0),
            rollover_used: or(b.rollover_used, 0),
            category_name: category.name,
          },
        ]
      })
    }
    case 'loans':
      return (await profileRows('loans', pids)).map((loan) => {
        const prepayments = Array.isArray(loan.prepayments)
          ? (loan.prepayments as { amount?: unknown }[])
          : []
        return {
          ...loan,
          total_prepaid:
            prepayments.length > 0
              ? prepayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
              : null,
        }
      })
    case 'recurring':
      return (await profileRows('recurring', pids)).map((r) => ({
        ...r,
        notes: or(r.notes, ''),
        // Local-first stores the flag as is_active; D1 as active.
        active: r.active ?? r.is_active ?? 1,
      }))
  }
}

/**
 * One kind of row as CSV or JSON, for the profiles the request names (the open one when it names
 * none), as the Worker writes it: shared/exportColumns.ts.
 */
export async function exportByType(
  params: Record<string, string>,
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  const kind = params.p1
  if (!isExportKind(kind)) return json({ error: EXPORT_MESSAGES.kind }, 400)
  const pids = targetProfileIdsFromHeaders(headers) ?? [await adapter.getCurrentProfileId()]
  const file = exportFile(
    kind,
    query.get('format'),
    await exportRows(kind, pids),
    query.get('pretty') === 'true'
  )
  return new Response(file.body, {
    headers: { 'Content-Type': file.contentType, 'Content-Disposition': file.disposition },
  })
}

/** The kinds of rows a restore writes, as the Worker counts them in `rows_restored`. */
const RESTORED_ROWS = [
  'categories',
  'people',
  'accounts',
  'loans',
  'tags',
  'transactions',
  'budgets',
  'budgetsZeroBased',
  'goals',
  'retirementGoals',
  'emergencyFundConfig',
  'portfolioHoldings',
  'bills',
  'recurring',
  'housings',
  'categoryMappings',
  'balanceHistoryRows',
  'tagRules',
  'importLogs',
  'importSources',
  'importChoices',
  'transactionSources',
  'transferReviews',
  'billPayments',
  'billMatchDecisions',
  'loanPayments',
  'loanMatchDecisions',
  'receipts',
] as const

/** How many of `key`'s rows the file carries, or of the rows `from` gives when it has none. */
function rowsIn(data: Record<string, unknown>, key: string, from?: () => number): number {
  const rows = data[key]
  if (Array.isArray(rows) && rows.length > 0) return rows.length
  return from?.() ?? 0
}

/**
 * The answer the Worker gives a restore (worker/src/backup.ts restoreBackup): how many profiles
 * and rows came back. The rest is the adapter's to say (RestoreOutcome).
 */
function restoreSummary(data: Record<string, unknown>) {
  const list = (key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]) : [])
  const nested = (key: string, field: string) => () =>
    list(key).reduce<number>((sum, row) => {
      const inner = (row as Record<string, unknown>)[field]
      return sum + (Array.isArray(inner) ? inner.length : 0)
    }, 0)
  const settings =
    data.settings && typeof data.settings === 'object' ? Object.keys(data.settings) : []
  const rows =
    RESTORED_ROWS.reduce((sum, key) => sum + rowsIn(data, key), 0) +
    rowsIn(data, 'loanRatePeriods', nested('loans', 'rate_periods')) +
    rowsIn(data, 'loanPrepayments', nested('loans', 'prepayments')) +
    rowsIn(data, 'loanInsurances', nested('loans', 'insurances')) +
    rowsIn(data, 'loanFees', nested('loans', 'fees')) +
    rowsIn(data, 'transactionTags', nested('transactions', 'tag_ids')) +
    rowsIn(data, 'settingsRows', () => settings.length)
  return {
    profiles_restored: list('profiles').length,
    rows_restored: rows,
  }
}

export async function importData(body: unknown): Promise<Response> {
  if (!body || typeof body !== 'object') return json({ error: 'Invalid import data' }, 400)
  // A file the restore would refuse is refused before anything is staged, naming the problem, as
  // the Worker answers it (422), not as a failure of the app (500).
  try {
    const file: unknown = body
    validateBackupForLocalRestore(file)
  } catch (error) {
    return json({ error: (error as Error).message }, 422)
  }
  const outcome = await adapter.importData(body as Parameters<typeof adapter.importData>[0])
  return json({
    ...restoreSummary(body as Record<string, unknown>),
    first_profile_id: outcome.profile_ids[0],
    ...outcome,
  })
}

export async function clearAll(): Promise<Response> {
  await adapter.clearAllData()
  return ok({ message: 'All data cleared' })
}

export async function deleteAllTransactions(headers?: HeadersInit): Promise<Response> {
  // Target the profile(s) named in the request header (Danger Zone can act on a
  // non-active profile); fall back to the active profile when none is given.
  const pids = targetProfileIdsFromHeaders(headers) ?? adapter.getCurrentProfileIds()
  await adapter.deleteAllTransactions(pids)
  return ok({ message: 'All transactions deleted' })
}

export async function deleteAllCategories(headers?: HeadersInit): Promise<Response> {
  const pid = targetProfileIdsFromHeaders(headers)?.[0] ?? (await adapter.getCurrentProfileId())
  await adapter.resetProfileCategories(pid)
  return ok({ message: 'Categories reset to defaults' })
}

/** The words a refused reset answers with, under the field it is about. */
export const RESEED_MESSAGES = {
  scope: 'Choose the example profile, or all of them.',
  notExample: 'That profile is yours, not an example profile, so it stays as it is.',
} as const

/**
 * Starts example profiles over with today's data (resetExampleProfiles): `{ scope: 'all' }` every
 * example profile, the ones deleted coming back, and `{ scope: 'profile', profile_id }` that one
 * example profile. The person's own profiles stay as they are either way. A request with no body
 * is `all`: no request reaches the person's profiles.
 */
export async function reseedDemoData(body?: unknown): Promise<Response> {
  const fields = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const scope = fields.scope ?? 'all'
  let target: 'all' | number
  if (scope === 'all') {
    target = 'all'
  } else if (scope === 'profile' && Number.isSafeInteger(fields.profile_id)) {
    target = fields.profile_id as number
  } else {
    return refuse({ scope: RESEED_MESSAGES.scope })
  }
  try {
    const { reset, restored, removed } = await resetExampleProfiles(target)
    const nothing = reset.length === 0 && restored.length === 0 && removed.length === 0
    return ok({
      message: nothing ? 'Nothing to reset' : 'Example profiles reset',
      reset,
      restored,
      removed: removed.map((r) => r.id),
    })
  } catch (error) {
    if (error instanceof NotAnExampleProfileError) {
      return refuse({ profile_id: RESEED_MESSAGES.notExample })
    }
    // Another reset is still running, or this tab let its database go: nothing changed, and the
    // words say what to do.
    if (error instanceof ExampleResetBusyError || error instanceof ExampleResetReleasedError) {
      return json({ error: error.message }, 409)
    }
    throw error
  }
}

export async function dashboardMain(query: URLSearchParams): Promise<Response> {
  try {
    // Bills first: autopay's expense is in every read below.
    await dashboardBillsFirst()
    const now = new Date()
    const allTime = query.get('all') === 'true'
    const dateFrom = query.get('date_from')
    const dateTo = query.get('date_to')
    const year = parseInt(query.get('year')!) || now.getFullYear()
    const month = parseInt(query.get('month')!) || now.getMonth() + 1

    let startDate: string
    let endDate: string
    if (allTime) {
      startDate = '0000-01-01'
      endDate = '9999-12-31'
    } else if (dateFrom && dateTo) {
      startDate = dateFrom
      endDate = dateTo
    } else {
      startDate = monthStart(year, month)
      endDate = monthEnd(year, month)
    }

    // A month is compared with the month before it. A range or all time is not compared with
    // anything: its totals cover the window, and the month before the window's first month is no
    // measure of change for them, so the deltas come back null and the Dashboard shows none.
    const windowed = allTime || Boolean(dateFrom && dateTo)

    // The month before, whole: the net worth's change runs from its end.
    const pm = prevMonth(year, month)
    const prevEnd = monthEnd(pm.year, pm.month)
    // What income and expenses are compared with, as the Worker does (shared/periodComparison.ts):
    // a running month with the same days of the month before, a finished one whole, a month that
    // has not started with nothing.
    const comparison = windowed
      ? null
      : periodComparison('month', { from: startDate, to: endDate }, localToday())

    const allProfileTxns = await adapter.listTransactions()
    const tagId = tagIdFromQuery(query)
    const profileTxns = await filterTransactionsByTag(allProfileTxns, tagId)
    const nettedTxns = await filterTransactionsByTag(
      excludeInternalTransferPairs(allProfileTxns, adapter.getCurrentProfileIds()),
      tagId
    )
    const cats = await adapter.listCategories()
    const catMap = new Map(cats.map((c) => [c.id, c]))
    const includeExcluded = includeExcludedFromQuery(query)
    const excludedIds = excludedCategoryIds(cats)

    // Current period
    const currentTxns = profileTxns.filter((t) => t.date >= startDate && t.date <= endDate)
    const nettedCurrentTxns = nettedTxns.filter((t) => t.date >= startDate && t.date <= endDate)
    const visibleCurrentTxns = filterExcludedTransactions(
      nettedCurrentTxns,
      excludedIds,
      includeExcluded
    )
    const currentIncome = visibleCurrentTxns
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
    const currentExpense = visibleCurrentTxns
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)

    const sums = (from: string, to: string) => {
      const rows = filterExcludedTransactions(
        nettedTxns.filter((t) => t.date >= from && t.date <= to),
        excludedIds,
        includeExcluded
      )
      const of = (type: string) =>
        rows
          .filter((t) => t.type === type)
          .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
      return { income: of('income'), expense: of('expense') }
    }
    const comparedNow =
      comparison && comparison.current.to < endDate
        ? sums(comparison.current.from, comparison.current.to)
        : { income: currentIncome, expense: currentExpense }
    const comparedBefore = comparison
      ? sums(comparison.previous.from, comparison.previous.to)
      : null

    // Recent transactions (top 10) with category join (unfiltered by category exclusions)
    const recent = [...currentTxns]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .slice(0, 10)
      .map((t) => {
        const cat = catMap.get(t.category_id!)
        return {
          ...t,
          category_name: cat?.name || 'Uncategorized',
          category_color: cat?.color || '#999',
          category_icon: cat?.icon || 'question_mark',
        }
      })

    // Category breakdown (expenses)
    const expenseByCat: Record<
      string,
      { category_name: string; category_color: string; total: number }
    > = {}
    for (const t of visibleCurrentTxns.filter((t) => t.type === 'expense')) {
      const cat = catMap.get(t.category_id!)
      const key = String(t.category_id || 0)
      if (!expenseByCat[key]) {
        expenseByCat[key] = {
          category_name: cat?.name || 'Uncategorized',
          category_color: cat?.color || '#999',
          total: 0,
        }
      }
      expenseByCat[key].total += getAmount(t as unknown as Record<string, unknown>)
    }
    const expenseByCategory = Object.values(expenseByCat).sort((a, b) => b.total - a.total)

    // Net worth (shared/netWorth.ts), as the Worker figures it: the money accounts' balances, plus
    // property, less what the counted loans owe today.
    const today = localToday()
    const worth = await loadLocalNetWorth({ history: true })
    const accts = (await adapter.listAccounts()).filter((a) => isMoneyAccount(a.type))
    const parts = worth.book.on(today, moneyToday(accts))
    const balance = parts.total

    // The change under Net Worth: how far the balances it sums moved in the month, by the same
    // rule that computes each account's balance (shared/balanceAnchors.ts periodBalanceChange):
    // anchors reset the balance on their day, rows after the active anchor move it, and each
    // transfer leg counts on its own date. An account with no starting balance or date works back
    // from its first check. Rows for deleted accounts are left out.
    let momBalanceDelta: number | null = null
    // A month that has not started has no change yet, the balances' included.
    if (!windowed && comparison) {
      if (accts.length === 0) {
        momBalanceDelta = 0
      } else {
        const db = await getDB()
        const owned = new Set(accts.map((a) => a.id))
        const effectsByAccount = new Map<number, RowEffect[]>()
        for (const t of allProfileTxns) {
          for (const effect of localEffects(t as unknown as StoredRow)) {
            if (!owned.has(effect.accountId)) continue
            const list = effectsByAccount.get(effect.accountId)
            if (list) list.push(effect)
            else effectsByAccount.set(effect.accountId, [effect])
          }
        }
        const tx = db.transaction(ANCHORS_STORE)
        let balanceMoved = 0
        for (const acct of accts) {
          const anchors = await anchorsOfAccount(tx.store, acct.id)
          balanceMoved += periodBalanceChange(
            anchors,
            effectsByAccount.get(acct.id) ?? [],
            acct.starting_balance ?? 0,
            prevEnd,
            endDate,
            acct.starting_date ?? null
          )
        }
        momBalanceDelta = toCents(balanceMoved)
      }
      // Property and loans by their own value on each end, the month's end today while it runs.
      const endDay = endDate > today ? today : endDate
      momBalanceDelta = toCents(
        momBalanceDelta + worth.book.beyondMoney(endDay) - worth.book.beyondMoney(prevEnd)
      )
    }

    const upcomingBills = await dashboardUpcomingBills()
    const dataScope = computeLocalDataScope(cats, nettedCurrentTxns, includeExcluded)
    const peopleLoans = await computeLocalPeopleLoansNetWorth(adapter.getCurrentProfileIds(), {
      txns: allProfileTxns as unknown as Record<string, unknown>[],
      cats: cats as unknown as Record<string, unknown>[],
    })

    // Each names its profile, so the answer goes to the loan's own, as on the Worker.
    const unanswered = largestOwedFirst(
      worth.book
        .lines(today)
        .loans.map((line, i) => ({ ...line, profile_id: worth.loans[i].profile_id }))
        .filter((line) => line.status === 'unanswered')
        .map(({ id, name, owed, profile_id }) => ({ id, name, owed, profile_id }))
    )

    return json({
      totalIncome: currentIncome,
      totalExpenses: currentExpense,
      balance,
      netWorth: {
        money: parts.money,
        property: parts.property,
        loans: parts.loans,
        leftOut: parts.leftOut,
        unanswered,
      },
      incomeByCategory: [],
      expenseByCategory,
      recentTransactions: recent,
      upcomingBills,
      momIncomeDelta: comparedBefore ? comparedNow.income - comparedBefore.income : null,
      momExpenseDelta: comparedBefore ? comparedNow.expense - comparedBefore.expense : null,
      momBalanceDelta,
      comparedWith: comparison ? { ...comparison.previous, partial: comparison.partial } : null,
      ...(dataScope ? { dataScope } : {}),
      ...(peopleLoans ? { peopleLoans } : {}),
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function dashboardSummary(query: URLSearchParams): Promise<Response> {
  try {
    const now = new Date()
    const y = parseInt(query.get('year')!) || now.getFullYear()
    const mRaw = query.get('month')
    let m: number | null = null
    if (mRaw) {
      m = parseInt(mRaw.includes('-') ? mRaw.split('-')[1] : mRaw, 10)
    }

    let startDate: string, endDate: string
    if (m) {
      startDate = monthStart(y, m)
      const nm = nextMonth(y, m)
      endDate = monthStart(nm.year, nm.month)
    } else {
      startDate = `${y}-01-01`
      endDate = `${y + 1}-01-01`
    }

    const allProfileTxns = await adapter.listTransactions()
    const tagId = tagIdFromQuery(query)
    const profileTxns = await filterTransactionsByTag(allProfileTxns, tagId)
    const nettedTxns = await filterTransactionsByTag(
      excludeInternalTransferPairs(allProfileTxns, adapter.getCurrentProfileIds()),
      tagId
    )
    const cats = await adapter.listCategories()
    const includeExcluded = includeExcludedFromQuery(query)
    const excludedIds = excludedCategoryIds(cats)
    const periodTxns = profileTxns.filter((t) => t.date >= startDate && t.date < endDate)
    const nettedPeriodTxns = nettedTxns.filter((t) => t.date >= startDate && t.date < endDate)
    const visiblePeriodTxns = filterExcludedTransactions(
      nettedPeriodTxns,
      excludedIds,
      includeExcluded
    )

    const income = visiblePeriodTxns
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
    const expense = visiblePeriodTxns
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
    const transfer = visiblePeriodTxns
      .filter((t) => t.type === 'transfer')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)

    // What the period is compared with, as the Worker does (shared/periodComparison.ts): a running
    // month or year with the same days of the one before, a finished one whole, one that has not
    // started with nothing.
    const comparison = periodComparison(
      m ? 'month' : 'year',
      { from: startDate, to: addDays(endDate, -1) },
      localToday()
    )
    // Exclusive end, as the reads here count it.
    const prevStart = comparison?.previous.from ?? startDate
    const prevEnd = comparison ? addDays(comparison.previous.to, 1) : startDate

    const prevTxns = filterExcludedTransactions(
      nettedTxns.filter((t) => t.date >= prevStart && t.date < prevEnd),
      excludedIds,
      includeExcluded
    )
    const prevIncome = prevTxns
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
    const prevExpense = prevTxns
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)

    // YTD
    const ytdStart = `${y}-01-01`
    const ytdTxns = filterExcludedTransactions(
      nettedTxns.filter((t) => t.date >= ytdStart),
      excludedIds,
      includeExcluded
    )
    const ytdIncome = ytdTxns
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)
    const ytdExpense = ytdTxns
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + getAmount(t as unknown as Record<string, unknown>), 0)

    // Recent
    const recent = [...periodTxns]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .slice(0, 10)

    const dataScope = computeLocalDataScope(cats, nettedPeriodTxns, includeExcluded)

    return json({
      summary: { income, expense, transfer, balance: income - expense },
      prevSummary: { income: prevIncome, expense: prevExpense },
      recent,
      ytd: { income: ytdIncome, expense: ytdExpense, net: ytdIncome - ytdExpense },
      month: m ? `${y}-${String(m).padStart(2, '0')}` : String(y),
      comparedWith: comparison ? { ...comparison.previous, partial: comparison.partial } : null,
      currency: 'EUR',
      ...(dataScope ? { dataScope } : {}),
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function dashboardCharts(query: URLSearchParams): Promise<Response> {
  try {
    const monthsCount = parseInt(query.get('months')!) || 12
    const endDate = new Date()
    // The 1st of the first month. setMonth() before setDate(1) overflowed on the 29th to the 31st:
    // on 31 October, twelve months back from the 31st is 31 November, which is 1 December.
    const startDate = new Date(endDate.getFullYear(), endDate.getMonth() - monthsCount + 1, 1)
    // Both ends on the person's calendar. toISOString() gives the UTC date: east of UTC the range
    // ended yesterday for the first hours of every day and began on the last day of the month
    // before (local midnight on the 1st is still the day before in UTC); west of UTC it ran into
    // tomorrow every evening.
    // The period a chart shows (the Dashboard's chartWindow) replaces the months up to today, as on
    // the Worker: with 2025 picked, the bars are 2025's.
    const iso = /^\d{4}-\d{2}-\d{2}$/
    const from = query.get('from') ?? ''
    const to = query.get('to') ?? ''
    const window = iso.test(from) && iso.test(to) && from <= to ? { from, to } : null
    const startStr = window?.from ?? localToday(startDate)
    const endStr = window?.to ?? localToday(endDate)

    const tagId = tagIdFromQuery(query)
    const allTxns = await filterTransactionsByTag(
      excludeInternalTransferPairs(
        await adapter.listTransactions(),
        adapter.getCurrentProfileIds()
      ),
      tagId
    )
    const rangeTxns = allTxns.filter((t) => t.date >= startStr && t.date <= endStr)

    const cats = await adapter.listCategories()
    const includeExcluded = includeExcludedFromQuery(query)
    const excludedIds = excludedCategoryIds(cats)
    const visibleRangeTxns = filterExcludedTransactions(rangeTxns, excludedIds, includeExcluded)

    // Monthly cash flow: a bar for every month of the window, as the Worker gives, those with no
    // rows too.
    const monthlyMap: Record<string, { month: string; income: number; expense: number }> = {}
    for (const mo of monthsSpanned(startStr, endStr))
      monthlyMap[mo] = { month: mo, income: 0, expense: 0 }
    for (const t of visibleRangeTxns.filter((t) => t.type === 'income' || t.type === 'expense')) {
      const mo = t.date.substring(0, 7)
      if (!monthlyMap[mo]) monthlyMap[mo] = { month: mo, income: 0, expense: 0 }
      if (t.type === 'income')
        monthlyMap[mo].income += getAmount(t as unknown as Record<string, unknown>)
      if (t.type === 'expense')
        monthlyMap[mo].expense += getAmount(t as unknown as Record<string, unknown>)
    }
    const monthly = Object.values(monthlyMap).sort((a, b) => a.month.localeCompare(b.month))

    let running = 0
    const cashFlow = monthly.map((m) => {
      running += m.income - m.expense
      return { ...m, cumulative: running }
    })

    // Get currency
    const settings = await adapter.getSettings()
    const currency =
      (settings as Record<string, unknown>).local_currency ||
      (settings as Record<string, unknown>).currency ||
      'EUR'

    const dataScope = computeLocalDataScope(cats, rangeTxns, includeExcluded)

    return json({ monthly, cashFlow, currency, ...(dataScope ? { dataScope } : {}) })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function dashboardNetWorth(query?: URLSearchParams): Promise<Response> {
  // How many of the timeline's months to answer, counted back from the latest: the Worker's rule.
  const asked = query?.get('months') ?? null
  const months = asked === null ? null : Number(asked)
  if (months !== null && (!Number.isInteger(months) || months < 1)) {
    return json({ error: 'months must be a number of months' }, 400)
  }
  try {
    // Net worth and its parts (shared/netWorth.ts), as the Worker answers them. `parts=1`: the
    // parts and the rows alone, with no timeline and no transaction read, as on the Worker.
    const partsOnly = query?.get('parts') === '1'
    const today = localToday()
    const worth = await loadLocalNetWorth({ history: !partsOnly })
    const accts = await adapter.listAccounts()
    const money = moneyToday(accts)
    const parts = worth.book.on(today, money)
    const lines = worth.book.lines(today)
    if (partsOnly) {
      return json({
        totalNetWorth: parts.total,
        money: parts.money,
        property: parts.property,
        loans: parts.loans,
        leftOut: parts.leftOut,
        accounts: accts,
        propertyLines: lines.properties,
        loanLines: largestOwedFirst(
          lines.loans.map((line, i) => ({ ...line, profile_id: worth.loans[i].profile_id }))
        ),
        asksForHome: lines.asksForHome,
        timeline: [],
      })
    }

    // Monthly net flow from all transactions
    const rawProfileTxns = await adapter.listTransactions()
    const allTxns = excludeInternalTransferPairs(rawProfileTxns, adapter.getCurrentProfileIds())
    const profileTxns = allTxns.filter((t) => t.type === 'income' || t.type === 'expense')
    const monthlyMap: Record<string, { month: string; net: number }> = {}
    for (const t of profileTxns) {
      const mo = t.date.substring(0, 7)
      if (!monthlyMap[mo]) monthlyMap[mo] = { month: mo, net: 0 }
      const amt = getAmount(t as unknown as Record<string, unknown>)
      monthlyMap[mo].net += t.type === 'income' ? amt : -amt
    }

    const sortedMonths = Object.keys(monthlyMap).sort()
    const totalNet = Object.values(monthlyMap).reduce((s, m) => s + m.net, 0)
    // Only money is walked back through the entries; property and loans add their own value at
    // each month's end.
    const opening = money - totalNet

    let balance = opening
    const timeline = sortedMonths.map((mo) => {
      balance += monthlyMap[mo].net
      const beyond = worth.book.beyondMoney(monthPointDay(mo, today))
      return {
        month: mo,
        balance: Math.round((balance + beyond) * 100) / 100,
        netChange: Math.round(monthlyMap[mo].net * 100) / 100,
      }
    })

    const peopleLoans = await computeLocalPeopleLoansNetWorth(adapter.getCurrentProfileIds(), {
      txns: rawProfileTxns as unknown as Record<string, unknown>[],
    })

    return json({
      totalNetWorth: parts.total,
      money: parts.money,
      property: parts.property,
      loans: parts.loans,
      leftOut: parts.leftOut,
      accounts: accts,
      propertyLines: lines.properties,
      loanLines: largestOwedFirst(
        lines.loans.map((line, i) => ({ ...line, profile_id: worth.loans[i].profile_id }))
      ),
      asksForHome: lines.asksForHome,
      timeline: months === null ? timeline : timeline.slice(-months),
      ...(peopleLoans ? { peopleLoans } : {}),
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

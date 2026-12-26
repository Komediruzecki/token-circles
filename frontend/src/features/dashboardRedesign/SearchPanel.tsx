import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { isExcludedCategory } from '../../../../shared/dataScope'
import {
  fuzzyScoreFields,
  highlightMatches,
  normalizeSearchText,
} from '../../../../shared/fuzzySearch'
import { compareText, formatPercent } from '../../../../shared/i18n/format'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import BadgeMedallion from '../../components/BadgeMedallion'
import { getCategorySvg } from '../../components/CategoryIcon'
import { knownAccountType } from '../../core/accountTypes'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { snapshot, unlocks } from '../../core/achievementsStore'
import {
  api,
  apiGet,
  formatCurrency,
  formatDate,
  formatWholeCurrency,
  getLocalCurrency,
} from '../../core/api'
import { activeProfileId } from '../../core/apiProfileScope'
import { setPage } from '../../core/appStore'
import { categoryColour } from '../../core/categoryColour'
import { PAGES } from '../../core/pages.messages'
import { usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { frequencyLabel } from '../../core/subscriptionMath'
import { toRange, toYYYYMM } from '../../utils/period'
import BrandGlyph from '../BrandGlyph'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import { matchBrand } from '../subscriptionBrands'
import { SEARCH } from './search.messages'
import styles from './SearchPanel.module.css'
import type { SearchField } from '../../../../shared/fuzzySearch'
import type { AchievementId } from '../../core/achievements/definitions'
import type * as Models from '../../types/models'
import type { BillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import type { DashboardFocus } from './dashboardFocus'

export type SearchScope =
  'all' | 'categories' | 'transactions' | 'bills' | 'loans' | 'accounts' | 'goals' | 'badges'

export interface SearchPanelProps {
  focus: DashboardFocus
  activePage?: string
  onSelectFocus: (focus: DashboardFocus) => void
  onClose: () => void
  /**
   * Opens a bill result in the bill editor. The host makes it and draws its dialog, which outlives
   * this panel: the panel closes as the editor opens. Without one, a bill goes to Subscriptions.
   */
  billEditor?: BillEditorLauncher
}

/**
 * What the search reads of an entry. The badges' snapshot holds this much of each
 * (core/achievementsStore.ts), so the panel can search them before its own read answers.
 */
type SearchedEntry = Pick<
  Models.TransactionEssential,
  | 'id'
  | 'date'
  | 'type'
  | 'amount'
  | 'category_id'
  | 'description'
  | 'beneficiary'
  | 'payor'
  | 'notes'
> & { category_name?: string | null }

interface SearchCategory {
  id: number
  name: string
  type?: string
  color?: string
  icon?: string | null
  kind?: string | null
  exclude_from_totals?: unknown
}

interface CategoryBudgetReadout {
  allocated: number
  spent: number
}

interface SearchRecord {
  id: string
  kind?: 'category'
  scope: Exclude<SearchScope, 'all'> | 'pages'
  /** What it is, in front of what it says of itself. A category has a card of its own instead. */
  groupLabel?: string
  title: string
  subtitle: string
  amountText?: string
  amountTone?: 'income' | 'expense' | 'neutral'
  iconKind: 'category' | 'brand' | 'badge' | 'account' | 'loan' | 'goal' | 'page'
  iconKey?: string
  iconName?: string | null
  categoryId?: number
  categoryColor?: string
  allocated?: number
  spent?: number
  isExpense?: boolean
  /** An expense category Budgets has a row for: one kept out of totals has none. */
  takesBudget?: boolean
  badgeId?: AchievementId
  badgeLit?: boolean
  fields: SearchField[]
  /** Selecting it opens a dialog (a bill in the editor). */
  opensDialog?: boolean
  onSelect: () => void
}

/** Dashboard's views and the pages that a search finds, in the order they are listed. */
const VIEWS_FOUND = ['spending', 'subscriptions', 'wealth', 'progress'] as const
const PAGES_FOUND = [
  ...(['transactions', 'budgets', 'bills', 'loans', 'accounts', 'goals', 'analytics'] as const),
  ...(['retirement', 'portfolio', 'import', 'transferReviews', 'people', 'settings'] as const),
]
const SCOPES: readonly SearchScope[] = [
  ...([
    'all',
    'categories',
    'transactions',
    'bills',
    'loans',
    'accounts',
    'goals',
    'badges',
  ] as const),
]

const RECENT_SEARCH_PREFIX = 'dashboard_recent_searches_v1:'
const MAX_RECENT = 4
const MAX_RESULTS = 20

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
const percent = (of: number) => formatPercent(of, { useGrouping: false })
const wholeMoney = (amount: number) => formatWholeCurrency(amount, getLocalCurrency())

function loadRecentQueries(): string[] {
  try {
    const raw = localStorage.getItem(`${RECENT_SEARCH_PREFIX}${activeProfileId() || 0}`)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
    }
  } catch {
    /* ignore storage errors */
  }
  return []
}

function saveRecentQuery(q: string): string[] {
  const clean = q.trim()
  if (clean.length < 2) return loadRecentQueries()
  const next = [
    clean,
    ...loadRecentQueries().filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, MAX_RECENT)
  try {
    localStorage.setItem(`${RECENT_SEARCH_PREFIX}${activeProfileId() || 0}`, JSON.stringify(next))
  } catch {
    /* ignore storage quota */
  }
  return next
}

function renderHighlighted(query: string, text: string) {
  const segments = highlightMatches(query, text)
  return (
    <For each={segments}>
      {(seg) => (seg.hit ? <mark class={styles.matchMark}>{seg.text}</mark> : seg.text)}
    </For>
  )
}

function renderResultIcon(rec: SearchRecord) {
  if (rec.iconKind === 'badge' && rec.badgeId) {
    return (
      <BadgeMedallion id={rec.badgeId} size={26} lit={Boolean(rec.badgeLit)} label={rec.title} />
    )
  }
  if (rec.iconKind === 'brand') {
    const brand = matchBrand(rec.iconKey ?? rec.title)
    if (brand.displayName) {
      return (
        <span class={styles.iconCircle} aria-hidden="true">
          <BrandGlyph brand={brand} class={styles.brandGlyph} />
        </span>
      )
    }
    return (
      <span class={styles.iconCircle} aria-hidden="true">
        {getCategorySvg(rec.iconKey ?? rec.title, 15)}
      </span>
    )
  }
  if (rec.iconKind === 'category') {
    return (
      <span class={styles.iconCircle} aria-hidden="true">
        {getCategorySvg(rec.iconKey ?? rec.title, 15)}
      </span>
    )
  }
  if (rec.iconKind === 'loan') {
    return (
      <span class={styles.iconCircle} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15">
          <path
            d="M3 10h18M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2zm3 8h4"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </span>
    )
  }
  if (rec.iconKind === 'account') {
    return (
      <span class={styles.iconCircle} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15">
          <path
            d="M3 9l9-6 9 6M4 10v9h16v-9M9 19v-6h6v6"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    )
  }
  if (rec.iconKind === 'goal') {
    return (
      <span class={styles.iconCircle} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
      </span>
    )
  }
  return (
    <span class={styles.iconCircle} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="15" height="15">
        <path
          d="M5 12h14m-6-6l6 6-6 6"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  )
}

function focusBoostScope(focus: DashboardFocus, activePage?: string): SearchScope | null {
  if (activePage && activePage !== 'dashboard') {
    if (activePage === 'accounts' || activePage === 'portfolio') return 'accounts'
    if (activePage === 'budgets' || activePage === 'categories') return 'categories'
    if (activePage === 'transactions' || activePage === 'counterparties') return 'transactions'
    if (activePage === 'bills') return 'bills'
    if (activePage === 'loans') return 'loans'
    if (activePage === 'goals') return 'goals'
    if (activePage === 'progress') return 'badges'
  }
  if (focus === 'subscriptions') return 'bills'
  if (focus === 'wealth') return 'accounts'
  if (focus === 'progress') return 'badges'
  if (focus === 'spending') return 'transactions'
  return null
}

export default function SearchPanel(props: SearchPanelProps) {
  const { period } = usePeriod()
  let inputRef: HTMLInputElement | undefined
  const optionRefs: HTMLElement[] = []

  const [query, setQuery] = createSignal('')
  const [scope, setScope] = createSignal<SearchScope>('all')
  const [activeIndex, setActiveIndex] = createSignal(0)
  const [recentQueries, setRecentQueries] = createSignal<string[]>(loadRecentQueries())
  const [loading, setLoading] = createSignal(false)
  /** A read failed: with nothing found, the records may be there and not here. */
  const [unread, setUnread] = createSignal(false)

  // Live index datasets: start from achievementsStore snapshot if available, then hydrate fresh.
  const snap = snapshot()
  const [transactions, setTransactions] = createSignal<SearchedEntry[]>(snap?.transactions ?? [])
  const [bills, setBills] = createSignal<Models.Bill[]>(snap?.bills ?? [])
  const [recurring, setRecurring] = createSignal<Models.RecurringTransaction[]>([])
  // The snapshot's loans carry what the amortisation needs, not where the loan stands today
  // (remaining_balance and current_rate are the list route's): those rows show no figure until the
  // list is in.
  const [loans, setLoans] = createSignal<
    Array<
      { id: number; name: string } & Partial<
        Pick<Models.Loan, 'remaining_balance' | 'current_rate'>
      >
    >
  >(snap?.loans ?? [])
  const [accounts, setAccounts] = createSignal<Models.Account[]>(snap?.accounts ?? [])
  const [goals, setGoals] = createSignal<
    Array<{
      id?: number
      name?: string
      target_amount: number
      current_amount: number
      notes?: string | null
    }>
  >(snap?.goals ?? [])
  const [categories, setCategories] = createSignal<SearchCategory[]>(snap?.categories ?? [])
  const [categoryBudgets, setCategoryBudgets] = createSignal<Map<number, CategoryBudgetReadout>>(
    new Map()
  )

  const readRecords = () => {
    const hasSeed =
      transactions().length > 0 ||
      bills().length > 0 ||
      accounts().length > 0 ||
      categories().length > 0
    if (!hasSeed || unread()) setLoading(true)
    setUnread(false)

    const budgetMonth = toYYYYMM(period())

    void Promise.allSettled([
      api.getTransactions({ limit: 500 }),
      api.getBills(),
      api.getRecurring(),
      api.getLoans(),
      api.getAccounts(),
      api.getGoals(),
      api.getCategories(),
      apiGet<Models.ZeroBasedResponse>(
        `/api/budgets/zero-based?month=${encodeURIComponent(budgetMonth)}`
      ),
    ]).then((answers) => {
      const [txRes, billRes, recRes, loanRes, accRes, goalRes, catRes, budgetRes] = answers
      if (txRes.status === 'fulfilled') {
        const raw = txRes.value as unknown
        const rows = Array.isArray(raw)
          ? (raw as Models.Transaction[])
          : Array.isArray((raw as { rows?: Models.Transaction[] })?.rows)
            ? (raw as { rows: Models.Transaction[] }).rows
            : []
        setTransactions(rows)
      }
      if (billRes.status === 'fulfilled' && Array.isArray(billRes.value)) setBills(billRes.value)
      if (recRes.status === 'fulfilled' && Array.isArray(recRes.value)) setRecurring(recRes.value)
      if (loanRes.status === 'fulfilled' && Array.isArray(loanRes.value)) setLoans(loanRes.value)
      if (accRes.status === 'fulfilled' && Array.isArray(accRes.value)) setAccounts(accRes.value)
      if (goalRes.status === 'fulfilled' && Array.isArray(goalRes.value)) setGoals(goalRes.value)

      const loadedCats: SearchCategory[] =
        catRes.status === 'fulfilled' && Array.isArray(catRes.value) ? catRes.value : categories()

      if (budgetRes.status === 'fulfilled' && budgetRes.value) {
        const rawAlloc = (budgetRes.value.allocations ?? budgetRes.value.categories ?? []) as Array<
          Models.ZeroBasedAllocation & {
            category_icon?: string | null
          }
        >
        const nextBudgets = new Map<number, CategoryBudgetReadout>()
        const seenIds = new Set(loadedCats.map((c) => c.id))
        const extraCats: SearchCategory[] = []
        for (const item of rawAlloc) {
          if (typeof item.category_id !== 'number') continue
          nextBudgets.set(item.category_id, {
            allocated: item.amount || item.allocated || 0,
            spent: item.spent || 0,
          })
          if (!seenIds.has(item.category_id) && item.category_name) {
            seenIds.add(item.category_id)
            extraCats.push({
              id: item.category_id,
              name: item.category_name,
              type: 'expense',
              color: item.category_color,
              icon: item.category_icon ?? null,
            })
          }
        }
        setCategoryBudgets(nextBudgets)
        if (
          extraCats.length > 0 ||
          (catRes.status === 'fulfilled' && Array.isArray(catRes.value))
        ) {
          setCategories([...loadedCats, ...extraCats])
        }
      } else if (catRes.status === 'fulfilled' && Array.isArray(catRes.value)) {
        setCategories(catRes.value)
      }

      setUnread(answers.some((answer) => answer.status === 'rejected'))
      setLoading(false)
    })
  }

  onMount(() => {
    inputRef?.focus()
    if (!activeIsTotalsOnly()) readRecords()
  })

  const categoryNameMap = createMemo(() => {
    const map = new Map<number, string>()
    for (const c of categories()) map.set(c.id, c.name)
    return map
  })

  const earnedMap = createMemo(() => {
    const map = new Map<AchievementId, string>()
    for (const u of unlocks()) map.set(u.id, u.earnedOn)
    return map
  })

  const navigatePage = (page: Models.PageName, hash?: string) => {
    window.location.hash = hash ?? `#${page}`
    setPage(page)
    props.onClose()
  }

  const recordRecentQuery = () => {
    const q = query().trim()
    if (q) setRecentQueries(saveRecentQuery(q))
  }

  const jumpToCategoryBudget = (categoryId: number) => {
    recordRecentQuery()
    navigatePage('budgets', `#budgets?focusCategory=${categoryId}`)
  }

  const jumpToCategoryEntries = (categoryId: number) => {
    recordRecentQuery()
    const current = period()
    const { from, to } = toRange(current)
    const hash = buildTransactionFilterHash(
      current.preset === 'all' ? { categoryId, period: 'all' } : { categoryId, from, to }
    )
    navigatePage('transactions', hash)
  }

  const allRecords = createMemo<SearchRecord[]>(() => {
    const records: SearchRecord[] = []
    const catMap = categoryNameMap()
    const budgetMap = categoryBudgets()
    const totalsOnly = activeIsTotalsOnly()
    const readOnly = activeIsReadOnly()

    if (!totalsOnly) {
      // Categories (with live monthly budget & spend readout + direct Budgets/Entries actions)
      for (const cat of categories()) {
        const isExpense = cat.type !== 'income' && cat.type !== 'transfer' && cat.type !== 'account'
        const takesBudget = isExpense && !isExcludedCategory(cat)
        const budget = budgetMap.get(cat.id)
        const allocated = budget?.allocated ?? 0
        const spent = budget?.spent ?? 0
        const pct = allocated > 0 ? Math.round((spent / allocated) * 100) : 0
        const subtitle = !isExpense
          ? spent > 0
            ? SEARCH.incomeWith({ amount: wholeMoney(spent) })
            : SEARCH.income
          : !takesBudget
            ? SEARCH.excluded
            : allocated > 0
              ? SEARCH.used({
                  spent: wholeMoney(spent),
                  limit: wholeMoney(allocated),
                  percent: percent(pct),
                })
              : SEARCH.noLimit({ spent: wholeMoney(spent) })

        records.push({
          id: `cat:${cat.id}`,
          kind: 'category',
          scope: 'categories',
          title: cat.name,
          subtitle,
          iconKind: 'category',
          iconKey: cat.name,
          iconName: cat.icon ?? null,
          categoryId: cat.id,
          categoryColor: cat.color,
          allocated,
          spent,
          isExpense,
          takesBudget,
          fields: [
            { text: cat.name, weight: 1.3 },
            { text: cat.kind ?? '', weight: 0.85 },
            {
              text: SEARCH.finds(
                takesBudget ? 'category' : isExpense ? 'excludedCategory' : 'incomeCategory'
              ),
              weight: 0.7,
            },
          ],
          onSelect: () => {
            if (takesBudget && !readOnly) {
              jumpToCategoryBudget(cat.id)
            } else {
              jumpToCategoryEntries(cat.id)
            }
          },
        })
      }

      // Transactions (most recent first, capped at 500)
      const sortedTx = [...transactions()]
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        .slice(0, 500)
      for (const tx of sortedTx) {
        const catName =
          tx.category_name ?? (tx.category_id ? catMap.get(tx.category_id) : undefined) ?? ''
        const title = tx.description || catName || SEARCH.transaction
        const absAmt = Math.abs(tx.amount)
        const formattedAmt = money(absAmt)
        const seenParts = new Set<string>([title.trim().toLowerCase()])
        const subtitleParts: string[] = []
        for (const rawPart of [catName, formatDate(tx.date), tx.beneficiary || tx.payor]) {
          const part = (rawPart ?? '').trim()
          if (!part) continue
          const key = part.toLowerCase()
          if (seenParts.has(key)) continue
          seenParts.add(key)
          subtitleParts.push(part)
        }
        records.push({
          id: `tx:${tx.id}`,
          scope: 'transactions',
          groupLabel: SEARCH.group('transactions'),
          title,
          subtitle: subtitleParts.join(' · '),
          amountText: `${tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}${formattedAmt}`,
          amountTone:
            tx.type === 'income' ? 'income' : tx.type === 'expense' ? 'expense' : 'neutral',
          iconKind: 'category',
          iconKey: catName || title,
          fields: [
            { text: title, weight: 1.25 },
            { text: catName, weight: 1.0 },
            { text: tx.beneficiary || '', weight: 0.95 },
            { text: tx.payor || '', weight: 0.95 },
            { text: tx.notes || '', weight: 0.8 },
            { text: `${absAmt} ${formattedAmt}`, weight: 0.9 },
            { text: formatDate(tx.date), weight: 0.7 },
          ],
          onSelect: () => {
            const hash = buildTransactionFilterHash({
              search: tx.description || catName,
              from: tx.date,
              to: tx.date,
            })
            navigatePage('transactions', hash)
          },
        })
      }

      // Bills & subscriptions
      const seenBillNames = new Set<string>()
      for (const bill of bills()) {
        if (bill.is_active === 0 || bill.is_active === false) continue
        const key = `${bill.name.toLowerCase()}|${bill.amount}`
        seenBillNames.add(key)
        const often = frequencyLabel(bill.frequency)
        const kind = bill.type === 'subscription' ? 'subscription' : 'bill'
        const formattedAmt = money(Math.abs(bill.amount))
        records.push({
          id: `bill:${bill.id}`,
          scope: 'bills',
          groupLabel: SEARCH.group('bills'),
          title: bill.name,
          subtitle: SEARCH[kind]({ often }),
          amountText: formattedAmt,
          amountTone: 'neutral',
          iconKind: 'brand',
          iconKey: bill.name,
          fields: [
            { text: bill.name, weight: 1.3 },
            { text: SEARCH.finds(kind), weight: 0.85 },
            { text: often, weight: 0.75 },
            { text: `${Math.abs(bill.amount)} ${formattedAmt}`, weight: 0.9 },
          ],
          // A bill opens in its editor, as on the Dashboard's line (billEditorLauncher.tsx has the
          // rules: not on a profile shared View only or Totals only). Otherwise, Subscriptions.
          opensDialog: props.billEditor?.opensBill(bill) ?? false,
          onSelect: () => {
            const editor = props.billEditor
            if (editor?.opensBill(bill)) {
              props.onClose()
              editor.openBill(bill)
              return
            }
            props.onSelectFocus('subscriptions')
            props.onClose()
          },
        })
      }

      for (const rec of recurring()) {
        if (rec.type !== 'expense') continue
        const key = `${rec.description.toLowerCase()}|${rec.amount}`
        if (seenBillNames.has(key)) continue
        const formattedAmt = money(Math.abs(rec.amount))
        const often = frequencyLabel(rec.frequency)
        records.push({
          id: `rec:${rec.id}`,
          scope: 'bills',
          groupLabel: SEARCH.group('bills'),
          title: rec.description,
          subtitle: rec.category_name
            ? SEARCH.recurringIn({ often, category: rec.category_name })
            : often,
          amountText: formattedAmt,
          amountTone: 'neutral',
          iconKind: 'brand',
          iconKey: rec.description,
          fields: [
            { text: rec.description, weight: 1.25 },
            { text: rec.category_name ?? SEARCH.finds('recurring'), weight: 0.9 },
            { text: `${Math.abs(rec.amount)} ${formattedAmt}`, weight: 0.9 },
          ],
          onSelect: () => {
            props.onSelectFocus('subscriptions')
            props.onClose()
          },
        })
      }

      // Loans
      for (const loan of loans()) {
        const owed = loan.remaining_balance === undefined ? '' : money(loan.remaining_balance)
        const rate =
          loan.current_rate === undefined
            ? ''
            : formatPercent(loan.current_rate, { maximumFractionDigits: 10 })
        records.push({
          id: `loan:${loan.id}`,
          scope: 'loans',
          groupLabel: SEARCH.group('loans'),
          title: loan.name,
          subtitle: rate ? SEARCH.loanAt({ rate }) : SEARCH.loan,
          amountText: owed || undefined,
          amountTone: 'neutral',
          iconKind: 'loan',
          fields: [
            { text: loan.name, weight: 1.3 },
            { text: SEARCH.finds('loan'), weight: 0.8 },
            {
              text: `${loan.remaining_balance ?? ''} ${owed} ${rate}`,
              weight: 0.85,
            },
          ],
          onSelect: () => {
            navigatePage('loans')
          },
        })
      }

      // Accounts
      for (const acc of accounts()) {
        const formattedBal = money(acc.balance)
        const kind = SEARCH.account(knownAccountType(acc.type) ?? 'other')
        records.push({
          id: `account:${acc.id}`,
          scope: 'accounts',
          groupLabel: SEARCH.group('accounts'),
          title: acc.name,
          subtitle: kind,
          amountText: formattedBal,
          amountTone: acc.balance < 0 ? 'expense' : 'neutral',
          iconKind: 'account',
          fields: [
            { text: acc.name, weight: 1.3 },
            { text: `${kind} ${SEARCH.finds('account')}`, weight: 0.9 },
            { text: `${acc.balance} ${formattedBal}`, weight: 0.85 },
          ],
          onSelect: () => {
            navigatePage('accounts')
          },
        })
      }

      // Savings goals
      for (let i = 0; i < goals().length; i++) {
        const goal = goals()[i]!
        const title = goal.name || SEARCH.goal
        const pct =
          goal.target_amount > 0
            ? Math.min(100, Math.round((goal.current_amount / goal.target_amount) * 100))
            : 0
        const saved = { percent: percent(pct), target: money(goal.target_amount) }
        records.push({
          id: `goal:${goal.id ?? i}`,
          scope: 'goals',
          groupLabel: SEARCH.group('goals'),
          title,
          subtitle: goal.notes
            ? SEARCH.goalSavedNote({ ...saved, note: goal.notes })
            : SEARCH.goalSaved(saved),
          amountText: money(goal.current_amount),
          amountTone: 'neutral',
          iconKind: 'goal',
          fields: [
            { text: title, weight: 1.3 },
            { text: goal.notes ?? SEARCH.finds('goal'), weight: 0.85 },
            { text: `${goal.target_amount} ${goal.current_amount}`, weight: 0.8 },
          ],
          onSelect: () => {
            navigatePage('goals')
          },
        })
      }
    }

    // Achievements / Badges
    const earned = earnedMap()
    for (const def of ACHIEVEMENTS) {
      const earnedOn = earned.get(def.id)
      records.push({
        id: `badge:${def.id}`,
        scope: 'badges',
        groupLabel: SEARCH.group('badges'),
        title: def.name,
        subtitle: earnedOn
          ? SEARCH.badgeEarned({ date: formatDate(earnedOn), rule: def.rule })
          : def.rule,
        iconKind: 'badge',
        badgeId: def.id,
        badgeLit: Boolean(earnedOn),
        fields: [
          { text: def.name, weight: 1.25 },
          { text: def.rule, weight: 0.9 },
          {
            text: earnedOn
              ? `${SEARCH.finds('earnedBadge')} ${formatDate(earnedOn)}`
              : SEARCH.finds('badge'),
            weight: 0.7,
          },
        ],
        onSelect: () => {
          props.onSelectFocus('progress')
          props.onClose()
        },
      })
    }

    // The views of Dashboard and the pages
    for (const view of VIEWS_FOUND) {
      records.push({
        id: `nav:focus-${view}`,
        scope: 'pages',
        groupLabel: SEARCH.group('pages'),
        title: SEARCH.view(view),
        subtitle: SEARCH.viewAbout(view),
        iconKind: 'page',
        fields: [
          { text: SEARCH.view(view), weight: 1.15 },
          { text: SEARCH.findsView(view), weight: 0.9 },
        ],
        onSelect: () => {
          props.onSelectFocus(view)
          props.onClose()
        },
      })
    }
    for (const page of PAGES_FOUND) {
      records.push({
        id: `nav:page-${page === 'transferReviews' ? 'transfer-reviews' : page}`,
        scope: 'pages',
        groupLabel: SEARCH.group('pages'),
        title: PAGES[page],
        subtitle: SEARCH.pageAbout(page),
        iconKind: 'page',
        fields: [
          { text: PAGES[page], weight: 1.15 },
          { text: SEARCH.findsPage(page), weight: 0.9 },
        ],
        onSelect: () => {
          navigatePage(page, page === 'transferReviews' ? '#transfers-to-check' : undefined)
        },
      })
    }

    return records
  })

  const showingResults = () => query().trim().length > 0 || scope() !== 'all'

  const rankedResults = createMemo(() => {
    const q = query().trim()
    const activeScope = scope()
    if (!q) {
      if (activeScope === 'all') return []
      const pool = allRecords().filter((rec) => rec.scope === activeScope)
      if (activeScope === 'categories') {
        return [...pool]
          .sort(
            (a, b) =>
              Number(Boolean(b.isExpense)) - Number(Boolean(a.isExpense)) ||
              (b.spent ?? 0) - (a.spent ?? 0) ||
              (b.allocated ?? 0) - (a.allocated ?? 0) ||
              compareText(a.title, b.title)
          )
          .slice(0, MAX_RESULTS)
      }
      return pool.slice(0, MAX_RESULTS)
    }
    const boosted = focusBoostScope(props.focus, props.activePage)
    const pool =
      activeScope === 'all' ? allRecords() : allRecords().filter((rec) => rec.scope === activeScope)

    const scored: Array<{ record: SearchRecord; score: number; index: number }> = []
    const normQuery = normalizeSearchText(q)
    for (let i = 0; i < pool.length; i++) {
      const rec = pool[i]!
      let score = fuzzyScoreFields(q, rec.fields)
      if (score <= 0) continue
      // Contextual tie-breaker boost when the user is searching from a matching focus preset.
      if (activeScope === 'all' && boosted && rec.scope === boosted) {
        score += 0.06
      }
      // Exact/prefix category matches surface above individual transactions in All scope.
      if (activeScope === 'all' && rec.kind === 'category') {
        const normTitle = normalizeSearchText(rec.title)
        if (normTitle === normQuery || normTitle.startsWith(normQuery)) {
          score += 0.14
        }
      }
      scored.push({ record: rec, score, index: i })
    }
    scored.sort((a, b) => b.score - a.score || a.index - b.index)
    return scored.slice(0, MAX_RESULTS).map((entry) => entry.record)
  })

  createEffect(() => {
    rankedResults()
    setActiveIndex(0)
  })

  const runResult = (rec: SearchRecord) => {
    const q = query().trim()
    if (q) setRecentQueries(saveRecentQuery(q))
    rec.onSelect()
  }

  const openFullTransactionsSearch = () => {
    const q = query().trim()
    if (q) setRecentQueries(saveRecentQuery(q))
    const hash = buildTransactionFilterHash({ search: q, period: 'all' })
    navigatePage('transactions', hash)
  }

  const handleInputKeyDown = (e: KeyboardEvent) => {
    const results = rankedResults()
    if (e.key === 'ArrowDown') {
      if (results.length === 0) return
      e.preventDefault()
      const next = (activeIndex() + 1) % results.length
      setActiveIndex(next)
      optionRefs[next]?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (e.key === 'ArrowUp') {
      if (results.length === 0) return
      e.preventDefault()
      const next = (activeIndex() - 1 + results.length) % results.length
      setActiveIndex(next)
      optionRefs[next]?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter') {
      const active = results[activeIndex()]
      if (active) {
        e.preventDefault()
        runResult(active)
      } else if (query().trim()) {
        e.preventDefault()
        openFullTransactionsSearch()
      }
      return
    }
    if (e.key === 'Escape' && query().trim().length > 0) {
      e.preventDefault()
      e.stopPropagation()
      setQuery('')
    }
  }

  return (
    <div class={styles.wrap} data-test-id="search-panel-body">
      <div class={styles.inputWrap}>
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          class={styles.searchIcon}
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
          <path
            d="M20 20l-3.8-3.8"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        <input
          ref={inputRef}
          type="search"
          class={styles.input}
          value={query()}
          placeholder={SEARCH.hint}
          aria-label={SEARCH.field}
          aria-controls="dashboard-search-results"
          aria-activedescendant={
            rankedResults()[activeIndex()]
              ? `search-opt-${rankedResults()[activeIndex()]!.id}`
              : undefined
          }
          data-test-id="dashboard-search-input"
          autocomplete="off"
          spellcheck={false}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
          }}
          onKeyDown={handleInputKeyDown}
        />
        <Show when={query().trim().length > 0}>
          <button
            type="button"
            class={styles.clearBtn}
            aria-label={SEARCH.clear}
            data-test-id="dashboard-search-clear"
            onClick={() => {
              setQuery('')
              inputRef?.focus()
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </Show>
      </div>

      <div class={styles.scopeRow} role="group" aria-label={SEARCH.scopes}>
        <For each={SCOPES}>
          {(id) => (
            <button
              type="button"
              class={styles.scopeChip}
              classList={{ [styles.scopeChipActive]: scope() === id }}
              aria-pressed={scope() === id}
              data-test-id={`search-scope-${id}`}
              onClick={() => {
                setScope(id)
                inputRef?.focus()
              }}
            >
              {SEARCH.scope(id)}
            </button>
          )}
        </For>
      </div>

      <Show when={activeIsTotalsOnly()}>
        <p class={styles.scopeNote}>{SEARCH.totalsOnly}</p>
      </Show>

      <Show
        when={showingResults()}
        fallback={
          <div class={styles.idleWrap} data-test-id="dashboard-search-idle">
            <Show when={recentQueries().length > 0}>
              <div class={styles.idleSection}>
                <div class={styles.sectionLabel}>{SEARCH.recent}</div>
                <div class={styles.recentRow}>
                  <For each={recentQueries()}>
                    {(term) => (
                      <button
                        type="button"
                        class={styles.recentChip}
                        onClick={() => {
                          setQuery(term)
                          inputRef?.focus()
                        }}
                      >
                        {term}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            <div class={styles.idleSection}>
              <div class={styles.sectionLabel}>{SEARCH.jump}</div>
              <div class={styles.quickGrid}>
                <button
                  type="button"
                  class={styles.quickBtn}
                  onClick={() => {
                    navigatePage('transactions')
                  }}
                >
                  {PAGES.transactions}
                </button>
                <button
                  type="button"
                  class={styles.quickBtn}
                  onClick={() => {
                    props.onSelectFocus('subscriptions')
                    props.onClose()
                  }}
                >
                  {SEARCH.subscriptions}
                </button>
                <button
                  type="button"
                  class={styles.quickBtn}
                  onClick={() => {
                    navigatePage('loans')
                  }}
                >
                  {PAGES.loans}
                </button>
                <button
                  type="button"
                  class={styles.quickBtn}
                  onClick={() => {
                    props.onSelectFocus('progress')
                    props.onClose()
                  }}
                >
                  {SEARCH.scope('badges')}
                </button>
              </div>
            </div>
          </div>
        }
      >
        <Show
          when={!loading() || rankedResults().length > 0}
          fallback={<p class={styles.hintText}>{SEARCH.loading}</p>}
        >
          <Show
            when={rankedResults().length > 0}
            fallback={
              <div class={styles.emptyWrap} data-test-id="dashboard-search-empty">
                <Show
                  when={!unread()}
                  fallback={
                    <DidNotLoad
                      testId="dashboard-search"
                      onRetry={readRecords}
                      focusTarget={() => inputRef}
                    >
                      {SEARCH.someNotLoaded}
                    </DidNotLoad>
                  }
                >
                  <p class={styles.emptyTitle}>
                    {query().trim().length > 0
                      ? SEARCH.noMatch({ typed: query().trim() })
                      : SEARCH.nothingHere}
                  </p>
                  <p class={styles.hintText}>
                    {query().trim().length > 0 ? SEARCH.noMatchThen : SEARCH.nothingHereThen}
                  </p>
                </Show>
                <Show when={!activeIsTotalsOnly() && query().trim().length > 0}>
                  <button
                    type="button"
                    class={styles.fullSearchBtn}
                    data-test-id="dashboard-search-open-transactions"
                    onClick={openFullTransactionsSearch}
                  >
                    {SEARCH.searchTransactions}
                  </button>
                </Show>
              </div>
            }
          >
            <div
              id="dashboard-search-results"
              class={styles.resultsList}
              role="listbox"
              aria-label={SEARCH.results}
              data-test-id="dashboard-search-results"
            >
              <For each={rankedResults()}>
                {(rec, idx) => (
                  <Show
                    when={rec.kind === 'category' ? rec.categoryId : undefined}
                    fallback={
                      <button
                        ref={(el) => {
                          optionRefs[idx()] = el
                        }}
                        id={`search-opt-${rec.id}`}
                        type="button"
                        role="option"
                        aria-selected={activeIndex() === idx()}
                        aria-haspopup={rec.opensDialog ? 'dialog' : undefined}
                        class={styles.resultRow}
                        classList={{ [styles.resultRowActive]: activeIndex() === idx() }}
                        data-test-id={`search-result-${rec.id}`}
                        onMouseEnter={() => {
                          setActiveIndex(idx())
                        }}
                        onClick={() => {
                          runResult(rec)
                        }}
                      >
                        {renderResultIcon(rec)}
                        <span class={styles.resultCopy}>
                          <span class={styles.resultTitle}>
                            {renderHighlighted(query(), rec.title)}
                          </span>
                          <span class={styles.resultSub}>
                            <span class={styles.resultGroup}>{rec.groupLabel}</span>
                            <Show when={rec.subtitle}>
                              <span> · {renderHighlighted(query(), rec.subtitle)}</span>
                            </Show>
                          </span>
                        </span>
                        <Show when={rec.amountText}>
                          {(amt) => (
                            <span
                              class={styles.resultAmount}
                              classList={{
                                [styles.amountIncome]: rec.amountTone === 'income',
                                [styles.amountExpense]: rec.amountTone === 'expense',
                              }}
                            >
                              {amt()}
                            </span>
                          )}
                        </Show>
                      </button>
                    }
                  >
                    {(catId) => {
                      const allocated = rec.allocated ?? 0
                      const spent = rec.spent ?? 0
                      const hasLimit = Boolean(rec.isExpense && allocated > 0)
                      const barPct = hasLimit
                        ? Math.min(100, Math.max(0, Math.round((spent / allocated) * 100)))
                        : 0
                      const isOver = hasLimit && spent > allocated
                      return (
                        <div
                          ref={(el) => {
                            optionRefs[idx()] = el
                          }}
                          id={`search-opt-${rec.id}`}
                          role="option"
                          tabIndex={-1}
                          aria-selected={activeIndex() === idx()}
                          class={styles.categoryCard}
                          classList={{ [styles.categoryCardActive]: activeIndex() === idx() }}
                          data-test-id={`search-category-${catId()}`}
                          onMouseEnter={() => {
                            setActiveIndex(idx())
                          }}
                          onClick={() => {
                            runResult(rec)
                          }}
                        >
                          <div class={styles.categoryCardTop}>
                            <div class={styles.categoryCardLead}>
                              <span
                                class={styles.categoryIconCircle}
                                style={
                                  rec.categoryColor
                                    ? { '--cat-accent': categoryColour(rec.categoryColor) }
                                    : undefined
                                }
                                aria-hidden="true"
                              >
                                {getCategorySvg(rec.title, 15, rec.iconName ?? null)}
                              </span>
                              <div class={styles.categoryCardCopy}>
                                <span
                                  class={styles.resultTitle}
                                  data-test-id="search-category-title"
                                >
                                  {renderHighlighted(query(), rec.title)}
                                </span>
                                <span class={styles.categoryCardSub}>{rec.subtitle}</span>
                              </div>
                            </div>

                            <div class={styles.categoryCardActions}>
                              <Show when={rec.takesBudget && !activeIsReadOnly()}>
                                <button
                                  type="button"
                                  class={styles.quickJumpPrimary}
                                  data-test-id={`search-set-budget-${catId()}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    jumpToCategoryBudget(catId())
                                  }}
                                >
                                  {SEARCH.setBudget}
                                </button>
                              </Show>
                              <button
                                type="button"
                                class={styles.quickJumpGhost}
                                data-test-id={`search-category-entries-${catId()}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  jumpToCategoryEntries(catId())
                                }}
                              >
                                {SEARCH.entries}
                              </button>
                            </div>
                          </div>

                          <Show when={hasLimit}>
                            <div class={styles.categoryTrack} aria-hidden="true">
                              <div
                                class={styles.categoryFill}
                                classList={{ [styles.categoryFillOver]: isOver }}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          </Show>
                        </div>
                      )
                    }}
                  </Show>
                )}
              </For>
            </div>

            <div class={styles.footerBar}>
              <span class={styles.resultCount}>
                {SEARCH.count(rankedResults().length, { n: String(rankedResults().length) })}
              </span>
              <Show when={scope() === 'categories' && !activeIsTotalsOnly()}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    navigatePage('budgets')
                  }}
                >
                  {SEARCH.openBudgets}
                </button>
              </Show>
              <Show when={scope() === 'badges'}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    props.onSelectFocus('progress')
                    props.onClose()
                  }}
                >
                  {SEARCH.allBadges}
                </button>
              </Show>
              <Show when={scope() === 'bills' && !activeIsTotalsOnly()}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    props.onSelectFocus('subscriptions')
                    props.onClose()
                  }}
                >
                  {SEARCH.openSubscriptions}
                </button>
              </Show>
              <Show when={scope() === 'loans' && !activeIsTotalsOnly()}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    navigatePage('loans')
                  }}
                >
                  {SEARCH.openLoans}
                </button>
              </Show>
              <Show when={scope() === 'accounts' && !activeIsTotalsOnly()}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    navigatePage('accounts')
                  }}
                >
                  {SEARCH.openAccounts}
                </button>
              </Show>
              <Show when={scope() === 'goals' && !activeIsTotalsOnly()}>
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={() => {
                    navigatePage('goals')
                  }}
                >
                  {SEARCH.openGoals}
                </button>
              </Show>
              <Show
                when={(scope() === 'all' || scope() === 'transactions') && !activeIsTotalsOnly()}
              >
                <button
                  type="button"
                  class={styles.footerAction}
                  onClick={openFullTransactionsSearch}
                >
                  {SEARCH.openTransactions}
                </button>
              </Show>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  )
}

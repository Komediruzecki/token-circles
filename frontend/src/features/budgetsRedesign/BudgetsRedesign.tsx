/**
 * Redesigned Budgets page.
 *
 * Matches the locked Round-2 spec while preserving every open-gate contract:
 * - Root carries data-test-id="budgets-page" and sticky header carries data-test-id="period-bar"
 *   (pinning at edge + 8 on phones when stickyPeriodBar() is enabled).
 * - Preserves usePageAdds('budgets', { allocation }) wait-until-loaded behavior and
 *   headerAddsShown() fallback button.
 * - Unified 5-cell KPI strip (Income, Allocated, Spent, Remaining, Unallocated).
 * - Allocations tab: Budget Orbit with 31-day perimeter ticks + shared-guide Spending vs budget
 *   (strictly one warm touch) + live inline editable Category allocations table + Rollover toggles.
 * - Adherence & Forecast tab: 6-month adherence line chart + month-end category forecast.
 * - Full WriteGate protection (Writable + disabled controls on View-only profiles; ViewOnlyBanner
 *   is rendered by App.tsx above RECORD_PAGES).
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from 'solid-js'
import { billsByCategory } from '../../../../shared/billsDue'
import { checkAllocation } from '../../../../shared/budgetSchema'
import { shortSymbol } from '../../../../shared/i18n/format'
import { toCents } from '../../../../shared/money'
import { getCategorySvg } from '../../components/CategoryIcon'
import {
  chartBoxClass,
  chartBoxFrameClass,
  ChartFrame,
  ChartTooltip,
  createChartBox,
  scaleX,
  scaleY,
} from '../../components/charts'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import OrbitalDivider from '../../components/OrbitalDivider'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import ProfileOwnerBadge, { profileNameOf, spansProfiles } from '../../components/ProfileOwnerBadge'
import { Writable } from '../../components/WriteGate'
import { answered } from '../../core/answered'
import {
  apiGet,
  apiHouseholdGet,
  apiPost,
  apiPut,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { isAnswerLost, plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { categoryColour } from '../../core/categoryColour'
import { entityVersion } from '../../core/dataVersions'
import { takeHashParam } from '../../core/hashRoute'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource, usePageActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, rowIsReadOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { readAmount, writeAmount } from '../../core/typedNumber'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday, monthIn, shift, stepLabel, toYYYYMM } from '../../utils/period'
import { createBudgetForm } from '../budgetForm'
import { fromSpendingToast } from '../budgetToasts'
import { copyLastMonthToast } from '../copyLastMonth'
import { dashboardBills } from '../dashboardRedesign/dashboardBills'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { BUDGETS } from './budgets.messages'
import {
  adherenceSeries as adherenceSeriesOf,
  adherenceYMax,
  allocationList,
  budgetedRows as budgetedRowsOf,
  budgetTotals,
  daysLeft as daysLeftOf,
  effectiveAllocated as effectiveAllocatedOf,
  filterAllocations,
  forecastRows as forecastRowsOf,
  isNearOrOver,
  isSettled,
  isUnbudgeted,
  maxSpend,
  monthParts as monthPartsOf,
  orbitStats as orbitStatsOf,
  paceBarPct,
  paceLead as paceLeadOf,
  perDay as perDayOf,
  rowUsage,
  todayGuidePct as todayGuidePctOf,
  warmCategoryId as warmCategoryIdOf,
  wholeMoney as wholeMoneyOf,
} from './budgetsMath'
import styles from './BudgetsRedesign.module.css'
import type { DueBill } from '../../../../shared/billsDue'
import type { TooltipEntry } from '../../components/charts'
import type { BudgetImprovement, ZeroBasedResponse } from '../../types/models'
import type { FromSpendingAnswer } from '../budgetToasts'
import type { CopyLastMonthAnswer } from '../copyLastMonth'
import type { AllocFilter, BillsOfCategory, CategoryAllocation, RawAllocation } from './budgetsMath'

type BudgetsTab = 'allocations' | 'adherence'

const BUDGETS_TABS: readonly { id: BudgetsTab; label: string }[] = [
  { id: 'allocations', label: 'Allocations' },
  { id: 'adherence', label: 'Adherence & Forecast' },
]

interface ZeroBasedSummaryRaw {
  income?: number
  total_budget?: number
  total_spent?: number
  remaining?: number
  zero_based_remaining?: number
  zeroBasedRemaining?: number
  allocations?: RawAllocation[]
  categories?: RawAllocation[]
}

interface ForecastData {
  period: string
  forecast: Array<{
    month: string
    label: string
    budget_amount: number
    predicted_spent: number
    adherence: number
    status: 'ok' | 'warning' | 'over'
    forecast_remaining: number
  }>
  total_budget: number
  avg_adherence: number
}

const wholeMoney = (amount: number) =>
  wholeMoneyOf(amount, (n) => formatCurrency(n, getLocalCurrency()))

const symbol = () => shortSymbol(getLocalCurrency())

export default function BudgetsRedesign() {
  const state = useAppState()
  const { period, setPeriod, helpers } = usePeriod()
  // Budgets are monthly. A year or a range carried over from another page opens on one month of
  // it (monthIn): the month that is today, else its last. It used to open on the month the period
  // starts in, January under a "2025" label. The arrows step months from there.
  const budgetPeriod = () => monthIn(period())
  const carriedFrom = () => (period().mode === 'month' ? null : helpers.label(period()))
  const budgetLabel = () => helpers.label(budgetPeriod())
  const step = (dir: -1 | 1) => {
    setPeriod(shift(budgetPeriod(), dir))
  }
  let headerRef: HTMLDivElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<BudgetsTab, HTMLButtonElement>> = {}
  const desktopRowRefs: Partial<Record<number, HTMLTableRowElement>> = {}
  const desktopInputRefs: Partial<Record<number, HTMLInputElement>> = {}
  const mobileRowRefs: Partial<Record<number, HTMLDivElement>> = {}
  const mobileInputRefs: Partial<Record<number, HTMLInputElement>> = {}

  const month = () => toYYYYMM(budgetPeriod())
  const budgetsShown = usePageActive('budgets')
  const [tab, setTab] = createViewChoice<BudgetsTab>('budgets.tab', 'allocations')

  // Switch back to Allocations when the guided tour highlights category allocations.
  createEffect(() => {
    if (!spotlightActive()) return
    const step = tourSteps()[spotlightStep()]
    if (step?.targetSelector === '[data-tour="budgets-allocations"]' && tab() !== 'allocations') {
      setTab('allocations')
    }
  })
  const [allocQuery, setAllocQuery] = createSignal('')
  const [allocFilter, setAllocFilter] = createSignal<AllocFilter>('all')
  const [pendingFocusCategoryId, setPendingFocusCategoryId] = createSignal<number | null>(null)
  const [focusedCategoryId, setFocusedCategoryId] = createSignal<number | null>(null)
  const [editingLimitRow, setEditingLimitRow] = createSignal<CategoryAllocation | null>(null)
  const [sheetAmount, setSheetAmount] = createSignal('')
  const [sheetSaving, setSheetSaving] = createSignal(false)
  const [orbitPickerOpen, setOrbitPickerOpen] = createSignal(false)
  const [showAllocateModal, setShowAllocateModal] = createSignal(false)
  const [copying, setCopying] = createSignal(false)
  const [draftLimits, setDraftLimits] = createSignal<Record<number, string>>({})
  const [savingRowId, setSavingRowId] = createSignal<number | null>(null)
  const [orbitTip, setOrbitTip] = createSignal<{
    title: string
    entries: TooltipEntry[]
    xPercent: number
    yPercent: number
  } | null>(null)
  const [adherenceHover, setAdherenceHover] = createSignal<number | null>(null)

  useSheetViewport(() => showAllocateModal() || editingLimitRow() !== null)

  const [budgetResource, { refetch: reloadBudgets }] = createResource(
    gatedSource('budgets', () => ({
      m: month(),
      pv: state.profileVersion,
      v: entityVersion('budgets'),
    })),
    async ({ m }) => {
      const [allocationsRes, summaryRes, forecastRes, improvementsRes] = await Promise.all([
        apiGet<ZeroBasedResponse>(`/api/budgets/zero-based?month=${m}`),
        apiGet<ZeroBasedSummaryRaw>(`/api/budgets/zero-based/summary?month=${m}`),
        apiGet<ForecastData>(`/api/budgets/forecast?month=${m}`).catch(() => null),
        apiHouseholdGet<BudgetImprovement[]>('/api/budgets/improvements?months=6').catch(
          (): BudgetImprovement[] => []
        ),
      ])

      const list = allocationList(
        allocationsRes as { allocations?: RawAllocation[]; categories?: RawAllocation[] } | null
      )

      return {
        allocations: list,
        summary: summaryRes ?? {},
        forecast: forecastRes,
        improvements: Array.isArray(improvementsRes) ? improvementsRes : [],
      }
    }
  )

  // The bills, for the month-end forecast: a bill paid is not carried forward at the month's
  // pace, and one still due counts in full (shared/billsDue.ts, shared/budgetForecast.ts). The
  // forecast and the flag wait for them: forecast without them, rent paid on the 1st read as over.
  const [billsResource, { refetch: reloadBills }] = createResource(
    gatedSource('budgets', () =>
      [state.profileVersion, entityVersion('bills'), entityVersion('transactions')].join('|')
    ),
    async (): Promise<DueBill[]> => {
      // The Activity feeds list the bills too: one request for both.
      const rows = await dashboardBills(0)
      return Array.isArray(rows) ? rows : []
    }
  )

  // Clear inline draft inputs when month or saved version changes
  createEffect(() => {
    void month()
    void entityVersion('budgets')
    setDraftLimits({})
  })

  createEffect(() => {
    if (!budgetResource.loading) {
      signalPageReady('budgets')
    }
  })

  // The month's allocations and summary are essential: when either fails the page says so
  // inline (budgets-load-error) instead of throwing to the page's error boundary, and shows no
  // figures. A retry keeps the old error until it settles: the loading state is up meanwhile, not
  // the figures of the month before. The forecast and the adherence history are extras, already
  // caught in the fetcher.
  const loaded = () => (budgetResource.error ? undefined : answered(budgetResource))
  const loadFailure = () =>
    budgetResource.state === 'errored' ? describeFailure(budgetResource.error) : null
  const loading = () => !loaded() && budgetResource.state !== 'errored'
  const allocations = () => loaded()?.allocations ?? []
  const summaryRaw = () => loaded()?.summary ?? {}
  const improvements = () => loaded()?.improvements ?? []

  // Live draft-adjusted limit for a stable server row without cloning row objects
  const effectiveAllocated = (row: CategoryAllocation): number =>
    effectiveAllocatedOf(row, draftLimits()[row.category_id])

  // Filter predicates (isNearOrOver, isUnbudgeted) read saved server row.allocated so typing into
  // an inline input never removes or unmounts the active row mid-keystroke.

  const nearCount = createMemo(() => allocations().filter(isNearOrOver).length)
  const unbudgetedCount = createMemo(() => allocations().filter(isUnbudgeted).length)

  const filteredAllocations = createMemo(() =>
    filterAllocations(allocations(), allocQuery(), allocFilter())
  )

  const activeSheetRow = createMemo(() => {
    const current = editingLimitRow()
    if (!current) return null
    return allocations().find((a) => a.category_id === current.category_id) ?? current
  })

  const openLimitSheet = (row: CategoryAllocation) => {
    setEditingLimitRow(row)
    const liveVal = effectiveAllocated(row)
    // To the cent, as Allocate opens: a stored 0.6000000000000001 reads 0.6.
    setSheetAmount(liveVal > 0 ? writeAmount(liveVal) : '0')
  }

  const nudgeSheetAmount = (delta: number) => {
    const parsed = readAmount(sheetAmount()) ?? 0
    const next = Math.max(0, Math.round((parsed + delta) * 100) / 100)
    setSheetAmount(Number.isInteger(next) ? String(next) : next.toFixed(2))
  }

  const readPendingFocusCategory = () => {
    const raw = takeHashParam('budgets', 'focusCategory')
    if (!raw) return
    const id = Number(raw)
    if (Number.isInteger(id) && id > 0) {
      setPendingFocusCategoryId(id)
    }
  }

  createEffect(() => {
    if (budgetsShown()) readPendingFocusCategory()
  })

  onMount(() => {
    readPendingFocusCategory()
    const onHash = () => {
      readPendingFocusCategory()
    }
    window.addEventListener('hashchange', onHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', onHash)
    })
  })

  let focusTimer: number | undefined
  let focusFrame: number | undefined
  onCleanup(() => {
    if (focusTimer !== undefined) window.clearTimeout(focusTimer)
    if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame)
  })

  createEffect(() => {
    const targetId = pendingFocusCategoryId()
    if (targetId === null) return
    const list = allocations()
    const match = list.find((r) => r.category_id === targetId)
    if (!match) {
      if (budgetResource.state === 'ready' || budgetResource.state === 'errored') {
        setPendingFocusCategoryId(null)
      }
      return
    }

    setPendingFocusCategoryId(null)
    setTab('allocations')
    setAllocQuery('')
    setAllocFilter('all')
    setFocusedCategoryId(targetId)

    if (focusTimer !== undefined) window.clearTimeout(focusTimer)
    focusTimer = window.setTimeout(() => {
      setFocusedCategoryId((cur) => (cur === targetId ? null : cur))
      focusTimer = undefined
    }, 2600)

    if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame)
    focusFrame = window.requestAnimationFrame(() => {
      focusFrame = undefined
      const isMobile =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 768px)').matches
      const rowEl = isMobile
        ? (mobileRowRefs[targetId] ?? desktopRowRefs[targetId])
        : (desktopRowRefs[targetId] ?? mobileRowRefs[targetId])
      const inputEl = isMobile
        ? (mobileInputRefs[targetId] ?? desktopInputRefs[targetId])
        : (desktopInputRefs[targetId] ?? mobileInputRefs[targetId])
      rowEl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      if (inputEl && !inputEl.disabled) {
        inputEl.focus()
        inputEl.select()
      }
    })
  })

  const budgetedRows = createMemo(() => budgetedRowsOf(allocations(), effectiveAllocated))

  const paceTopRows = createMemo(() => budgetedRows().slice(0, 6))
  const maxUnbudgetedSpend = createMemo(() => maxSpend(paceTopRows()))

  const monthParts = createMemo(() => monthPartsOf(month(), localToday()))

  const totals = createMemo(() =>
    budgetTotals(allocations(), effectiveAllocated, summaryRaw().income)
  )
  const incomeTotal = () => totals().income
  const allocatedTotal = () => totals().allocated
  const hasAnyBudget = () => totals().hasAnyBudget
  const spentTotal = () => totals().spent
  const remainingTotal = () => totals().remaining
  const unallocatedTotal = () => totals().unallocated

  /** Whether this month's bills could not be read: the forecast says so, with Retry. */
  const billsFailed = () =>
    month() === localToday().slice(0, 7) && billsResource.state === 'errored'

  /**
   * Each category's bills this month. Undefined while they load, when the forecast and the flag
   * wait. Null with no pace to judge by: a month that is over, or bills that could not be read,
   * when only a category over its limit is flagged. Empty for a month not begun.
   */
  const billsOfCategory = createMemo<BillsOfCategory | null | undefined>(() => {
    const today = localToday()
    const thisMonth = today.slice(0, 7)
    if (month() < thisMonth) return null
    if (month() > thisMonth) return new Map()
    if (billsResource.state === 'errored') return null
    if (billsResource.state !== 'ready' && billsResource.state !== 'refreshing') return undefined
    return billsByCategory(billsResource.latest ?? [], today)
  })

  const daysLeft = () => daysLeftOf(monthParts())
  const perDay = () => perDayOf(remainingTotal(), daysLeft())

  // Strict One Warm Touch: at most one category flagged in Spending vs budget
  const warmCategoryId = createMemo<number | null>(() => {
    const bills = billsOfCategory()
    return bills === undefined ? null : warmCategoryIdOf(budgetedRows(), effectiveAllocated, bills)
  })

  const paceLead = createMemo(() => {
    const bills = billsOfCategory()
    if (bills === undefined && hasAnyBudget()) return ''
    return paceLeadOf(budgetedRows(), effectiveAllocated, {
      hasAnyBudget: hasAnyBudget(),
      monthLabel: budgetLabel(),
      money: wholeMoney,
      bills,
    })
  })

  // With rows from more than one profile, each says whose it is, and each takes a change only
  // where its own profile does: a budget goes to the profile that owns the category.
  const multiProfile = createMemo(() => spansProfiles(allocations()))
  const rowReadOnly = (row: CategoryAllocation | null | undefined) => rowIsReadOnly(row?.profile_id)
  const allocationOf = (categoryId: number) =>
    allocations().find((a) => a.category_id === categoryId)
  /** The rows Allocate offers: those whose profile takes a change. */
  const allocatable = createMemo(() => allocations().filter((a) => !rowReadOnly(a)))
  /** A category's name in Allocate's list, with whose it is when names could repeat. */
  const allocationLabel = (row: CategoryAllocation) =>
    multiProfile()
      ? `${row.category_name} (${profileNameOf(row.profile_id) ?? 'Another profile'})`
      : row.category_name

  const allocateForm = createBudgetForm({
    month,
    nameOf: (id) => allocationOf(id)?.category_name,
    profileOf: (id) => allocationOf(id)?.profile_id,
    onSaved: () => {
      setShowAllocateModal(false)
    },
  })

  const openAllocateModal = (row: CategoryAllocation) => {
    allocateForm.open(row.category_id, row.is_budgeted && row.allocated > 0 ? row.allocated : null)
    setShowAllocateModal(true)
  }

  // OrbitAdd "Add allocation" chip contract (budgetsAddAllocationWaits.test.tsx)
  const addAllocation = () => {
    const target = allocatable().find((a) => !a.is_budgeted && a.can_allocate) ?? allocatable()[0]
    if (target) openAllocateModal(target)
    else showToast('Add an expense category first, then give it a budget here.', 'info')
  }
  const [allocationWaits, setAllocationWaits] = createSignal(false)
  createEffect(() => {
    if (!allocationWaits()) return
    const loaded = budgetResource.state
    if (!budgetsShown() || loaded === 'errored') setAllocationWaits(false)
    else if (loaded === 'ready' || loaded === 'refreshing') {
      setAllocationWaits(false)
      untrack(addAllocation)
    }
  })
  usePageAdds('budgets', {
    allocation: () => {
      const loaded = budgetResource.state
      if (loaded === 'ready' || loaded === 'refreshing') addAllocation()
      else setAllocationWaits(true)
    },
  })

  const commitInlineLimit = async (row: CategoryAllocation, rawValue: string): Promise<boolean> => {
    if (rowReadOnly(row) || savingRowId() === row.category_id) return false
    const clearDraft = () => {
      setDraftLimits((prev) => {
        if (!(row.category_id in prev)) return prev
        const next = { ...prev }
        delete next[row.category_id]
        return next
      })
    }
    const trimmed = rawValue.trim()
    const parsed = trimmed === '' ? 0 : readAmount(trimmed)
    if (parsed === null) {
      showToast('Enter a valid amount.', 'error')
      clearDraft()
      return false
    }
    const cents = toCents(parsed)
    if (cents === toCents(row.allocated)) {
      clearDraft()
      return true
    }

    const body = { category_id: row.category_id, amount: cents, period: 'monthly' }
    const check = checkAllocation(body)
    if (!check.ok) {
      const msg =
        check.fields.amount ??
        Object.values(check.fields)[0] ??
        'Budget amount must be zero or more.'
      showToast(msg, 'error')
      clearDraft()
      return false
    }

    setSavingRowId(row.category_id)
    try {
      await apiPost(`/api/budgets/allocate?month=${encodeURIComponent(month())}`, check.value, {
        profileId: row.profile_id,
      })
      showToast(
        `Set ${row.category_name} budget for ${budgetLabel()} to ${formatCurrency(cents, getLocalCurrency())}.`,
        'success'
      )
      return true
    } catch (err) {
      showToast(plainMessage(err, "Couldn't save the budget. Try again."), 'error')
      clearDraft()
      return false
    } finally {
      setSavingRowId(null)
    }
  }

  const handleSheetSave = async (e: Event) => {
    e.preventDefault()
    const row = activeSheetRow()
    if (!row || rowReadOnly(row) || sheetSaving()) return
    setSheetSaving(true)
    try {
      const ok = await commitInlineLimit(row, sheetAmount())
      if (ok) setEditingLimitRow(null)
    } finally {
      setSheetSaving(false)
    }
  }

  const toggleRollover = async (row: CategoryAllocation) => {
    if (rowReadOnly(row) || !row.budget_id) return
    setSavingRowId(row.category_id)
    try {
      await apiPut(
        `/api/budgets/${row.budget_id}/rollover`,
        { rollover_enabled: !row.rollover_enabled },
        { profileId: row.profile_id }
      )
      showToast(
        `${row.category_name} rollover turned ${!row.rollover_enabled ? 'on' : 'off'}.`,
        'success'
      )
    } catch (err) {
      showToast(plainMessage(err, "Couldn't update rollover."), 'error')
    } finally {
      setSavingRowId(null)
    }
  }

  const handleCopyLastMonth = async () => {
    if (activeIsReadOnly() || copying()) return
    setCopying(true)
    try {
      const { year, mon } = monthParts()
      const res = await apiPost<CopyLastMonthAnswer>('/api/budgets/duplicate-last', {
        year,
        month: mon,
      })
      // Saved with its answer lost, there is no count to say.
      const toast = isAnswerLost(res)
        ? { message: "Copied last month's budgets.", type: 'success' as const }
        : copyLastMonthToast(res, month())
      showToast(toast.message, toast.type)
    } catch (err) {
      showToast(plainMessage(err, "Couldn't copy last month's budgets."), 'error')
    } finally {
      setCopying(false)
    }
  }

  const handleFromSpending = async () => {
    if (activeIsReadOnly() || copying()) return
    setCopying(true)
    try {
      const { year, mon, prevLong } = monthParts()
      const res = await apiPost<FromSpendingAnswer>('/api/budgets/from-expenses', {
        year,
        month: mon,
      })
      const toast = isAnswerLost(res)
        ? { text: `Built budgets from ${prevLong} spending.`, kind: 'success' as const }
        : fromSpendingToast(res, prevLong, budgetLabel())
      showToast(toast.text, toast.kind)
    } catch (err) {
      showToast(plainMessage(err, "Couldn't build budgets from spending."), 'error')
    } finally {
      setCopying(false)
    }
  }

  // Budget Orbit SVG geometry (matches verified R2 prototype: rOut=104, rIn=82)
  const ORBIT_W = 352
  const ORBIT_H = 280
  // The orbit scales down with its card (352 units shown at 280 to 352 px), so its small text is
  // set in units that draw at 12 px or more on screen whatever the drawn width.
  const [orbitTextPx, setOrbitTextPx] = createSignal(12)
  let orbitObserver: ResizeObserver | undefined
  const observeOrbit = (el: SVGSVGElement) => {
    orbitObserver?.disconnect()
    const read = () => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setOrbitTextPx(Math.max(12, Math.ceil((12 * ORBIT_W * 10) / w) / 10))
    }
    read()
    if (typeof ResizeObserver !== 'undefined') {
      orbitObserver = new ResizeObserver(read)
      orbitObserver.observe(el)
    }
  }
  onCleanup(() => orbitObserver?.disconnect())
  const CX = ORBIT_W / 2
  const CY = ORBIT_H / 2
  const R_OUT = 104
  const R_IN = 82
  const R_LBL = R_OUT + 14
  const CIRC = 2 * Math.PI * R_IN
  const polar = (r: number, deg: number) => {
    const t = ((deg - 90) * Math.PI) / 180
    return { x: CX + r * Math.cos(t), y: CY + r * Math.sin(t) }
  }

  const orbitTicks = createMemo(() => {
    const { daysInMonth, day } = monthParts()
    return Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1
      const deg = (i / daysInMonth) * 360
      const rad = ((deg - 90) * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const lblPos = { x: CX + R_LBL * cos, y: CY + R_LBL * sin }
      const lblAnchor: 'start' | 'middle' | 'end' =
        Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end'
      const lblY = lblPos.y + (sin < -0.7 ? -1 : sin > 0.7 ? 9 : 4)
      return {
        d,
        isToday: d === day,
        isPast: d < day,
        pos: polar(R_OUT, deg),
        lblPos,
        lblAnchor,
        lblY,
      }
    })
  })

  const orbitStats = createMemo(() =>
    orbitStatsOf(allocatedTotal(), spentTotal(), CIRC, wholeMoney)
  )

  // Adherence 6-month line chart geometry, drawn at the size it is shown (chartBox.ts): one SVG
  // unit per CSS pixel, so its 12-unit labels are 12 px on a phone too. It was a 620-unit drawing
  // scaled down, 6.5 px at 390 px wide.
  const adhBox = createChartBox({ width: 620, height: 224 })
  const ADH_PAD = { top: 20, right: 52, bottom: 28, left: 44 }
  const ADH_W = () => adhBox.width()
  const ADH_H = () => adhBox.height()
  const adhPlotW = () => ADH_W() - ADH_PAD.left - ADH_PAD.right
  const adhPlotH = () => ADH_H() - ADH_PAD.top - ADH_PAD.bottom

  const adherenceSeries = createMemo(() =>
    adherenceSeriesOf(improvements(), {
      label: budgetLabel(),
      pct: orbitStats().pct,
    })
  )

  const adherenceCoords = createMemo(() => {
    const pts = adherenceSeries()
    const yMax = adherenceYMax(pts)
    return {
      yMax,
      pts: pts.map((p, i) => ({
        ...p,
        x:
          pts.length === 1
            ? ADH_PAD.left + adhPlotW() / 2
            : scaleX(i, pts.length, ADH_PAD.left, ADH_PAD.left + adhPlotW()),
        y: scaleY(p.pct, 0, yMax, ADH_PAD.top, ADH_PAD.top + adhPlotH()),
      })),
    }
  })

  const lastAdherencePt = createMemo(() => {
    const pts = adherenceCoords().pts
    return pts.length > 0 ? pts[pts.length - 1] : undefined
  })

  const hoveredAdherencePt = createMemo(() => {
    const idx = adherenceHover()
    if (idx === null) return undefined
    return adherenceCoords().pts[idx]
  })

  // A month gone by has no pace (its day is its last), so it needs no bills.
  const forecastRows = createMemo(() =>
    forecastRowsOf(
      budgetedRows(),
      effectiveAllocated,
      monthParts().day,
      monthParts().daysInMonth,
      billsOfCategory() ?? undefined
    )
  )

  const todayGuidePct = () => todayGuidePctOf(monthParts().day, monthParts().daysInMonth)

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % BUDGETS_TABS.length
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + BUDGETS_TABS.length) % BUDGETS_TABS.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = BUDGETS_TABS.length - 1

    const nextTab = BUDGETS_TABS[nextIndex]!.id
    setTab(nextTab)
    tabRefs[nextTab]?.focus()
  }

  const showOrbitPaceTip = () => {
    setOrbitTip({
      title: 'Monthly pace',
      entries: [
        {
          label: 'Spent',
          value: wholeMoney(orbitStats().spent),
          tone: 'negative',
        },
        { label: 'Allocated', value: wholeMoney(orbitStats().alloc) },
        { label: 'Used', value: orbitStats().usedLabel },
      ],
      xPercent: 50,
      yPercent: 25,
    })
  }

  return (
    <div class={shell.page} data-test-id="budgets-page">
      <div
        ref={headerRef}
        class={styles.headerHost}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="month-selector"
        data-sticky={stickyPeriodBar() ? 'on' : 'off'}
        data-stuck={stickyPeriodBar() && stuck() ? 'true' : 'false'}
      >
        <header
          class={`${shell.pageHeader} ${styles.headerInner}`}
          data-test-id="period-bar"
          data-tour="budgets-header"
        >
          <div class={`${shell.titleWrap} ${styles.headerTitle}`} data-test-id="budgets-header">
            <PageTitle>Budgets</PageTitle>
          </div>

          <div
            class={`${shell.periodCtrl} ${styles.headerPeriod}`}
            role="group"
            aria-label="Select budget month"
            data-tour="budgets-month"
          >
            <button
              type="button"
              class={`${shell.periodStep} ${styles.headerPeriodStep}`}
              aria-label={stepLabel(budgetPeriod(), -1)}
              data-test-id="period-prev"
              onClick={() => {
                step(-1)
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path
                  d="M15 6l-6 6 6 6"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class={`${shell.periodLabelBtn} ${styles.headerPeriodLabel}`}
              aria-haspopup="dialog"
              aria-expanded={orbitPickerOpen()}
              data-test-id="period-label"
              onClick={() => {
                setOrbitPickerOpen(true)
              }}
            >
              {budgetLabel()}
            </button>
            <button
              type="button"
              class={`${shell.periodStep} ${styles.headerPeriodStep}`}
              aria-label={stepLabel(budgetPeriod(), 1)}
              data-test-id="period-next"
              onClick={() => {
                step(1)
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path
                  d="M9 6l6 6-6 6"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </div>

          <div class={`${shell.tabPillsWrap} ${styles.headerTabs}`}>
            <div
              class={`${shell.tabPills} ${styles.headerTabList}`}
              role="tablist"
              aria-label="Budgets views"
            >
              <For each={BUDGETS_TABS}>
                {(item, index) => {
                  const active = () => tab() === item.id
                  return (
                    <button
                      ref={(el) => {
                        tabRefs[item.id] = el
                      }}
                      id={`budgets-tab-${item.id}`}
                      type="button"
                      role="tab"
                      class={`${shell.tabPill} ${styles.headerTabPill}`}
                      classList={{ [shell.tabPillActive]: active() }}
                      aria-selected={active()}
                      aria-controls={`budgets-panel-${item.id}`}
                      tabIndex={active() ? 0 : -1}
                      data-test-id={`budgets-tab-${item.id}`}
                      onClick={() => {
                        setTab(item.id)
                      }}
                      on:keydown={(e) => {
                        handleTabKeyDown(e, index())
                      }}
                    >
                      {item.label}
                    </button>
                  )
                }}
              </For>
            </div>
          </div>

          <div class={`${shell.headerRight} ${styles.headerActions}`}>
            <Writable>
              <Show when={headerAddsShown()}>
                <button
                  type="button"
                  class={`${shell.ctrlBtn} ${styles.headerActionBtn}`}
                  data-test-id="budgets-add-allocation-btn"
                  disabled={allocations().length === 0}
                  onClick={() => {
                    const target =
                      allocations().find((a) => !a.is_budgeted && a.can_allocate) ??
                      allocations()[0]
                    if (target) openAllocateModal(target)
                  }}
                >
                  Add allocation
                </button>
              </Show>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.headerActionBtn}`}
                data-test-id="budgets-copy-last"
                disabled={copying()}
                onClick={() => {
                  void handleCopyLastMonth()
                }}
              >
                Copy {monthParts().prevShort}
              </button>
            </Writable>
            <GlobalHeaderActions page="budgets" />
          </div>
        </header>
        <Show when={carriedFrom()}>
          {(from) => (
            <p class={styles.carriedNote} data-test-id="budgets-month-note">
              Budgets are monthly, so {from()} opens on {budgetLabel()}.
            </p>
          )}
        </Show>
      </div>

      <Show
        when={!loading() && !loadFailure()}
        fallback={
          <Show
            when={loadFailure()}
            fallback={
              <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
                <div class={`${shell.card} ${shell.c12}`}>
                  <div class={styles.loadingBlock} />
                </div>
              </div>
            }
          >
            {(failure) => (
              <div class={shell.pageGrid}>
                <div
                  class={`${styles.loadErrorBanner} ${shell.c12}`}
                  role="alert"
                  data-test-id="budgets-load-error"
                >
                  <span>
                    <strong>Couldn't load your budgets for {budgetLabel()}.</strong>{' '}
                    {/* The shared sentence for a server error says "This didn't load" again. */}
                    {failureFollowUp(failure())}
                  </span>
                  <Show when={failure().retry}>
                    <button
                      type="button"
                      class={`${shell.btnSecondary} ${styles.loadErrorRetry}`}
                      onClick={() => {
                        void reloadBudgets()
                      }}
                    >
                      Retry
                    </button>
                  </Show>
                </div>
              </div>
            )}
          </Show>
        }
      >
        <Show
          when={allocations().length > 0}
          fallback={
            <div class={shell.pageGrid}>
              <section
                class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                data-test-id="budgets-empty"
                data-tour="budgets-allocations"
                data-tour-empty="true"
              >
                <h2 class={shell.emptyTitle}>No budgets set for {budgetLabel()}</h2>
                <p class={shell.emptyCopy}>
                  Assign monthly limits to your expense categories, copy last month, or generate a
                  starter plan from recent spending.
                </p>
                <Writable>
                  <div class={styles.tableActions}>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      disabled={copying()}
                      onClick={() => {
                        void handleFromSpending()
                      }}
                    >
                      Build from spending
                    </button>
                    <button
                      type="button"
                      class={shell.btnSecondary}
                      disabled={copying()}
                      onClick={() => {
                        void handleCopyLastMonth()
                      }}
                    >
                      Copy {monthParts().prevShort}
                    </button>
                  </div>
                </Writable>
              </section>
            </div>
          }
        >
          <div class={shell.pageGrid}>
            {/* Unified 5-cell flat KPI strip (2-row 3+2 compact layout on mobile) */}
            <section
              class={`${shell.kpiStrip} ${styles.budgetKpiStrip} ${shell.c12}`}
              aria-label="Budget summary"
              data-test-id="budget-summary"
              data-tour="budgets-summary"
            >
              <div
                class={`${shell.kpiCell} ${styles.kpiCellCompact} ${styles.kpiIncomeCell}`}
                data-test-id="budgets-summary-income"
              >
                <span class={shell.kpiLabel}>Income</span>
                <span class={`${shell.kpiValue} ${styles.kpiVal} ${shell.kpiIncome}`}>
                  {wholeMoney(incomeTotal())}
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.kpiCellCompact} ${styles.kpiAllocated}`}
                data-test-id="budgets-summary-allocated"
              >
                <span class={shell.kpiLabel}>Allocated</span>
                <span class={`${shell.kpiValue} ${styles.kpiVal}`}>
                  {wholeMoney(allocatedTotal())}
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.kpiCellCompact} ${styles.kpiSpent}`}
                data-test-id="budgets-summary-spent"
              >
                <span class={shell.kpiLabel}>Spent</span>
                <span class={`${shell.kpiValue} ${styles.kpiVal} ${shell.kpiExpense}`}>
                  {wholeMoney(spentTotal())}
                </span>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.kpiCellCompact} ${styles.kpiRemaining}`}
                data-test-id="budgets-summary-remaining"
              >
                <span class={shell.kpiLabel}>Remaining</span>
                <Show
                  when={hasAnyBudget()}
                  fallback={
                    <>
                      <span class={`${shell.kpiValue} ${styles.kpiVal}`}>--</span>
                      <span class={`${shell.kpiSub} ${styles.kpiMobileHideSub}`}>
                        No limits set
                      </span>
                    </>
                  }
                >
                  <span
                    class={`${shell.kpiValue} ${styles.kpiVal}`}
                    classList={{ [shell.kpiExpense]: remainingTotal() < 0 }}
                  >
                    {remainingTotal() < 0
                      ? `${wholeMoney(Math.abs(remainingTotal()))} over`
                      : wholeMoney(remainingTotal())}
                  </span>
                </Show>
              </div>
              <div
                class={`${shell.kpiCell} ${styles.kpiCellCompact} ${styles.kpiUnallocated}`}
                data-test-id="budgets-summary-unallocated"
              >
                <span class={shell.kpiLabel}>Unallocated</span>
                <span
                  class={`${shell.kpiValue} ${styles.kpiVal}`}
                  classList={{ [shell.kpiExpense]: unallocatedTotal() < 0 }}
                >
                  {wholeMoney(unallocatedTotal())}
                </span>
                <span class={`${shell.kpiSub} ${styles.kpiMobileHideSub}`}>
                  {unallocatedTotal() >= 0 ? 'Ready to assign' : 'Over income'}
                </span>
              </div>
            </section>

            <Switch>
              <Match when={tab() === 'allocations'}>
                <div
                  role="tabpanel"
                  id="budgets-panel-allocations"
                  aria-labelledby="budgets-tab-allocations"
                  class={`${shell.pageGrid} ${shell.c12}`}
                >
                  {/* Left c-5: Monthly pace Budget Orbit */}
                  <OrbitalDivider
                    label={BUDGETS.thisMonth}
                    class={shell.c12}
                    testId="budgets-divider-month"
                  />
                  <section class={`${shell.card} ${shell.c5}`} data-test-id="budgets-orbit-card">
                    <div class={shell.cardHead}>
                      <h2 class={shell.cardTitle}>Monthly pace</h2>
                    </div>
                    <p class={shell.cardDesc}>
                      {!hasAnyBudget()
                        ? `Set limits below or copy ${monthParts().prevShort} to track your monthly pace.`
                        : remainingTotal() >= 0
                          ? `${wholeMoney(remainingTotal())} left for ${daysLeft()} ${daysLeft() === 1 ? 'day' : 'days'}, about ${wholeMoney(perDay())} a day.`
                          : `${wholeMoney(Math.abs(remainingTotal()))} over budget with ${daysLeft()} ${daysLeft() === 1 ? 'day' : 'days'} left.`}
                    </p>
                    <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                      <ChartFrame
                        sentence={`${orbitStats().topText} ${orbitStats().subText}, ${orbitStats().spentPhrase} on day ${monthParts().day} of ${monthParts().daysInMonth}`}
                        testId="budgets-orbit-chart"
                      >
                        <svg
                          ref={observeOrbit}
                          class={styles.orbitSvg}
                          style={{ '--orbit-text': `${orbitTextPx()}px` }}
                          viewBox={`0 0 ${ORBIT_W} ${ORBIT_H}`}
                          role="img"
                          aria-label={`${orbitStats().topText} ${orbitStats().subText}, ${orbitStats().spentPhrase} on day ${monthParts().day} of ${monthParts().daysInMonth}`}
                          onMouseLeave={() => {
                            setOrbitTip(null)
                          }}
                        >
                          <circle cx={CX} cy={CY} r={R_OUT} class={styles.orbitOuterTrack} />

                          <For each={orbitTicks()}>
                            {(t) => {
                              const showTodayTip = () => {
                                setOrbitTip({
                                  title: `Day ${t.d} of ${monthParts().daysInMonth}`,
                                  entries: [
                                    {
                                      label: 'Month elapsed',
                                      value: `${Math.round((t.d / monthParts().daysInMonth) * 100)}%`,
                                    },
                                  ],
                                  xPercent: (t.pos.x / ORBIT_W) * 100,
                                  yPercent: (t.pos.y / ORBIT_H) * 100,
                                })
                              }
                              return (
                                <Show
                                  when={t.isToday}
                                  fallback={
                                    <circle
                                      cx={t.pos.x}
                                      cy={t.pos.y}
                                      r={t.isPast ? 2.1 : 1.7}
                                      class={
                                        t.isPast ? styles.orbitTickPast : styles.orbitTickFuture
                                      }
                                    />
                                  }
                                >
                                  <>
                                    <circle
                                      cx={t.pos.x}
                                      cy={t.pos.y}
                                      r={4.8}
                                      class={styles.orbitTodayDot}
                                      tabIndex={0}
                                      aria-label={`Today: Day ${t.d} of ${monthParts().daysInMonth}`}
                                      onMouseEnter={showTodayTip}
                                      onFocus={showTodayTip}
                                      onBlur={() => {
                                        setOrbitTip(null)
                                      }}
                                    />
                                    <text
                                      x={t.lblPos.x}
                                      y={t.lblY}
                                      text-anchor={t.lblAnchor}
                                      class={styles.orbitDayLabel}
                                    >
                                      Day {t.d}
                                    </text>
                                  </>
                                </Show>
                              )
                            }}
                          </For>

                          <circle cx={CX} cy={CY} r={R_IN} class={styles.orbitInnerTrack} />
                          <Show when={orbitStats().alloc > 0}>
                            <circle
                              cx={CX}
                              cy={CY}
                              r={R_IN}
                              class={styles.orbitInnerArc}
                              classList={{ [styles.orbitInnerArcOver]: orbitStats().isOver }}
                              transform={`rotate(-90 ${CX} ${CY})`}
                              stroke-dasharray={`${orbitStats().dashLen.toFixed(1)} ${CIRC.toFixed(1)}`}
                              tabIndex={0}
                              aria-label={
                                orbitStats().isRefund
                                  ? 'Net refund: none of the budget spent'
                                  : `${orbitStats().pct}% of budget spent`
                              }
                              onMouseEnter={showOrbitPaceTip}
                              onFocus={showOrbitPaceTip}
                              onBlur={() => {
                                setOrbitTip(null)
                              }}
                            />
                          </Show>

                          <text
                            x={CX}
                            y={CY - 10}
                            text-anchor="middle"
                            class={styles.orbitValue}
                            classList={{ [styles.orbitValueOver]: orbitStats().isOver }}
                          >
                            {orbitStats().topText}
                          </text>
                          <text x={CX} y={CY + 14} text-anchor="middle" class={styles.orbitSub}>
                            {orbitStats().subText}
                          </text>
                          <text x={CX} y={CY + 32} text-anchor="middle" class={styles.orbitSub}>
                            {orbitStats().hasLimits
                              ? `${orbitStats().usedLabel} · Day ${monthParts().day} of ${monthParts().daysInMonth}`
                              : `Day ${monthParts().day} of ${monthParts().daysInMonth}`}
                          </text>
                        </svg>

                        <Show when={orbitTip()}>
                          {(tip) => (
                            <ChartTooltip
                              visible={true}
                              xPercent={tip().xPercent}
                              yPercent={tip().yPercent}
                              title={tip().title}
                              entries={tip().entries}
                            />
                          )}
                        </Show>
                      </ChartFrame>
                    </div>
                  </section>

                  {/* Right c-7: Spending vs budget shared-guide bars */}
                  <section class={`${shell.card} ${shell.c7}`} data-test-id="budgets-pace-card">
                    <div class={shell.cardHead}>
                      <h2 class={shell.cardTitle}>Spending vs budget</h2>
                    </div>
                    <Show when={paceLead()}>
                      <p class={shell.cardDesc}>{paceLead()}</p>
                    </Show>
                    <div class={shell.cardBody}>
                      <Show
                        when={budgetedRows().length > 0}
                        fallback={
                          <p class={shell.cardDesc}>
                            Set a limit below to compare category spending against today's pace.
                          </p>
                        }
                      >
                        <div class={styles.paceStage}>
                          <Show when={hasAnyBudget()}>
                            <div class={styles.paceGuideOverlay} aria-hidden="true">
                              <span
                                class={styles.paceGuideLabel}
                                style={{ left: `${todayGuidePct().toFixed(1)}%` }}
                              >
                                Today · {monthParts().monthShort} {monthParts().day}
                              </span>
                              <span
                                class={styles.paceGuideLine}
                                style={{ left: `${todayGuidePct().toFixed(1)}%` }}
                              />
                            </div>
                          </Show>

                          <For each={paceTopRows()}>
                            {(row) => {
                              const alloc = () => effectiveAllocated(row)
                              const pct = () => paceBarPct(row.spent, alloc(), maxUnbudgetedSpend())
                              const isOver = () => alloc() > 0 && row.spent > alloc()
                              const isWarm = () => row.category_id === warmCategoryId()
                              return (
                                <div class={styles.paceRow}>
                                  <span class={styles.paceCat}>
                                    <span class={styles.paceCatIcon} aria-hidden="true">
                                      {getCategorySvg(row.category_name, 16, row.category_icon)}
                                    </span>
                                    <span class={styles.paceCatName}>{row.category_name}</span>
                                  </span>
                                  <div class={styles.paceTrack}>
                                    <div
                                      class={styles.paceFill}
                                      classList={{ [styles.paceFillOver]: isOver() }}
                                      style={{ width: `${pct()}%` }}
                                    />
                                  </div>
                                  <div class={styles.paceVals}>
                                    <span class={styles.paceAmounts}>
                                      <span class={styles.paceSpent}>{wholeMoney(row.spent)}</span>{' '}
                                      <span class={styles.paceBudget}>
                                        {alloc() > 0 ? `/ ${wholeMoney(alloc())}` : '· no limit'}
                                      </span>
                                    </span>
                                    <Show when={isWarm()}>
                                      <span class={shell.warmFlag} data-warm-touch="true">
                                        <span class={shell.warmDot} aria-hidden="true" />
                                        {isOver() ? 'Over limit' : 'Near limit'}
                                      </span>
                                    </Show>
                                  </div>
                                </div>
                              )
                            }}
                          </For>
                        </div>
                      </Show>
                    </div>
                  </section>

                  {/* Full c-12: Category allocations table + compact mobile rows */}
                  <OrbitalDivider
                    label={BUDGETS.byCategory}
                    class={shell.c12}
                    testId="budgets-divider-category"
                  />
                  <section
                    class={`${shell.card} ${shell.c12}`}
                    data-test-id="budget-allocations"
                    data-tour="budgets-allocations"
                    data-tour-empty={!hasAnyBudget() ? 'true' : undefined}
                  >
                    <div class={shell.cardHead}>
                      <h2 class={shell.cardTitle}>Category allocations</h2>
                      <div class={styles.tableActions}>
                        <Writable>
                          <button
                            type="button"
                            class={shell.btnSecondary}
                            disabled={copying()}
                            onClick={() => {
                              void handleFromSpending()
                            }}
                          >
                            From {monthParts().prevShort} spending
                          </button>
                        </Writable>
                      </div>
                    </div>

                    <div class={styles.filterToolbar}>
                      <div class={styles.catSearchWrap}>
                        <svg
                          viewBox="0 0 24 24"
                          width="15"
                          height="15"
                          class={styles.catSearchIcon}
                          aria-hidden="true"
                        >
                          <circle
                            cx="11"
                            cy="11"
                            r="7"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                          />
                          <path
                            d="M20 20l-3.8-3.8"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                          />
                        </svg>
                        <input
                          type="search"
                          class={styles.catSearchInput}
                          value={allocQuery()}
                          placeholder="Find category..."
                          aria-label="Find category"
                          data-test-id="budgets-category-search"
                          autocomplete="off"
                          onInput={(e) => {
                            setAllocQuery(e.currentTarget.value)
                          }}
                        />
                        <Show when={allocQuery().trim().length > 0}>
                          <button
                            type="button"
                            class={styles.catSearchClear}
                            aria-label="Clear category search"
                            onClick={() => {
                              setAllocQuery('')
                            }}
                          >
                            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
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

                      <div
                        class={styles.filterPills}
                        role="group"
                        aria-label="Filter categories by status"
                      >
                        <button
                          type="button"
                          class={styles.filterPill}
                          classList={{ [styles.filterPillActive]: allocFilter() === 'all' }}
                          aria-pressed={allocFilter() === 'all'}
                          data-test-id="budgets-filter-all"
                          onClick={() => {
                            setAllocFilter('all')
                          }}
                        >
                          All {allocations().length}
                        </button>
                        <button
                          type="button"
                          class={styles.filterPill}
                          classList={{ [styles.filterPillActive]: allocFilter() === 'near' }}
                          aria-pressed={allocFilter() === 'near'}
                          data-test-id="budgets-filter-near"
                          onClick={() => {
                            setAllocFilter('near')
                          }}
                        >
                          Over / Near {nearCount()}
                        </button>
                        <button
                          type="button"
                          class={styles.filterPill}
                          classList={{ [styles.filterPillActive]: allocFilter() === 'unbudgeted' }}
                          aria-pressed={allocFilter() === 'unbudgeted'}
                          data-test-id="budgets-filter-unbudgeted"
                          onClick={() => {
                            setAllocFilter('unbudgeted')
                          }}
                        >
                          Unbudgeted {unbudgetedCount()}
                        </button>
                      </div>
                    </div>

                    <div class={shell.cardBody}>
                      <Show
                        when={filteredAllocations().length > 0}
                        fallback={
                          <div class={styles.filterEmpty} data-test-id="budgets-filter-empty">
                            <span class={styles.statusText}>No categories match this filter.</span>
                            <button
                              type="button"
                              class={shell.inlineLink}
                              onClick={() => {
                                setAllocQuery('')
                                setAllocFilter('all')
                              }}
                            >
                              Reset filters
                            </button>
                          </div>
                        }
                      >
                        <div class={styles.tableDesktop}>
                          <table
                            class={`${shell.dataTable} ${styles.allocTable}`}
                            data-test-id="data-table"
                          >
                            <colgroup>
                              <col class={styles.colCategory} />
                              <col class={styles.colBudget} />
                              <col class={styles.colSpent} />
                              <col class={styles.colRemaining} />
                              <col class={styles.colRollover} />
                              <col class={styles.colStatus} />
                            </colgroup>
                            <thead>
                              <tr>
                                <th>Category</th>
                                <th class={shell.numCell}>Budget</th>
                                <th class={shell.numCell}>Spent</th>
                                <th class={shell.numCell}>Remaining</th>
                                <th class={shell.centerCell}>Rollover</th>
                                <th class={shell.numCell}>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              <For each={filteredAllocations()}>
                                {(row) => {
                                  const alloc = () => effectiveAllocated(row)
                                  const usage = () => rowUsage(alloc(), row.spent)
                                  const rem = () => usage().rem
                                  const pct = () => usage().pct
                                  const barPct = () => usage().barPct
                                  const isOver = () => usage().isOver
                                  const settled = () =>
                                    isSettled(row, billsOfCategory() ?? undefined)
                                  const inputVal = () =>
                                    draftLimits()[row.category_id] ??
                                    (row.allocated > 0 ? writeAmount(row.allocated) : '0')
                                  const focused = () => focusedCategoryId() === row.category_id
                                  return (
                                    <tr
                                      ref={(el) => {
                                        desktopRowRefs[row.category_id] = el
                                      }}
                                      class={styles.allocTr}
                                      classList={{ [styles.rowFocused]: focused() }}
                                      data-test-id="budgets-allocation-row"
                                      data-category-id={row.category_id}
                                      data-focused={focused() ? 'true' : undefined}
                                    >
                                      <td
                                        class={styles.catCell}
                                        data-test-id="budgets-allocation-category"
                                      >
                                        <div class={styles.allocCatWrap}>
                                          <span
                                            class={styles.catGlyph}
                                            style={
                                              row.category_color
                                                ? {
                                                    '--cat-accent': categoryColour(
                                                      row.category_color
                                                    ),
                                                  }
                                                : undefined
                                            }
                                            aria-hidden="true"
                                          >
                                            {getCategorySvg(
                                              row.category_name,
                                              15,
                                              row.category_icon
                                            )}
                                          </span>
                                          <div class={styles.allocCatCopy}>
                                            <span class={styles.allocCatName}>
                                              {row.category_name}
                                            </span>
                                            <Show when={multiProfile()}>
                                              <ProfileOwnerBadge
                                                profileId={row.profile_id}
                                                class={styles.allocOwner}
                                              />
                                            </Show>
                                            <div
                                              class={styles.slimTrack}
                                              data-test-id="budgets-allocation-progress"
                                            >
                                              <div
                                                class={styles.slimFill}
                                                classList={{ [styles.slimFillOver]: isOver() }}
                                                style={{
                                                  width: `${alloc() > 0 ? barPct() : 0}%`,
                                                }}
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      </td>
                                      <td
                                        class={`${shell.numCell} ${styles.budgetCell}`}
                                        data-test-id="budgets-allocation-amount"
                                      >
                                        <span class={styles.limitInputWrap}>
                                          <span class={styles.limitCurrency}>{symbol()}</span>
                                          <input
                                            ref={(el) => {
                                              desktopInputRefs[row.category_id] = el
                                            }}
                                            type="text"
                                            inputMode="decimal"
                                            class={styles.limitInput}
                                            value={inputVal()}
                                            disabled={
                                              rowReadOnly(row) || savingRowId() === row.category_id
                                            }
                                            aria-label={`${row.category_name} monthly budget limit`}
                                            onInput={(e) => {
                                              const v = e.currentTarget.value
                                              setDraftLimits((prev) => ({
                                                ...prev,
                                                [row.category_id]: v,
                                              }))
                                            }}
                                            onBlur={(e) => {
                                              void commitInlineLimit(row, e.currentTarget.value)
                                            }}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.currentTarget.blur()
                                              }
                                            }}
                                          />
                                        </span>
                                      </td>
                                      <td class={`${shell.numCell} ${styles.moneyCell}`}>
                                        {formatCurrency(row.spent, getLocalCurrency())}
                                      </td>
                                      <td
                                        class={`${shell.numCell} ${styles.moneyCell}`}
                                        classList={{ [shell.kpiExpense]: rem() < 0 }}
                                      >
                                        {formatCurrency(rem(), getLocalCurrency())}
                                      </td>
                                      <td class={shell.centerCell}>
                                        <button
                                          type="button"
                                          class={styles.rolloverPill}
                                          classList={{
                                            [styles.rolloverPillActive]: row.rollover_enabled,
                                          }}
                                          aria-pressed={row.rollover_enabled}
                                          disabled={
                                            rowReadOnly(row) ||
                                            !row.budget_id ||
                                            savingRowId() === row.category_id
                                          }
                                          onClick={() => {
                                            void toggleRollover(row)
                                          }}
                                        >
                                          {row.rollover_enabled ? 'On' : 'Off'}
                                        </button>
                                      </td>
                                      <td
                                        class={`${shell.numCell} ${styles.statusCell}`}
                                        data-test-id="budgets-allocation-percent"
                                      >
                                        <Show
                                          when={alloc() > 0}
                                          fallback={
                                            <span class={styles.statusText}>Unbudgeted</span>
                                          }
                                        >
                                          <Show
                                            when={rem() >= 0}
                                            fallback={
                                              <span class={styles.statusOverPill}>Over</span>
                                            }
                                          >
                                            <span
                                              class={styles.statusText}
                                              classList={{
                                                [styles.statusStrong]: pct() >= 80,
                                              }}
                                            >
                                              {settled() && pct() >= 85
                                                ? 'Funded'
                                                : pct() >= 80
                                                  ? `${pct()}% used`
                                                  : 'On track'}
                                            </span>
                                          </Show>
                                        </Show>
                                      </td>
                                    </tr>
                                  )
                                }}
                              </For>
                            </tbody>
                          </table>
                        </div>

                        <div class={styles.mobileAllocList}>
                          <For each={filteredAllocations()}>
                            {(row) => {
                              const alloc = () => effectiveAllocated(row)
                              const usage = () => rowUsage(alloc(), row.spent)
                              const rem = () => usage().rem
                              const pct = () => usage().pct
                              const barPct = () => usage().barPct
                              const isOver = () => usage().isOver
                              const isWarm = () => !isOver() && row.category_id === warmCategoryId()
                              const inputVal = () =>
                                draftLimits()[row.category_id] ??
                                (row.allocated > 0 ? writeAmount(row.allocated) : '0')
                              const focused = () => focusedCategoryId() === row.category_id
                              return (
                                <div
                                  ref={(el) => {
                                    mobileRowRefs[row.category_id] = el
                                  }}
                                  class={styles.mobileAllocRow}
                                  classList={{ [styles.rowFocused]: focused() }}
                                  data-test-id="budgets-mobile-allocation-row"
                                  data-category-id={row.category_id}
                                  data-focused={focused() ? 'true' : undefined}
                                >
                                  <button
                                    type="button"
                                    class={styles.mobileRowMain}
                                    aria-label={`Edit ${row.category_name} limit and rollover`}
                                    onClick={() => {
                                      openLimitSheet(row)
                                    }}
                                  >
                                    <span class={styles.mobileRowTop}>
                                      <span
                                        class={styles.catGlyphSmall}
                                        style={
                                          row.category_color
                                            ? { '--cat-accent': categoryColour(row.category_color) }
                                            : undefined
                                        }
                                        aria-hidden="true"
                                      >
                                        {getCategorySvg(row.category_name, 14, row.category_icon)}
                                      </span>
                                      <span class={styles.mobileCatName}>{row.category_name}</span>
                                      <Show when={multiProfile()}>
                                        <ProfileOwnerBadge
                                          profileId={row.profile_id}
                                          class={styles.allocOwner}
                                        />
                                      </Show>
                                      <Show when={row.rollover_enabled}>
                                        <span class={styles.rolloverTag}>Rollover</span>
                                      </Show>
                                    </span>

                                    <span class={styles.mobileRowMeta}>
                                      <span class={styles.slimTrack} aria-hidden="true">
                                        <span
                                          class={styles.slimFill}
                                          classList={{ [styles.slimFillOver]: isOver() }}
                                          style={{ width: `${alloc() > 0 ? barPct() : 0}%` }}
                                        />
                                      </span>
                                      <span class={styles.mobileMetaLine}>
                                        <span class={styles.mobileMetaAmounts}>
                                          <span class={styles.mobileMetaSpent}>
                                            {wholeMoney(row.spent)}
                                          </span>
                                          {alloc() > 0 ? ` / ${wholeMoney(alloc())}` : ' spent'}
                                        </span>
                                        <Show when={alloc() > 0} fallback={<span>Unbudgeted</span>}>
                                          <Show
                                            when={!isOver()}
                                            fallback={
                                              <span class={styles.mobileOverText}>
                                                {wholeMoney(Math.abs(rem()))} over
                                              </span>
                                            }
                                          >
                                            <Show when={isWarm()} fallback={<span>{pct()}%</span>}>
                                              <span class={styles.mobileWarmStatus}>
                                                <span class={shell.warmDot} aria-hidden="true" />
                                                {pct()}%
                                              </span>
                                            </Show>
                                          </Show>
                                        </Show>
                                      </span>
                                    </span>
                                  </button>

                                  <span
                                    class={`${styles.limitInputWrap} ${styles.mobileLimitWrap}`}
                                  >
                                    <span class={styles.limitCurrency}>{symbol()}</span>
                                    <input
                                      ref={(el) => {
                                        mobileInputRefs[row.category_id] = el
                                      }}
                                      type="text"
                                      inputMode="decimal"
                                      class={styles.limitInput}
                                      value={inputVal()}
                                      disabled={
                                        rowReadOnly(row) || savingRowId() === row.category_id
                                      }
                                      aria-label={`${row.category_name} budget limit`}
                                      onInput={(e) => {
                                        const v = e.currentTarget.value
                                        setDraftLimits((prev) => ({
                                          ...prev,
                                          [row.category_id]: v,
                                        }))
                                      }}
                                      onBlur={(e) => {
                                        void commitInlineLimit(row, e.currentTarget.value)
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.currentTarget.blur()
                                        }
                                      }}
                                    />
                                  </span>
                                </div>
                              )
                            }}
                          </For>
                        </div>
                      </Show>
                    </div>
                  </section>
                </div>
              </Match>

              <Match when={tab() === 'adherence'}>
                <div
                  role="tabpanel"
                  id="budgets-panel-adherence"
                  aria-labelledby="budgets-tab-adherence"
                  class={`${shell.pageGrid} ${shell.c12}`}
                >
                  <section
                    class={`${shell.card} ${shell.c7}`}
                    data-test-id="budgets-adherence-card"
                  >
                    <div class={shell.cardHead}>
                      <InfoTipRow>
                        <h2 class={shell.cardTitle}>Monthly adherence, 6 months</h2>
                        <InfoTip
                          text="The share of each month's budget you spent over the last six months. The 100% line is your limit."
                          label="About Monthly adherence"
                          testId="budgets-adherence-info"
                          overhang
                        />
                      </InfoTipRow>
                    </div>
                    <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                      <div ref={adhBox.ref} class={chartBoxClass}>
                        <ChartFrame
                          sentence="Monthly budget adherence over the last six months"
                          testId="budgets-adherence-chart"
                          class={chartBoxFrameClass}
                          style={adhBox.frameStyle()}
                        >
                          <svg
                            class={styles.adherenceSvg}
                            viewBox={`0 0 ${ADH_W()} ${ADH_H()}`}
                            role="img"
                            aria-label="Monthly budget adherence over six months"
                            onMouseLeave={() => {
                              setAdherenceHover(null)
                            }}
                          >
                            <For each={[0, 50, 100, adherenceCoords().yMax]}>
                              {(g) => {
                                const y = () =>
                                  scaleY(
                                    g,
                                    0,
                                    adherenceCoords().yMax,
                                    ADH_PAD.top,
                                    ADH_PAD.top + adhPlotH()
                                  )
                                return (
                                  <>
                                    <line
                                      x1={ADH_PAD.left}
                                      y1={y()}
                                      x2={ADH_W() - ADH_PAD.right}
                                      y2={y()}
                                      class={g === 100 ? styles.limitLine : styles.gridLine}
                                    />
                                    <text
                                      x={ADH_PAD.left - 8}
                                      y={y() + 4}
                                      text-anchor="end"
                                      class={styles.axisText}
                                    >
                                      {Math.round(g)}%
                                    </text>
                                  </>
                                )
                              }}
                            </For>

                            <Show when={adherenceCoords().pts.length > 1}>
                              <path
                                d={adherenceCoords()
                                  .pts.map(
                                    (p, i) =>
                                      `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`
                                  )
                                  .join(' ')}
                                class={styles.adherenceLine}
                              />
                            </Show>

                            <For each={adherenceCoords().pts}>
                              {(p, idx) => (
                                <>
                                  <text
                                    x={p.x}
                                    y={ADH_H() - 6}
                                    text-anchor="middle"
                                    class={styles.axisText}
                                  >
                                    {p.label}
                                  </text>
                                  <circle
                                    cx={p.x}
                                    cy={p.y}
                                    r={4.2}
                                    class={styles.adherenceDot}
                                    tabIndex={0}
                                    aria-label={`${p.fullLabel}: ${p.pct}% of budget`}
                                    onMouseEnter={() => {
                                      setAdherenceHover(idx())
                                    }}
                                    onFocus={() => {
                                      setAdherenceHover(idx())
                                    }}
                                    onBlur={() => {
                                      setAdherenceHover(null)
                                    }}
                                  />
                                </>
                              )}
                            </For>

                            <Show when={lastAdherencePt()}>
                              {(pt) => (
                                <text x={pt().x + 10} y={pt().y + 4} class={styles.adherenceEnd}>
                                  {pt().pct}%
                                </text>
                              )}
                            </Show>
                          </svg>

                          <Show when={hoveredAdherencePt()}>
                            {(pt) => (
                              <ChartTooltip
                                visible={true}
                                xPercent={(pt().x / ADH_W()) * 100}
                                yPercent={(pt().y / ADH_H()) * 100}
                                title={pt().fullLabel}
                                entries={[{ label: 'Budget used', value: `${pt().pct}%` }]}
                              />
                            )}
                          </Show>
                        </ChartFrame>
                      </div>
                    </div>
                  </section>

                  <section class={`${shell.card} ${shell.c5}`} data-test-id="budgets-forecast">
                    <div class={shell.cardHead}>
                      <InfoTipRow>
                        <h2 class={shell.cardTitle}>Month-end forecast</h2>
                        <InfoTip
                          text="Each category's spend by month end: what it has spent, its bills still due this month, and the daily pace so far of the rest. A bill already paid is not counted again."
                          label="About Month-end forecast"
                          testId="budgets-forecast-info"
                          overhang
                        />
                      </InfoTipRow>
                    </div>
                    <div class={shell.cardBody}>
                      <Show
                        when={!billsFailed()}
                        fallback={
                          <div
                            class={styles.forecastBillsError}
                            data-test-id="budgets-forecast-error"
                          >
                            <p class={shell.cardDesc}>
                              Couldn't load your bills, so there is no forecast yet.
                            </p>
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              data-read-only-ok=""
                              onClick={() => {
                                void reloadBills()
                              }}
                            >
                              Retry
                            </button>
                          </div>
                        }
                      >
                        <Show
                          when={billsOfCategory() !== undefined}
                          fallback={
                            <div
                              class={styles.loadingBlock}
                              data-test-id="budgets-forecast-loading"
                            />
                          }
                        >
                          <Show
                            when={forecastRows().length > 0}
                            fallback={
                              <p class={shell.cardDesc}>
                                No spending or budget limits recorded for {budgetLabel()} yet.
                              </p>
                            }
                          >
                            <div class={styles.forecastList}>
                              <For each={forecastRows()}>
                                {(row) => (
                                  <div class={styles.forecastItem}>
                                    <div class={styles.forecastTop}>
                                      <span class={styles.paceCat}>
                                        <span class={styles.paceCatIcon} aria-hidden="true">
                                          {getCategorySvg(row.category_name, 16, row.category_icon)}
                                        </span>
                                        <span class={styles.paceCatName}>{row.category_name}</span>
                                      </span>
                                      <span class={styles.forecastRight}>
                                        <span class={styles.forecastAmt}>
                                          {wholeMoney(row.projected)}
                                        </span>
                                        <span
                                          class={styles.forecastDelta}
                                          classList={{
                                            [styles.forecastDeltaOver]:
                                              row.hasLimit && row.diff < 0,
                                          }}
                                        >
                                          {!row.hasLimit
                                            ? 'at current pace'
                                            : row.diff < 0
                                              ? `${wholeMoney(Math.abs(row.diff))} over`
                                              : `${wholeMoney(row.diff)} left`}
                                        </span>
                                      </span>
                                    </div>
                                    <div class={styles.paceTrack}>
                                      <div
                                        class={styles.paceFill}
                                        classList={{
                                          [styles.paceFillOver]: row.hasLimit && row.diff < 0,
                                        }}
                                        style={{ width: `${row.pct}%` }}
                                      />
                                    </div>
                                  </div>
                                )}
                              </For>
                            </div>
                          </Show>
                        </Show>
                      </Show>
                    </div>
                  </section>
                </div>
              </Match>
            </Switch>
          </div>
        </Show>
      </Show>

      {/* Allocate modal (opened from OrbitAdd "Add allocation" or fallback button) */}
      <Show when={showAllocateModal()}>
        <div
          class={shell.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="budgets-allocate-title"
          data-test-id="budgets-allocate-modal"
          ref={(el) => {
            dialogFocus(el, {
              onEscape: () => {
                setShowAllocateModal(false)
              },
            })
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAllocateModal(false)
          }}
        >
          <div class={shell.modal}>
            <div class={shell.modalHeader}>
              <h2 id="budgets-allocate-title" class={shell.modalTitle}>
                Set category budget
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close budget dialog"
                onClick={() => {
                  setShowAllocateModal(false)
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <form class={shell.formGrid} {...allocateForm.attrs}>
              <FormNotice form={allocateForm} testId="budgets-allocate-notice" />

              <Field form={allocateForm} name="category_id" label="Category">
                {(control) => (
                  <select
                    {...control}
                    class={shell.ctrlSelect}
                    value={allocateForm.values.category_id}
                    onChange={(e) => {
                      allocateForm.set('category_id', e.currentTarget.value)
                    }}
                  >
                    <option value="" selected={allocateForm.values.category_id === ''}>
                      Select category
                    </option>
                    <For each={allocatable()}>
                      {(cat) => (
                        <option
                          value={String(cat.category_id)}
                          selected={allocateForm.values.category_id === String(cat.category_id)}
                        >
                          {allocationLabel(cat)}
                        </option>
                      )}
                    </For>
                  </select>
                )}
              </Field>

              <Field form={allocateForm} name="amount" label={`Monthly limit (${budgetLabel()})`}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputMode="decimal"
                    class={shell.textInput}
                    value={allocateForm.values.amount}
                    placeholder="0.00"
                    onInput={(e) => {
                      allocateForm.set('amount', e.currentTarget.value)
                    }}
                  />
                )}
              </Field>

              <div class={shell.modalFooter}>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    setShowAllocateModal(false)
                  }}
                >
                  Cancel
                </button>
                <SubmitButton busy={allocateForm.submitting()} class={shell.btnPrimary}>
                  Save budget
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>

      {/* Compact mobile Category Limit bottom sheet (steppers, 16px limit input, rollover) */}
      <Show when={activeSheetRow()}>
        {(row) => (
          <div
            class={shell.modalOverlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="budgets-limit-sheet-title"
            data-test-id="budgets-limit-sheet"
            ref={(el) => {
              dialogFocus(el, {
                onEscape: () => {
                  setEditingLimitRow(null)
                },
              })
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingLimitRow(null)
            }}
          >
            <div class={shell.modal}>
              <div class={shell.modalHeader}>
                <div class={styles.sheetHeadIdentity}>
                  <span
                    class={styles.catGlyph}
                    style={
                      row().category_color
                        ? { '--cat-accent': categoryColour(row().category_color) }
                        : undefined
                    }
                    aria-hidden="true"
                  >
                    {getCategorySvg(row().category_name, 16, row().category_icon)}
                  </span>
                  <h2 id="budgets-limit-sheet-title" class={shell.modalTitle}>
                    {row().category_name}
                  </h2>
                  <Show when={multiProfile()}>
                    <ProfileOwnerBadge
                      profileId={row().profile_id}
                      testId="budgets-limit-sheet-owner"
                    />
                  </Show>
                </div>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close category budget editor"
                  onClick={() => {
                    setEditingLimitRow(null)
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
              </div>

              <p class={styles.sheetSummary}>
                Spent {formatCurrency(row().spent, getLocalCurrency())} in {budgetLabel()}
              </p>

              <form
                class={shell.formGrid}
                onSubmit={(e) => {
                  void handleSheetSave(e)
                }}
              >
                <div class={styles.sheetField}>
                  <label class={styles.sheetLabel} for="budgets-sheet-limit-input">
                    Monthly limit ({symbol()})
                  </label>
                  <div class={styles.sheetStepperRow}>
                    <button
                      type="button"
                      class={styles.stepperBtn}
                      data-test-id="budgets-sheet-minus-50"
                      disabled={rowReadOnly(row()) || sheetSaving()}
                      onClick={() => {
                        nudgeSheetAmount(-50)
                      }}
                    >
                      -{symbol()}50
                    </button>
                    <input
                      id="budgets-sheet-limit-input"
                      type="text"
                      inputMode="decimal"
                      class={`${shell.textInput} ${styles.sheetAmountInput}`}
                      value={sheetAmount()}
                      disabled={rowReadOnly(row()) || sheetSaving()}
                      aria-label={`${row().category_name} monthly limit`}
                      onInput={(e) => {
                        setSheetAmount(e.currentTarget.value)
                      }}
                    />
                    <button
                      type="button"
                      class={styles.stepperBtn}
                      data-test-id="budgets-sheet-plus-50"
                      disabled={rowReadOnly(row()) || sheetSaving()}
                      onClick={() => {
                        nudgeSheetAmount(50)
                      }}
                    >
                      +{symbol()}50
                    </button>
                  </div>
                </div>

                <div class={styles.sheetRolloverRow}>
                  <div class={styles.sheetRolloverCopy}>
                    <span class={styles.sheetLabel}>Rollover unused budget</span>
                    <Show when={!row().budget_id}>
                      <span class={styles.statusText}>Save a limit first to turn on rollover</span>
                    </Show>
                  </div>
                  <button
                    type="button"
                    class={styles.rolloverPill}
                    classList={{ [styles.rolloverPillActive]: row().rollover_enabled }}
                    aria-pressed={row().rollover_enabled}
                    data-test-id="budgets-sheet-rollover"
                    disabled={
                      rowReadOnly(row()) || !row().budget_id || savingRowId() === row().category_id
                    }
                    onClick={() => {
                      void toggleRollover(row())
                    }}
                  >
                    {row().rollover_enabled ? 'On' : 'Off'}
                  </button>
                </div>

                <div class={shell.modalFooter}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => {
                      setEditingLimitRow(null)
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class={shell.btnPrimary}
                    disabled={rowReadOnly(row()) || sheetSaving()}
                  >
                    {sheetSaving() ? 'Saving...' : 'Save limit'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Show>

      <Show when={orbitPickerOpen()}>
        <PeriodOrbit
          pillTestIds
          allowYear={false}
          yearNote="Budgets are set month by month, so there is no whole-year view here. Pick a month on the ring."
          onClose={() => {
            setOrbitPickerOpen(false)
          }}
        />
      </Show>
    </div>
  )
}

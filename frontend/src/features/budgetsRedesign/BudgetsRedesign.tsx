/**
 * Redesigned Budgets page (behind core/redesignGate.ts in router.tsx).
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
import { checkAllocation } from '../../../../shared/budgetSchema'
import { formatDate } from '../../../../shared/dateFormat'
import { toCents } from '../../../../shared/money'
import { getCategorySvg } from '../../components/CategoryIcon'
import { ChartFrame, ChartTooltip, scaleX, scaleY } from '../../components/charts'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import PageTitle from '../../components/PageTitle'
import PeriodOrbit from '../../components/PeriodOrbit'
import { Writable } from '../../components/WriteGate'
import {
  apiGet,
  apiHouseholdGet,
  apiPost,
  apiPut,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { parseDecimalInput } from '../../core/decimalInput'
import { takeHashParam } from '../../core/hashRoute'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource, usePageActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsReadOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday, MONTH_NAMES_SHORT, toYYYYMM } from '../../utils/period'
import { createBudgetForm } from '../budgetForm'
import { fromSpendingToast } from '../budgetToasts'
import { copyLastMonthToast } from '../copyLastMonth'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './BudgetsRedesign.module.css'
import type { TooltipEntry } from '../../components/charts'
import type { BudgetImprovement, ZeroBasedAllocation, ZeroBasedResponse } from '../../types/models'
import type { FromSpendingAnswer } from '../budgetToasts'
import type { CopyLastMonthAnswer } from '../copyLastMonth'

type BudgetsTab = 'allocations' | 'adherence'
type AllocFilter = 'all' | 'near' | 'unbudgeted'

const BUDGETS_TABS: readonly { id: BudgetsTab; label: string }[] = [
  { id: 'allocations', label: 'Allocations' },
  { id: 'adherence', label: 'Adherence & Forecast' },
]

interface CategoryAllocation {
  budget_id: number | null
  category_id: number
  category_name: string
  category_color: string
  category_icon: string | null
  allocated: number
  spent: number
  remaining_budget: number
  percent_used: number
  status: 'ok' | 'warning' | 'over'
  can_allocate: boolean
  is_budgeted: boolean
  rollover_enabled: boolean
}

interface ZeroBasedSummaryRaw {
  income?: number
  total_budget?: number
  total_spent?: number
  remaining?: number
  zero_based_remaining?: number
  zeroBasedRemaining?: number
  allocations?: ZeroBasedAllocation[]
  categories?: ZeroBasedAllocation[]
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
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

function currencySymbol(): string {
  const sample = formatCurrency(0, getLocalCurrency())
  return sample.replace(/[\d.,\s-]/g, '') || getLocalCurrency()
}

export default function BudgetsRedesign() {
  const state = useAppState()
  const { period, step, helpers } = usePeriod()
  let headerRef: HTMLDivElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<BudgetsTab, HTMLButtonElement>> = {}
  const desktopRowRefs: Partial<Record<number, HTMLTableRowElement>> = {}
  const desktopInputRefs: Partial<Record<number, HTMLInputElement>> = {}
  const mobileRowRefs: Partial<Record<number, HTMLDivElement>> = {}
  const mobileInputRefs: Partial<Record<number, HTMLInputElement>> = {}

  const month = () => toYYYYMM(period())
  const budgetsShown = usePageActive('budgets')
  const [tab, setTab] = createSignal<BudgetsTab>('allocations')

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

  const [budgetResource] = createResource(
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

      const rawList = (allocationsRes?.allocations || allocationsRes?.categories || []) as Array<
        ZeroBasedAllocation & {
          budget_id?: number | null
          category_icon?: string | null
          can_allocate?: boolean
          is_budgeted?: boolean
          rollover_enabled?: boolean
        }
      >
      const list: CategoryAllocation[] = rawList.map((item) => {
        const allocated = item.amount || item.allocated || 0
        const spent = item.spent || 0
        const remaining = allocated - spent
        const pct = allocated > 0 ? Math.round((spent / allocated) * 100) : 0
        return {
          budget_id: item.budget_id ?? null,
          category_id: item.category_id,
          category_name: item.category_name,
          category_color: item.category_color || '',
          category_icon: item.category_icon ?? null,
          allocated,
          spent,
          remaining_budget: remaining,
          percent_used: item.percent_used ?? pct,
          status: item.status || (pct > 100 ? 'over' : pct >= 90 ? 'warning' : 'ok'),
          can_allocate: item.can_allocate ?? true,
          is_budgeted: item.is_budgeted ?? allocated > 0,
          rollover_enabled: Boolean(item.rollover_enabled),
        }
      })

      return {
        allocations: list,
        summary: summaryRes ?? {},
        forecast: forecastRes,
        improvements: Array.isArray(improvementsRes) ? improvementsRes : [],
      }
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

  const loading = () => budgetResource.loading && !budgetResource.latest
  const allocations = () => budgetResource.latest?.allocations ?? []
  const summaryRaw = () => budgetResource.latest?.summary ?? {}
  const improvements = () => budgetResource.latest?.improvements ?? []

  // Live draft-adjusted limit for a stable server row without cloning row objects
  const effectiveAllocated = (row: CategoryAllocation): number => {
    const draftStr = draftLimits()[row.category_id]
    if (draftStr === undefined) return row.allocated
    const parsed = parseDecimalInput(draftStr.trim())
    if (parsed === null || parsed < 0) return row.allocated
    return parsed
  }

  // Filter predicates read saved server row.allocated so typing into an inline input never
  // removes or unmounts the active row mid-keystroke.
  const isNearOrOver = (row: CategoryAllocation) =>
    row.allocated > 0 && row.spent / row.allocated >= 0.8
  const isUnbudgeted = (row: CategoryAllocation) => row.allocated <= 0

  const nearCount = createMemo(() => allocations().filter(isNearOrOver).length)
  const unbudgetedCount = createMemo(() => allocations().filter(isUnbudgeted).length)

  const filteredAllocations = createMemo(() => {
    const q = allocQuery().trim().toLowerCase()
    const filter = allocFilter()
    return allocations().filter((row) => {
      if (q && !row.category_name.toLowerCase().includes(q)) return false
      if (filter === 'near') return isNearOrOver(row)
      if (filter === 'unbudgeted') return isUnbudgeted(row)
      return true
    })
  })

  const activeSheetRow = createMemo(() => {
    const current = editingLimitRow()
    if (!current) return null
    return allocations().find((a) => a.category_id === current.category_id) ?? current
  })

  const openLimitSheet = (row: CategoryAllocation) => {
    setEditingLimitRow(row)
    const liveVal = effectiveAllocated(row)
    setSheetAmount(liveVal > 0 ? String(liveVal) : '0')
  }

  const nudgeSheetAmount = (delta: number) => {
    const parsed = parseDecimalInput(sheetAmount().trim()) ?? 0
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

  const budgetedRows = createMemo(() =>
    allocations()
      .filter((r) => effectiveAllocated(r) > 0 || r.spent > 0)
      .sort((a, b) => {
        const aHas = effectiveAllocated(a) > 0 ? 1 : 0
        const bHas = effectiveAllocated(b) > 0 ? 1 : 0
        if (aHas !== bHas) return bHas - aHas
        return b.spent - a.spent
      })
  )

  const paceTopRows = createMemo(() => budgetedRows().slice(0, 6))
  const maxUnbudgetedSpend = createMemo(() => Math.max(1, ...paceTopRows().map((r) => r.spent)))

  const monthParts = createMemo(() => {
    const [y, m] = month().split('-').map(Number)
    const year = y || Number(localToday().slice(0, 4))
    const mon = m || Number(localToday().slice(5, 7))
    const daysInMonth = new Date(year, mon, 0).getDate()
    const today = localToday()
    const todayYm = today.slice(0, 7)
    let day = daysInMonth
    if (month() === todayYm) day = Number(today.slice(8, 10))
    else if (month() > todayYm) day = 1
    const prevDate = new Date(year, mon - 2, 1)
    const prevShort = MONTH_NAMES_SHORT[prevDate.getMonth()] ?? 'Prev'
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
    const prevLong = formatDate(prevYm, 'monthLong')
    return {
      year,
      mon,
      daysInMonth,
      day: Math.max(1, Math.min(daysInMonth, day)),
      monthShort: MONTH_NAMES_SHORT[mon - 1] ?? '',
      prevShort,
      prevLong,
    }
  })

  const incomeTotal = () => summaryRaw().income ?? 0
  const allocatedTotal = createMemo(() =>
    allocations().reduce((s, r) => s + effectiveAllocated(r), 0)
  )
  const hasAnyBudget = createMemo(() => allocatedTotal() > 0)
  const spentTotal = createMemo(() => allocations().reduce((s, r) => s + r.spent, 0))
  const remainingTotal = () => allocatedTotal() - spentTotal()
  const unallocatedTotal = () => incomeTotal() - allocatedTotal()

  const daysLeft = () => Math.max(0, monthParts().daysInMonth - monthParts().day)
  const perDay = () => (remainingTotal() > 0 && daysLeft() > 0 ? remainingTotal() / daysLeft() : 0)

  // Strict One Warm Touch: at most one category flagged in Spending vs budget
  const warmCategoryId = createMemo<number | null>(() => {
    let bestId: number | null = null
    let bestRatio = 0
    for (const r of budgetedRows()) {
      const alloc = effectiveAllocated(r)
      if (alloc <= 0) continue
      const ratio = r.spent / alloc
      const isHousing = /housing|rent|mortgage/i.test(r.category_name)
      const isUrgent = ratio > 1 || (!isHousing && ratio >= 0.8)
      if (isUrgent && ratio > bestRatio) {
        bestRatio = ratio
        bestId = r.category_id
      }
    }
    return bestId
  })

  const paceLead = createMemo(() => {
    if (!hasAnyBudget()) {
      return `No monthly limits set for ${helpers.label(period())} yet; showing top spending categories.`
    }
    const wid = warmCategoryId()
    if (wid === null) return 'Every budgeted category is comfortably within its monthly limit.'
    const row = budgetedRows().find((r) => r.category_id === wid)
    if (!row) return 'Every budgeted category is comfortably within its monthly limit.'
    const alloc = effectiveAllocated(row)
    if (row.spent > alloc) {
      return `${row.category_name} is ${wholeMoney(row.spent - alloc)} over its monthly limit.`
    }
    const budgetedCount = budgetedRows().filter((r) => effectiveAllocated(r) > 0).length
    const others = Math.max(0, budgetedCount - 1)
    return others > 0
      ? `${row.category_name} is near its monthly limit; ${others} other ${others === 1 ? 'category is' : 'categories are'} on pace.`
      : `${row.category_name} is near its monthly limit.`
  })

  const allocateForm = createBudgetForm({
    month,
    nameOf: (id) => allocations().find((a) => a.category_id === id)?.category_name,
    onSaved: () => {
      setShowAllocateModal(false)
    },
  })

  const openAllocateModal = (row: CategoryAllocation) => {
    allocateForm.open(row.category_id, row.is_budgeted && row.allocated > 0 ? row.allocated : null)
    setShowAllocateModal(true)
  }

  // OrbitAdd "Add allocation" chip contract (matches Budgets.tsx & budgetsAddAllocationWaits.test.tsx)
  const addAllocation = () => {
    const target = allocations().find((a) => !a.is_budgeted && a.can_allocate) ?? allocations()[0]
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
    if (activeIsReadOnly() || savingRowId() === row.category_id) return false
    const clearDraft = () => {
      setDraftLimits((prev) => {
        if (!(row.category_id in prev)) return prev
        const next = { ...prev }
        delete next[row.category_id]
        return next
      })
    }
    const trimmed = rawValue.trim()
    const parsed = trimmed === '' ? 0 : parseDecimalInput(trimmed)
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
      await apiPost(`/api/budgets/allocate?month=${encodeURIComponent(month())}`, check.value)
      showToast(
        `Set ${row.category_name} budget for ${helpers.label(period())} to ${formatCurrency(cents, getLocalCurrency())}.`,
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
    if (!row || activeIsReadOnly() || sheetSaving()) return
    setSheetSaving(true)
    try {
      const ok = await commitInlineLimit(row, sheetAmount())
      if (ok) setEditingLimitRow(null)
    } finally {
      setSheetSaving(false)
    }
  }

  const toggleRollover = async (row: CategoryAllocation) => {
    if (activeIsReadOnly() || !row.budget_id) return
    setSavingRowId(row.category_id)
    try {
      await apiPut(`/api/budgets/${row.budget_id}/rollover`, {
        rollover_enabled: !row.rollover_enabled,
      })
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
      const toast = copyLastMonthToast(res, helpers.label(period()))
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
      const toast = fromSpendingToast(res, prevLong, helpers.label(period()))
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

  const orbitStats = createMemo(() => {
    const alloc = allocatedTotal()
    const spent = spentTotal()
    const rem = alloc - spent
    const hasLimits = alloc > 0
    const ratio = hasLimits ? spent / alloc : 0
    const clamped = Math.min(1, Math.max(0, ratio))
    const pct = Math.round(ratio * 100)
    const isOver = hasLimits && rem < 0
    return {
      alloc,
      spent,
      rem,
      hasLimits,
      pct,
      isOver,
      dashLen: CIRC * clamped,
      topText: !hasLimits
        ? wholeMoney(spent)
        : isOver
          ? `${wholeMoney(Math.abs(rem))} over`
          : wholeMoney(rem),
      subText: !hasLimits
        ? 'spent · no limits set'
        : isOver
          ? `${wholeMoney(spent)} of ${wholeMoney(alloc)}`
          : `remaining of ${wholeMoney(alloc)}`,
    }
  })

  // Adherence 6-month line chart geometry
  const ADH_W = 620
  const ADH_H = 224
  const ADH_PAD = { top: 20, right: 64, bottom: 28, left: 48 }
  const adhPlotW = ADH_W - ADH_PAD.left - ADH_PAD.right
  const adhPlotH = ADH_H - ADH_PAD.top - ADH_PAD.bottom

  const adherenceSeries = createMemo(() => {
    const raw = improvements()
    if (raw.length > 0) {
      const sliced = [...raw].sort((a, b) => a.month.localeCompare(b.month)).slice(-6)
      return sliced.map((row) => ({
        label:
          sliced.length === 1
            ? formatDate(row.month, 'month')
            : (formatDate(row.month, 'month').split(' ')[0] ?? row.month),
        fullLabel: formatDate(row.month, 'monthLong'),
        pct: Math.round(row.adherence_pct ?? 0),
      }))
    }
    return [
      {
        label: helpers.label(period()),
        fullLabel: helpers.label(period()),
        pct: orbitStats().pct,
      },
    ]
  })

  const adherenceCoords = createMemo(() => {
    const pts = adherenceSeries()
    const yMax = Math.max(120, ...pts.map((p) => p.pct + 10))
    return {
      yMax,
      pts: pts.map((p, i) => ({
        ...p,
        x:
          pts.length === 1
            ? ADH_PAD.left + adhPlotW / 2
            : scaleX(i, pts.length, ADH_PAD.left, ADH_PAD.left + adhPlotW),
        y: scaleY(p.pct, 0, yMax, ADH_PAD.top, ADH_PAD.top + adhPlotH),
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

  const forecastRows = createMemo(() => {
    const { day, daysInMonth } = monthParts()
    const budgeted = budgetedRows().filter((r) => effectiveAllocated(r) > 0)
    const source = budgeted.length > 0 ? budgeted.slice(0, 6) : budgetedRows().slice(0, 6)
    const projectedList = source.map((r) => {
      const isFixed = /housing|rent|mortgage/i.test(r.category_name)
      const projected = isFixed ? r.spent : Math.round((r.spent / Math.max(1, day)) * daysInMonth)
      return { ...r, allocated: effectiveAllocated(r), projected }
    })
    const maxProj = Math.max(1, ...projectedList.map((r) => r.projected))
    return projectedList.map((r) => {
      const hasLimit = r.allocated > 0
      const diff = hasLimit ? r.allocated - r.projected : 0
      const pct = hasLimit
        ? Math.min(100, Math.round((r.projected / Math.max(1, r.allocated)) * 100))
        : Math.min(100, Math.round((r.projected / maxProj) * 100))
      return { ...r, hasLimit, diff, pct }
    })
  })

  const todayGuidePct = () =>
    Math.min(100, Math.max(0, (monthParts().day / Math.max(1, monthParts().daysInMonth)) * 100))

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
        { label: 'Used', value: `${orbitStats().pct}%` },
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
              aria-label="Previous month"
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
              {helpers.label(period())}
            </button>
            <button
              type="button"
              class={`${shell.periodStep} ${styles.headerPeriodStep}`}
              aria-label="Next month"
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
      </div>

      <Show
        when={!loading()}
        fallback={
          <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
            <div class={`${shell.card} ${shell.c12}`}>
              <div class={styles.loadingBlock} />
            </div>
          </div>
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
                <h2 class={shell.emptyTitle}>No budgets set for {helpers.label(period())}</h2>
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
                        sentence={`${orbitStats().topText} ${orbitStats().subText}, ${orbitStats().pct}% spent on day ${monthParts().day} of ${monthParts().daysInMonth}`}
                        testId="budgets-orbit-chart"
                      >
                        <svg
                          class={styles.orbitSvg}
                          viewBox={`0 0 ${ORBIT_W} ${ORBIT_H}`}
                          role="img"
                          aria-label={`${orbitStats().topText} ${orbitStats().subText}, ${orbitStats().pct}% spent on day ${monthParts().day} of ${monthParts().daysInMonth}`}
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
                              aria-label={`${orbitStats().pct}% of budget spent`}
                              onMouseEnter={showOrbitPaceTip}
                              onFocus={showOrbitPaceTip}
                              onBlur={() => {
                                setOrbitTip(null)
                              }}
                            />
                          </Show>

                          <text
                            x={CX}
                            y={CY - 6}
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
                              ? `${orbitStats().pct}% · Day ${monthParts().day} of ${monthParts().daysInMonth}`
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
                    <p class={shell.cardDesc}>{paceLead()}</p>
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
                              const ratio = () =>
                                alloc() > 0 ? row.spent / alloc() : row.spent / maxUnbudgetedSpend()
                              const pct = () =>
                                Math.min(100, Math.max(0, Math.round(ratio() * 100)))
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
                  <section
                    class={`${shell.card} ${shell.c12}`}
                    data-test-id="budget-allocations"
                    data-tour="budgets-allocations"
                    data-tour-empty={!hasAnyBudget() ? 'true' : undefined}
                  >
                    <div class={shell.cardHead}>
                      <h2 class={shell.cardTitle}>Category allocations</h2>
                      <div class={styles.tableActions}>
                        <span class={`${shell.headerMeta} ${styles.desktopOnlyMeta}`}>
                          Edit any limit to recalculate pace live
                        </span>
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
                                  const rem = () => alloc() - row.spent
                                  const pct = () =>
                                    alloc() > 0 ? Math.round((row.spent / alloc()) * 100) : 0
                                  const barPct = () => Math.min(100, Math.max(0, pct()))
                                  const isOver = () => alloc() > 0 && rem() < 0
                                  const isHousing = /housing|rent|mortgage/i.test(row.category_name)
                                  const inputVal = () =>
                                    draftLimits()[row.category_id] ??
                                    (row.allocated > 0 ? String(row.allocated) : '0')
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
                                                ? { '--cat-accent': row.category_color }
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
                                          <span class={styles.limitCurrency}>
                                            {currencySymbol()}
                                          </span>
                                          <input
                                            ref={(el) => {
                                              desktopInputRefs[row.category_id] = el
                                            }}
                                            type="text"
                                            inputMode="decimal"
                                            class={styles.limitInput}
                                            value={inputVal()}
                                            disabled={
                                              activeIsReadOnly() ||
                                              savingRowId() === row.category_id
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
                                            activeIsReadOnly() ||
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
                                              {isHousing && pct() >= 85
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
                              const rem = () => alloc() - row.spent
                              const pct = () =>
                                alloc() > 0 ? Math.round((row.spent / alloc()) * 100) : 0
                              const barPct = () => Math.min(100, Math.max(0, pct()))
                              const isOver = () => alloc() > 0 && rem() < 0
                              const isWarm = () => !isOver() && row.category_id === warmCategoryId()
                              const inputVal = () =>
                                draftLimits()[row.category_id] ??
                                (row.allocated > 0 ? String(row.allocated) : '0')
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
                                            ? { '--cat-accent': row.category_color }
                                            : undefined
                                        }
                                        aria-hidden="true"
                                      >
                                        {getCategorySvg(row.category_name, 14, row.category_icon)}
                                      </span>
                                      <span class={styles.mobileCatName}>{row.category_name}</span>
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
                                    <span class={styles.limitCurrency}>{currencySymbol()}</span>
                                    <input
                                      ref={(el) => {
                                        mobileInputRefs[row.category_id] = el
                                      }}
                                      type="text"
                                      inputMode="decimal"
                                      class={styles.limitInput}
                                      value={inputVal()}
                                      disabled={
                                        activeIsReadOnly() || savingRowId() === row.category_id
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
                      <h2 class={shell.cardTitle}>Monthly adherence, 6 months</h2>
                    </div>
                    <p class={shell.cardDesc}>
                      Share of monthly budget spent across the last six months against your 100%
                      limit.
                    </p>
                    <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                      <ChartFrame
                        sentence="Monthly budget adherence over the last six months"
                        testId="budgets-adherence-chart"
                      >
                        <svg
                          class={styles.adherenceSvg}
                          viewBox={`0 0 ${ADH_W} ${ADH_H}`}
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
                                  ADH_PAD.top + adhPlotH
                                )
                              return (
                                <>
                                  <line
                                    x1={ADH_PAD.left}
                                    y1={y()}
                                    x2={ADH_W - ADH_PAD.right}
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
                                  y={ADH_H - 6}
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
                              xPercent={(pt().x / ADH_W) * 100}
                              yPercent={(pt().y / ADH_H) * 100}
                              title={pt().fullLabel}
                              entries={[{ label: 'Budget used', value: `${pt().pct}%` }]}
                            />
                          )}
                        </Show>
                      </ChartFrame>
                    </div>
                  </section>

                  <section class={`${shell.card} ${shell.c5}`} data-test-id="budgets-forecast">
                    <div class={shell.cardHead}>
                      <h2 class={shell.cardTitle}>Month-end forecast</h2>
                    </div>
                    <p class={shell.cardDesc}>
                      {hasAnyBudget()
                        ? 'Projected spend by month end at your current daily pace.'
                        : 'Projected month-end spend at your current daily pace. Set limits on Allocations to compare against targets.'}
                    </p>
                    <div class={shell.cardBody}>
                      <Show
                        when={forecastRows().length > 0}
                        fallback={
                          <p class={shell.cardDesc}>
                            No spending or budget limits recorded for {helpers.label(period())} yet.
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
                                        [styles.forecastDeltaOver]: row.hasLimit && row.diff < 0,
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
                    <For each={allocations()}>
                      {(cat) => (
                        <option
                          value={String(cat.category_id)}
                          selected={allocateForm.values.category_id === String(cat.category_id)}
                        >
                          {cat.category_name}
                        </option>
                      )}
                    </For>
                  </select>
                )}
              </Field>

              <Field
                form={allocateForm}
                name="amount"
                label={`Monthly limit (${helpers.label(period())})`}
              >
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
                      row().category_color ? { '--cat-accent': row().category_color } : undefined
                    }
                    aria-hidden="true"
                  >
                    {getCategorySvg(row().category_name, 16, row().category_icon)}
                  </span>
                  <h2 id="budgets-limit-sheet-title" class={shell.modalTitle}>
                    {row().category_name}
                  </h2>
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
                Spent {formatCurrency(row().spent, getLocalCurrency())} in {helpers.label(period())}
              </p>

              <form
                class={shell.formGrid}
                onSubmit={(e) => {
                  void handleSheetSave(e)
                }}
              >
                <div class={styles.sheetField}>
                  <label class={styles.sheetLabel} for="budgets-sheet-limit-input">
                    Monthly limit ({currencySymbol()})
                  </label>
                  <div class={styles.sheetStepperRow}>
                    <button
                      type="button"
                      class={styles.stepperBtn}
                      data-test-id="budgets-sheet-minus-50"
                      disabled={activeIsReadOnly() || sheetSaving()}
                      onClick={() => {
                        nudgeSheetAmount(-50)
                      }}
                    >
                      -{currencySymbol()}50
                    </button>
                    <input
                      id="budgets-sheet-limit-input"
                      type="text"
                      inputMode="decimal"
                      class={`${shell.textInput} ${styles.sheetAmountInput}`}
                      value={sheetAmount()}
                      disabled={activeIsReadOnly() || sheetSaving()}
                      aria-label={`${row().category_name} monthly limit`}
                      onInput={(e) => {
                        setSheetAmount(e.currentTarget.value)
                      }}
                    />
                    <button
                      type="button"
                      class={styles.stepperBtn}
                      data-test-id="budgets-sheet-plus-50"
                      disabled={activeIsReadOnly() || sheetSaving()}
                      onClick={() => {
                        nudgeSheetAmount(50)
                      }}
                    >
                      +{currencySymbol()}50
                    </button>
                  </div>
                </div>

                <div class={styles.sheetRolloverRow}>
                  <div class={styles.sheetRolloverCopy}>
                    <span class={styles.sheetLabel}>Rollover unused budget</span>
                    <span class={styles.statusText}>
                      {row().budget_id
                        ? 'Carry leftover balance into next month'
                        : 'Save a limit first to turn on rollover'}
                    </span>
                  </div>
                  <button
                    type="button"
                    class={styles.rolloverPill}
                    classList={{ [styles.rolloverPillActive]: row().rollover_enabled }}
                    aria-pressed={row().rollover_enabled}
                    data-test-id="budgets-sheet-rollover"
                    disabled={
                      activeIsReadOnly() || !row().budget_id || savingRowId() === row().category_id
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
                    disabled={activeIsReadOnly() || sheetSaving()}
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
          onClose={() => {
            setOrbitPickerOpen(false)
          }}
        />
      </Show>
    </div>
  )
}

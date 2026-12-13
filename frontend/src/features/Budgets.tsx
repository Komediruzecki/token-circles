/**
 * Budgets Component - EARS Specification
 *
 * GIVEN: A user is viewing the Budgets page
 * WHEN: The page loads
 * THEN: The header displays "Budgets" and shows all budget categories with progress
 *
 * GIVEN: A user wants to create a new budget
 * WHEN: They click the "Create Budget" button
 * THEN: A budget creation modal opens with form fields for category and amount
 *
 * GIVEN: A user creates a budget
 * WHEN: They enter a category name and monthly amount
 * THEN: The new budget appears in the budget list with a progress indicator
 *
 * GIVEN: A user has spent more than their budget
 * WHEN: The page displays their spending vs budget
 * THEN: The progress bar and color indicator show they are over budget (red)
 *
 * GIVEN: A user has budget rollover enabled
 * WHEN: A budget category has unspent remaining budget
 * THEN: The remaining amount rolls over to the next month
 *
 * GIVEN: A user wants to set a budget from expenses
 * WHEN: They click "Set from Expenses"
 * THEN: The budget is calculated based on past spending in that category
 */

/**
 * Budgets Component
 * Includes traditional budgeting view, zero-based budgeting (envelope-style), and forecasting
 */
import { createEffect, createMemo, createResource, createSignal, For, untrack } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import Badge from '../components/Badge'
import Button from '../components/Button'
import CategoryIcon, { getCategorySvg } from '../components/CategoryIcon'
import Chart from '../components/Chart'
import ConfirmButton from '../components/ConfirmButton'
import CategoryOrbits from '../components/Dashboard/CategoryOrbits'
import { Field, FormNotice, SubmitButton } from '../components/form'
import InfoTip from '../components/InfoTip'
import OrbitalDivider, { OrbitalAction } from '../components/OrbitalDivider'
import PeriodBar from '../components/PeriodBar'
import SectionRail from '../components/SectionRail'
import { SkeletonCard } from '../components/Skeleton'
import { Writable } from '../components/WriteGate'
import { getLocalCurrency } from '../core/api'
import {
  apiDelete,
  apiGet,
  apiHouseholdGet,
  apiPost,
  apiPut,
  errorStatus,
  showToast,
} from '../core/api'
import { plainMessage } from '../core/apiError'
import { useAppState } from '../core/appStore'
import { CATEGORY_PALETTE } from '../core/brandPalette'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { usePageAdds } from '../core/pageAddsRegistry'
import { gatedSource, refetchOnActive, usePageActive } from '../core/pageVisibility'
import { usePeriod } from '../core/periodStore'
import { REDESIGN_CAN_OPEN } from '../core/redesignGate'
import { theme } from '../core/theme'
import { dialogFocus } from '../utils/dialogFocus'
import { toYYYYMM } from '../utils/period'
import { createBudgetForm } from './budgetForm'
import styles from './BudgetsPage.module.css'
import { fromSpendingToast } from './budgetToasts'
import { createCategoryForm } from './categoryForm'
import { copyLastMonthToast } from './copyLastMonth'
import type { BudgetImprovement, ZeroBasedAllocation, ZeroBasedResponse } from '../types/models'
import type { FromSpendingAnswer } from './budgetToasts'
import type { CategoryFormValues } from './categoryForm'
import type { CopyLastMonthAnswer } from './copyLastMonth'

type AllocationStatus = 'ok' | 'warning' | 'over'

interface ForecastMonth {
  month: string
  label: string
  budget_amount: number
  predicted_spent: number
  adherence: number
  status: 'ok' | 'warning' | 'over'
  forecast_remaining: number
}

interface ForecastData {
  period: string
  history: unknown[]
  forecast: ForecastMonth[]
  total_budget: number
  avg_adherence: number
}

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
  status: AllocationStatus
  can_allocate: boolean
  is_budgeted: boolean
  is_fully_allocated: boolean
  rollover_enabled: boolean
}

interface ZeroBasedSummary {
  categories: CategoryAllocation[]
  remaining_income: number
  already_budgeted: number
  unassigned_budget: number
  period: string
  can_allocate: boolean
  total_budget: number
  total_spent: number
  remaining: number
  zero_based_remaining: number
  income: number
}

interface Category {
  id: number
  name: string
  type: 'expense' | 'income'
  color: string
  icon: string | null
  profile_id: number
  budget?: number
}

export default function Budgets() {
  const state = useAppState()
  const { period, helpers } = usePeriod()
  // The budget month follows the global focus period ("YYYY-MM" for any mode).
  const month = () => toYYYYMM(period())
  const [improvements, setImprovements] = createSignal<BudgetImprovement[]>([])
  const [budgetMessage, setBudgetMessage] = createSignal<string>('')
  const [budgetResource, { refetch: refetchBudget }] = createResource(
    // Gated on visibility: focus-month and profile changes refetch now only while
    // Budgets is visible; hidden, it is deferred and refetched once on the next show.
    // The budgets counter covers every write that moves these figures, wherever it was
    // made: this page's own actions, a transaction saved anywhere (spent), and a category
    // created, renamed or deleted (the rows themselves) — see ALSO_INVALIDATES.
    gatedSource('budgets', () => ({
      m: month(),
      pv: state.profileVersion,
      v: entityVersion('budgets'),
    })),
    async ({ m }) => {
      const [allocationsRes, summaryRes, forecastDataRaw] = await Promise.all([
        apiGet<ZeroBasedResponse>(`/api/budgets/zero-based?month=${m}`),
        apiGet<any>(`/api/budgets/zero-based/summary?month=${m}`),
        apiGet<ForecastData>(`/api/budgets/forecast?month=${m}`).catch(() => null),
      ])

      const allocationsList = (allocationsRes?.allocations || allocationsRes?.categories || []).map(
        (item: ZeroBasedAllocation): any => ({
          ...item,
          amount: item.amount || item.allocated || 0,
          allocated: item.amount || item.allocated || 0,
          status:
            item.status ||
            (item.percent_used > 100 ? 'over' : item.percent_used >= 90 ? 'warning' : 'ok'),
          is_fully_allocated:
            item.is_fully_allocated ?? (((item as any).is_budgeted as boolean) && item.amount > 0),
        })
      )
      const unallocated = summaryRes?.zero_based_remaining || summaryRes?.zeroBasedRemaining || 0
      return {
        allocations: allocationsList,
        summary: {
          ...summaryRes,
          categories: summaryRes?.allocations || summaryRes?.categories || [],
        },
        forecastData: forecastDataRaw || null,
        budgetMessage:
          unallocated > 0
            ? `Unallocated: ${new Intl.NumberFormat(undefined, { style: 'currency', currency: getLocalCurrency() }).format(unallocated)}`
            : `All income allocated!`,
      }
    }
  )
  // Read `.latest`, not the resource itself: `.latest` keeps returning the previous value
  // during a refetch and never re-triggers the page-level <Suspense>, so stepping the focus
  // period updates in place instead of flashing the whole page to the "Loading..." fallback.
  const loading = () => budgetResource.loading && !budgetResource.latest
  const allocations = () => budgetResource.latest?.allocations ?? []
  const summary = () => (budgetResource.latest?.summary ?? null) as ZeroBasedSummary | null
  const forecastData = () => budgetResource.latest?.forecastData ?? null

  const [showAllocateModal, setShowAllocateModal] = createSignal(false)
  const [selectedCategory, setSelectedCategory] = createSignal<CategoryAllocation | null>(null)
  // Allocate's values, field errors and notice (components/form), and its save
  // (features/budgetForm.ts): the month on screen's one budget for the category.
  const allocateForm = createBudgetForm({
    month,
    nameOf: (id) => allocations().find((a) => a.category_id === id)?.category_name,
    onSaved: () => setShowAllocateModal(false),
  })

  // Categories state
  const [categories, setCategories] = createSignal<Category[]>([])
  const [showCatModal, setShowCatModal] = createSignal(false)
  const [showCatBudgetModal, setShowCatBudgetModal] = createSignal(false)
  const [editingCategory, setEditingCategory] = createSignal<Category | null>(null)
  const [selectedCat, setSelectedCat] = createSignal<Category | null>(null)
  const [filterType, setFilterType] = createSignal<'all' | 'expense' | 'income'>('all')
  const [categoryBudgetSummary, setCategoryBudgetSummary] = createSignal<
    Record<number, { spent: number; budget: number; remaining: number; percent_used: number }>
  >({})
  // Set Budget on a category card: the same save as Allocate, for the card's category.
  const closeCatBudgetModal = () => {
    setShowCatBudgetModal(false)
    setSelectedCat(null)
  }
  const catBudgetForm = createBudgetForm({
    month,
    nameOf: (id) => categories().find((c) => c.id === id)?.name,
    onSaved: closeCatBudgetModal,
  })
  // The add/edit category dialog. What a save does, and what it says when the save is refused, is
  // categoryForm.ts, shared with the Categories page and the dialogs in Bills and Goals. No reload
  // after a save: the write bumped the categories counter, which the effect below tracks.
  const closeCatModal = () => {
    setShowCatModal(false)
    setEditingCategory(null)
  }
  const catForm = createCategoryForm({
    color: '#6e9bff',
    editing: editingCategory,
    onSaved: closeCatModal,
  })
  const openCatModal = (category: Category | null) => {
    setEditingCategory(category)
    catForm.open(category)
    setShowCatModal(true)
  }

  // Live preview of the icon the typed keyword resolves to. Must be a memo: a Solid
  // component body runs once, so <CategoryIcon icon={catForm.values.icon}> would render
  // whatever the field held at mount and never update as the user types.
  const catIconPreview = createMemo(() =>
    getCategorySvg(catForm.values.name, 18, catForm.values.icon)
  )

  const currentMonthNum = () => parseInt(month().split('-')[1])
  const currentYearNum = () => parseInt(month().split('-')[0])

  // Label for the month the "from last month" actions actually read from (the month
  // before the one being viewed), e.g. "June 2026" — so the buttons aren't ambiguous
  // when viewing older data.
  const prevMonthLabel = () => {
    const d = new Date(`${month()}-01T00:00:00`)
    d.setMonth(d.getMonth() - 1)
    return formatDate(d, 'monthLong')
  }
  // The month being viewed, in the same words, e.g. "July 2026".
  const monthLabel = () => formatDate(month(), 'monthLong')

  // Load historical improvements data for trend chart
  const loadImprovements = async () => {
    try {
      const data = await apiHouseholdGet<BudgetImprovement[]>(`/api/budgets/improvements?months=6`)
      setImprovements(data || [])
    } catch {
      // History loading is best-effort
    }
  }

  // Duplicate budgets from previous month
  const duplicateLastMonth = async () => {
    const [year, mon] = month().split('-')
    try {
      const result = await apiPost<CopyLastMonthAnswer & { ok: boolean; message?: string }>(
        '/api/budgets/duplicate-last',
        {
          year: parseInt(year),
          month: parseInt(mon),
        }
      )
      if (result.ok) {
        const toast = copyLastMonthToast(result, month())
        showToast(toast.message, toast.type)
        // No refetch here: the POST bumped the budgets counter, which the resource tracks.
      } else {
        showToast(result.message || 'Nothing to duplicate', 'info')
      }
    } catch (err) {
      showToast(plainMessage(err, "Couldn't copy last month's budgets. Try again."), 'error')
    }
  }

  // Give each category without a budget this month what it cost last month. A budget the month
  // already has is kept: the toast says how many were set and how many were already there.
  const setFromExpenses = async () => {
    const [year, mon] = month().split('-')
    try {
      const result = await apiPost<FromSpendingAnswer>('/api/budgets/from-expenses', {
        year: parseInt(year),
        month: parseInt(mon),
      })
      const said = fromSpendingToast(result, prevMonthLabel(), monthLabel())
      showToast(said.text, said.kind)
      // No refetch here: the POST bumped the budgets counter.
    } catch (err) {
      showToast(
        plainMessage(err, "Couldn't set budgets from last month's spending. Try again."),
        'error'
      )
    }
  }

  // Backfill every historical month's budgets from that month's actual spending.
  const backfillFromSpending = async () => {
    const okToRun = await showConfirm(
      'Set each past month’s budget to what you actually spent that month? This fills historical months so the charts are complete, and overwrites any budgets you already set in that range.'
    )
    if (!okToRun) return
    try {
      const result = await apiPost<{
        ok: boolean
        count?: number
        months?: number
        message?: string
      }>('/api/budgets/backfill-from-spending', {})
      if (result.ok) {
        showToast(
          `Backfilled ${result.count} budgets across ${result.months} month${result.months === 1 ? '' : 's'}`,
          'success'
        )
        // No refetch here: the POST bumped the budgets counter.
      } else {
        showToast(result.message || 'Nothing to backfill', 'info')
      }
    } catch (err) {
      showToast(
        plainMessage(err, "Couldn't backfill budgets from your spending. Try again."),
        'error'
      )
    }
  }

  // Toggle rollover for a budget
  const toggleRollover = async (budgetId: number, enabled: boolean) => {
    try {
      await apiPut(`/api/budgets/${budgetId}/rollover`, {
        rollover_enabled: enabled,
      })
      showToast(enabled ? 'Rollover enabled' : 'Rollover disabled', 'success')
      // No refetch here: the PUT bumped the budgets counter.
    } catch (err) {
      showToast(plainMessage(err, "Couldn't change rollover. Try again."), 'error')
    }
  }

  // Theme-aware chart colors (Canvas API doesn't resolve CSS custom properties)
  const chartColors = () => theme.getChartColors()

  // Format currency
  const formatCurrency = (value: number) => {
    const currency = getLocalCurrency()
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(value)
  }

  // Get status class
  const getStatusClass = (status: AllocationStatus) => {
    switch (status) {
      case 'over':
        return 'status-over'
      case 'warning':
        return 'status-warning'
      default:
        return 'status-ok'
    }
  }

  // Show allocate modal for a category
  const openAllocateModal = (category: CategoryAllocation) => {
    setSelectedCategory(category)
    // Pre-fill with the current allocation so an already-budgeted category opens ready to edit.
    allocateForm.open(
      category.category_id,
      category.is_budgeted && category.allocated > 0 ? category.allocated : null
    )
    setBudgetMessage('')
    setShowAllocateModal(true)
  }
  if (REDESIGN_CAN_OPEN) {
    // The add button's "Add allocation" opens what the section's button opens: the first category
    // without a budget, which the dialog's picker can change. With no category to allocate to there
    // is nothing to open, and the section's button is disabled, so the chip says why.
    const addAllocation = () => {
      const target = allocations().find((a) => !a.is_budgeted && a.can_allocate) ?? allocations()[0]
      if (target) openAllocateModal(target)
      else showToast('Add an expense category first, then give it a budget here.', 'info')
    }
    // Pressed before the month has loaded, the chip waits for it: until then the page cannot know
    // whether there is a category to give a budget to. A load that fails, or a page left meanwhile,
    // drops it; the page says what went wrong.
    const budgetsShown = usePageActive('budgets')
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
  }

  // Load categories
  const loadCategories = async () => {
    try {
      const [allRes, budgetRes] = await Promise.all([
        apiHouseholdGet<Category[]>('/api/categories'),
        apiHouseholdGet<any[]>(
          `/api/budgets/summary?year=${currentYearNum()}&month=${currentMonthNum()}`
        ).catch((): any[] => []),
      ])
      setCategories(allRes)
      const summary: Record<
        number,
        { spent: number; budget: number; remaining: number; percent_used: number }
      > = {}
      if (Array.isArray(budgetRes)) {
        for (const b of budgetRes) {
          summary[b.category_id] = {
            spent: b.spent || 0,
            budget: b.amount || 0,
            remaining: b.remaining || 0,
            percent_used: b.percentage || 0,
          }
        }
      }
      setCategoryBudgetSummary(summary)
    } catch (err) {
      console.error('Failed to load categories:', err)
    }
  }

  // Delete category. One deleted in another tab or on another device first answers 404: gone is
  // what was asked, so the page says so and drops the row, as Bills does for a bill. A failed
  // write bumps no counter, so this reload has to be asked for.
  const deleteCategory = async (id: number) => {
    try {
      await apiDelete(`/api/categories/${id}`)
      showToast('Category deleted successfully', 'success')
      // No reload here: the DELETE bumped the categories counter.
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast('That category was already deleted.', 'info')
        await loadCategories()
        return
      }
      console.error('Failed to delete category:', err)
      showToast(plainMessage(err, "Couldn't delete the category. Try again."), 'error')
    }
  }

  // Update category color
  const updateCategoryColor = async (id: number, color: string) => {
    try {
      await apiPut(`/api/categories/${id}`, { color })
      // No reload here: the PUT bumped the categories counter, which the effect below tracks.
    } catch (err) {
      console.error('Failed to update color:', err)
      showToast(plainMessage(err, "Couldn't change the color. Try again."), 'error')
    }
  }

  // Edit category
  const editCategory = (category: Category) => {
    openCatModal(category)
  }

  // Open budget modal for a category
  const openCatBudgetModal = (category: Category) => {
    setSelectedCat(category)
    // The month's budget, when it has one: a save changes it.
    catBudgetForm.open(category.id, categoryBudgetSummary()[category.id]?.budget || null)
    setShowCatBudgetModal(true)
  }

  // Improvements follow the profile and every budget write — they compare budgets against
  // spending, and transaction and category writes reach them through the `budgets` fan-out.
  // Categories follow profile + focus month, and also any category write made elsewhere —
  // including this page's own Add Category modal. Both gated on visibility — while Budgets is
  // hidden they are deferred and flushed once on the next show. The first run also performs the
  // initial load, so this replaces the old onMount + two effects (which triple-fetched
  // categories on mount).
  refetchOnActive(
    'budgets',
    () => [state.profileVersion, entityVersion('budgets')],
    () => {
      loadImprovements()
    }
  )
  refetchOnActive(
    'budgets',
    // The list carries each category's spent/budget summary, so budget writes move it too.
    () => [state.profileVersion, month(), entityVersion('categories'), entityVersion('budgets')],
    () => {
      loadCategories()
    }
  )

  return (
    <div data-test-id="budgets-page" class={`page page-budgets page-enter ${styles.budgetsPage}`}>
      <div class={styles.pageHeader}>
        <div class={styles.headerTop}>
          <h1 data-test-id="budgets-header" data-tour="budgets-header">
            Budgets
            {/* The old subtitle wrapped badly on phones — the explainer lives here now. */}
            <InfoTip
              testId="budgets-subtitle"
              text="Zero-based budgeting: allocate every dollar to a category"
            />
          </h1>
        </div>
      </div>

      {/* Jump-to-section orbit rail (desktop) — anchors are the OrbitalDividers below. */}
      <SectionRail
        sections={[
          { id: 'budgets-sec-overview', label: 'Overview' },
          { id: 'budgets-sec-allocation', label: 'Category Allocation' },
          ...(allocations().length > 0
            ? [{ id: 'budgets-sec-spending', label: 'Spending vs Budget' }]
            : []),
          ...(improvements().length > 0
            ? [{ id: 'budgets-sec-adherence', label: 'Monthly Adherence' }]
            : []),
          { id: 'budgets-sec-forecast', label: 'Budget Forecast' },
          { id: 'budgets-sec-table', label: 'Category Allocations' },
          { id: 'budgets-sec-categories', label: 'Categories' },
        ]}
      />

      {/* Global period navigator */}
      <PeriodBar
        hostTestId="month-selector"
        tourAnchor="budgets-month"
        class={styles.periodBarSlot}
      />

      {/* Budget Summary Cards */}
      <div
        id="budgets-sec-overview"
        data-test-id="budget-summary"
        class={styles.budgetSummary}
        data-tour="budgets-summary"
        style={{ 'scroll-margin-top': '18px' }}
      >
        <div data-test-id="budgets-summary-income" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Income</div>
          <div class={styles.summaryValue}>{formatCurrency(summary()?.income ?? 0)}</div>
        </div>
        <div data-test-id="budgets-summary-allocated" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Allocated</div>
          <div class={styles.summaryValue}>{formatCurrency(summary()?.total_budget || 0)}</div>
        </div>
        <div data-test-id="budgets-summary-spent" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Spent</div>
          <div class={styles.summaryValue}>{formatCurrency(summary()?.total_spent || 0)}</div>
        </div>
        <div
          data-test-id="budgets-summary-remaining"
          class={`${styles.summaryCard} ${styles.highlighted}`}
        >
          <div class={styles.summaryLabel}>Remaining</div>
          <div class={styles.summaryValue}>{formatCurrency(summary()?.remaining || 0)}</div>
        </div>
        <div data-test-id="budgets-summary-unallocated" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Unallocated</div>
          <div class={styles.summaryValue}>
            {formatCurrency(summary()?.zero_based_remaining || 0)}
          </div>
        </div>
      </div>

      {/* Category Allocation Chart */}
      <div data-test-id="budgets-chart-allocation" class={styles.categoryChartSection}>
        <OrbitalDivider id="budgets-sec-allocation" label="Category Allocation" />
        <div class={styles.chartWrapper}>
          {allocations().length === 0 ? (
            <div class={styles.emptyState}>No allocations for this month</div>
          ) : (
            <CategoryOrbits
              categories={allocations().map((a) => ({
                category_name: a.category_name,
                category_color: a.category_color,
                amount: a.allocated,
              }))}
              periodText={helpers.label(period())}
              label="budgeted"
              maxRings={7}
            />
          )}
        </div>
      </div>

      {/* Spending vs Budget Bar Chart */}
      {allocations().length > 0 && (
        <div class={styles.categoryChartSection}>
          <OrbitalDivider id="budgets-sec-spending" label="Spending vs Budget" />
          <div class={styles.chartWrapper}>
            <Chart
              type="bar"
              data={{
                labels: allocations().map((a) => a.category_name),
                datasets: [
                  {
                    label: 'Budget',
                    data: allocations().map((a) => a.allocated),
                    backgroundColor: 'rgba(110, 155, 255, 0.55)',
                    borderColor: 'rgba(110, 155, 255, 1)',
                    borderWidth: 1,
                  },
                  {
                    label: 'Spent',
                    data: allocations().map((a) => a.spent),
                    backgroundColor: 'rgba(240, 168, 96, 0.55)',
                    borderColor: 'rgba(240, 168, 96, 1)',
                    borderWidth: 1,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'top',
                    labels: {
                      usePointStyle: true,
                      padding: 15,
                      font: { size: 12 },
                      color: chartColors().legend,
                    },
                  },
                },
                scales: {
                  x: { ticks: { color: chartColors().text }, grid: { color: chartColors().grid } },
                  y: {
                    beginAtZero: true,
                    ticks: {
                      callback: (value: any) => {
                        return new Intl.NumberFormat(undefined, {
                          style: 'currency',
                          currency: getLocalCurrency(),
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 0,
                        }).format(value)
                      },
                      color: chartColors().text,
                    },
                    grid: { color: chartColors().grid },
                  },
                },
              }}
              height={300}
              width="100%"
            />
          </div>
        </div>
      )}

      {/* Historical Adherence Trend Chart */}
      {improvements().length > 0 && (
        <div class={styles.categoryChartSection}>
          <OrbitalDivider id="budgets-sec-adherence" label="Monthly Adherence Trend" />
          <div class={styles.chartWrapper}>
            <Chart
              type="line"
              data={{
                labels: [...improvements()].reverse().map((item) => item.month),
                datasets: [
                  {
                    label: 'Adherence %',
                    data: [...improvements()].reverse().map((item) => item.adherence_pct),
                    borderColor: 'rgba(110, 155, 255, 1)',
                    backgroundColor: 'rgba(110, 155, 255, 0.12)',
                    fill: true,
                    tension: 0.3,
                    pointRadius: 4,
                    pointBackgroundColor: 'rgba(110, 155, 255, 1)',
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'top',
                    labels: {
                      usePointStyle: true,
                      padding: 15,
                      font: { size: 12 },
                      color: chartColors().legend,
                    },
                  },
                  tooltip: {
                    callbacks: {
                      label: (ctx: any) => `${ctx.parsed.y.toFixed(1)}%`,
                    },
                  },
                },
                scales: {
                  x: { ticks: { color: chartColors().text }, grid: { color: chartColors().grid } },
                  y: {
                    beginAtZero: false,
                    min: 0,
                    max: 100,
                    ticks: {
                      callback: (value: any) => `${value}%`,
                      color: chartColors().text,
                    },
                    grid: { color: chartColors().grid },
                  },
                },
              }}
              height={250}
              width="100%"
            />
          </div>
        </div>
      )}

      {/* Forecast Section */}
      <OrbitalDivider id="budgets-sec-forecast" label="Budget Forecast" />
      <div data-test-id="budgets-forecast" class={styles.budgetForecast}>
        {forecastData() ? (
          <>
            {/* Adherence Stats */}
            <div class={styles.forecastStats}>
              <div class={styles.statItem}>
                <div class={styles.statLabel}>Historical Adherence</div>
                <div
                  class={styles.statValue}
                  classList={{
                    [styles.positive]: forecastData()!.avg_adherence >= 80,
                  }}
                >
                  {forecastData()!.avg_adherence}%
                </div>
              </div>
              <div class={styles.statItem}>
                <div class={styles.statLabel}>Total Budget</div>
                <div class={styles.statValue}>{formatCurrency(forecastData()!.total_budget)}</div>
              </div>
            </div>

            {/* Forecast Chart */}
            <div class={styles.forecastChart}>
              <div class={styles.chartRow}>
                <span class={styles.chartLabel}>Month</span>
                <span class={styles.chartLabel}>Budget</span>
                <span class={styles.chartLabel}>Predicted</span>
                <span class={styles.chartLabel}>Adherence</span>
                <span class={styles.chartLabel}>Status</span>
              </div>
              <For each={forecastData()!.forecast}>
                {(fm) => (
                  <div class={styles.chartRow} data-index={fm.month}>
                    <span class={styles.chartLabel}>{fm.label}</span>
                    <span class={`${styles.chartValue} ${styles.budgetVal}`}>
                      {formatCurrency(fm.budget_amount)}
                    </span>
                    <span class={`${styles.chartValue} ${styles.actualVal}`}>
                      {formatCurrency(fm.predicted_spent)}
                    </span>
                    <span class={styles.chartValue}>{Math.round(fm.adherence)}%</span>
                    <span
                      class={`${styles.chartStatus} ${styles[`chartStatus${fm.status.charAt(0).toUpperCase() + fm.status.slice(1)}`]}`}
                    >
                      {fm.status === 'over'
                        ? 'Over'
                        : fm.status === 'warning'
                          ? 'Warning'
                          : 'On Track'}
                    </span>
                  </div>
                )}
              </For>
            </div>

            {/* Refresh Forecast Button */}
            <Button variant="outline" onClick={refetchBudget}>
              Refresh Forecast
            </Button>
          </>
        ) : (
          <div class={styles.emptyState}>Loading forecast...</div>
        )}
      </div>

      {/* Error */}

      {/* Allocation Table */}
      <div
        data-test-id="budget-allocations"
        class={styles.budgetAllocations}
        data-tour="budgets-allocations"
      >
        {/* Section header IS the divider; the bulk tools + CTA dock in its action slot. */}
        <OrbitalDivider
          id="budgets-sec-table"
          testId="table-header"
          label="Category Allocations"
          actions={
            <Writable>
              <OrbitalAction
                onClick={duplicateLastMonth}
                title={`Copy the budget amounts from ${prevMonthLabel()} into the month you're viewing`}
                icon={
                  <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"
                    />
                  </svg>
                }
              >
                Copy {prevMonthLabel()} Budgets
              </OrbitalAction>
              <OrbitalAction
                onClick={setFromExpenses}
                title={`Give each category without a budget what you spent on it in ${prevMonthLabel()}`}
                icon={
                  <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                    />
                  </svg>
                }
              >
                From {prevMonthLabel()} Expenses
              </OrbitalAction>
              <OrbitalAction
                onClick={backfillFromSpending}
                title="Set every past month's budgets to that month's actual spending — fills historical months so the charts are complete"
                icon={
                  <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M3 12a9 9 0 019-9 9.75 9.75 0 016.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 01-9 9 9.75 9.75 0 01-6.74-2.74L3 16m0 5v-5h5"
                    />
                  </svg>
                }
              >
                Backfill from Spending
              </OrbitalAction>
              <OrbitalAction
                testId="budgets-add-allocation-btn"
                variant="primary"
                onClick={() => {
                  // Default to the first unbudgeted category; the modal has a picker so the
                  // user can change it (or pick any category when all are budgeted).
                  const target =
                    allocations().find((a) => !a.is_budgeted && a.can_allocate) ?? allocations()[0]
                  if (target) {
                    openAllocateModal(target)
                  }
                }}
                disabled={allocations().length === 0}
              >
                Add Allocation
              </OrbitalAction>
            </Writable>
          }
        />

        {loading() ? (
          // Keeps the `loading-state` hook the text placeholder carried — Categories, Bills and
          // Retirement all key their "wait for the list" step on that id, and dropping it here
          // would leave Budgets the odd page out.
          <div data-test-id="loading-state">
            <SkeletonCard count={3} />
          </div>
        ) : allocations().length === 0 ? (
          <div class={styles.emptyState}>
            <p>No allocations for this month yet.</p>
            <p>Start by allocating income to expense categories.</p>
            <button
              class={styles.btnPrimary}
              onClick={() => {
                const target =
                  allocations().find((a) => !a.is_budgeted && a.can_allocate) ?? allocations()[0]
                if (target) {
                  openAllocateModal(target)
                }
              }}
            >
              Create First Allocation
            </button>
          </div>
        ) : (
          <div class={styles.tableContainer}>
            <table data-test-id="data-table" class={styles.dataTable}>
              <thead>
                <tr>
                  <th>Category</th>
                  <th class={styles.numHeader}>Amount</th>
                  <th class={styles.numHeader}>Spent</th>
                  <th class={styles.numHeader}>Remaining</th>
                  <th>% Used</th>
                  <th>Status</th>
                  <th>Rollover</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                <For each={allocations()}>
                  {(item) => (
                    <tr
                      data-test-id="budgets-allocation-row"
                      class={styles[getStatusClass(item.status)]}
                    >
                      <td>
                        <div class={styles.categoryCell}>
                          <div
                            class={styles.categoryIcon}
                            style={`--bg-color: ${item.category_color}`}
                          >
                            {getCategorySvg(item.category_name)}
                          </div>
                          <span
                            data-test-id="budgets-allocation-category"
                            class={styles.categoryName}
                          >
                            {item.category_name}
                          </span>
                        </div>
                      </td>
                      <td data-test-id="budgets-allocation-amount" class={styles.amountCol}>
                        {formatCurrency(item.allocated)}
                      </td>
                      <td class={styles.amountCol}>{formatCurrency(item.spent)}</td>
                      <td class={`${styles.amountCol} ${styles.statusOk}`}>
                        {formatCurrency(item.remaining_budget)}
                      </td>
                      <td class={styles.percentCol}>
                        <div data-test-id="budgets-allocation-progress" class={styles.progressBar}>
                          <div
                            class={styles.progressFill}
                            style={`width: ${item.percent_used}%; --color: ${item.category_color}`}
                          />
                        </div>
                        <span data-test-id="budgets-allocation-percent" class={styles.percentValue}>
                          {Math.round(item.percent_used)}%
                        </span>
                      </td>
                      <td class={styles.statusCol}>
                        <div style={{ display: 'flex', gap: '6px', 'flex-wrap': 'wrap' }}>
                          {item.status === 'over' && <Badge status="over">Over Budget</Badge>}
                          {item.status === 'warning' && <Badge status="warning">Near Limit</Badge>}
                          {item.status === 'ok' && <Badge status="ok">On Track</Badge>}
                          {item.is_fully_allocated && <Badge status="ok">Fully Allocated</Badge>}
                        </div>
                      </td>
                      <td class={styles.actionsCol}>
                        {item.budget_id ? (
                          <Writable
                            fallback={
                              <span class={styles.budgetMessage}>
                                {item.rollover_enabled ? 'ON' : 'OFF'}
                              </span>
                            }
                          >
                            <button
                              class={item.rollover_enabled ? styles.rolloverOn : styles.rolloverOff}
                              onClick={() => {
                                toggleRollover(item.budget_id!, !item.rollover_enabled)
                              }}
                              title={item.rollover_enabled ? 'Disable rollover' : 'Enable rollover'}
                            >
                              {item.rollover_enabled ? 'ON' : 'OFF'}
                            </button>
                          </Writable>
                        ) : (
                          <span class={styles.budgetMessage}>--</span>
                        )}
                      </td>
                      <td class={styles.actionsCol}>
                        <Writable>
                          {item.is_budgeted ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                openAllocateModal(item)
                              }}
                            >
                              Change
                            </Button>
                          ) : item.can_allocate ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                openAllocateModal(item)
                              }}
                            >
                              Allocate
                            </Button>
                          ) : (
                            <span class={styles.budgetMessage}>{budgetMessage()}</span>
                          )}
                        </Writable>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Categories Section */}
      <div class={styles.categoriesSection}>
        <OrbitalDivider
          id="budgets-sec-categories"
          label="Categories"
          actions={
            <Writable>
              <OrbitalAction
                variant="primary"
                onClick={() => {
                  openCatModal(null)
                }}
              >
                Add Category
              </OrbitalAction>
            </Writable>
          }
        />

        <div class={styles.categoriesFilter}>
          <button
            class={`${styles.filterTab} ${filterType() === 'all' ? styles.filterTabActive : ''}`}
            onClick={() => setFilterType('all')}
          >
            All Categories
          </button>
          <button
            class={`${styles.filterTab} ${filterType() === 'expense' ? styles.filterTabActive : ''}`}
            onClick={() => setFilterType('expense')}
          >
            Expenses
          </button>
          <button
            class={`${styles.filterTab} ${filterType() === 'income' ? styles.filterTabActive : ''}`}
            onClick={() => setFilterType('income')}
          >
            Income
          </button>
        </div>

        {categories().length === 0 ? (
          <div class={styles.emptyState}>
            <p>No categories yet</p>
            <p>Create your first category to start organizing your transactions.</p>
          </div>
        ) : (
          <div class={styles.categoriesGridScroll}>
            <div class={styles.categoriesGrid}>
              <For
                each={categories().filter((c) =>
                  filterType() === 'all' ? true : c.type === filterType()
                )}
              >
                {(category) => {
                  const summary = categoryBudgetSummary()[category.id]
                  const spent = summary?.spent || 0
                  const budget = summary?.budget || 0
                  const remaining = summary?.remaining ?? budget - spent
                  const percentUsed = summary?.percent_used || 0
                  const isOverBudget = percentUsed > 100

                  return (
                    <div class={styles.categoryCard} style={`--cat-color: ${category.color}`}>
                      <div class={styles.catCardHeader}>
                        <div
                          class={styles.catCardIcon}
                          style={`background: ${category.color}20; color: ${category.color}`}
                        >
                          <CategoryIcon name={category.name} icon={category.icon} size={18} />
                        </div>
                        <div class={styles.catCardInfo}>
                          <h3 class={styles.catCardName}>{category.name}</h3>
                          <span class={styles.catCardType}>{category.type}</span>
                        </div>
                        <Writable>
                          <div
                            data-test-id="budgets-category-actions"
                            class={styles.catCardActions}
                          >
                            <button
                              class={styles.catActionBtn}
                              onClick={() => {
                                openCatBudgetModal(category)
                              }}
                              title="Set Budget"
                              aria-label={`Set budget for ${category.name}`}
                            >
                              <svg
                                width="16"
                                height="16"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                            </button>
                            <button
                              class={styles.catActionBtn}
                              onClick={() => {
                                editCategory(category)
                              }}
                              title="Edit"
                              aria-label={`Edit ${category.name}`}
                            >
                              <svg
                                width="16"
                                height="16"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <ConfirmButton
                              class={styles.catActionBtn}
                              onConfirm={() => deleteCategory(category.id)}
                              message="Delete this category? This can’t be undone."
                              aria-label={`Delete the ${category.name} category`}
                              label={
                                <svg
                                  width="16"
                                  height="16"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              }
                            />
                          </div>
                        </Writable>
                      </div>
                      <div class={styles.catCardSpending}>
                        <div class={styles.catSpendingHeader}>
                          <span class={styles.catSpendingLabel}>Spent</span>
                          <span
                            class={`${styles.catSpendingAmount} ${isOverBudget ? styles.catOver : ''}`}
                          >
                            {formatCurrency(spent)}
                          </span>
                        </div>
                        {category.type === 'expense' && budget > 0 && (
                          <>
                            <div class={styles.catProgressBar}>
                              <div
                                class={`${styles.catProgressFill} ${isOverBudget ? styles.catOver : ''}`}
                                style={{ width: `${Math.min(100, percentUsed)}%` }}
                              />
                            </div>
                            <div class={styles.catSpendingFooter}>
                              <span class={styles.catBudgetLimit}>
                                {formatCurrency(budget)} limit
                              </span>
                              <span
                                class={`${styles.catRemaining} ${isOverBudget ? styles.catOver : ''}`}
                              >
                                {formatCurrency(remaining)} remaining
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                      <div class={styles.catColorPicker}>
                        <span class={styles.catColorLabel}>Color:</span>
                        <div class={styles.catColorDots}>
                          <For each={CATEGORY_PALETTE}>
                            {(color) => (
                              <button
                                class={`${styles.catColorDot} ${category.color === color ? styles.catColorDotActive : ''}`}
                                style={{ background: color }}
                                onClick={() => updateCategoryColor(category.id, color)}
                                title={color}
                              >
                                {category.color === color && (
                                  <svg
                                    width="12"
                                    height="12"
                                    fill="none"
                                    stroke="white"
                                    stroke-width="3"
                                    viewBox="0 0 24 24"
                                  >
                                    <path d="M20 6L9 17l-5-5" />
                                  </svg>
                                )}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>
                    </div>
                  )
                }}
              </For>
            </div>
          </div>
        )}
      </div>

      {/* Allocate Modal */}
      {showAllocateModal() && selectedCategory() && (
        <div
          class={styles.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAllocateModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowAllocateModal(false) })
            }}
            data-test-id="budgets-allocate-modal"
            class={`${styles.modal} ${styles.modalSmall}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="budgets-allocate-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <h3 id="budgets-allocate-heading">Allocate Budget</h3>
              <button
                class={styles.modalClose}
                onClick={() => setShowAllocateModal(false)}
                aria-label="Close modal"
              >
                <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
            <form {...allocateForm.attrs}>
              <div class={styles.modalBody}>
                <FormNotice form={allocateForm} testId="budgets-allocate-notice" />
                <Field
                  form={allocateForm}
                  name="category_id"
                  label="Category"
                  class={styles.catFormGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.formInput}
                      value={allocateForm.values.category_id}
                      onInput={(e) => {
                        allocateForm.set('category_id', e.currentTarget.value)
                        const cid = Number(e.currentTarget.value)
                        const cat = allocations().find((a) => a.category_id === cid)
                        if (cat) setSelectedCategory(cat)
                      }}
                    >
                      <For each={allocations()}>
                        {(a) => (
                          <option
                            value={String(a.category_id)}
                            selected={String(a.category_id) === allocateForm.values.category_id}
                          >
                            {a.category_name}
                            {a.is_budgeted ? ` (currently ${formatCurrency(a.allocated)})` : ''}
                          </option>
                        )}
                      </For>
                    </select>
                  )}
                </Field>
                <Field
                  form={allocateForm}
                  name="amount"
                  label="Amount"
                  labelClass={styles.formLabel}
                  hintClass={styles.helpText}
                  hint={`Available unallocated: ${formatCurrency(summary()?.unassigned_budget || 0)}`}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.formInput}
                      value={allocateForm.values.amount}
                      onInput={(e) => allocateForm.set('amount', e.currentTarget.value)}
                      placeholder="0.00"
                      autocapitalize="off"
                    />
                  )}
                </Field>
              </div>
              <div class={styles.modalFooter}>
                <button
                  type="button"
                  class={styles.btnGhost}
                  onClick={() => setShowAllocateModal(false)}
                >
                  Cancel
                </button>
                <SubmitButton
                  class={styles.btnPrimary}
                  busy={allocateForm.submitting()}
                  busyLabel="Allocating…"
                >
                  Allocate
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Category Modal */}
      {showCatModal() && (
        <div
          data-test-id="budgets-category-modal"
          class={styles.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCatModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeCatModal })
            }}
            class={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="budgets-category-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <h3 id="budgets-category-heading">
                {editingCategory() ? 'Edit Category' : 'Add Category'}
              </h3>
              <button class={styles.modalClose} onClick={closeCatModal}>
                <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <form class={styles.modalBody} {...catForm.attrs}>
              <FormNotice form={catForm} />
              <Field
                form={catForm}
                name="name"
                label="Category Name"
                class={styles.catFormGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.formInput}
                    placeholder="e.g., Food, Rent"
                    value={catForm.values.name}
                    onInput={(e) => catForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={catForm}
                name="type"
                label="Category Type"
                class={styles.catFormGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={styles.formInput}
                    value={catForm.values.type}
                    onInput={(e) =>
                      catForm.set('type', e.currentTarget.value as CategoryFormValues['type'])
                    }
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                )}
              </Field>
              <Field
                form={catForm}
                name="icon"
                label="Icon"
                class={styles.catFormGroup}
                labelClass={styles.formLabel}
                hintClass={styles.fieldHint}
                hint="Type a keyword and we pick the matching icon. Leave it blank to choose one from the category name."
              >
                {(control) => (
                  <div class={styles.iconField}>
                    <input
                      {...control}
                      type="text"
                      class={styles.formInput}
                      placeholder="e.g., food, home, car"
                      value={catForm.values.icon}
                      onInput={(e) => catForm.set('icon', e.currentTarget.value)}
                      maxlength="32"
                    />
                    <span class={styles.iconPreview} aria-hidden="true">
                      {catIconPreview()}
                    </span>
                  </div>
                )}
              </Field>
              <Field
                form={catForm}
                name="color"
                label="Color"
                group
                class={styles.catFormGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <div {...control} class={styles.catColorDots}>
                    <For each={CATEGORY_PALETTE}>
                      {(color) => (
                        <button
                          type="button"
                          data-test-id="category-color-swatch"
                          class={`${styles.catColorDot} ${styles.catColorDotLarge} ${catForm.values.color === color ? styles.catColorDotActive : ''}`}
                          style={{ background: color }}
                          onClick={() => catForm.set('color', color)}
                          title={color}
                        >
                          {catForm.values.color === color && (
                            <svg
                              width="14"
                              height="14"
                              fill="none"
                              stroke="white"
                              stroke-width="3"
                              viewBox="0 0 24 24"
                            >
                              <path d="M20 6L9 17l-5-5" />
                            </svg>
                          )}
                        </button>
                      )}
                    </For>
                  </div>
                )}
              </Field>
              <div class={styles.modalFooter}>
                <button type="button" class={styles.btnGhost} onClick={closeCatModal}>
                  Cancel
                </button>
                <SubmitButton
                  class={styles.btnPrimary}
                  busy={catForm.submitting()}
                  busyLabel={editingCategory() ? 'Updating…' : 'Adding…'}
                >
                  {editingCategory() ? 'Update' : 'Add'} Category
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Budget Modal */}
      {showCatBudgetModal() && selectedCat() && (
        <div
          class={styles.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCatBudgetModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeCatBudgetModal })
            }}
            class={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="budgets-category-budget-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <h3 id="budgets-category-budget-heading">Set Budget</h3>
              <button class={styles.modalClose} onClick={closeCatBudgetModal}>
                <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <form {...catBudgetForm.attrs}>
              <div class={styles.modalBody}>
                <p class={styles.modalText}>
                  Set a monthly budget for <strong>{selectedCat()!.name}</strong>
                </p>
                <FormNotice form={catBudgetForm} testId="budgets-set-budget-notice" />
                <Field
                  form={catBudgetForm}
                  name="amount"
                  label="Monthly Budget Amount"
                  class={styles.catFormGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.formInput}
                      placeholder="500.00"
                      value={catBudgetForm.values.amount}
                      onInput={(e) => catBudgetForm.set('amount', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </div>
              <div class={styles.modalFooter}>
                <button type="button" class={styles.btnGhost} onClick={closeCatBudgetModal}>
                  Cancel
                </button>
                <SubmitButton
                  class={styles.btnPrimary}
                  busy={catBudgetForm.submitting()}
                  busyLabel="Saving…"
                >
                  Save Budget
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

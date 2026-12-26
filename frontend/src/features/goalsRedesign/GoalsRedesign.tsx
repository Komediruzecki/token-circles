/**
 * Redesigned Savings goals page.
 *
 * Matches the locked Round-2 spec while preserving every open-gate contract:
 * - Root carries data-test-id="page-goals", header carries data-test-id="goals-header".
 * - Preserves usePageAdds('goals', { goal: openNewGoal }) and <Show when={headerAddsShown()}>
 *   fallback add-goal-btn.
 * - Header: title + All / Active / Reached filter pills + current date stamp.
 * - Unified 4-cell flat KPI strip (Total saved, Remaining to save, Monthly contributions, Reached).
 * - Equal-height 3-column goal cards with glow-free flat SVG GoalRings (zero <defs> ID collisions),
 *   strict One Warm Touch on the single soonest active deadline, "Add funds" (AddFundsDialog.tsx)
 *   and Edit/Delete actions. A goal is added and changed in GoalDialog.tsx.
 * - Straight-segment Goal projections SVG from zero baseline with neutral --text direct endpoint labels.
 * - Full WriteGate protection (Writable; App.tsx renders ViewOnlyBanner) and shared createGoalForm / createContributionForm.
 * - With several profiles selected the page holds each one's goals: a card says whose it is
 *   (ProfileOwnerBadge), its actions follow that profile's share (rowIsReadOnly), and a change to
 *   it goes to that profile, never the active one (goalForm.ts).
 */
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { formatPercent } from '../../../../shared/i18n/format'
import { addMonths } from '../../../../shared/retirement'
import { ChartFrame, ChartTooltip, scaleY } from '../../components/charts'
import ConfirmButton from '../../components/ConfirmButton'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import OrbitalDivider from '../../components/OrbitalDivider'
import PageTitle from '../../components/PageTitle'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import { Writable } from '../../components/WriteGate'
import {
  apiDelete,
  apiHouseholdGet,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { rowIsReadOnly } from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { localToday } from '../../utils/period'
import { createContributionForm, createGoalForm } from '../goalForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import AddFundsDialog from './AddFundsDialog'
import GoalDialog from './GoalDialog'
import { GOALS } from './goals.messages'
import {
  chartGoalName,
  goalPercent,
  goalsSummary,
  isGoalActive,
  isGoalReached,
  monthlyPace,
  monthsToTarget,
  projectedValue,
  projectGoal,
  PROJECTION_MAX_GOALS,
  projectionLead,
  projectionScale,
  projectionWaypoints,
  urgentGoalId as soonestGoalId,
} from './goalsMath'
import styles from './GoalsRedesign.module.css'
import type { TooltipEntry } from '../../components/charts'

type GoalFilter = 'all' | 'active' | 'reached'

const GOAL_FILTERS = ['all', 'active', 'reached'] as const satisfies readonly GoalFilter[]

interface Goal {
  id: number
  name: string
  target_amount: number
  current_amount: number
  monthly_contribution?: number | null
  target_date: string | null
  deadline?: string | null
  tracking_start_date?: string | null
  profile_id: number
  created_at: string
  category_id?: number | null
}

interface RawGoal extends Omit<Goal, 'target_date'> {
  target_date?: string | null
  deadline?: string | null
}

interface CategoryOption {
  id: number
  name: string
  color: string
  type: string
  /** The profile that owns the category: a goal links to its own profile's only. */
  profile_id?: number | null
}

const wholeMoney = (amount: number) =>
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

function monthLabelFromNow(monthsAhead: number): string {
  const ym = addMonths(localToday().slice(0, 7), Math.max(0, Math.ceil(monthsAhead)))
  return formatDate(ym, 'month')
}

export default function GoalsRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef)

  const [goals, setGoals] = createSignal<Goal[]>([])
  const [categories, setCategories] = createSignal<CategoryOption[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<{ error: unknown } | null>(null)
  const [filter, setFilter] = createSignal<GoalFilter>('all')

  // Show all goals when the guided tour highlights the list and the active filter matches none.
  createEffect(() => {
    if (!spotlightActive()) return
    const step = tourSteps()[spotlightStep()]
    if (
      step?.targetSelector === '[data-tour="goals-list"]' &&
      goals().length > 0 &&
      filter() !== 'all'
    ) {
      setFilter('all')
    }
  })
  const filterTabRefs: Partial<Record<GoalFilter, HTMLButtonElement>> = {}
  const [isNarrowChart, setIsNarrowChart] = createSignal(
    typeof window !== 'undefined' && window.innerWidth < 600
  )
  let chartRo: ResizeObserver | null = null

  const bindChartBox = (el: HTMLDivElement) => {
    chartRo?.disconnect()
    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setIsNarrowChart(el.clientWidth < 560)
      }
    }
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    chartRo = new ResizeObserver(updateWidth)
    chartRo.observe(el)
  }

  onCleanup(() => {
    chartRo?.disconnect()
  })

  const [showAddModal, setShowAddModal] = createSignal(false)
  const [editingGoal, setEditingGoal] = createSignal<Goal | null>(null)
  /** The goal "Add funds" is open on. */
  const [funded, setFunded] = createSignal<Goal | null>(null)
  const [projTip, setProjTip] = createSignal<{
    title: () => string
    entries: () => TooltipEntry[]
    xPercent: number
    yPercent: number
  } | null>(null)

  const closeGoalModal = () => {
    setShowAddModal(false)
    setEditingGoal(null)
  }

  const goalForm = createGoalForm({
    onSaved: closeGoalModal,
  })

  const contribForm = createContributionForm({
    onSaved: () => {
      setFunded(null)
    },
  })

  const openNewGoal = () => {
    setEditingGoal(null)
    goalForm.open()
    setShowAddModal(true)
  }

  const openEditGoal = (g: Goal) => {
    if (rowIsReadOnly(g.profile_id)) return
    setEditingGoal(g)
    goalForm.open({ ...g, monthly_contribution: g.monthly_contribution ?? 0 })
    setShowAddModal(true)
  }

  const openContribute = (g: Goal) => {
    if (rowIsReadOnly(g.profile_id)) return
    contribForm.open({ id: g.id, name: g.name, profile_id: g.profile_id })
    setFunded(g)
  }

  usePageAdds('goals', { goal: openNewGoal })

  const loadGoals = async () => {
    setLoadError(null)
    try {
      const data = await apiHouseholdGet<RawGoal[]>('/api/savings-goals')
      setGoals(
        Array.isArray(data)
          ? data.map((s) => {
              const targetDate = s.target_date || s.deadline || null
              return {
                ...s,
                target_amount: s.target_amount || 0,
                current_amount: s.current_amount || 0,
                monthly_contribution: s.monthly_contribution ?? 0,
                target_date: targetDate,
                deadline: s.deadline || targetDate,
                category_id: s.category_id ?? null,
                tracking_start_date: s.tracking_start_date ?? null,
              }
            })
          : []
      )
    } catch (err) {
      console.error('Failed to load goals:', err)
      setLoadError({ error: err })
    } finally {
      setLoading(false)
      signalPageReady('goals')
    }
  }

  const loadCategories = async () => {
    try {
      const data = await apiHouseholdGet<CategoryOption[]>('/api/categories')
      setCategories(Array.isArray(data) ? data : [])
    } catch {
      /* ignore transient category load error */
    }
  }

  refetchOnActive(
    'goals',
    () =>
      [
        state.profileVersion,
        entityVersion('savings-goals'),
        entityVersion('transactions'),
      ] as const,
    () => {
      void loadGoals()
    }
  )

  refetchOnActive(
    'goals',
    () => [state.profileVersion, entityVersion('categories')] as const,
    () => {
      void loadCategories()
    }
  )

  const handleDeleteGoal = async (g: Goal) => {
    if (rowIsReadOnly(g.profile_id)) return
    try {
      await apiDelete(`/api/savings-goals/${g.id}`, { profileId: g.profile_id })
      showToast(GOALS.deleted({ goal: g.name }), 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast(GOALS.gone({ goal: g.name }), 'info')
        void loadGoals()
        return
      }
      showToast(plainMessage(err, GOALS.notDeleted), 'error')
    }
  }

  const categoryNameById = createMemo(() => {
    const map = new Map<number, string>()
    for (const c of categories()) map.set(c.id, c.name)
    return map
  })

  // With goals from more than one profile, each says whose it is.
  const multiProfile = createMemo(() => spansProfiles(goals()))

  // A goal links to a category of its own profile only (both runtimes refuse another's at the
  // field), so an edit offers that profile's categories, and a new goal the active profile's.
  const categoryOptions = createMemo(() => {
    const profile = editingGoal()?.profile_id ?? activeProfileId()
    return categories().filter(
      (c) => c.profile_id === undefined || c.profile_id === null || c.profile_id === profile
    )
  })

  const activeGoals = createMemo(() => goals().filter(isGoalActive))
  const reachedGoals = createMemo(() => goals().filter(isGoalReached))

  const filteredGoals = createMemo(() => {
    const f = filter()
    if (f === 'active') return activeGoals()
    if (f === 'reached') return reachedGoals()
    return goals()
  })

  const summary = createMemo(() => goalsSummary(goals()))
  const totalSaved = () => summary().totalSaved
  const totalTarget = () => summary().totalTarget
  const totalRemaining = () => summary().totalRemaining
  const totalMonthly = () => summary().totalMonthly
  const overallPct = () => summary().overallPct

  // Strict One Warm Touch: single soonest active goal with a deadline
  const urgentGoalId = createMemo<number | null>(() => soonestGoalId(activeGoals()))

  // Straight-segment projections from €0 baseline (responsive phone viewBox so labels never clip)
  const projGeom = createMemo(() => {
    const phone = isNarrowChart()
    // About as many units as the phone draws it in pixels, so 12-unit labels stay 12 px.
    const W = phone ? 300 : 940
    const H = phone ? 232 : 236
    const pad = phone
      ? { top: 24, right: 16, bottom: 34, left: 50 }
      : { top: 20, right: 260, bottom: 36, left: 68 }
    const pw = W - pad.left - pad.right
    const ph = H - pad.top - pad.bottom

    const projected = activeGoals()
      .slice(0, PROJECTION_MAX_GOALS)
      .map((g, idx) => {
        const p = projectGoal(g)
        return {
          g,
          ...p,
          endLabel: monthLabelFromNow(p.monthsNeeded),
          isPrimary: idx === 0,
        }
      })

    const { maxMonths, yMax, gridVals, xTicks } = projectionScale(projected, phone)
    const xPos = (m: number) => pad.left + (m / maxMonths) * pw
    const yPos = (v: number) => scaleY(Math.max(0, v), 0, yMax, pad.top, pad.top + ph)

    const lines = projected
      .map((item) => ({
        ...item,
        x0: xPos(0),
        y0: yPos(item.current),
        x1: xPos(item.monthsNeeded),
        y1: yPos(item.target),
        lblY: yPos(item.target),
      }))
      .sort((a, b) => a.lblY - b.lblY)

    for (let i = 1; i < lines.length; i++) {
      if (lines[i]!.lblY - lines[i - 1]!.lblY < 18) {
        lines[i]!.lblY = lines[i - 1]!.lblY + 18
      }
    }

    return { phone, W, H, pad, gridVals, xTicks, xPos, yPos, lines }
  })

  const projLead = createMemo(() =>
    projectionLead(activeGoals(), totalMonthly(), wholeMoney, monthLabelFromNow)
  )

  const handleFilterKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % GOAL_FILTERS.length
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + GOAL_FILTERS.length) % GOAL_FILTERS.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = GOAL_FILTERS.length - 1

    const nextFilter = GOAL_FILTERS[nextIndex]!
    setFilter(nextFilter)
    filterTabRefs[nextFilter]?.focus()
  }

  const RING_R = 36
  const RING_CIRC = 2 * Math.PI * RING_R

  return (
    <div class={shell.page} data-test-id="page-goals">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="goals-header"
        data-tour="goals-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>{PAGES.goals}</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label={GOALS.filter}>
            <For each={GOAL_FILTERS}>
              {(id, index) => {
                const active = () => filter() === id
                return (
                  <button
                    ref={(el) => {
                      filterTabRefs[id] = el
                    }}
                    id={`goals-tab-${id}`}
                    type="button"
                    role="tab"
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls="goals-filter-panel"
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`goals-filter-${id}`}
                    onClick={() => {
                      setFilter(id)
                    }}
                    on:keydown={(e) => {
                      handleFilterKeyDown(e, index())
                    }}
                  >
                    {GOALS.show(id)}
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <span class={shell.headerMeta}>{formatDate(localToday())}</span>
          <Writable>
            <Show when={headerAddsShown()}>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-goal-btn"
                data-tour="goals-add"
                onClick={openNewGoal}
              >
                {GOALS.add}
              </button>
            </Show>
          </Writable>
          <GlobalHeaderActions page="goals" />
        </div>
      </header>

      <Show when={loadError()}>
        {(failed) => (
          <div class={styles.errorBanner} role="alert" data-test-id="goals-load-error">
            <span>{plainMessage(failed().error, GOALS.notLoaded)}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="goals-retry-btn"
              onClick={() => {
                void loadGoals()
              }}
            >
              {GOALS.retry}
            </button>
          </div>
        )}
      </Show>

      <div id="goals-filter-panel" role="tabpanel" aria-labelledby={`goals-tab-${filter()}`}>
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
            when={goals().length > 0}
            fallback={
              <Show when={!loadError()}>
                <div class={shell.pageGrid}>
                  <section
                    class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                    data-test-id="goals-empty"
                    data-tour="goals-list"
                    data-tour-empty="true"
                  >
                    <h2 class={shell.emptyTitle}>{GOALS.none}</h2>
                    <p class={shell.emptyCopy}>{GOALS.noneHelp}</p>
                    <Writable>
                      <button type="button" class={shell.btnPrimary} onClick={openNewGoal}>
                        {GOALS.addFirst}
                      </button>
                    </Writable>
                  </section>
                </div>
              </Show>
            }
          >
            <div class={shell.pageGrid}>
              {/* Unified 4-cell KPI strip */}
              <section
                class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12}`}
                aria-label={GOALS.summary}
                data-test-id="goals-kpi-strip"
              >
                <div class={shell.kpiCell}>
                  <span class={shell.kpiLabel}>{GOALS.totalSaved}</span>
                  <span class={shell.kpiValue}>{wholeMoney(totalSaved())}</span>
                  <span class={shell.kpiSub}>
                    {GOALS.ofTarget({
                      percent: formatPercent(overallPct()),
                      amount: wholeMoney(totalTarget()),
                    })}
                  </span>
                </div>
                <div class={shell.kpiCell}>
                  <span class={shell.kpiLabel}>{GOALS.remaining}</span>
                  <span class={shell.kpiValue}>{wholeMoney(totalRemaining())}</span>
                  <span class={shell.kpiSub}>{GOALS.activeGoals(activeGoals().length)}</span>
                </div>
                <div class={shell.kpiCell}>
                  <span class={shell.kpiLabel}>{GOALS.contributions}</span>
                  <span class={shell.kpiValue}>{wholeMoney(totalMonthly())}</span>
                  <span class={shell.kpiSub}>{GOALS.planned}</span>
                </div>
                <div class={shell.kpiCell}>
                  <span class={shell.kpiLabel}>{GOALS.reachedLabel}</span>
                  <span class={shell.kpiValue}>
                    {GOALS.reachedOf({ n: reachedGoals().length, all: goals().length })}
                  </span>
                  <span
                    class={`${shell.kpiSub} ${styles.reachedName}`}
                    data-test-id="goals-reached-name"
                  >
                    {reachedGoals().length > 0
                      ? GOALS.complete({ goal: reachedGoals()[0]!.name })
                      : GOALS.noneReached}
                  </span>
                </div>
              </section>

              <OrbitalDivider
                label={GOALS.yourGoals}
                class={shell.c12}
                testId="goals-divider-list"
              />
              {/* Equal-height 3-column goal cards */}
              <Show
                when={filteredGoals().length > 0}
                fallback={
                  <section class={`${shell.card} ${shell.c12}`} data-tour="goals-list">
                    <p class={shell.cardDesc}>{GOALS.noneMatch}</p>
                  </section>
                }
              >
                <div
                  class={`${filteredGoals().length === 1 ? shell.oneColGrid : filteredGoals().length === 2 ? shell.twoColGrid : shell.threeColGrid} ${shell.c12}`}
                  data-test-id="goals-grid"
                  data-tour="goals-list"
                >
                  <For each={filteredGoals()}>
                    {(goal) => {
                      const reached = () => isGoalReached(goal)
                      const pct = () => goalPercent(goal)
                      const dash = () => (pct() / 100) * RING_CIRC
                      const linkedName = () =>
                        goal.category_id ? categoryNameById().get(goal.category_id) : null
                      const monthly = () => monthlyPace(goal.monthly_contribution)
                      const monthsNeeded = () => monthsToTarget(goal)
                      const isWarm = () => goal.id === urgentGoalId() && !reached()
                      return (
                        <section
                          class={`${shell.card} ${styles.goalCard}`}
                          data-test-id="goal-card"
                        >
                          <div class={styles.goalCardInner}>
                            <div class={styles.ringBox}>
                              <svg
                                width="88"
                                height="88"
                                viewBox="0 0 88 88"
                                class={styles.ringSvg}
                                role="img"
                                aria-label={GOALS.percentSaved({ percent: formatPercent(pct()) })}
                              >
                                <circle cx={44} cy={44} r={RING_R} class={styles.ringTrack} />
                                <circle
                                  cx={44}
                                  cy={44}
                                  r={RING_R}
                                  class={styles.ringArc}
                                  classList={{ [styles.ringArcReached]: reached() }}
                                  transform="rotate(-90 44 44)"
                                  stroke-dasharray={`${dash().toFixed(1)} ${RING_CIRC.toFixed(1)}`}
                                />
                                <text
                                  x={44}
                                  y={49}
                                  text-anchor="middle"
                                  class={styles.ringPct}
                                  data-test-id="goal-progress-percent"
                                >
                                  {formatPercent(pct())}
                                </text>
                              </svg>
                            </div>

                            <div class={styles.goalInfo}>
                              <div class={styles.goalTopRow}>
                                <h2
                                  class={styles.goalTitle}
                                  title={goal.name}
                                  data-test-id="goal-name"
                                >
                                  {goal.name}
                                </h2>
                                <Writable profileId={goal.profile_id}>
                                  <div class={styles.goalIconBtns} data-test-id="goal-actions">
                                    <button
                                      type="button"
                                      class={styles.iconAction}
                                      aria-label={GOALS.edit({ goal: goal.name })}
                                      data-test-id="goal-edit-btn"
                                      onClick={() => {
                                        openEditGoal(goal)
                                      }}
                                    >
                                      <svg
                                        viewBox="0 0 24 24"
                                        width="14"
                                        height="14"
                                        aria-hidden="true"
                                      >
                                        <path
                                          d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"
                                          fill="none"
                                          stroke="currentColor"
                                          stroke-width="1.8"
                                          stroke-linecap="round"
                                          stroke-linejoin="round"
                                        />
                                      </svg>
                                    </button>
                                    <ConfirmButton
                                      class={styles.iconAction}
                                      aria-label={GOALS.delete({ goal: goal.name })}
                                      data-test-id="goal-delete-btn"
                                      label={
                                        <svg
                                          viewBox="0 0 24 24"
                                          width="14"
                                          height="14"
                                          aria-hidden="true"
                                        >
                                          <path
                                            d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"
                                            fill="none"
                                            stroke="currentColor"
                                            stroke-width="1.8"
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                          />
                                        </svg>
                                      }
                                      onConfirm={() => {
                                        void handleDeleteGoal(goal)
                                      }}
                                    />
                                  </div>
                                </Writable>
                              </div>

                              <Show when={multiProfile()}>
                                <div class={styles.goalOwnerRow}>
                                  <ProfileOwnerBadge profileId={goal.profile_id} />
                                </div>
                              </Show>

                              <div class={styles.goalAmounts}>
                                {withSlots(GOALS.savedOf(slots('saved', 'target')), {
                                  saved: () => (
                                    <strong data-test-id="goal-progress-current">
                                      {wholeMoney(goal.current_amount)}
                                    </strong>
                                  ),
                                  target: () => (
                                    <span data-test-id="goal-progress-target">
                                      {wholeMoney(goal.target_amount)}
                                    </span>
                                  ),
                                })}
                              </div>

                              <div
                                class={styles.goalMeta}
                                data-test-id={
                                  goal.target_date && !isWarm() && (reached() || monthly() === 0)
                                    ? 'goal-date'
                                    : undefined
                                }
                              >
                                <Show
                                  when={!reached()}
                                  fallback={
                                    goal.target_date
                                      ? GOALS.due({ day: formatDate(goal.target_date) })
                                      : GOALS.targetReached
                                  }
                                >
                                  {monthly() > 0
                                    ? GOALS.projected({
                                        amount: wholeMoney(monthly()),
                                        month: monthLabelFromNow(monthsNeeded() ?? 0),
                                      })
                                    : goal.target_date
                                      ? GOALS.due({ day: formatDate(goal.target_date) })
                                      : GOALS.noPaceSet}
                                </Show>
                              </div>

                              <Show when={isWarm() && goal.target_date}>
                                <div
                                  class={shell.warmFlag}
                                  data-warm-touch="true"
                                  data-test-id="goal-date"
                                >
                                  <span class={shell.warmDot} aria-hidden="true" />
                                  {GOALS.due({ day: formatDate(goal.target_date!) })}
                                </div>
                              </Show>

                              <div class={styles.goalActions}>
                                <Show
                                  when={!reached() && !goal.category_id}
                                  fallback={
                                    <span class={styles.neutralPill}>
                                      {linkedName()
                                        ? GOALS.linked({ category: linkedName()! })
                                        : reached()
                                          ? GOALS.completed
                                          : GOALS.linkedToOne}
                                    </span>
                                  }
                                >
                                  <Writable profileId={goal.profile_id}>
                                    <button
                                      type="button"
                                      class={shell.btnSecondary}
                                      data-test-id="goal-contribute-btn"
                                      onClick={() => {
                                        openContribute(goal)
                                      }}
                                    >
                                      {GOALS.addFunds}
                                    </button>
                                  </Writable>
                                </Show>
                              </div>
                            </div>
                          </div>
                        </section>
                      )
                    }}
                  </For>
                </div>
              </Show>

              {/* Full-width zero-baseline Goal projections chart */}
              <OrbitalDivider
                label={GOALS.lookingAhead}
                class={shell.c12}
                testId="goals-divider-ahead"
              />
              <section class={`${shell.card} ${shell.c12}`} data-test-id="goals-projections-card">
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>{GOALS.projections}</h2>
                </div>
                <p class={`${shell.cardDesc} ${styles.leadText}`}>{projLead()}</p>
                <div ref={bindChartBox} class={shell.cardBody}>
                  <Show
                    when={projGeom().lines.length > 0}
                    fallback={<p class={shell.cardDesc}>{GOALS.allDone}</p>}
                  >
                    <ChartFrame sentence={GOALS.projectionsChart} testId="goals-projections-chart">
                      <svg
                        class={styles.projSvg}
                        viewBox={`0 0 ${projGeom().W} ${projGeom().H}`}
                        role="img"
                        aria-label={GOALS.projectionsChart}
                        onMouseLeave={() => {
                          setProjTip(null)
                        }}
                      >
                        <For each={projGeom().gridVals}>
                          {(g) => {
                            const y = () => projGeom().yPos(g)
                            return (
                              <>
                                <line
                                  x1={projGeom().pad.left}
                                  y1={y()}
                                  x2={projGeom().W - projGeom().pad.right}
                                  y2={y()}
                                  class={styles.gridLine}
                                />
                                <text
                                  x={projGeom().pad.left - 10}
                                  y={y() + 4}
                                  text-anchor="end"
                                  class={styles.axisText}
                                >
                                  {wholeMoney(g)}
                                </text>
                              </>
                            )
                          }}
                        </For>

                        <For each={projGeom().xTicks}>
                          {(m) => (
                            <text
                              x={projGeom().xPos(m)}
                              y={projGeom().H - 6}
                              text-anchor="middle"
                              class={styles.axisText}
                            >
                              {monthLabelFromNow(m)}
                            </text>
                          )}
                        </For>

                        <For each={projGeom().lines}>
                          {(line) => {
                            const waypoints = projectionWaypoints(line.monthsNeeded)
                            return (
                              <>
                                <line
                                  x1={line.x0}
                                  y1={line.y0}
                                  x2={line.x1}
                                  y2={line.y1}
                                  class={
                                    line.isPrimary
                                      ? styles.projLinePrimary
                                      : styles.projLineSecondary
                                  }
                                />
                                <For each={waypoints}>
                                  {(m) => {
                                    const val = projectedValue(line, m)
                                    const wx = projGeom().xPos(m)
                                    const wy = projGeom().yPos(val)
                                    const isEnd = m === line.monthsNeeded
                                    const showTip = () => {
                                      setProjTip({
                                        title: () => `${line.g.name} · ${monthLabelFromNow(m)}`,
                                        entries: () => [
                                          { label: GOALS.projectedLabel, value: wholeMoney(val) },
                                          { label: GOALS.target, value: wholeMoney(line.target) },
                                          {
                                            label: line.isImplied
                                              ? GOALS.impliedPace
                                              : GOALS.monthlyPace,
                                            value: GOALS.aMonth({ amount: wholeMoney(line.rate) }),
                                          },
                                        ],
                                        xPercent: (wx / projGeom().W) * 100,
                                        yPercent: (wy / projGeom().H) * 100,
                                      })
                                    }
                                    return (
                                      <circle
                                        cx={wx}
                                        cy={wy}
                                        r={isEnd ? 4.5 : 3}
                                        class={
                                          line.isPrimary
                                            ? styles.projDotPrimary
                                            : styles.projDotSecondary
                                        }
                                        tabIndex={0}
                                        aria-label={GOALS.point({
                                          goal: line.g.name,
                                          month: monthLabelFromNow(m),
                                          amount: wholeMoney(val),
                                        })}
                                        onMouseEnter={showTip}
                                        onFocus={showTip}
                                        onBlur={() => {
                                          setProjTip(null)
                                        }}
                                      />
                                    )
                                  }}
                                </For>
                                <Show
                                  when={!projGeom().phone}
                                  fallback={
                                    <text
                                      x={line.x1 - 4}
                                      y={Math.max(projGeom().pad.top + 10, line.lblY - 8)}
                                      text-anchor="end"
                                      class={styles.projEndLabel}
                                    >
                                      {chartGoalName(line.g.name)} · {wholeMoney(line.target)}
                                    </text>
                                  }
                                >
                                  <text
                                    x={line.x1 + 10}
                                    y={line.lblY + 4}
                                    class={styles.projEndLabel}
                                  >
                                    {chartGoalName(line.g.name)} · {wholeMoney(line.target)} ·{' '}
                                    {line.endLabel}
                                  </text>
                                </Show>
                              </>
                            )
                          }}
                        </For>
                      </svg>

                      <Show when={projTip()}>
                        {(tip) => (
                          <ChartTooltip
                            visible={true}
                            xPercent={tip().xPercent}
                            yPercent={tip().yPercent}
                            title={tip().title()}
                            entries={tip().entries()}
                          />
                        )}
                      </Show>
                    </ChartFrame>
                  </Show>
                </div>
              </section>
            </div>
          </Show>
        </Show>
      </div>

      <Show when={showAddModal()}>
        <GoalDialog
          form={goalForm}
          categories={categoryOptions()}
          owner={multiProfile() ? editingGoal()?.profile_id : undefined}
          onClose={closeGoalModal}
        />
      </Show>
      <Show when={funded()}>
        {(goal) => (
          <AddFundsDialog
            form={contribForm}
            goal={goals().find(({ id }) => id === goal().id) ?? goal()}
            onClose={() => {
              setFunded(null)
            }}
          />
        )}
      </Show>
    </div>
  )
}

/**
 * Redesigned Retirement page.
 *
 * Matches the locked Round-2 spec:
 * - Transparent resting header -> sticky top fade on scroll (title, Simple / Advanced pills,
 *   saved indicator, Reset defaults, fallback Add retirement goal button when OrbitAdd absent).
 * - Paired c-4 Plan assumptions (4 live range sliders + Advanced fields + Essential/Comfortable
 *   targets + Save) and c-8 Net worth projection (unified solid-azure active toggles with
 *   checkmarks, straight-segment SVG projection computed via shared/retirement.ts, neutral dashed
 *   ±3% return range, opaque >= 12px milestone tags, 4-column readout strip).
 * - Full-width 3-column Retirement goals card row (fixes legacy 50%-width desktop bug) with
 *   real CRUD modal via createRetirementGoalForm + usePageAdds('retirement', { 'retirement-goal' }).
 * - Full WriteGate protection (WriteForm, Writable).
 */
import { createMemo, createSignal, For, Index, onCleanup, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { checkRetirementPlan } from '../../../../shared/retirementPlanSchema'
import {
  DEFAULT_SETTINGS,
  monthOf,
  normalizeSettings,
  round,
} from '../../../../shared/retirementSettings'
import { ChartFrame, ChartTooltip } from '../../components/charts'
import ConfirmButton from '../../components/ConfirmButton'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import NumberField from '../../components/NumberField'
import PageTitle from '../../components/PageTitle'
import { Writable, WriteForm } from '../../components/WriteGate'
import { apiDelete, apiGet, apiPut, getLocalCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { createRetirementGoalForm } from '../retirementGoalForm'
import {
  buildChartPoints,
  buildProjectionBundle,
  compactMoney as compactMoneyIn,
  contributionSliderMax as sliderMaxFor,
  curveValAt,
  goalProgressPct,
  goalsAllocatedTotal as allocatedTotalOf,
  horizonYears as horizonYearsOf,
  milestoneValue,
  projectionScale,
  shortLabel,
  summaryStats,
  tickMoney as tickMoneyIn,
  tooltipEntries,
  wholeMoney as wholeMoneyIn,
  yPosition,
} from './retirementMath'
import styles from './RetirementRedesign.module.css'
import type { Lifestyle } from '../../../../shared/retirement'
import type { DerivedField, RetirementSettings } from '../../../../shared/retirementSettings'
import type { TooltipEntry } from '../../components/charts'
import type { EditableRetirementGoal } from '../retirementGoalForm'

interface SettingsResponse {
  settings: RetirementSettings
  filled: DerivedField[]
  missing: string[]
  startMonth: string
}

type SavedSettings = Pick<SettingsResponse, 'settings' | 'filled'>

interface RetirementGoal extends EditableRetirementGoal {
  target_amount: number
  current_amount: number
  profile_id: number
}

const PLANNER_MODES = [
  { id: 'simple', label: 'Simple', testId: 'retirement-mode-simple' },
  { id: 'advanced', label: 'Advanced', testId: 'retirement-mode-advanced' },
] as const

const storedNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const wholeMoney = (amount: number) => wholeMoneyIn(amount, getLocalCurrency())

const compactMoney = (amount: number) => compactMoneyIn(amount, getLocalCurrency())

const tickMoney = (amount: number) => tickMoneyIn(amount, getLocalCurrency())

function CheckMark() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5 9.5-9.5"
        fill="none"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export default function RetirementRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<RetirementSettings['mode'], HTMLButtonElement>> = {}

  const [startMonth, setStartMonth] = createSignal(monthOf(new Date()))
  const [loading, setLoading] = createSignal(true)
  const [settingsError, setSettingsError] = createSignal<string | null>(null)
  const [goalsError, setGoalsError] = createSignal<string | null>(null)
  const [dirty, setDirty] = createSignal(false)
  const [savedLabel, setSavedLabel] = createSignal('Saved')
  const [showNominal, setShowNominal] = createSignal(false)
  const [showBand, setShowBand] = createSignal(true)
  const [showMarkers, setShowMarkers] = createSignal(true)
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null)
  const [isNarrowChart, setIsNarrowChart] = createSignal(
    typeof window !== 'undefined' && window.innerWidth < 520
  )
  let chartRo: ResizeObserver | null = null

  const bindChartBox = (el: HTMLDivElement) => {
    chartRo?.disconnect()
    const syncNarrow = () => {
      if (el.clientWidth > 0) {
        setIsNarrowChart(el.clientWidth < 460)
      }
    }
    syncNarrow()
    if (typeof ResizeObserver === 'undefined') return
    chartRo = new ResizeObserver(syncNarrow)
    chartRo.observe(el)
  }

  onCleanup(() => {
    chartRo?.disconnect()
  })

  const [goals, setGoals] = createSignal<RetirementGoal[]>([])
  const [showAddModal, setShowAddModal] = createSignal(false)
  const [editingGoal, setEditingGoal] = createSignal<RetirementGoal | null>(null)
  useSheetViewport(() => showAddModal() || editingGoal() !== null)

  let loadedForProfile = -1

  const form = createForm<RetirementSettings, SavedSettings>({
    initial: DEFAULT_SETTINGS,
    check: (values) => fieldErrorsOf(checkRetirementPlan(values)),
    send: async (values) => {
      const res = await apiPut<SavedSettings>('/api/retirement/settings', values)
      showToast('Saved your retirement assumptions.', 'success')
      return res
    },
    saved: (res) => {
      form.reset(normalizeSettings(res.settings))
      setDirty(false)
      setSavedLabel('Saved · just now')
    },
    failure: "Couldn't save your retirement plan. Try again.",
  })

  const goalForm = createRetirementGoalForm({
    onSaved: () => {
      closeGoalModal()
    },
  })

  const openGoalModal = (goal: RetirementGoal | null) => {
    setEditingGoal(goal)
    goalForm.open(goal)
    setShowAddModal(true)
  }

  function closeGoalModal() {
    setShowAddModal(false)
    setEditingGoal(null)
  }

  usePageAdds('retirement', {
    'retirement-goal': () => {
      openGoalModal(null)
    },
  })

  const loadSettings = async () => {
    const pv = state.profileVersion
    if (dirty() && loadedForProfile === pv) return
    setSettingsError(null)
    try {
      const res = await apiGet<SettingsResponse>('/api/retirement/settings')
      const norm = normalizeSettings(res.settings)
      form.reset(norm)
      if (res.startMonth) setStartMonth(res.startMonth)
      setDirty(false)
      setSavedLabel('Saved')
      loadedForProfile = pv
    } catch (err) {
      setSettingsError(
        `Your retirement assumptions didn't load. ${failureFollowUp(describeFailure(err))}`
      )
    } finally {
      setLoading(false)
      signalPageReady('retirement')
    }
  }

  const loadGoals = async () => {
    setGoalsError(null)
    try {
      const data = await apiGet<{ settings?: unknown; goals?: Record<string, unknown>[] }>(
        '/api/retirement-goals'
      )
      setGoals(
        (data.goals || []).map((g) => ({
          id: g.id as number,
          name: typeof g.name === 'string' ? g.name : '',
          target_amount: storedNumber(g.target_amount) ?? 0,
          current_amount: storedNumber(g.current_amount) ?? 0,
          deadline:
            typeof g.deadline === 'string' && g.deadline
              ? g.deadline
              : typeof g.target_date === 'string' && g.target_date
                ? g.target_date
                : null,
          monthly_contribution: storedNumber(g.monthly_contribution),
          expected_return_rate: storedNumber(g.expected_return_rate),
          current_age: storedNumber(g.current_age),
          retirement_age: storedNumber(g.retirement_age),
          profile_id: storedNumber(g.profile_id) ?? 0,
        }))
      )
    } catch (err) {
      setGoalsError(`Your retirement goals didn't load. ${failureFollowUp(describeFailure(err))}`)
    }
  }

  refetchOnActive(
    'retirement',
    () =>
      [
        state.profileVersion,
        entityVersion('transactions'),
        entityVersion('accounts'),
        entityVersion('retirement-goals'),
      ] as const,
    () => {
      void loadSettings()
    }
  )

  refetchOnActive(
    'retirement',
    () => [state.profileVersion, entityVersion('retirement-goals')] as const,
    () => {
      void loadGoals()
    }
  )

  const plan = () => form.values

  const updatePlan = <K extends keyof RetirementSettings>(key: K, value: RetirementSettings[K]) => {
    if (activeIsReadOnly()) return
    form.set(key, value)
    setDirty(true)
    setSavedLabel('Unsaved changes')
  }

  const selectMode = (mode: RetirementSettings['mode']) => {
    if (activeIsReadOnly()) return
    if (plan().mode === mode) return
    updatePlan('mode', mode)
  }

  const addLifestyle = () => {
    if (activeIsReadOnly()) return
    const next: Lifestyle = {
      id: `lifestyle-${Date.now()}`,
      label: 'New lifestyle',
      monthlySpendToday: 2000,
    }
    updatePlan('lifestyles', [...plan().lifestyles, next])
  }

  const updateLifestyle = (id: string, patch: Partial<Lifestyle>) => {
    if (activeIsReadOnly()) return
    updatePlan(
      'lifestyles',
      plan().lifestyles.map((l) => (l.id === id ? { ...l, ...patch } : l))
    )
  }

  const removeLifestyle = (id: string) => {
    if (activeIsReadOnly()) return
    const remaining = plan().lifestyles.filter((l) => l.id !== id)
    if (remaining.length > 0) updatePlan('lifestyles', remaining)
  }

  const handleModeKeyDown = (e: KeyboardEvent, currentIdx: number) => {
    let nextIdx: number | null = null
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % PLANNER_MODES.length
    else if (e.key === 'ArrowLeft')
      nextIdx = (currentIdx - 1 + PLANNER_MODES.length) % PLANNER_MODES.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = PLANNER_MODES.length - 1
    if (nextIdx === null) return
    e.preventDefault()
    e.stopPropagation()
    if (activeIsReadOnly()) return
    const nextMode = PLANNER_MODES[nextIdx]!.id
    selectMode(nextMode)
    tabRefs[nextMode]?.focus()
  }

  const handleResetDefaults = () => {
    if (activeIsReadOnly()) return
    form.reset({
      ...DEFAULT_SETTINGS,
      netWorth: plan().netWorth,
      birthMonth: plan().birthMonth,
    })
    setShowNominal(false)
    setShowBand(true)
    setShowMarkers(true)
    setDirty(true)
    setSavedLabel('Unsaved changes')
    showToast('Reset retirement assumptions to defaults.', 'info')
  }

  const handleDeleteGoal = async (goal: RetirementGoal) => {
    if (activeIsReadOnly()) return
    try {
      await apiDelete(`/api/retirement-goals/${goal.id}`)
      showToast(`Deleted "${goal.name}".`, 'success')
    } catch (err) {
      showToast(plainMessage(err, "Couldn't delete that retirement goal."), 'error')
    }
  }

  // Real projection via shared/retirement.ts (base + optimistic + pessimistic scenarios)
  const projectionBundle = createMemo(() => buildProjectionBundle(plan(), startMonth(), showBand()))

  // Sample annual points for clean SVG line rendering
  const chartPoints = createMemo(() =>
    buildChartPoints(projectionBundle(), showNominal(), startMonth())
  )

  const primaryLifestyles = createMemo(() => projectionBundle().base.lifestyles.slice(0, 2))

  const projectionLead = createMemo(() => {
    const ls = primaryLifestyles()
    if (ls.length === 0) return 'Adjust your assumptions to project your retirement timeline.'
    const parts = ls.map((l) => {
      if (l.crossing) {
        const agePart = l.crossing.age !== null ? ` at age ${Math.floor(l.crossing.age)}` : ''
        return `${l.label} (${wholeMoney(l.targetToday)}) in ${formatDate(l.crossing.month, 'month')}${agePart}`
      }
      return `${l.label} (${wholeMoney(l.targetToday)}) beyond this horizon`
    })
    return `Projected crossings: ${parts.join(', ')}.`
  })

  // SVG layout (1:1 dedicated phone viewBox when narrow so labels stay >= 12px)
  const svgGeom = createMemo(() => {
    const phone = isNarrowChart()
    // The phone drawing is about as wide as it draws (300 units in ~310 px), so 12-unit labels
    // stay 12 px or more on screen.
    const W = phone ? 300 : 680
    const H = phone ? 236 : 264
    const pad = phone
      ? { top: 26, right: 58, bottom: 30, left: 44 }
      : { top: 26, right: 86, bottom: 30, left: 58 }
    const pw = W - pad.left - pad.right
    const ph = H - pad.top - pad.bottom

    const pts = chartPoints()
    const last = pts[pts.length - 1]
    const scale = projectionScale({
      points: pts,
      lifestyles: primaryLifestyles(),
      nominal: showNominal(),
      showBand: showBand(),
      showMarkers: showMarkers(),
      phone,
    })
    const { yMin, yMax, gridVals } = scale

    const minYr = pts[0]?.xYr ?? Number(startMonth().slice(0, 4))
    const maxYr = last?.xYr ?? minYr + 25
    const xPos = (yr: number) => pad.left + ((yr - minYr) / Math.max(1, maxYr - minYr)) * pw
    const yPos = (val: number) => yPosition(val, scale, pad.top, pad.top + ph)

    const xCount = phone ? 2 : 5
    const xTicks = Array.from(
      new Set(
        Array.from({ length: xCount + 1 }, (_, i) =>
          Math.round(minYr + ((maxYr - minYr) / xCount) * i)
        )
      )
    )

    return { phone, W, H, pad, pw, ph, yMin, yMax, gridVals, xTicks, xPos, yPos }
  })

  const mainLinePath = createMemo(() => {
    const pts = chartPoints()
    if (pts.length <= 1) return null
    const g = svgGeom()
    return pts
      .map(
        (p, i) => `${i === 0 ? 'M' : 'L'}${g.xPos(p.xYr).toFixed(1)} ${g.yPos(p.val).toFixed(1)}`
      )
      .join(' ')
  })

  const rangeBandData = createMemo(() => {
    if (!showBand()) return null
    const pts = chartPoints()
    if (pts.length <= 1) return null
    const g = svgGeom()
    const last = pts[pts.length - 1]!
    return {
      hiPath: pts
        .map(
          (p, i) => `${i === 0 ? 'M' : 'L'}${g.xPos(p.xYr).toFixed(1)} ${g.yPos(p.hi).toFixed(1)}`
        )
        .join(' '),
      loPath: pts
        .map(
          (p, i) => `${i === 0 ? 'M' : 'L'}${g.xPos(p.xYr).toFixed(1)} ${g.yPos(p.lo).toFixed(1)}`
        )
        .join(' '),
      endX: g.xPos(last.xYr) + 6,
      hiEndY: g.yPos(last.hi) + 4,
      loEndY: g.yPos(last.lo) + 4,
    }
  })

  const endpointData = createMemo(() => {
    const pts = chartPoints()
    if (pts.length === 0) return null
    const last = pts[pts.length - 1]!
    const g = svgGeom()
    return {
      ex: g.xPos(last.xYr),
      ey: g.yPos(last.val),
      caption: g.phone ? 'End' : 'Projected',
      value: compactMoney(last.val),
    }
  })

  const milestoneTags = createMemo(() => {
    if (!showMarkers()) return []
    const g = svgGeom()
    const pts = chartPoints()
    const nominal = showNominal()
    const startYr = pts[0]?.xYr ?? Number(startMonth().slice(0, 4))

    const placed: Array<{
      id: string
      cx: number
      cy: number
      tx: number
      ty: number
      tagW: number
      ageStr: string
    }> = []

    for (const life of primaryLifestyles()) {
      const cross = life.crossing
      if (!cross) continue
      const crossYr = startYr + cross.index / 12
      const targetVal = nominal ? cross.targetNominal : life.targetToday
      const dotVal = curveValAt(pts, crossYr, targetVal)
      const cx = g.xPos(crossYr)
      const cy = g.yPos(dotVal)
      if (cy < g.pad.top || cy > g.pad.top + g.ph) continue
      const ageStr =
        cross.age !== null
          ? g.phone
            ? `${shortLabel(life.label)} · ${Math.floor(cross.age)}`
            : `Age ${Math.floor(cross.age)} · ${shortLabel(life.label)}`
          : `${formatDate(cross.month, 'month')} · ${shortLabel(life.label)}`
      const tagW = ageStr.length * 7.1 + 18
      const tx = Math.min(g.W - g.pad.right - tagW - 4, Math.max(g.pad.left + 4, cx - tagW / 2))
      let ty = Math.max(g.pad.top + 2, cy - 38)
      for (const prev of placed) {
        const overlapX = tx < prev.tx + prev.tagW + 6 && tx + tagW + 6 > prev.tx
        const overlapY = Math.abs(ty - prev.ty) < 28
        if (overlapX && overlapY) {
          ty = Math.max(g.pad.top + 2, prev.ty - 30)
        }
      }
      placed.push({ id: life.id, cx, cy, tx, ty, tagW, ageStr })
    }
    return placed
  })

  const hoverTooltip = createMemo(() => {
    const idx = hoverIdx()
    if (idx === null) return null
    const pt = chartPoints()[idx]
    if (!pt) return null
    const g = svgGeom()
    const entries: TooltipEntry[] = tooltipEntries(pt, showBand(), getLocalCurrency())
    return {
      xPercent: (g.xPos(pt.xYr) / g.W) * 100,
      yPercent: (g.yPos(pt.val) / g.H) * 100,
      title: pt.age !== null ? `${pt.year} · Age ${pt.age}` : String(pt.year),
      entries,
    }
  })

  const finalStats = createMemo(() =>
    summaryStats(projectionBundle().base, showNominal(), plan().safeWithdrawalRatePct)
  )

  const contributionSliderMax = createMemo(() => sliderMaxFor(plan().monthlyContribution))

  const goalsAllocatedTotal = createMemo(() => allocatedTotalOf(goals()))

  const horizonYears = createMemo(() => horizonYearsOf(projectionBundle().base.rows.length))

  return (
    <div class={shell.page} data-test-id="retirement-page">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="retirement-header"
        data-tour="retirement-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Retirement</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label="Retirement planner complexity">
            <For each={PLANNER_MODES}>
              {(item, idx) => (
                <button
                  ref={(el) => {
                    tabRefs[item.id] = el
                  }}
                  id={`retirement-tab-${item.id}`}
                  type="button"
                  role="tab"
                  class={`${shell.tabPill} ${styles.tabPillDisabled}`}
                  classList={{ [shell.tabPillActive]: plan().mode === item.id }}
                  aria-selected={plan().mode === item.id}
                  aria-controls="retirement-assumptions-panel"
                  tabIndex={plan().mode === item.id ? 0 : -1}
                  disabled={activeIsReadOnly()}
                  data-test-id={item.testId}
                  onClick={() => {
                    selectMode(item.id)
                  }}
                  onKeyDown={(e) => {
                    handleModeKeyDown(e, idx())
                  }}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <span class={shell.headerMeta}>{savedLabel()}</span>
          <Writable>
            <Show when={headerAddsShown()}>
              <button
                type="button"
                class={shell.ctrlBtn}
                data-test-id="add-retirement-goal-btn"
                data-tour="retirement-add"
                onClick={() => {
                  openGoalModal(null)
                }}
              >
                Add goal
              </button>
            </Show>
            <button
              type="button"
              class={shell.ctrlBtn}
              data-test-id="retirement-reset-defaults"
              onClick={handleResetDefaults}
            >
              Reset defaults
            </button>
          </Writable>
          <GlobalHeaderActions page="retirement" />
        </div>
      </header>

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
        <div
          class={shell.pageGrid}
          data-test-id="retirement-planner"
          data-tour="retirement-planner"
        >
          <Show when={settingsError()}>
            {(msg) => (
              <div
                class={`${styles.loadErrorBanner} ${shell.c12}`}
                role="alert"
                data-test-id="retirement-settings-error"
              >
                <span>{msg()}</span>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    void loadSettings()
                  }}
                >
                  Retry
                </button>
              </div>
            )}
          </Show>

          {/* Left c-4: Plan assumptions */}
          <section class={`${shell.card} ${shell.c4}`} data-test-id="retirement-assumptions">
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>Plan assumptions</h2>
            </div>
            <p class={shell.cardDesc}>
              Derived from {wholeMoney(plan().netWorth)} net worth and{' '}
              {wholeMoney(plan().monthlyContribution)} monthly savings.
            </p>
            <div
              id="retirement-assumptions-panel"
              role="tabpanel"
              aria-labelledby={
                plan().mode === 'simple' ? 'retirement-tab-simple' : 'retirement-tab-advanced'
              }
              class={shell.cardBody}
            >
              <WriteForm
                {...form.attrs}
                onSubmit={(e) => {
                  if (!dirty()) {
                    e.preventDefault()
                    return
                  }
                  void form.submit(e)
                }}
              >
                <div class={styles.formNoticeBox}>
                  <FormNotice form={form} testId="retirement-assumptions-notice" />
                </div>

                <div class={styles.sliderStack}>
                  {/* The projection runs to an age only from a birth month: without one it spans
                      a fixed 60 years and the horizon controls below have nothing to move. */}
                  <Field
                    form={form}
                    name="birthMonth"
                    label="Birth month"
                    id="ret-in-birth"
                    class={styles.numBox}
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="month"
                        class={styles.numInput}
                        data-test-id="retirement-input-birth"
                        min="1900-01"
                        max={startMonth()}
                        value={plan().birthMonth ?? ''}
                        onInput={(e) => {
                          const value = e.currentTarget.value
                          updatePlan(
                            'birthMonth',
                            value === '' ? null : (value as RetirementSettings['birthMonth'])
                          )
                        }}
                      />
                    )}
                  </Field>

                  <Show when={plan().mode === 'simple'}>
                    <Field
                      form={form}
                      name="monthlyContribution"
                      label="Monthly contribution"
                      id="ret-sl-contrib"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.sliderVal}>
                          {wholeMoney(plan().monthlyContribution)}
                        </span>
                      }
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="range"
                          class={styles.rangeInput}
                          data-test-id="retirement-input-contribution"
                          min={0}
                          max={contributionSliderMax()}
                          step={50}
                          value={plan().monthlyContribution}
                          onInput={(e) => {
                            updatePlan('monthlyContribution', Number(e.currentTarget.value))
                          }}
                        />
                      )}
                    </Field>
                  </Show>

                  <Field
                    form={form}
                    name="annualReturnPct"
                    label="Expected return"
                    id="ret-sl-return"
                    class={styles.sliderField}
                    labelClass={styles.sliderHead}
                    tip={
                      <span class={styles.sliderVal}>
                        {round(plan().annualReturnPct, 1).toFixed(1)}%
                      </span>
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="range"
                        class={styles.rangeInput}
                        data-test-id="retirement-input-return"
                        min={0}
                        max={14}
                        step={0.5}
                        value={plan().annualReturnPct}
                        onInput={(e) => {
                          updatePlan('annualReturnPct', parseFloat(e.currentTarget.value))
                        }}
                      />
                    )}
                  </Field>

                  <Show when={plan().mode === 'simple'}>
                    <Field
                      form={form}
                      name="lifeExpectancyAge"
                      label="Plan horizon"
                      id="ret-sl-life"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.sliderVal}>
                          {plan().birthMonth
                            ? `Age ${plan().lifeExpectancyAge} (${horizonYears()} yrs)`
                            : 'Add your birth month'}
                        </span>
                      }
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="range"
                          class={styles.rangeInput}
                          data-test-id="retirement-input-life"
                          disabled={!plan().birthMonth}
                          min={45}
                          max={100}
                          step={1}
                          value={plan().lifeExpectancyAge}
                          onInput={(e) => {
                            updatePlan('lifeExpectancyAge', Number(e.currentTarget.value))
                          }}
                        />
                      )}
                    </Field>

                    <Field
                      form={form}
                      name="safeWithdrawalRatePct"
                      label="Safe withdrawal rate"
                      id="ret-sl-swr"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.sliderVal}>
                          {round(plan().safeWithdrawalRatePct, 1).toFixed(1)}%
                        </span>
                      }
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="range"
                          class={styles.rangeInput}
                          data-test-id="retirement-slider-swr"
                          min={2}
                          max={6}
                          step={0.1}
                          value={plan().safeWithdrawalRatePct}
                          onInput={(e) => {
                            updatePlan('safeWithdrawalRatePct', parseFloat(e.currentTarget.value))
                          }}
                        />
                      )}
                    </Field>
                  </Show>

                  <Show when={plan().mode === 'advanced'}>
                    <div class={styles.advGrid}>
                      <Field
                        form={form}
                        name="netWorth"
                        label="Current net worth"
                        id="ret-in-nw"
                        class={styles.numBox}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="1000"
                            class={styles.numInput}
                            testId="retirement-input-networth"
                            value={plan().netWorth}
                            onChange={(v) => {
                              updatePlan('netWorth', v)
                            }}
                          />
                        )}
                      </Field>

                      <Field
                        form={form}
                        name="annualInflationPct"
                        label="Inflation (%)"
                        id="ret-in-inf"
                        class={styles.numBox}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="0.1"
                            class={styles.numInput}
                            testId="retirement-input-inflation"
                            value={plan().annualInflationPct}
                            onChange={(v) => {
                              updatePlan('annualInflationPct', v)
                            }}
                          />
                        )}
                      </Field>

                      <Field
                        form={form}
                        name="monthlyIncome"
                        label="Monthly income"
                        id="ret-in-inc"
                        class={styles.numBox}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="100"
                            class={styles.numInput}
                            testId="retirement-input-income"
                            value={plan().monthlyIncome}
                            onChange={(v) => {
                              updatePlan('monthlyIncome', v)
                            }}
                          />
                        )}
                      </Field>

                      <Field
                        form={form}
                        name="monthlyExpenses"
                        label="Monthly expenses"
                        id="ret-in-exp"
                        class={styles.numBox}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="100"
                            class={styles.numInput}
                            testId="retirement-input-expenses"
                            value={plan().monthlyExpenses}
                            onChange={(v) => {
                              updatePlan('monthlyExpenses', v)
                            }}
                          />
                        )}
                      </Field>

                      <Field
                        form={form}
                        name="safeWithdrawalRatePct"
                        label="Withdrawal rate (%)"
                        id="ret-in-swr"
                        class={styles.numBox}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="0.01"
                            class={styles.numInput}
                            testId="retirement-input-swr"
                            value={plan().safeWithdrawalRatePct}
                            onChange={(v) => {
                              updatePlan('safeWithdrawalRatePct', v)
                            }}
                          />
                        )}
                      </Field>

                      <Field
                        form={form}
                        name="lifeExpectancyAge"
                        label="Plan until age"
                        id="ret-in-life"
                        class={styles.numBox}
                        hint={
                          plan().birthMonth ? undefined : 'Add your birth month to plan to an age.'
                        }
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="1"
                            class={styles.numInput}
                            testId="retirement-input-life"
                            disabled={!plan().birthMonth}
                            value={plan().lifeExpectancyAge}
                            onChange={(v) => {
                              updatePlan('lifeExpectancyAge', v)
                            }}
                          />
                        )}
                      </Field>
                    </div>
                  </Show>
                </div>

                <Show when={plan().mode === 'simple'}>
                  <div class={styles.lifestylePair}>
                    <For each={primaryLifestyles()}>
                      {(life) => (
                        <div>
                          <div class={styles.lifeKey} title={life.label}>
                            {life.label}
                          </div>
                          <div class={styles.lifeVal}>
                            {wholeMoney(life.monthlySpendToday)} / mo
                          </div>
                          <div class={styles.lifeSub}>{compactMoney(life.targetToday)} pot</div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                <Show when={plan().mode === 'advanced'}>
                  <fieldset class={styles.lifestylesSection} data-test-id="retirement-lifestyles">
                    <legend class={styles.lifestylesLegend}>Retirement lifestyles</legend>
                    <div class={styles.lifestyleList}>
                      <Index each={plan().lifestyles}>
                        {(lifestyle, i) => (
                          <div class={styles.lifestyleRow}>
                            <Field
                              form={form}
                              name={`lifestyles.${i}.label`}
                              label="Lifestyle name"
                              class={styles.lifestyleField}
                              labelClass={styles.visuallyHidden}
                            >
                              {(control) => (
                                <input
                                  {...control}
                                  type="text"
                                  class={styles.numInput}
                                  aria-label="Lifestyle name"
                                  value={lifestyle().label}
                                  onInput={(e) => {
                                    updateLifestyle(lifestyle().id, {
                                      label: e.currentTarget.value,
                                    })
                                  }}
                                />
                              )}
                            </Field>
                            <Field
                              form={form}
                              name={`lifestyles.${i}.monthlySpendToday`}
                              label="Monthly spending in today's money"
                              class={styles.lifestyleField}
                              labelClass={styles.visuallyHidden}
                            >
                              {(control) => (
                                <NumberField
                                  id={control.id}
                                  ariaInvalid={control['aria-invalid']}
                                  ariaDescribedBy={control['aria-describedby']}
                                  step="0.01"
                                  class={styles.numInput}
                                  ariaLabel="Monthly spending in today's money"
                                  value={lifestyle().monthlySpendToday}
                                  onChange={(v) => {
                                    updateLifestyle(lifestyle().id, {
                                      monthlySpendToday: v,
                                    })
                                  }}
                                />
                              )}
                            </Field>
                            <button
                              type="button"
                              class={`${styles.iconAction} ${styles.removeLifestyleBtn}`}
                              aria-label="Remove lifestyle"
                              disabled={activeIsReadOnly() || plan().lifestyles.length === 1}
                              onClick={() => {
                                removeLifestyle(lifestyle().id)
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
                          </div>
                        )}
                      </Index>
                    </div>
                    <button
                      type="button"
                      class={`${shell.btnSecondary} ${styles.addLifestyleBtn}`}
                      data-test-id="retirement-add-lifestyle"
                      disabled={activeIsReadOnly()}
                      onClick={addLifestyle}
                    >
                      Add a lifestyle
                    </button>
                  </fieldset>
                </Show>

                <Writable>
                  <SubmitButton
                    busy={form.submitting()}
                    unchanged={!dirty()}
                    class={`${shell.btnPrimary} ${styles.saveFull}`}
                    data-test-id="retirement-save-settings"
                  >
                    {dirty() ? 'Save assumptions' : 'Saved'}
                  </SubmitButton>
                </Writable>
              </WriteForm>
            </div>
          </section>

          {/* Right c-8: Net worth projection */}
          <section class={`${shell.card} ${shell.c8}`} data-test-id="retirement-results">
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>Net worth projection</h2>
            </div>
            <p class={`${shell.cardDesc} ${styles.wrapAnywhere}`}>{projectionLead()}</p>
            <div class={shell.cardBody}>
              <div class={styles.chartToggles} role="group" aria-label="Projection display toggles">
                <button
                  type="button"
                  class={styles.toggleChip}
                  classList={{ [styles.toggleChipActive]: !showNominal() }}
                  aria-pressed={!showNominal()}
                  data-read-only-ok=""
                  data-test-id="retirement-toggle-nominal"
                  onClick={() => {
                    setShowNominal((v) => !v)
                  }}
                >
                  <Show when={!showNominal()}>
                    <CheckMark />
                  </Show>
                  Today's money
                </button>
                <button
                  type="button"
                  class={styles.toggleChip}
                  classList={{ [styles.toggleChipActive]: showBand() }}
                  aria-pressed={showBand()}
                  data-read-only-ok=""
                  data-test-id="retirement-toggle-band"
                  onClick={() => {
                    setShowBand((v) => !v)
                  }}
                >
                  <Show when={showBand()}>
                    <CheckMark />
                  </Show>
                  Return range ±3%
                </button>
                <button
                  type="button"
                  class={styles.toggleChip}
                  classList={{ [styles.toggleChipActive]: showMarkers() }}
                  aria-pressed={showMarkers()}
                  data-read-only-ok=""
                  data-test-id="retirement-toggle-markers"
                  onClick={() => {
                    setShowMarkers((v) => !v)
                  }}
                >
                  <Show when={showMarkers()}>
                    <CheckMark />
                  </Show>
                  Milestones
                </button>
              </div>

              <div ref={bindChartBox} class={shell.chartWrap} data-test-id="retirement-chart">
                <ChartFrame
                  sentence={`Projected net worth over ${horizonYears()} years`}
                  testId="retirement-chart-frame"
                >
                  <svg
                    class={styles.projSvg}
                    viewBox={`0 0 ${svgGeom().W} ${svgGeom().H}`}
                    role="img"
                    aria-label={`Projected net worth over ${horizonYears()} years`}
                    onMouseLeave={() => {
                      setHoverIdx(null)
                    }}
                  >
                    <For each={svgGeom().gridVals}>
                      {(g) => {
                        const y = () => svgGeom().yPos(g)
                        return (
                          <>
                            <line
                              x1={svgGeom().pad.left}
                              y1={y()}
                              x2={svgGeom().W - svgGeom().pad.right}
                              y2={y()}
                              class={styles.gridLine}
                              classList={{ [styles.zeroLine]: g === 0 && svgGeom().yMin < 0 }}
                              data-test-id={
                                g === 0 && svgGeom().yMin < 0 ? 'retirement-zero-line' : undefined
                              }
                            />
                            <text
                              x={svgGeom().pad.left - 8}
                              y={y() + 4}
                              text-anchor="end"
                              class={styles.axisText}
                            >
                              {tickMoney(g)}
                            </text>
                          </>
                        )
                      }}
                    </For>

                    <For each={svgGeom().xTicks}>
                      {(yr) => (
                        <text
                          x={svgGeom().xPos(yr)}
                          y={svgGeom().H - 6}
                          text-anchor="middle"
                          class={styles.axisText}
                        >
                          {yr}
                        </text>
                      )}
                    </For>

                    {/* Milestone horizontal guides (below curves) */}
                    <Show when={showMarkers()}>
                      <For each={primaryLifestyles()}>
                        {(life) => {
                          const y = () =>
                            svgGeom().yPos(
                              milestoneValue(life, showNominal(), projectionBundle().base)
                            )
                          return (
                            <Show
                              when={
                                y() >= svgGeom().pad.top && y() <= svgGeom().pad.top + svgGeom().ph
                              }
                            >
                              <line
                                x1={svgGeom().pad.left}
                                y1={y()}
                                x2={svgGeom().W - svgGeom().pad.right}
                                y2={y()}
                                class={styles.milestoneGuide}
                              />
                            </Show>
                          )
                        }}
                      </For>
                    </Show>

                    {/* Neutral dashed ±3% return range */}
                    <Show when={rangeBandData()}>
                      {(band) => (
                        <>
                          <path d={band().hiPath} class={styles.rangeStroke} />
                          <path d={band().loPath} class={styles.rangeStroke} />
                          <text x={band().endX} y={band().hiEndY} class={styles.rangeLabel}>
                            +3%
                          </text>
                          <text x={band().endX} y={band().loEndY} class={styles.rangeLabel}>
                            -3%
                          </text>
                        </>
                      )}
                    </Show>

                    {/* Main straight-segment azure projection line */}
                    <Show when={mainLinePath()}>
                      {(d) => <path d={d()} class={styles.mainStroke} />}
                    </Show>

                    {/* Endpoint dot and direct neutral ink label */}
                    <Show when={endpointData()}>
                      {(ep) => (
                        <>
                          <circle cx={ep().ex} cy={ep().ey} r={4.5} class={styles.endDot} />
                          <text x={ep().ex + 6} y={ep().ey - 3} class={styles.endCaption}>
                            {ep().caption}
                          </text>
                          <text x={ep().ex + 6} y={ep().ey + 13} class={styles.endValue}>
                            {ep().value}
                          </text>
                        </>
                      )}
                    </Show>

                    {/* Opaque milestone tags layered cleanly above curves with vertical leader stems */}
                    <For each={milestoneTags()}>
                      {(item) => (
                        <>
                          <line
                            x1={item.cx}
                            y1={item.ty + 24}
                            x2={item.cx}
                            y2={Math.max(item.ty + 24, item.cy - 5)}
                            class={styles.milestoneStem}
                          />
                          <circle cx={item.cx} cy={item.cy} r={4.5} class={styles.endDot} />
                          <rect
                            x={item.tx}
                            y={item.ty}
                            width={item.tagW}
                            height={24}
                            rx={6}
                            class={styles.milestoneTagBg}
                          />
                          <text
                            x={item.tx + item.tagW / 2}
                            y={item.ty + 16}
                            text-anchor="middle"
                            class={styles.milestoneTagText}
                          >
                            {item.ageStr}
                          </text>
                        </>
                      )}
                    </For>

                    {/* Accessible hover/focus columns */}
                    <For each={chartPoints()}>
                      {(pt, idx) => {
                        const colW = () => svgGeom().pw / Math.max(1, chartPoints().length)
                        const x = () => svgGeom().xPos(pt.xYr) - colW() / 2
                        return (
                          <rect
                            x={x()}
                            y={svgGeom().pad.top}
                            width={colW()}
                            height={svgGeom().ph}
                            class={styles.hitCol}
                            tabIndex={0}
                            aria-label={`${pt.year}${pt.age !== null ? ` (Age ${pt.age})` : ''}: ${wholeMoney(pt.val)}`}
                            onMouseEnter={() => {
                              setHoverIdx(idx())
                            }}
                            onFocus={() => {
                              setHoverIdx(idx())
                            }}
                            onBlur={() => {
                              setHoverIdx(null)
                            }}
                          />
                        )
                      }}
                    </For>
                  </svg>

                  <Show when={hoverTooltip()}>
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

              <div class={styles.readoutStrip} data-test-id="retirement-summary">
                <div>
                  <div class={styles.roKey}>Paid in</div>
                  <div class={styles.roVal}>{wholeMoney(finalStats().paidIn)}</div>
                </div>
                <div>
                  <div class={styles.roKey}>Investment growth</div>
                  <div
                    class={styles.roVal}
                    classList={{
                      [shell.kpiIncome]: finalStats().growth >= 0,
                      [shell.kpiExpense]: finalStats().growth < 0,
                    }}
                  >
                    {(finalStats().growth >= 0 ? '+' : '') + wholeMoney(finalStats().growth)}
                  </div>
                </div>
                <div>
                  <div class={styles.roKey}>Real return</div>
                  <div class={styles.roVal}>{finalStats().realReturnPct.toFixed(2)}%</div>
                </div>
                <div>
                  <div class={styles.roKey}>Runway</div>
                  <div class={styles.roVal}>
                    {wholeMoney(finalStats().monthlyDraw)}/mo at {finalStats().swr.toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Full-width 3-column Retirement goals section */}
          <div
            class={`${shell.sectionBar} ${shell.c12}`}
            data-test-id="retirement-goals"
            data-tour="retirement-goals"
            data-tour-empty={!loading() && goals().length === 0 ? 'true' : undefined}
          >
            <h2 class={shell.sectionTitle}>Retirement goals</h2>
            <span class={shell.sectionSub}>
              {goals().length > 0
                ? `${wholeMoney(goalsAllocatedTotal())} allocated across ${goals().length} ${goals().length === 1 ? 'pot' : 'pots'}`
                : goalsError()
                  ? "Retirement goals didn't load"
                  : 'No separate retirement pots added yet'}
            </span>
          </div>

          <Show when={goalsError()}>
            {(msg) => (
              <div
                class={`${styles.loadErrorBanner} ${shell.c12}`}
                role="alert"
                data-test-id="retirement-goals-error"
              >
                <span>{msg()}</span>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    void loadGoals()
                  }}
                >
                  Retry
                </button>
              </div>
            )}
          </Show>

          <Show
            when={goals().length > 0}
            fallback={
              <Show when={!goalsError()}>
                <section class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}>
                  <h3 class={shell.emptyTitle}>Add your first retirement goal</h3>
                  <p class={shell.emptyCopy}>
                    Track dedicated pots such as an early retirement fund, pension bridge, or
                    healthcare reserve alongside your overall projection.
                  </p>
                  <Writable>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      onClick={() => {
                        openGoalModal(null)
                      }}
                    >
                      Add retirement goal
                    </button>
                  </Writable>
                </section>
              </Show>
            }
          >
            <div
              class={`${goals().length === 1 ? shell.oneColGrid : goals().length === 2 ? shell.twoColGrid : shell.threeColGrid} ${shell.c12}`}
              data-test-id="retirement-goals-grid"
            >
              <For each={goals()}>
                {(goal) => {
                  const pct = () => goalProgressPct(goal.current_amount, goal.target_amount)
                  const metaParts = () =>
                    [
                      goal.retirement_age ? `Age ${goal.retirement_age}` : null,
                      goal.monthly_contribution !== null
                        ? `${wholeMoney(goal.monthly_contribution)}/mo`
                        : null,
                      goal.expected_return_rate !== null ? `${goal.expected_return_rate}%` : null,
                    ].filter(Boolean)
                  return (
                    <section
                      class={`${shell.card} ${styles.retGoalCard}`}
                      data-test-id="retirement-goal-card"
                    >
                      <div class={styles.retGoalHead}>
                        <h3
                          class={`${shell.cardTitle} ${styles.retGoalName}`}
                          title={goal.name}
                          data-test-id="retirement-goal-name"
                        >
                          {goal.name}
                        </h3>
                        <Writable>
                          <div class={styles.retGoalActions}>
                            <button
                              type="button"
                              class={styles.iconAction}
                              aria-label={`Edit ${goal.name}`}
                              data-test-id="retirement-goal-edit-btn"
                              onClick={() => {
                                openGoalModal(goal)
                              }}
                            >
                              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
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
                              aria-label={`Delete ${goal.name}`}
                              data-test-id="retirement-goal-delete-btn"
                              label={
                                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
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

                      <div class={styles.retGoalAmt} data-test-id="retirement-goal-balance">
                        <strong>{wholeMoney(goal.current_amount)}</strong> of{' '}
                        {wholeMoney(goal.target_amount)} ({pct()}%)
                      </div>
                      <div class={styles.progressTrack} data-test-id="retirement-progress-bar">
                        <div
                          class={styles.progressFill}
                          style={{ width: `${Math.max(4, pct())}%` }}
                        />
                      </div>
                      <div class={styles.retGoalMeta}>
                        {metaParts().length > 0 ? metaParts().join(' · ') : 'Target pot'}
                      </div>
                    </section>
                  )
                }}
              </For>
            </div>
          </Show>
        </div>
      </Show>

      {/* Add / Edit Retirement Goal modal */}
      <Show when={showAddModal()}>
        <div
          class={shell.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="retirement-modal-title"
          data-test-id="retirement-modal-overlay"
          ref={(el) => {
            dialogFocus(el, { onEscape: closeGoalModal })
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeGoalModal()
          }}
        >
          <div class={shell.modal} data-test-id="retirement-modal">
            <div class={shell.modalHeader}>
              <h2
                id="retirement-modal-title"
                class={shell.modalTitle}
                data-test-id="retirement-modal-title"
              >
                {editingGoal() ? 'Edit retirement goal' : 'Add retirement goal'}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close retirement goal dialog"
                data-test-id="retirement-modal-close"
                onClick={closeGoalModal}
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

            <form class={shell.formGrid} {...goalForm.attrs}>
              <FormNotice form={goalForm} testId="retirement-form-notice" />

              <Field form={goalForm} name="name" label="Goal name">
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    data-test-id="retirement-form-name"
                    value={goalForm.values.name}
                    placeholder="Early retirement pot"
                    onInput={(e) => {
                      goalForm.set('name', e.currentTarget.value)
                    }}
                  />
                )}
              </Field>

              <div class={shell.formTwoCol}>
                <Field form={goalForm} name="target_amount" label="Target amount">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      data-test-id="retirement-form-target-amount"
                      value={goalForm.values.target_amount}
                      onInput={(e) => {
                        goalForm.set('target_amount', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
                <Field form={goalForm} name="current_amount" label="Saved so far">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      data-test-id="retirement-form-current-amount"
                      value={goalForm.values.current_amount}
                      onInput={(e) => {
                        goalForm.set('current_amount', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
              </div>

              <div class={shell.formTwoCol}>
                <Field form={goalForm} name="current_age" label="Current age">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="numeric"
                      class={shell.textInput}
                      data-test-id="retirement-form-current-age"
                      value={goalForm.values.current_age}
                      onInput={(e) => {
                        goalForm.set('current_age', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
                <Field form={goalForm} name="retirement_age" label="Retirement age">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="numeric"
                      class={shell.textInput}
                      data-test-id="retirement-form-retirement-age"
                      value={goalForm.values.retirement_age}
                      onInput={(e) => {
                        goalForm.set('retirement_age', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
              </div>

              <div class={shell.formTwoCol}>
                <Field form={goalForm} name="monthly_contribution" label="Monthly contribution">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      data-test-id="retirement-form-monthly-contribution"
                      value={goalForm.values.monthly_contribution}
                      onInput={(e) => {
                        goalForm.set('monthly_contribution', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
                <Field form={goalForm} name="expected_return_rate" label="Expected return (%)">
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      data-test-id="retirement-form-expected-return"
                      value={goalForm.values.expected_return_rate}
                      onInput={(e) => {
                        goalForm.set('expected_return_rate', e.currentTarget.value)
                      }}
                    />
                  )}
                </Field>
              </div>

              <Field form={goalForm} name="deadline" label="Target date (optional)">
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={shell.textInput}
                    data-test-id="retirement-form-target-date"
                    value={goalForm.values.deadline}
                    onInput={(e) => {
                      goalForm.set('deadline', e.currentTarget.value)
                    }}
                  />
                )}
              </Field>

              <div class={shell.modalFooter} data-test-id="retirement-modal-footer">
                <button
                  type="button"
                  class={shell.btnSecondary}
                  data-test-id="retirement-modal-cancel"
                  onClick={closeGoalModal}
                >
                  Cancel
                </button>
                <SubmitButton
                  busy={goalForm.submitting()}
                  class={shell.btnPrimary}
                  data-test-id="retirement-modal-submit"
                >
                  {editingGoal() ? 'Save changes' : 'Create goal'}
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  )
}

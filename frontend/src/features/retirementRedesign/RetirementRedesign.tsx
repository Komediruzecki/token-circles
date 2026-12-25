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
import { createMemo, createSignal, For, Index, on, Show, untrack } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { formatPercent, shortSymbol } from '../../../../shared/i18n/format'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { isMonth } from '../../../../shared/retirement'
import { checkRetirementPlan } from '../../../../shared/retirementPlanSchema'
import { DEFAULT_SETTINGS, normalizeSettings, round } from '../../../../shared/retirementSettings'
import {
  chartBoxClass,
  chartBoxFrameClass,
  ChartFrame,
  ChartTooltip,
  createChartBox,
} from '../../components/charts'
import ConfirmButton from '../../components/ConfirmButton'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import MonthMenus from '../../components/MonthMenus'
import NumberField from '../../components/NumberField'
import PageTitle from '../../components/PageTitle'
import ScaleRange from '../../components/ScaleRange'
import { Writable, WriteForm } from '../../components/WriteGate'
import { apiDelete, apiGet, apiPut, getLocalCurrency, showToast } from '../../core/api'
import { isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { localMonth } from '../../utils/period'
import { MONTHLY_SAVING_SCALE } from '../../utils/sliderScale'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { createRetirementGoalForm } from '../retirementGoalForm'
import { layoutProjection, LIFESTYLE_COLOURS } from './projectionLayout'
import { RETIREMENT } from './retirement.messages'
import {
  buildChartPoints,
  buildProjectionBundle,
  compactMoney as compactMoneyIn,
  goalProgressPct,
  goalsAllocatedTotal as allocatedTotalOf,
  horizonYears as horizonYearsOf,
  milestoneValue,
  projectionSentence,
  rangeEnd,
  summaryStats,
  tooltipEntries,
  wholeMoney as wholeMoneyIn,
} from './retirementMath'
import styles from './RetirementRedesign.module.css'
import type { Lifestyle } from '../../../../shared/retirement'
import type { DerivedField, RetirementSettings } from '../../../../shared/retirementSettings'
import type { TooltipEntry } from '../../components/charts'
import type { EditableRetirementGoal } from '../retirementGoalForm'
import type { LifestyleLine } from './projectionLayout'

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
  { id: 'simple', testId: 'retirement-mode-simple' },
  { id: 'advanced', testId: 'retirement-mode-advanced' },
] as const

const storedNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const wholeMoney = (amount: number) => wholeMoneyIn(amount, getLocalCurrency())

const compactMoney = (amount: number) => compactMoneyIn(amount, getLocalCurrency())

/** "7.0%": always with its decimals. */
const percentOf = (value: number, decimals: number) =>
  formatPercent(Number(value.toFixed(decimals)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })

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

  // This month on the person's calendar: monthOf(new Date()) read the UTC one.
  const [startMonth, setStartMonth] = createSignal(localMonth())
  const [loading, setLoading] = createSignal(true)
  const [settingsError, setSettingsError] = createSignal<(() => string) | null>(null)
  const [goalsError, setGoalsError] = createSignal<(() => string) | null>(null)
  const [dirty, setDirty] = createSignal(false)
  const [saveState, setSaveState] = createSignal<'saved' | 'justSaved' | 'unsaved'>('saved')
  const openNow = createMemo(
    on(
      () => state.profileVersion,
      () => activeProfileId()
    )
  )
  /** The profile whose stored plan the fields hold: null until a read has answered. */
  const [planOf, setPlanOf] = createSignal<number | null>(null)
  /**
   * The open profile's plan could not be read. The fields hold the starting figures then, or
   * another profile's, and a save would put them over a plan nobody has seen: none is shown until
   * a read answers.
   */
  const planUnread = () => !loading() && planOf() !== openNow()
  const planHidden = () => (planUnread() ? 'display: none' : undefined)
  const [showNominal, setShowNominal] = createViewChoice<boolean>('retirement.nominal', false)
  const [showBand, setShowBand] = createViewChoice<boolean>('retirement.band', true)
  const [showMarkers, setShowMarkers] = createViewChoice<boolean>('retirement.markers', true)
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null)
  // The chart fills what its card leaves it, one SVG unit per CSS pixel (chartBox.ts).
  const chartBox = createChartBox()

  const [goals, setGoals] = createSignal<RetirementGoal[]>([])
  const [showAddModal, setShowAddModal] = createSignal(false)
  const [editingGoal, setEditingGoal] = createSignal<RetirementGoal | null>(null)
  useSheetViewport(() => showAddModal() || editingGoal() !== null)

  // The plan is written elsewhere too: Gross to Net puts its net in as the monthly income.
  const planVersion = () => untrack(() => entityVersion('retirement'))
  let loadedPlan = planVersion()
  let loadedIncome = DEFAULT_SETTINGS.monthlyIncome
  let saving = false

  const form = createForm<RetirementSettings, SavedSettings>({
    initial: DEFAULT_SETTINGS,
    check: (values) => fieldErrorsOf(checkRetirementPlan(values)),
    send: async (values) => {
      saving = true
      const res = await apiPut<SavedSettings>('/api/retirement/settings', values).finally(() => {
        saving = false
      })
      showToast(RETIREMENT.planSaved, 'success')
      // Saved with its answer lost: what it stored is what was sent.
      return isAnswerLost(res) ? ({ ...res, settings: values } as SavedSettings) : res
    },
    saved: (res) => {
      form.reset(normalizeSettings(res.settings))
      loadedIncome = form.values.monthlyIncome
      setDirty(false)
      setSaveState('justSaved')
    },
    failure: () => RETIREMENT.planNotSaved,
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
    const profile = activeProfileId()
    const version = planVersion()
    const edited = () => dirty() && planOf() === profile
    if (edited() && loadedPlan === version) return
    setSettingsError(null)
    if (planOf() !== profile) setLoading(true)
    try {
      const res = await apiGet<SettingsResponse>('/api/retirement/settings')
      // Another profile was opened meanwhile: its own read is on its way.
      if (activeProfileId() !== profile) return
      const norm = normalizeSettings(res.settings)
      const income = norm.monthlyIncome
      const changed = income !== loadedIncome
      const typed = form.values.monthlyIncome !== loadedIncome
      loadedPlan = version
      loadedIncome = income
      // Unsaved edits stay, and saving them must not undo an income set elsewhere. One typed here
      // gives way to one that was set, not to one the entries add up to.
      if (edited()) {
        const set = !res.filled?.some((figure) => figure.field === 'monthlyIncome')
        if (changed && (set || !typed)) form.set('monthlyIncome', income)
        return
      }
      form.reset(norm)
      if (res.startMonth) setStartMonth(res.startMonth)
      setDirty(false)
      setSaveState('saved')
      setPlanOf(profile)
    } catch (err) {
      if (activeProfileId() !== profile) return
      setSettingsError(
        () => () => RETIREMENT.planNotRead({ why: failureFollowUp(describeFailure(err)) })
      )
    } finally {
      if (activeProfileId() === profile) {
        setLoading(false)
        signalPageReady('retirement')
      }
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
      setGoalsError(
        () => () => RETIREMENT.goalsNotRead({ why: failureFollowUp(describeFailure(err)) })
      )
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
        entityVersion('retirement'),
      ] as const,
    () => {
      // This page's own save answered with the plan it stored.
      if (saving && planVersion() !== loadedPlan) loadedPlan = planVersion()
      else void loadSettings()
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

  /** The birth month once both its menus are picked: with one of them, the plan has none yet. */
  const bornIn = () => {
    const month = plan().birthMonth
    return month !== null && isMonth(month) ? month : null
  }

  const updatePlan = <K extends keyof RetirementSettings>(key: K, value: RetirementSettings[K]) => {
    if (activeIsReadOnly()) return
    form.set(key, value)
    setDirty(true)
    setSaveState('unsaved')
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
      label: RETIREMENT.newLifestyle,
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
    if (activeIsReadOnly() || planUnread()) return
    form.reset({
      ...DEFAULT_SETTINGS,
      netWorth: plan().netWorth,
      birthMonth: plan().birthMonth,
    })
    setShowNominal(false)
    setShowBand(true)
    setShowMarkers(true)
    setDirty(true)
    setSaveState('unsaved')
    showToast(RETIREMENT.wasReset, 'info')
  }

  const handleDeleteGoal = async (goal: RetirementGoal) => {
    if (activeIsReadOnly()) return
    try {
      await apiDelete(`/api/retirement-goals/${goal.id}`)
      showToast(RETIREMENT.goalDeleted({ goal: goal.name }), 'success')
    } catch (err) {
      showToast(plainMessage(err, RETIREMENT.goalNotDeleted), 'error')
    }
  }

  // Real projection via shared/retirement.ts (base + optimistic + pessimistic scenarios)
  const projectionBundle = createMemo(() => buildProjectionBundle(plan(), startMonth(), showBand()))

  // Sample annual points for clean SVG line rendering
  const chartPoints = createMemo(() =>
    buildChartPoints(projectionBundle(), showNominal(), startMonth())
  )

  const primaryLifestyles = createMemo(() => projectionBundle().base.lifestyles.slice(0, 2))

  /** The lifestyles the chart draws: the two the Simple form shows, or every one in Advanced. */
  const chartLifestyles = createMemo(() =>
    plan().mode === 'simple' ? primaryLifestyles() : projectionBundle().base.lifestyles
  )

  const projectionLead = createMemo(() => {
    const pts = chartPoints()
    const endYear = pts[pts.length - 1]?.year ?? Number(startMonth().slice(0, 4))
    return projectionSentence(chartLifestyles(), endYear, (m) => formatDate(m, 'month'))
  })

  const chartLayout = createMemo(() => {
    const pts = chartPoints()
    const startYr = pts[0]?.xYr ?? Number(startMonth().slice(0, 4))
    const nominal = showNominal()
    const base = projectionBundle().base
    const lines: LifestyleLine[] = chartLifestyles().map((life) => ({
      id: life.id,
      label: life.label,
      target: milestoneValue(life, nominal, base),
      targetToday: life.targetToday,
      crossing: life.crossing
        ? {
            xYr: startYr + life.crossing.index / 12,
            age: life.crossing.age,
            monthLabel: formatDate(life.crossing.month, 'month'),
          }
        : null,
    }))
    return layoutProjection({
      width: chartBox.width(),
      height: chartBox.height(),
      narrow: chartBox.narrow(),
      points: pts,
      lifestyles: lines,
      showBand: showBand(),
      showMarkers: showMarkers(),
      nominal,
      startYr,
      currency: getLocalCurrency(),
      money: compactMoney,
    })
  })

  /** Every leader the label layout drew, with the colour of the lifestyle it belongs to. */
  const chartLeaders = createMemo(() => {
    const g = chartLayout()
    const out: Array<{ x1: number; y1: number; x2: number; y2: number; colour: number | null }> = []
    const add = (
      leader: { x1: number; y1: number; x2: number; y2: number } | null | undefined,
      colour: number | null
    ) => {
      if (leader) out.push({ ...leader, colour })
    }
    add(g.end?.label?.leader, null)
    add(g.hiLabel?.leader, null)
    add(g.loLabel?.leader, null)
    for (const c of g.crossings) add(c.tag?.leader, c.colour)
    return out
  })

  const hoverTooltip = createMemo(() => {
    const idx = hoverIdx()
    if (idx === null) return null
    const pt = chartPoints()[idx]
    if (!pt) return null
    const g = chartLayout()
    const entries: TooltipEntry[] = tooltipEntries(pt, showBand(), getLocalCurrency())
    return {
      xPercent: (g.xPos(pt.xYr) / g.W) * 100,
      yPercent: (g.yPos(pt.val) / g.H) * 100,
      title:
        pt.age !== null ? RETIREMENT.tooltipAge({ year: pt.year, age: pt.age }) : String(pt.year),
      entries,
    }
  })

  const finalStats = createMemo(() =>
    summaryStats(projectionBundle().base, showNominal(), plan().safeWithdrawalRatePct)
  )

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
          <PageTitle>{PAGES.retirement}</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label={RETIREMENT.complexity}>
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
                  disabled={activeIsReadOnly() || planUnread()}
                  data-test-id={item.testId}
                  onClick={() => {
                    selectMode(item.id)
                  }}
                  onKeyDown={(e) => {
                    handleModeKeyDown(e, idx())
                  }}
                >
                  {RETIREMENT[item.id]}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <span class={shell.headerMeta}>{planUnread() ? '' : RETIREMENT[saveState()]}</span>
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
                {RETIREMENT.addGoal}
              </button>
            </Show>
            <button
              type="button"
              class={shell.ctrlBtn}
              data-test-id="retirement-reset-defaults"
              disabled={planUnread()}
              onClick={handleResetDefaults}
            >
              {RETIREMENT.resetDefaults}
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
                <span>{msg()()}</span>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    void loadSettings()
                  }}
                >
                  {RETIREMENT.retry}
                </button>
              </div>
            )}
          </Show>

          {/* Left c-4: Plan assumptions */}
          <section
            class={`${shell.card} ${shell.c4}`}
            style={planHidden()}
            data-test-id="retirement-assumptions"
          >
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>{RETIREMENT.assumptions}</h2>
            </div>
            <p class={shell.cardDesc}>
              {RETIREMENT.derived({
                worth: wholeMoney(plan().netWorth),
                saving: wholeMoney(plan().monthlyContribution),
              })}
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
                    label={RETIREMENT.birthMonth}
                    id="ret-in-birth"
                    group
                    class={styles.numBox}
                    labelClass={styles.numBoxLabel}
                  >
                    {(control) => (
                      <MonthMenus
                        control={control}
                        class={styles.numInput}
                        testId="retirement-input-birth"
                        max={startMonth()}
                        yearsBack={110}
                        value={plan().birthMonth ?? ''}
                        onChange={(value) => {
                          updatePlan('birthMonth', value || null)
                        }}
                      />
                    )}
                  </Field>

                  <Show when={plan().mode === 'simple'}>
                    {/* The field takes any amount; the slider covers the amounts people save,
                        and a larger one typed in rests its thumb at the end. */}
                    <Field
                      form={form}
                      name="monthlyContribution"
                      label={RETIREMENT.contribution}
                      id="ret-sl-contrib"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.inlineNumWrap}>
                          <span class={styles.inlineAffix} aria-hidden="true">
                            {shortSymbol(getLocalCurrency())}
                          </span>
                          <NumberField
                            id="ret-sl-contrib"
                            ariaInvalid={form.error('monthlyContribution') ? 'true' : undefined}
                            ariaDescribedBy={
                              form.error('monthlyContribution') ? 'ret-sl-contrib-error' : undefined
                            }
                            step="0.01"
                            class={styles.inlineNum}
                            amount
                            testId="retirement-input-contribution"
                            value={plan().monthlyContribution}
                            onChange={(v) => {
                              updatePlan('monthlyContribution', v)
                            }}
                          />
                        </span>
                      }
                    >
                      {(control) => (
                        <ScaleRange
                          scale={MONTHLY_SAVING_SCALE}
                          class={styles.rangeInput}
                          ariaLabel={RETIREMENT.contributionSlider}
                          ariaDescribedBy={control['aria-describedby']}
                          testId="retirement-slider-contribution"
                          value={plan().monthlyContribution}
                          valueText={wholeMoney}
                          onChange={(v) => {
                            updatePlan('monthlyContribution', v)
                          }}
                        />
                      )}
                    </Field>
                  </Show>

                  <Field
                    form={form}
                    name="annualReturnPct"
                    label={RETIREMENT.expectedReturn}
                    id="ret-sl-return"
                    class={styles.sliderField}
                    labelClass={styles.sliderHead}
                    tip={
                      <span class={styles.sliderVal}>
                        {percentOf(round(plan().annualReturnPct, 1), 1)}
                      </span>
                    }
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="range"
                        class={styles.rangeInput}
                        data-test-id="retirement-input-return"
                        aria-valuetext={percentOf(round(plan().annualReturnPct, 1), 1)}
                        min={0}
                        max={14}
                        step={0.5}
                        value={plan().annualReturnPct}
                        onInput={(e) => {
                          updatePlan('annualReturnPct', Number(e.currentTarget.value))
                        }}
                      />
                    )}
                  </Field>

                  <Show when={plan().mode === 'simple'}>
                    <Field
                      form={form}
                      name="lifeExpectancyAge"
                      label={RETIREMENT.horizon}
                      id="ret-sl-life"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.sliderVal}>
                          {bornIn()
                            ? RETIREMENT.horizonAge({
                                age: plan().lifeExpectancyAge,
                                years: horizonYears(),
                              })
                            : RETIREMENT.noBirthMonth}
                        </span>
                      }
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="range"
                          class={styles.rangeInput}
                          data-test-id="retirement-input-life"
                          aria-valuetext={RETIREMENT.age({ age: plan().lifeExpectancyAge })}
                          disabled={!bornIn()}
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
                      label={RETIREMENT.withdrawalRate}
                      id="ret-sl-swr"
                      class={styles.sliderField}
                      labelClass={styles.sliderHead}
                      tip={
                        <span class={styles.sliderVal}>
                          {percentOf(round(plan().safeWithdrawalRatePct, 1), 1)}
                        </span>
                      }
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="range"
                          class={styles.rangeInput}
                          data-test-id="retirement-slider-swr"
                          aria-valuetext={percentOf(round(plan().safeWithdrawalRatePct, 1), 1)}
                          min={2}
                          max={6}
                          step={0.1}
                          value={plan().safeWithdrawalRatePct}
                          onInput={(e) => {
                            updatePlan('safeWithdrawalRatePct', Number(e.currentTarget.value))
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
                        label={RETIREMENT.worthToday}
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
                            amount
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
                        label={RETIREMENT.inflation}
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
                        label={RETIREMENT.income}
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
                            amount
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
                        label={RETIREMENT.expenses}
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
                            amount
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
                        label={RETIREMENT.withdrawal}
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
                        label={RETIREMENT.untilAge}
                        id="ret-in-life"
                        class={styles.numBox}
                        hint={bornIn() ? undefined : RETIREMENT.untilAgeHint}
                      >
                        {(control) => (
                          <NumberField
                            id={control.id}
                            ariaInvalid={control['aria-invalid']}
                            ariaDescribedBy={control['aria-describedby']}
                            step="1"
                            class={styles.numInput}
                            testId="retirement-input-life"
                            disabled={!bornIn()}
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
                      {(life, i) => (
                        <div>
                          <div class={styles.lifeKey} title={life.label}>
                            <span
                              class={styles.lifeSwatch}
                              style={{
                                '--life': `var(--chart-lifestyle-${(i() % LIFESTYLE_COLOURS) + 1})`,
                              }}
                              aria-hidden="true"
                            />
                            {life.label}
                          </div>
                          <div class={styles.lifeVal}>
                            {RETIREMENT.perMonth({ amount: wholeMoney(life.monthlySpendToday) })}
                          </div>
                          <div class={styles.lifeSub}>
                            {RETIREMENT.pot({ amount: compactMoney(life.targetToday) })}
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                <Show when={plan().mode === 'advanced'}>
                  <fieldset class={styles.lifestylesSection} data-test-id="retirement-lifestyles">
                    <legend class={styles.lifestylesLegend}>{RETIREMENT.lifestyles}</legend>
                    <div class={styles.lifestyleList}>
                      <Index each={plan().lifestyles}>
                        {(lifestyle, i) => (
                          <div
                            class={`${styles.lifestyleRow} ${styles.lifestyleRowSwatch}`}
                            style={{
                              '--life': `var(--chart-lifestyle-${(i % LIFESTYLE_COLOURS) + 1})`,
                            }}
                          >
                            <Field
                              form={form}
                              name={`lifestyles.${i}.label`}
                              label={RETIREMENT.lifestyleName}
                              class={styles.lifestyleField}
                              labelClass={styles.visuallyHidden}
                            >
                              {(control) => (
                                <input
                                  {...control}
                                  type="text"
                                  class={styles.numInput}
                                  aria-label={RETIREMENT.lifestyleName}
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
                              label={RETIREMENT.lifestyleSpend}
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
                                  amount
                                  ariaLabel={RETIREMENT.lifestyleSpend}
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
                              aria-label={RETIREMENT.removeLifestyle}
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
                      {RETIREMENT.addLifestyle}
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
                    {dirty() ? RETIREMENT.savePlan : RETIREMENT.saved}
                  </SubmitButton>
                </Writable>
              </WriteForm>
            </div>
          </section>

          {/* Right c-8: Net worth projection */}
          <section
            class={`${shell.card} ${shell.c8}`}
            style={planHidden()}
            data-test-id="retirement-results"
          >
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>{RETIREMENT.projection}</h2>
            </div>
            <p class={`${shell.cardDesc} ${styles.wrapAnywhere}`}>{projectionLead()}</p>
            <div class={shell.cardBody}>
              <div class={styles.chartToggles} role="group" aria-label={RETIREMENT.toggles}>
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
                  {RETIREMENT.todaysMoney}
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
                  {RETIREMENT.range({ percent: formatPercent(3) })}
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
                  {RETIREMENT.milestones}
                </button>
              </div>

              <div
                ref={chartBox.ref}
                class={`${shell.chartWrap} ${chartBoxClass}`}
                data-test-id="retirement-chart"
              >
                <ChartFrame
                  sentence={RETIREMENT.chart(horizonYears())}
                  testId="retirement-chart-frame"
                  class={chartBoxFrameClass}
                  style={chartBox.frameStyle()}
                >
                  <svg
                    class={styles.projSvg}
                    viewBox={`0 0 ${chartLayout().W} ${chartLayout().H}`}
                    role="img"
                    aria-label={RETIREMENT.chart(horizonYears())}
                    onMouseLeave={() => {
                      setHoverIdx(null)
                    }}
                  >
                    <For each={chartLayout().gridVals}>
                      {(g) => {
                        const y = () => chartLayout().yPos(g)
                        const isZero = () => g === 0 && chartLayout().scale.yMin < 0
                        return (
                          <>
                            <line
                              x1={chartLayout().pad.left}
                              y1={y()}
                              x2={chartLayout().pad.left + chartLayout().pw}
                              y2={y()}
                              class={styles.gridLine}
                              classList={{ [styles.zeroLine]: isZero() }}
                              data-test-id={isZero() ? 'retirement-zero-line' : undefined}
                            />
                            <text
                              x={chartLayout().pad.left - 8}
                              y={y() + 4}
                              text-anchor="end"
                              class={styles.axisText}
                            >
                              {chartLayout().tickText(g)}
                            </text>
                          </>
                        )
                      }}
                    </For>

                    <For each={chartLayout().xTicks}>
                      {(yr) => (
                        <text
                          x={chartLayout().xPos(yr)}
                          y={chartLayout().H - 8}
                          text-anchor="middle"
                          class={styles.axisText}
                        >
                          {yr}
                        </text>
                      )}
                    </For>

                    {/* Each lifestyle's target, a dashed line in its own colour (below the curves) */}
                    <For each={chartLayout().targets}>
                      {(t) => (
                        <line
                          x1={chartLayout().pad.left}
                          y1={t.y}
                          x2={chartLayout().pad.left + chartLayout().pw}
                          y2={t.y}
                          class={styles.targetLine}
                          style={{ '--life': `var(--chart-lifestyle-${t.colour})` }}
                          data-test-id="retirement-target-line"
                        />
                      )}
                    </For>

                    {/* Where each lifestyle is reached: a dashed drop to the axis in its colour */}
                    <For each={chartLayout().crossings}>
                      {(c) => (
                        <line
                          x1={c.cx}
                          y1={c.cy}
                          x2={c.cx}
                          y2={chartLayout().pad.top + chartLayout().ph}
                          class={styles.crossingDrop}
                          style={{ '--life': `var(--chart-lifestyle-${c.colour})` }}
                        />
                      )}
                    </For>

                    {/* Neutral dashed ±3% return range */}
                    <Show when={chartLayout().band}>
                      {(band) => (
                        <>
                          <path d={band().hiPath} class={styles.rangeStroke} />
                          <path d={band().loPath} class={styles.rangeStroke} />
                        </>
                      )}
                    </Show>

                    {/* Main straight-segment azure projection line */}
                    <Show when={chartLayout().mainPath}>
                      {(d) => <path d={d()} class={styles.mainStroke} />}
                    </Show>

                    {/* Leaders from a label that had to move to the point it names */}
                    <For each={chartLeaders()}>
                      {(l) => (
                        <line
                          x1={l.x1}
                          y1={l.y1}
                          x2={l.x2}
                          y2={l.y2}
                          class={styles.labelLeader}
                          style={l.colour ? { '--life': `var(--chart-lifestyle-${l.colour})` } : {}}
                          classList={{ [styles.labelLeaderLife]: l.colour !== null }}
                        />
                      )}
                    </For>

                    <Show when={chartLayout().hiLabel}>
                      {(r) => (
                        <text
                          x={r().x}
                          y={r().y + 11}
                          class={styles.rangeLabel}
                          data-chart-label="band-hi"
                        >
                          {rangeEnd(3)}
                        </text>
                      )}
                    </Show>
                    <Show when={chartLayout().loLabel}>
                      {(r) => (
                        <text
                          x={r().x}
                          y={r().y + 11}
                          class={styles.rangeLabel}
                          data-chart-label="band-lo"
                        >
                          {rangeEnd(-3)}
                        </text>
                      )}
                    </Show>

                    {/* Each target line's name and target, in the line's colour */}
                    <For each={chartLayout().targets}>
                      {(t) => (
                        <Show when={t.label}>
                          {(r) => (
                            <text
                              x={r().x}
                              y={r().y + 11}
                              class={styles.targetLabel}
                              style={{ '--life': `var(--chart-lifestyle-${t.colour})` }}
                              data-chart-label="target"
                              data-test-id="retirement-target-label"
                            >
                              {t.text}
                            </text>
                          )}
                        </Show>
                      )}
                    </For>

                    {/* Endpoint dot and its caption and value */}
                    <Show when={chartLayout().end}>
                      {(ep) => (
                        <>
                          <circle cx={ep().x} cy={ep().y} r={4.5} class={styles.endDot} />
                          <Show when={ep().label}>
                            {(r) => (
                              <text
                                x={r().x}
                                y={r().y + 11}
                                class={styles.endCaption}
                                data-chart-label="end"
                                data-test-id="retirement-end-label"
                              >
                                {ep().caption}
                                <tspan x={r().x} dy={16} class={styles.endValue}>
                                  {ep().value}
                                </tspan>
                              </text>
                            )}
                          </Show>
                        </>
                      )}
                    </Show>

                    {/* Crossing dots and their age tags, edged in the lifestyle's colour */}
                    <For each={chartLayout().crossings}>
                      {(c) => (
                        <g style={{ '--life': `var(--chart-lifestyle-${c.colour})` }}>
                          <circle cx={c.cx} cy={c.cy} r={4.5} class={styles.crossingDot} />
                          <Show when={c.tag}>
                            {(r) => (
                              <g
                                data-chart-label="crossing"
                                data-test-id="retirement-milestone-tag"
                              >
                                <rect
                                  x={r().x}
                                  y={r().y}
                                  width={r().w}
                                  height={r().h}
                                  rx={6}
                                  class={styles.milestoneTagBg}
                                />
                                <text
                                  x={r().x + r().w / 2}
                                  y={r().y + 15}
                                  text-anchor="middle"
                                  class={styles.milestoneTagText}
                                >
                                  {c.text}
                                </text>
                              </g>
                            )}
                          </Show>
                        </g>
                      )}
                    </For>

                    {/* Accessible hover/focus columns */}
                    <For each={chartPoints()}>
                      {(pt, idx) => {
                        const colW = () => chartLayout().pw / Math.max(1, chartPoints().length)
                        const x = () => chartLayout().xPos(pt.xYr) - colW() / 2
                        return (
                          <rect
                            x={x()}
                            y={chartLayout().pad.top}
                            width={colW()}
                            height={chartLayout().ph}
                            class={styles.hitCol}
                            tabIndex={0}
                            aria-label={
                              pt.age !== null
                                ? RETIREMENT.yearAge({
                                    year: pt.year,
                                    age: pt.age,
                                    amount: wholeMoney(pt.val),
                                  })
                                : RETIREMENT.year({ year: pt.year, amount: wholeMoney(pt.val) })
                            }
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

              {/* What did not fit on the plot without covering another label */}
              <Show when={chartLayout().legend.length > 0}>
                <ul class={styles.chartLegend} data-test-id="retirement-chart-legend">
                  <For each={chartLayout().legend}>
                    {(entry) => (
                      <li
                        class={styles.chartLegendItem}
                        style={
                          entry.colour ? { '--life': `var(--chart-lifestyle-${entry.colour})` } : {}
                        }
                      >
                        <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
                          <line
                            x1="1"
                            y1="4"
                            x2="17"
                            y2="4"
                            class={
                              entry.kind === 'band'
                                ? styles.rangeStroke
                                : entry.kind === 'end'
                                  ? styles.mainStroke
                                  : styles.targetLine
                            }
                          />
                        </svg>
                        {entry.text}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <div class={styles.readoutStrip} data-test-id="retirement-summary">
                <div>
                  <div class={styles.roKey}>{RETIREMENT.paidIn}</div>
                  <div class={styles.roVal}>{wholeMoney(finalStats().paidIn)}</div>
                </div>
                <div>
                  <div class={styles.roKey}>{RETIREMENT.growth}</div>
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
                  <div class={styles.roKey}>{RETIREMENT.realReturn}</div>
                  <div class={styles.roVal}>{percentOf(finalStats().realReturnPct, 2)}</div>
                </div>
                <div>
                  <div class={styles.roKey}>{RETIREMENT.runway}</div>
                  <div class={styles.roVal}>
                    {RETIREMENT.runwayAt({
                      amount: wholeMoney(finalStats().monthlyDraw),
                      percent: percentOf(finalStats().swr, 1),
                    })}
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
            <h2 class={shell.sectionTitle}>{RETIREMENT.goals}</h2>
            <span class={shell.sectionSub}>
              {goals().length > 0
                ? RETIREMENT.allocated(goals().length, {
                    amount: wholeMoney(goalsAllocatedTotal()),
                  })
                : goalsError()
                  ? RETIREMENT.goalsUnread
                  : RETIREMENT.noGoals}
            </span>
          </div>

          <Show when={goalsError()}>
            {(msg) => (
              <div
                class={`${styles.loadErrorBanner} ${shell.c12}`}
                role="alert"
                data-test-id="retirement-goals-error"
              >
                <span>{msg()()}</span>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    void loadGoals()
                  }}
                >
                  {RETIREMENT.retry}
                </button>
              </div>
            )}
          </Show>

          <Show
            when={goals().length > 0}
            fallback={
              <Show when={!goalsError()}>
                <section class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}>
                  <h3 class={shell.emptyTitle}>{RETIREMENT.firstGoal}</h3>
                  <p class={shell.emptyCopy}>{RETIREMENT.firstGoalLead}</p>
                  <Writable>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      onClick={() => {
                        openGoalModal(null)
                      }}
                    >
                      {RETIREMENT.addRetirementGoal}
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
                      goal.retirement_age ? RETIREMENT.age({ age: goal.retirement_age }) : null,
                      goal.monthly_contribution !== null
                        ? RETIREMENT.goalMonthly({ amount: wholeMoney(goal.monthly_contribution) })
                        : null,
                      goal.expected_return_rate !== null
                        ? formatPercent(goal.expected_return_rate, { maximumFractionDigits: 10 })
                        : null,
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
                              aria-label={RETIREMENT.editGoalOf({ goal: goal.name })}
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
                              aria-label={RETIREMENT.deleteGoalOf({ goal: goal.name })}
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
                        {withSlots(
                          RETIREMENT.goalStands({
                            target: wholeMoney(goal.target_amount),
                            percent: formatPercent(pct()),
                            ...slots('saved'),
                          }),
                          { saved: () => <strong>{wholeMoney(goal.current_amount)}</strong> }
                        )}
                      </div>
                      <div class={styles.progressTrack} data-test-id="retirement-progress-bar">
                        <div
                          class={styles.progressFill}
                          style={{ width: `${Math.max(4, pct())}%` }}
                        />
                      </div>
                      <div class={styles.retGoalMeta}>
                        {metaParts().length > 0 ? metaParts().join(' · ') : RETIREMENT.goalPlain}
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
                {editingGoal() ? RETIREMENT.editRetirementGoal : RETIREMENT.addRetirementGoal}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label={RETIREMENT.closeGoal}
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

              <Field form={goalForm} name="name" label={RETIREMENT.goalName}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    data-test-id="retirement-form-name"
                    value={goalForm.values.name}
                    placeholder={RETIREMENT.goalNameExample}
                    onInput={(e) => {
                      goalForm.set('name', e.currentTarget.value)
                    }}
                  />
                )}
              </Field>

              <div class={shell.formTwoCol}>
                <Field form={goalForm} name="target_amount" label={RETIREMENT.target}>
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
                <Field form={goalForm} name="current_amount" label={RETIREMENT.savedSoFar}>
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
                <Field form={goalForm} name="current_age" label={RETIREMENT.currentAge}>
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
                <Field form={goalForm} name="retirement_age" label={RETIREMENT.retirementAge}>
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
                <Field form={goalForm} name="monthly_contribution" label={RETIREMENT.contribution}>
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
                <Field form={goalForm} name="expected_return_rate" label={RETIREMENT.returnRate}>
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

              <Field form={goalForm} name="deadline" label={RETIREMENT.targetDate}>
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
                  {WORDS.cancel}
                </button>
                <SubmitButton
                  busy={goalForm.submitting()}
                  class={shell.btnPrimary}
                  data-test-id="retirement-modal-submit"
                >
                  {editingGoal() ? RETIREMENT.saveGoal : RETIREMENT.createGoal}
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  )
}

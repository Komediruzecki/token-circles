/**
 * Redesigned Emergency fund calculator (Wave-3c).
 *
 * - Reactive base currency via getLocalCurrency() everywhere (fixes 4 hardcoded 'EUR' bugs).
 * - Preserves refetchOnActive('emergency', ...) from /api/calculator/emergency-fund and offers
 *   interactive local simulation sliders + "Profile baseline" restore button.
 * - Every simulation control carries data-read-only-ok="" and avoids record-mutation wording so
 *   View-Only shared profiles stay 100% WriteGate-compliant (readOnlyWriteGate.test.tsx).
 * - Replaces Chart.js with a native SVG 12-block Coverage Runway Gauge + Funding Trajectory Curve
 *   and a single flat 3-row Coverage tiers card (3, 6, and 12 months of monthly expenses).
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { currencySymbol, formatFixed } from '../../../../shared/i18n/format'
import {
  chartBoxClass,
  chartBoxFrameClass,
  ChartFrame,
  ChartStrings,
  ChartTooltip,
  createChartBox,
  drawStrings,
  layoutLabels,
  onFirstSeen,
  stringsOfOne,
  textWidth,
} from '../../components/charts'
import { Figure, FigureLine } from '../../components/Figure'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { apiGet } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { describeFailure, failureFollowUp } from '../../core/loadFailure'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { slots, withSlots } from '../../core/richText'
import { stickyPeriodBar } from '../../core/uiPrefs'
import {
  EMERGENCY_SAVINGS_SCALE,
  MONTHLY_SAVING_SCALE,
  MONTHLY_SPENDING_SCALE,
} from '../../utils/sliderScale'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  compactMoney,
  computeEmergencyPlan,
  percentOf,
  signedAxis,
  tickMoney,
  useBaseCurrency,
  wholeMoney,
  writeField,
} from './calcHelpers'
import { CALCULATORS } from './calculators.messages'
import styles from './CalculatorsRedesign.module.css'
import { EMERGENCY } from './emergency.messages'
import MobileVerdictBar from './MobileVerdictBar'
import SliderNumberField from './SliderNumberField'
import type { LabelRequest, TooltipEntry } from '../../components/charts'
import type { ReadState } from '../../components/Figure'
import type { EmergencyTrajectoryPoint } from './calcHelpers'

interface EmergencyApiResponse {
  avgMonthlyExpenses?: number
  totalEmergencyFund?: number
  monthsWithData?: number
}

const TARGET_PRESETS = [3, 6, 9, 12] as const
const DEFAULT_TOPUP = 500
const DEFAULT_TARGET_MONTHS = 6

export default function EmergencyFundRedesign() {
  const state = useAppState()
  const currency = useBaseCurrency('emergency')
  const currPrefix = () => currencySymbol(currency())

  let headerRef: HTMLElement | undefined
  let kpiRef: HTMLDivElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  // The trajectory fills what its card leaves it, one SVG unit per CSS pixel (chartBox.ts).
  const trajBox = createChartBox({ width: 680, height: 206 })
  let chartSvg: SVGSVGElement | undefined
  onFirstSeen(
    () => chartSvg,
    () => {
      drawStrings(chartSvg)
    }
  )
  // The gauge keeps its height and draws as wide as it is shown, so its 12-unit text is 12 px.
  const gaugeBox = createChartBox({ width: 680, height: 74 })

  const [loading, setLoading] = createSignal(true)
  /** What says why the baseline did not load, in the language of the moment. */
  const [loadError, setLoadError] = createSignal<(() => string) | null>(null)
  /** The profile's baseline read: what it says waits for it, and a failure is a dash. */
  const [baselineRead, setBaselineRead] = createSignal<ReadState>('waiting')

  const [baselineSpend, setBaselineSpend] = createSignal(0)
  const [baselineCash, setBaselineCash] = createSignal(0)
  const [monthsWithData, setMonthsWithData] = createSignal(0)

  const [spend, setSpend] = createSignal(0)
  const [spendRaw, setSpendRaw] = createSignal('0')
  const [cash, setCash] = createSignal(0)
  const [cashRaw, setCashRaw] = createSignal('0')
  const [targetMonths, setTargetMonths] = createSignal<number>(DEFAULT_TARGET_MONTHS)
  const [topUp, setTopUp] = createSignal(DEFAULT_TOPUP)
  const [topUpRaw, setTopUpRaw] = createSignal(String(DEFAULT_TOPUP))
  const [simulated, setSimulated] = createSignal(false)
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null)

  const applyBaseline = (nextSpend: number, nextCash: number) => {
    setSpend(nextSpend)
    setSpendRaw(writeField(nextSpend, 'amount'))
    setCash(nextCash)
    setCashRaw(writeField(nextCash, 'amount'))
    setSimulated(false)
  }

  const loadEmergencyFund = async () => {
    setLoadError(null)
    try {
      const data = await apiGet<EmergencyApiResponse>('/api/calculator/emergency-fund')
      const nextSpend = Math.max(0, Math.round(Number(data?.avgMonthlyExpenses) || 0))
      // An overdrawn savings total stays negative so the page shows it, not an empty account.
      const nextCash = Math.round(Number(data?.totalEmergencyFund) || 0)
      const nextMonths = Math.max(0, Math.round(Number(data?.monthsWithData) || 0))
      setBaselineSpend(nextSpend)
      setBaselineCash(nextCash)
      setMonthsWithData(nextMonths)
      // Typed amounts stay over a write, a quick entry's included.
      if (!simulated()) applyBaseline(nextSpend, nextCash)
      setBaselineRead('ready')
    } catch (err) {
      const failure = describeFailure(err)
      setLoadError(() => () => EMERGENCY.notRead({ why: failureFollowUp(failure) }))
      if (baselineRead() !== 'ready') setBaselineRead('failed')
    } finally {
      setLoading(false)
      signalPageReady('emergency')
    }
  }

  refetchOnActive(
    'emergency',
    () => [state.profileVersion, entityVersion('transactions'), entityVersion('accounts')],
    () => {
      void loadEmergencyFund()
    }
  )

  const restoreBaseline = () => {
    applyBaseline(baselineSpend(), baselineCash())
    setTargetMonths(DEFAULT_TARGET_MONTHS)
    setTopUp(DEFAULT_TOPUP)
    setTopUpRaw(String(DEFAULT_TOPUP))
    setHoverIdx(null)
  }

  const isBaseline = createMemo(
    () => spend() === baselineSpend() && cash() === baselineCash() && !simulated()
  )
  /** The strip's figures: the baseline's read while they are the baseline, else typed values. */
  const figures = (): ReadState => (isBaseline() ? baselineRead() : 'ready')

  const plan = createMemo(() =>
    computeEmergencyPlan({
      monthlyExpenses: spend(),
      currentCash: cash(),
      targetMonths: targetMonths(),
      monthlyTopUp: topUp(),
    })
  )

  const isFunded = createMemo(() => spend() > 0 && plan().gap === 0)

  const runwayDisplay = createMemo(() => {
    if (spend() <= 0 && cash() > 0) return EMERGENCY.noSpend
    return EMERGENCY.months({ n: formatFixed(spend() <= 0 ? 0 : plan().runwayMonths, 1) })
  })

  const gapText = createMemo(() => {
    const p = plan()
    if (spend() <= 0) return EMERGENCY.setSpend
    if (p.gap === 0) return EMERGENCY.met
    const curr = currency()
    const amount = p.gap < 100000 ? wholeMoney(p.gap, curr) : compactMoney(p.gap, curr)
    return EMERGENCY.left({ amount })
  })

  const etaMeta = createMemo(() => {
    const p = plan()
    if (spend() <= 0) return EMERGENCY.enterExpenses
    if (p.gap === 0) return EMERGENCY.funded
    if (p.monthsToTarget !== null)
      return EMERGENCY.reaches({ target: targetMonths(), n: p.monthsToTarget })
    return EMERGENCY.addTopUp
  })

  const chartLead = createMemo(() => {
    const p = plan()
    const curr = currency()
    if (spend() <= 0) return EMERGENCY.leadNoSpend
    const runway = formatFixed(p.runwayMonths, 1)
    if (p.gap === 0) {
      return EMERGENCY.leadFunded({
        cash: wholeMoney(cash(), curr),
        runway,
        target: targetMonths(),
      })
    }
    const saving = { topUp: wholeMoney(topUp(), curr), gap: wholeMoney(p.gap, curr) }
    if (cash() < 0) {
      const overdrawn = { overdrawn: wholeMoney(-cash(), curr), ...saving }
      return p.monthsToTarget === null
        ? EMERGENCY.leadOverdrawn(overdrawn)
        : EMERGENCY.leadOverdrawnIn(p.monthsToTarget, overdrawn)
    }
    return p.monthsToTarget === null
      ? EMERGENCY.leadSaving({ runway, ...saving })
      : EMERGENCY.leadSavingIn(p.monthsToTarget, { runway, ...saving })
  })

  // 1) Segmented 12-month SVG Runway Gauge geometry
  const gaugeGeom = createMemo(() => {
    const GW = gaugeBox.width()
    const GH = 74
    const padL = 4
    const padR = 4
    const barW = GW - padL - padR
    const cappedRunway = Math.min(24, plan().runwayMonths)
    const maxAxisMo = Math.max(12, Math.ceil(Math.max(cappedRunway, targetMonths()) / 3) * 3)
    const moX = (m: number) => padL + (Math.min(maxAxisMo, Math.max(0, m)) / maxAxisMo) * barW
    const barY = 30
    const barH = 14
    const segGap = 3
    const segW = (barW - segGap * (maxAxisMo - 1)) / maxAxisMo

    const blocks = Array.from({ length: maxAxisMo }, (_, i) => {
      const sx = padL + i * (segW + segGap)
      const fillRatio = Math.max(0, Math.min(1, plan().runwayMonths - i))
      return {
        index: i,
        sx,
        fillWidth: segW * fillRatio,
      }
    })

    const ticks = [0, 3, 6, 9, 12]
    if (maxAxisMo > 12) ticks.push(maxAxisMo)

    const tgtX = moX(targetMonths())
    const lblAnchor: 'start' | 'end' | 'middle' =
      tgtX > GW - 88 ? 'end' : tgtX < 88 ? 'start' : 'middle'

    return { GW, GH, barY, barH, segW, maxAxisMo, moX, blocks, ticks, tgtX, lblAnchor }
  })

  // 2) Funding Trajectory SVG geometry
  const trajGeom = createMemo(() => {
    const phone = trajBox.narrow()
    const TW = trajBox.width()
    const TH = trajBox.height()
    const pad = phone
      ? { top: 24, right: 56, bottom: 26, left: 48 }
      : { top: 24, right: 76, bottom: 26, left: 58 }
    const pw = TW - pad.left - pad.right
    const ph = TH - pad.top - pad.bottom

    const p = plan()
    const lastPt = p.trajectory[p.trajectory.length - 1]
    const peakVal = Math.max(lastPt?.balance ?? 0, p.targetAmount, spend() * 6, 1000)
    const lowVal = Math.min(...p.trajectory.map((pt) => pt.balance), 0)
    // Overdrawn savings are drawn below a zero line instead of resting on it.
    const axis = signedAxis(lowVal * 1.1, peakVal * 1.1)
    const { step, yMin, yMax } = axis
    const yTicks =
      yMin < 0 ? (phone ? [yMin, 0, yMax] : axis.ticks) : phone ? [0, step * 2, yMax] : axis.ticks

    const xPos = (m: number) => pad.left + (m / Math.max(1, p.horizonMonths)) * pw
    const yPos = (val: number) => pad.top + ph - ((val - yMin) / Math.max(1, yMax - yMin)) * ph

    const mStep = p.horizonMonths <= 12 ? 3 : p.horizonMonths <= 24 ? 6 : 12
    const xTicks: number[] = []
    for (let m = 0; m <= p.horizonMonths; m += mStep) xTicks.push(m)

    const linePath = p.trajectory
      .map(
        (pt, i) =>
          `${i === 0 ? 'M' : 'L'}${xPos(pt.month).toFixed(1)} ${yPos(pt.balance).toFixed(1)}`
      )
      .join(' ')
    const strings = stringsOfOne(
      p.trajectory.map((pt) => xPos(pt.month)),
      p.trajectory.map((pt) => yPos(pt.balance)),
      phone ? 4.4 : 5.4,
      { reach: Math.round(ph * 0.45), floor: yPos(0), zero: yMin < 0 ? yPos(0) : undefined }
    )

    const ty = yPos(p.targetAmount)
    const ex = xPos(lastPt?.month ?? p.horizonMonths)
    const ey = yPos(lastPt?.balance ?? cash())

    let crossing: {
      cx: number
      cy: number
      bx: number
      by: number
      tagW: number
      label: string
    } | null = null
    if (p.monthsToTarget !== null && p.monthsToTarget > 0 && p.monthsToTarget <= p.horizonMonths) {
      const cx = xPos(p.monthsToTarget)
      const cy = yPos(p.targetAmount)
      const label = EMERGENCY.goalTag({ n: p.monthsToTarget })
      const tagW = textWidth(label, 12, 500) + 24
      crossing = { cx, cy, bx: cx - tagW / 2, by: cy - 34, tagW, label }
    }

    // The goal's name, the end value and the crossing tag never cover each other or a dot.
    const goalText = EMERGENCY.goalLine({ n: targetMonths() })
    const endText = compactMoney(lastPt?.balance ?? cash(), currency())
    const plotRight = TW - pad.right
    const dot = (x: number, y: number) => ({ x: x - 6, y: y - 6, w: 12, h: 12 })
    const obstacles = [dot(ex, ey)]
    const requests: LabelRequest[] = [
      {
        id: 'end',
        w: textWidth(endText, 12, 600),
        h: 14,
        priority: 100,
        anchor: { x: ex, y: ey },
        candidates: [
          { x: ex + 8, y: ey - 7 },
          { x: ex + 8, y: ey - 22 },
          { x: ex + 8, y: ey + 6 },
        ],
        slide: { step: 3, max: 60 },
      },
    ]
    if (spend() > 0) {
      requests.push({
        id: 'goal',
        w: textWidth(goalText),
        h: 14,
        priority: 90,
        anchor: { x: plotRight, y: ty },
        candidates: [
          { x: plotRight + 6, y: ty - 7 },
          { x: plotRight + 6, y: ty - 20 },
          { x: plotRight + 6, y: ty + 6 },
          { x: plotRight - textWidth(goalText) - 4, y: ty - 16 },
        ],
        slide: { step: 3, max: 45 },
      })
    }
    if (crossing) {
      obstacles.push(dot(crossing.cx, crossing.cy))
      requests.push({
        id: 'crossing',
        w: crossing.tagW,
        h: 22,
        priority: 80,
        anchor: { x: crossing.cx, y: crossing.cy },
        // The line climbs to the right: to the left of the crossing and above it, the tag is clear of it.
        candidates: [
          { x: crossing.cx - crossing.tagW - 10, y: crossing.cy - 30 },
          { x: crossing.bx, y: crossing.cy - 34 },
          { x: crossing.bx, y: crossing.cy + 12 },
        ],
        slide: { step: 6, max: 48 },
      })
    }
    const { placed } = layoutLabels(requests, {
      bounds: { x: pad.left, y: 2, w: TW - pad.left - 2, h: pad.top + ph - 2 },
      obstacles,
      gap: 3,
      leaderAfter: 10,
    })
    const at = (id: string) => placed.find((r) => r.id === id) ?? null
    const tag = at('crossing')
    if (crossing && tag) {
      crossing = { ...crossing, bx: tag.x, by: tag.y }
    } else {
      crossing = null
    }
    const labels = { end: at('end'), goal: at('goal'), tag, endText, goalText }

    return {
      TW,
      TH,
      pad,
      pw,
      ph,
      yTicks,
      xTicks,
      xPos,
      yPos,
      linePath,
      strings,
      ty,
      ex,
      ey,
      labels,
      lastBalance: lastPt?.balance ?? cash(),
      crossing,
    }
  })

  const hoverTooltip = createMemo(() => {
    const idx = hoverIdx()
    if (idx === null) return null
    const pt = plan().trajectory[idx]
    if (!pt) return null
    const g = trajGeom()
    const curr = currency()
    const cx = g.xPos(pt.month)
    const cy = g.yPos(pt.balance)
    const entries: TooltipEntry[] = [
      { label: EMERGENCY.tipBalance, value: wholeMoney(pt.balance, curr) },
      {
        label: EMERGENCY.runway,
        value: spend() > 0 ? EMERGENCY.months({ n: formatFixed(pt.runway, 1) }) : EMERGENCY.noSpend,
        tone: 'positive',
      },
    ]
    return {
      cx,
      xPercent: (cx / g.TW) * 100,
      yPercent: (cy / g.TH) * 100,
      title: pt.month === 0 ? EMERGENCY.today : EMERGENCY.inMonths(pt.month),
      entries,
    }
  })

  /** What a month's column on the chart says to a screen reader. */
  const readOf = (pt: EmergencyTrajectoryPoint) => {
    const amount = wholeMoney(pt.balance, currency())
    return pt.month === 0
      ? EMERGENCY.todayRead({ amount })
      : EMERGENCY.monthRead(pt.month, { amount })
  }

  return (
    <div class={`${shell.page} ${styles.calcPage}`} data-test-id="emergency-page">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.calcHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="emergency-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle data-tour="calc-emergency">{PAGES.emergency}</PageTitle>
        </div>

        <div class={shell.headerRight}>
          <span class={shell.headerMeta} data-test-id="emergency-source-badge">
            {isBaseline()
              ? withSlots(EMERGENCY.fromProfile(slots('basis')), {
                  basis: () => (
                    <Figure state={baselineRead()} chars={14}>
                      {monthsWithData() > 0
                        ? EMERGENCY.average({ n: monthsWithData() })
                        : EMERGENCY.noFullMonth}
                    </Figure>
                  ),
                })
              : EMERGENCY.simulated}
          </span>
          <button
            type="button"
            class={shell.ctrlBtn}
            data-test-id="emergency-profile-baseline"
            data-read-only-ok=""
            onClick={restoreBaseline}
          >
            {EMERGENCY.restore}
          </button>
          <GlobalHeaderActions page="emergency" />
        </div>
      </header>

      <MobileVerdictBar
        target={() => kpiRef}
        leftLabel={EMERGENCY.currentRunway}
        leftValue={figures() === 'ready' ? runwayDisplay() : '–'}
        leftPositive={isFunded()}
        rightLabel={EMERGENCY.gapToTarget}
        rightValue={figures() === 'ready' ? gapText() : '–'}
        rightPositive={isFunded()}
        testId="emergency-mobile-verdict"
      />

      <Show
        when={!loading()}
        fallback={
          <div class={`${shell.pageGrid} ${styles.calcGrid}`} data-test-id="loading-state">
            <div class={`${shell.card} ${shell.c12}`}>
              <div class={styles.loadingBlock} />
            </div>
          </div>
        }
      >
        <div class={`${shell.pageGrid} ${styles.calcGrid}`}>
          <Show when={loadError()}>
            {(msg) => (
              <div
                class={`${styles.loadErrorBanner} ${shell.c12}`}
                role="alert"
                data-test-id="emergency-load-error"
              >
                <span>{msg()()}</span>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  data-read-only-ok=""
                  onClick={() => {
                    void loadEmergencyFund()
                  }}
                >
                  {CALCULATORS.retry}
                </button>
              </div>
            )}
          </Show>

          {/* Compact 3-cell KPI Strip */}
          <div
            ref={kpiRef}
            class={`${shell.kpiStrip} ${shell.cols3} ${shell.c12} ${styles.mobileFirstKpi}`}
            data-test-id="emergency-kpi-strip"
          >
            <div class={shell.kpiCell}>
              <span class={`${shell.kpiLabel} ${styles.cols3Meta}`}>{EMERGENCY.runway}</span>
              <span
                class={`${shell.kpiValue} ${styles.cols3Value}`}
                classList={{ [shell.kpiPos]: isFunded() }}
                data-test-id="emergency-kpi-runway"
              >
                <Figure state={figures()}>{runwayDisplay()}</Figure>
              </span>
              <span class={`${shell.kpiSub} ${styles.cols3Meta}`}>
                {EMERGENCY.target({ n: targetMonths() })}
              </span>
            </div>
            <div class={shell.kpiCell}>
              <span class={`${shell.kpiLabel} ${styles.cols3Meta}`}>{EMERGENCY.spend}</span>
              <span
                class={`${shell.kpiValue} ${styles.cols3Value}`}
                data-test-id="emergency-kpi-spend"
              >
                <Figure state={figures()}>{wholeMoney(spend(), currency())}</Figure>
              </span>
              <span class={`${shell.kpiSub} ${styles.cols3Meta}`}>
                <FigureLine state={figures()}>
                  {isBaseline()
                    ? monthsWithData() > 0
                      ? EMERGENCY.averageShort({ n: monthsWithData() })
                      : EMERGENCY.noFullMonth
                    : EMERGENCY.simulatedShort}
                </FigureLine>
              </span>
            </div>
            <div class={shell.kpiCell}>
              <span class={`${shell.kpiLabel} ${styles.cols3Meta}`}>{EMERGENCY.cash}</span>
              <span
                class={`${shell.kpiValue} ${styles.cols3Value}`}
                data-test-id="emergency-kpi-cash"
              >
                <Figure state={figures()}>{wholeMoney(cash(), currency())}</Figure>
              </span>
              <span
                class={`${shell.kpiSub} ${styles.kpiSubInline} ${styles.cols3Meta}`}
                data-test-id="emergency-kpi-gap"
              >
                <FigureLine state={figures()}>
                  <Show
                    when={isFunded()}
                    fallback={
                      <Show when={spend() > 0} fallback={<span>{EMERGENCY.setSpend}</span>}>
                        <span class={styles.warmDot} aria-hidden="true" />
                        <span class={styles.warmText}>{gapText()}</span>
                      </Show>
                    }
                  >
                    <span class={styles.posText}>{EMERGENCY.met}</span>
                  </Show>
                </FigureLine>
              </span>
            </div>
          </div>

          {/* Left c-4: Interactive What-If Simulation Sliders (read-only safe) */}
          <section
            class={`${shell.card} ${shell.c4}`}
            data-test-id="emergency-simulator"
            data-read-only-ok=""
          >
            <div class={shell.cardHead}>
              <InfoTipRow>
                <h2 class={shell.cardTitle}>{EMERGENCY.simulate}</h2>
                <InfoTip
                  text={EMERGENCY.simulateText}
                  label={EMERGENCY.aboutSimulate}
                  testId="emergency-simulator-info"
                  overhang
                />
              </InfoTipRow>
            </div>
            <div class={shell.cardBody}>
              <div class={styles.sliderStack}>
                <SliderNumberField
                  id="ef-spend-num"
                  label={EMERGENCY.expenses}
                  rawValue={spendRaw()}
                  numericValue={spend()}
                  scale={MONTHLY_SPENDING_SCALE}
                  inputMin={0}
                  inputMax={200000}
                  prefix={currPrefix()}
                  inputTestId="emergency-spend-input"
                  sliderTestId="emergency-spend-slider"
                  readOnlyOk
                  onTextChange={(raw, parsed) => {
                    setSpendRaw(raw)
                    setSpend(parsed)
                    setSimulated(true)
                  }}
                  onSliderChange={(val) => {
                    setSpend(val)
                    setSpendRaw(writeField(val, 'amount'))
                    setSimulated(true)
                  }}
                />

                <SliderNumberField
                  id="ef-cash-num"
                  label={EMERGENCY.savings}
                  rawValue={cashRaw()}
                  numericValue={cash()}
                  scale={EMERGENCY_SAVINGS_SCALE}
                  inputMin={-2000000}
                  inputMax={2000000}
                  prefix={currPrefix()}
                  inputTestId="emergency-cash-input"
                  sliderTestId="emergency-cash-slider"
                  readOnlyOk
                  onTextChange={(raw, parsed) => {
                    setCashRaw(raw)
                    setCash(parsed)
                    setSimulated(true)
                  }}
                  onSliderChange={(val) => {
                    setCash(val)
                    setCashRaw(writeField(val, 'amount'))
                    setSimulated(true)
                  }}
                />

                <div class={styles.sliderField}>
                  <div class={styles.sliderHead}>
                    <span class={styles.sliderLabel}>{EMERGENCY.coverage}</span>
                    <span class={shell.headerMeta} data-test-id="emergency-target-amount">
                      {EMERGENCY.targetAmount({
                        amount: wholeMoney(plan().targetAmount, currency()),
                      })}
                    </span>
                  </div>
                  <div class={styles.presetRow} role="group" aria-label={EMERGENCY.targetPresets}>
                    <For each={TARGET_PRESETS}>
                      {(mo) => (
                        <button
                          type="button"
                          class={styles.presetChip}
                          classList={{ [styles.presetChipActive]: targetMonths() === mo }}
                          data-test-id={`emergency-target-${mo}`}
                          data-read-only-ok=""
                          onClick={() => {
                            setTargetMonths(mo)
                          }}
                        >
                          {EMERGENCY.months({ n: mo })}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <SliderNumberField
                  id="ef-topup-num"
                  label={EMERGENCY.topUp}
                  rawValue={topUpRaw()}
                  numericValue={topUp()}
                  scale={MONTHLY_SAVING_SCALE}
                  inputMin={0}
                  inputMax={100000}
                  prefix={currPrefix()}
                  inputTestId="emergency-topup-input"
                  sliderTestId="emergency-topup-slider"
                  readOnlyOk
                  onTextChange={(raw, parsed) => {
                    setTopUpRaw(raw)
                    setTopUp(parsed)
                  }}
                  onSliderChange={(val) => {
                    setTopUp(val)
                    setTopUpRaw(writeField(val, 'amount'))
                  }}
                />
              </div>
            </div>
          </section>

          {/* Right c-8: Native SVG Segmented Runway Gauge + Funding Trajectory Curve */}
          <section
            class={`${shell.card} ${shell.c8} ${styles.mobileFirstChart}`}
            data-test-id="emergency-runway-card"
          >
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>{EMERGENCY.coverageRunway}</h2>
              <span class={shell.headerMeta} data-test-id="emergency-eta-meta">
                {etaMeta()}
              </span>
            </div>
            <p class={shell.cardDesc} data-test-id="emergency-chart-lead">
              {chartLead()}
            </p>

            <div class={shell.cardBody}>
              {/* 1) Segmented 12-month Runway Gauge */}
              <div class={styles.gaugeWrap}>
                <ChartFrame
                  sentence={EMERGENCY.gaugeSays({
                    runway: runwayDisplay(),
                    target: targetMonths(),
                    amount: wholeMoney(plan().targetAmount, currency()),
                  })}
                  testId="emergency-gauge-frame"
                  ref={gaugeBox.ref}
                >
                  <svg
                    class={styles.chartSvg}
                    viewBox={`0 0 ${gaugeGeom().GW} ${gaugeGeom().GH}`}
                    role="img"
                    aria-label={EMERGENCY.gauge}
                    data-test-id="emergency-gauge-svg"
                  >
                    <For each={gaugeGeom().blocks}>
                      {(block) => (
                        <>
                          <rect
                            x={block.sx.toFixed(1)}
                            y={gaugeGeom().barY}
                            width={gaugeGeom().segW.toFixed(1)}
                            height={gaugeGeom().barH}
                            rx="3"
                            class={styles.gaugeTrack}
                          />
                          <Show when={block.fillWidth > 0}>
                            <rect
                              x={block.sx.toFixed(1)}
                              y={gaugeGeom().barY}
                              width={block.fillWidth.toFixed(1)}
                              height={gaugeGeom().barH}
                              rx="3"
                              class={
                                isFunded() ? styles.gaugeFillComplete : styles.gaugeFillPrimary
                              }
                            />
                          </Show>
                        </>
                      )}
                    </For>

                    <For each={gaugeGeom().ticks}>
                      {(m) => {
                        const anchor = () =>
                          m === 0 ? 'start' : m === gaugeGeom().maxAxisMo ? 'end' : 'middle'
                        return (
                          <text
                            x={gaugeGeom().moX(m).toFixed(1)}
                            y={gaugeGeom().barY + gaugeGeom().barH + 18}
                            text-anchor={anchor()}
                            class={styles.axisText}
                          >
                            {EMERGENCY.gaugeTick({ n: m })}
                          </text>
                        )
                      }}
                    </For>

                    {/* Crisp neutral target pin */}
                    <line
                      x1={gaugeGeom().tgtX.toFixed(1)}
                      y1="19"
                      x2={gaugeGeom().tgtX.toFixed(1)}
                      y2={gaugeGeom().barY + gaugeGeom().barH + 4}
                      class={isFunded() ? styles.gaugePinLineComplete : styles.gaugePinLine}
                    />
                    <circle
                      cx={gaugeGeom().tgtX.toFixed(1)}
                      cy="19"
                      r="3"
                      class={isFunded() ? styles.gaugePinDotComplete : styles.gaugePinDot}
                    />
                    <text
                      x={gaugeGeom().tgtX.toFixed(1)}
                      y="10"
                      text-anchor={gaugeGeom().lblAnchor}
                      class={styles.endCaption}
                    >
                      {EMERGENCY.gaugeTarget({
                        n: targetMonths(),
                        amount: wholeMoney(plan().targetAmount, currency()),
                      })}
                    </text>
                  </svg>
                </ChartFrame>
              </div>

              {/* 2) Funding Trajectory Curve */}
              <div ref={trajBox.ref} class={chartBoxClass}>
                <ChartFrame
                  sentence={chartLead()}
                  testId="emergency-trajectory-frame"
                  class={chartBoxFrameClass}
                  style={trajBox.frameStyle()}
                >
                  <svg
                    ref={chartSvg}
                    class={styles.chartSvg}
                    viewBox={`0 0 ${trajGeom().TW} ${trajGeom().TH}`}
                    role="img"
                    aria-label={EMERGENCY.chart}
                    data-test-id="emergency-trajectory-svg"
                    onMouseLeave={() => {
                      setHoverIdx(null)
                    }}
                  >
                    <For each={trajGeom().yTicks}>
                      {(tv) => {
                        const y = () => trajGeom().yPos(tv)
                        return (
                          <>
                            <line
                              x1={trajGeom().pad.left}
                              y1={y().toFixed(1)}
                              x2={trajGeom().TW - trajGeom().pad.right}
                              y2={y().toFixed(1)}
                              class={styles.gridLine}
                            />
                            <text
                              x={trajGeom().pad.left - 8}
                              y={(y() + 4).toFixed(1)}
                              text-anchor="end"
                              class={styles.axisText}
                            >
                              {tickMoney(tv, currency())}
                            </text>
                          </>
                        )
                      }}
                    </For>

                    <For each={trajGeom().xTicks}>
                      {(m) => (
                        <text
                          x={trajGeom().xPos(m).toFixed(1)}
                          y={trajGeom().TH - 6}
                          text-anchor="middle"
                          class={styles.axisText}
                        >
                          {m === 0 ? EMERGENCY.now : EMERGENCY.monthTick({ n: m })}
                        </text>
                      )}
                    </For>

                    {/* Horizontal target threshold line */}
                    <Show when={spend() > 0}>
                      <line
                        x1={trajGeom().pad.left}
                        y1={trajGeom().ty.toFixed(1)}
                        x2={trajGeom().TW - trajGeom().pad.right}
                        y2={trajGeom().ty.toFixed(1)}
                        class={styles.guideDashed}
                      />
                      <Show when={trajGeom().labels.goal}>
                        {(box) => (
                          <text
                            x={box().x.toFixed(1)}
                            y={(box().y + 11).toFixed(1)}
                            class={styles.endCaption}
                            data-chart-label="goal"
                          >
                            {trajGeom().labels.goalText}
                          </text>
                        )}
                      </Show>
                    </Show>

                    {/* Trajectory area & primary curve */}
                    <ChartStrings strings={trajGeom().strings} />
                    <path d={trajGeom().linePath} class={styles.linePrimary} data-string-line="" />

                    {/* Endpoint dot & direct label */}
                    <circle
                      cx={trajGeom().ex.toFixed(1)}
                      cy={trajGeom().ey.toFixed(1)}
                      r="4"
                      class={styles.endpointDot}
                    />
                    <Show when={trajGeom().labels.end}>
                      {(box) => (
                        <>
                          <Show when={box().leader}>
                            {(l) => (
                              <line
                                x1={l().x1}
                                y1={l().y1}
                                x2={l().x2}
                                y2={l().y2}
                                class={styles.labelLeader}
                              />
                            )}
                          </Show>
                          <text
                            x={box().x.toFixed(1)}
                            y={(box().y + 11).toFixed(1)}
                            class={styles.endLabel}
                            data-chart-label="end"
                          >
                            {trajGeom().labels.endText}
                          </text>
                        </>
                      )}
                    </Show>

                    {/* Single warm target crossing marker */}
                    <Show when={trajGeom().crossing}>
                      {(c) => (
                        <>
                          <circle
                            cx={c().cx.toFixed(1)}
                            cy={c().cy.toFixed(1)}
                            r="4.5"
                            class={styles.warmMarkerDot}
                          />
                          <Show when={trajGeom().labels.tag?.leader}>
                            {(l) => (
                              <line
                                x1={l().x1}
                                y1={l().y1}
                                x2={l().x2}
                                y2={l().y2}
                                class={styles.labelLeader}
                              />
                            )}
                          </Show>
                          <rect
                            x={c().bx.toFixed(1)}
                            y={c().by.toFixed(1)}
                            width={c().tagW.toFixed(1)}
                            height="22"
                            rx="6"
                            class={styles.tagBg}
                            data-chart-label="crossing"
                          />
                          <circle
                            cx={(c().bx + 9).toFixed(1)}
                            cy={(c().by + 11).toFixed(1)}
                            r="3.2"
                            class={styles.warmPillDot}
                          />
                          <text
                            x={(c().bx + 17).toFixed(1)}
                            y={(c().by + 15).toFixed(1)}
                            class={styles.tagText}
                          >
                            {c().label}
                          </text>
                        </>
                      )}
                    </Show>

                    <Show when={hoverTooltip()}>
                      {(tip) => (
                        <line
                          x1={tip().cx.toFixed(1)}
                          y1={trajGeom().pad.top}
                          x2={tip().cx.toFixed(1)}
                          y2={trajGeom().pad.top + trajGeom().ph}
                          class={styles.crosshairLine}
                        />
                      )}
                    </Show>

                    <For each={plan().trajectory}>
                      {(pt, idx) => {
                        const colW = () =>
                          Math.max(8, trajGeom().pw / Math.max(1, plan().trajectory.length))
                        const cx = () => trajGeom().xPos(pt.month)
                        return (
                          <rect
                            x={(cx() - colW() / 2).toFixed(1)}
                            y={trajGeom().pad.top}
                            width={colW().toFixed(1)}
                            height={trajGeom().ph}
                            class={styles.hitCol}
                            tabIndex={0}
                            role="button"
                            aria-label={readOf(pt)}
                            onMouseEnter={() => {
                              setHoverIdx(idx())
                            }}
                            onFocus={() => {
                              setHoverIdx(idx())
                            }}
                            onBlur={() => {
                              setHoverIdx(null)
                            }}
                            onClick={() => {
                              setHoverIdx(idx())
                            }}
                          />
                        )
                      }}
                    </For>
                  </svg>

                  <Show when={hoverTooltip()}>
                    {(tip) => (
                      <ChartTooltip
                        visible
                        xPercent={tip().xPercent}
                        yPercent={tip().yPercent}
                        title={tip().title}
                        entries={tip().entries}
                      />
                    )}
                  </Show>
                </ChartFrame>
              </div>

              <div class={styles.legendRow}>
                <span class={styles.legendItem}>
                  <span class={styles.legendSwatchPrimary} />
                  {EMERGENCY.projected}
                </span>
                <span class={styles.legendItem}>
                  <span class={styles.legendSwatchDashed} />
                  {EMERGENCY.threshold}
                </span>
                <span class={styles.legendItem}>
                  <span class={styles.warmDot} />
                  {EMERGENCY.crossing}
                </span>
              </div>
            </div>
          </section>

          {/* Full-width c-12: Compact Coverage Tiers Card (3, 6, and 12 months) */}
          <section class={`${shell.card} ${shell.c12}`} data-test-id="emergency-tiers-card">
            <div class={shell.cardHead}>
              <h2 class={shell.cardTitle}>{EMERGENCY.tiers}</h2>
            </div>
            <div class={`${shell.cardBody} ${styles.tierListWrap}`}>
              <div class={styles.tierList} data-test-id="emergency-tiers-list">
                <For each={plan().tiers}>
                  {(tier) => (
                    <div class={styles.tierRow} data-test-id={`emergency-tier-${tier.months}`}>
                      <div>
                        <div class={styles.tierName}>
                          {EMERGENCY.tier(tier.id)}
                          <Show when={tier.isTarget}>
                            <span class={styles.planBadge}>{EMERGENCY.tierTarget}</span>
                          </Show>
                        </div>
                        <div class={styles.tierMonths}>{EMERGENCY.tierMonths(tier.months)}</div>
                      </div>
                      <div class={styles.tierBarTrack}>
                        <div
                          class={styles.tierBarFill}
                          classList={{ [styles.tierBarFillComplete]: tier.complete }}
                          style={{ width: `${tier.coveragePct}%` }}
                        />
                      </div>
                      <div class={styles.tierAmounts}>
                        {wholeMoney(tier.current, currency())}{' '}
                        <span>/ {wholeMoney(tier.required, currency())}</span>
                      </div>
                      <div
                        class={styles.tierStatus}
                        classList={{ [styles.tierStatusComplete]: tier.complete }}
                      >
                        {tier.complete ? EMERGENCY.tierFunded : percentOf(tier.coveragePct)}
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </section>
        </div>
      </Show>
    </div>
  )
}

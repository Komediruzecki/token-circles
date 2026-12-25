/**
 * Redesigned Compound Interest calculator (Wave-3c).
 *
 * - Pure synchronous local calculation via compoundMath.ts (instant 60fps updates, zero 400ms
 *   network round-trip or "Calculating..." unmount flicker).
 * - Reactive base currency via getLocalCurrency() everywhere (fixes 7 hardcoded 'EUR' bugs).
 * - Inline header with Simple | Advanced mode pills, Reset defaults, 4-cell KPI strip,
 *   synchronized sliders + horizon presets, flat native SVG stacked growth chart with 4%/8%
 *   reference bands + Today's money toggle, and compact 3-column mobile scenario table.
 */
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { currencySymbol } from '../../../../shared/i18n/format'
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
  stringsOfTwo,
  textWidth,
} from '../../components/charts'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { signalPageReady } from '../../core/pageTransition'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { INITIAL_INVESTMENT_SCALE, MONTHLY_SAVING_SCALE } from '../../utils/sliderScale'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  compactMoney,
  niceMax,
  readField,
  signedMoney,
  tickMoney,
  useBaseCurrency,
  wholeMoney,
  writeField,
} from './calcHelpers'
import styles from './CalculatorsRedesign.module.css'
import {
  compoundScenarios,
  DEFAULT_COMPOUND_INPUT,
  HORIZON_PRESETS,
  projectCompoundInterest,
} from './compoundMath'
import MobileVerdictBar from './MobileVerdictBar'
import SliderNumberField from './SliderNumberField'
import StringKey, { drawn } from './StringKey'
import type { LabelRequest, Segment, TooltipEntry } from '../../components/charts'
import type { CompoundingFrequency, CompoundPoint } from './compoundMath'

type CalcMode = 'simple' | 'advanced'

const MODES = [
  { id: 'simple', label: 'Simple', testId: 'compound-mode-simple' },
  { id: 'advanced', label: 'Advanced', testId: 'compound-mode-advanced' },
] as const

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

/** What the strings above the contributions are; the key names those that are drawn. */
const INTEREST = [
  { kind: 'kept', name: 'Interest earned' },
  { kind: 'short', name: 'Loss' },
] as const

export default function CompoundRedesign() {
  const currency = useBaseCurrency('compound')
  const currPrefix = () => currencySymbol(currency())

  let headerRef: HTMLElement | undefined
  let kpiRef: HTMLDivElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<CalcMode, HTMLButtonElement>> = {}
  // The chart fills what its card leaves it, one SVG unit per CSS pixel (chartBox.ts).
  const chartBox = createChartBox()
  let chartSvg: SVGSVGElement | undefined
  onFirstSeen(
    () => chartSvg,
    () => {
      drawStrings(chartSvg)
    }
  )
  const isNarrowChart = chartBox.narrow

  const [mode, setMode] = createSignal<CalcMode>('simple')
  const [principalRaw, setPrincipalRaw] = createSignal(String(DEFAULT_COMPOUND_INPUT.principal))
  const [principal, setPrincipal] = createSignal(DEFAULT_COMPOUND_INPUT.principal)
  const [monthlyRaw, setMonthlyRaw] = createSignal(
    String(DEFAULT_COMPOUND_INPUT.monthlyContribution)
  )
  const [monthly, setMonthly] = createSignal(DEFAULT_COMPOUND_INPUT.monthlyContribution)
  const [rateRaw, setRateRaw] = createSignal(String(DEFAULT_COMPOUND_INPUT.annualReturn))
  const [rate, setRate] = createSignal(DEFAULT_COMPOUND_INPUT.annualReturn)
  const [yearsRaw, setYearsRaw] = createSignal(String(DEFAULT_COMPOUND_INPUT.years))
  const [years, setYears] = createSignal(DEFAULT_COMPOUND_INPUT.years)
  const [compoundsPerYear, setCompoundsPerYear] = createSignal<CompoundingFrequency>(
    DEFAULT_COMPOUND_INPUT.compoundsPerYear
  )
  const [inflationRaw, setInflationRaw] = createSignal(
    String(DEFAULT_COMPOUND_INPUT.annualInflationPct)
  )
  const [inflation, setInflation] = createSignal(DEFAULT_COMPOUND_INPUT.annualInflationPct)
  const [showBands, setShowBands] = createSignal(true)
  const [showReal, setShowReal] = createSignal(false)
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null)

  onMount(() => {
    signalPageReady('compound')
  })

  const handleModeKeyDown = (e: KeyboardEvent, currentIdx: number) => {
    let nextIdx: number | null = null
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % MODES.length
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + MODES.length) % MODES.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = MODES.length - 1
    if (nextIdx === null) return
    e.preventDefault()
    e.stopPropagation()
    const nextMode = MODES[nextIdx]!.id
    setMode(nextMode)
    tabRefs[nextMode]?.focus()
  }

  const resetDefaults = () => {
    setPrincipal(DEFAULT_COMPOUND_INPUT.principal)
    setPrincipalRaw(String(DEFAULT_COMPOUND_INPUT.principal))
    setMonthly(DEFAULT_COMPOUND_INPUT.monthlyContribution)
    setMonthlyRaw(String(DEFAULT_COMPOUND_INPUT.monthlyContribution))
    setRate(DEFAULT_COMPOUND_INPUT.annualReturn)
    setRateRaw(String(DEFAULT_COMPOUND_INPUT.annualReturn))
    setYears(DEFAULT_COMPOUND_INPUT.years)
    setYearsRaw(String(DEFAULT_COMPOUND_INPUT.years))
    setCompoundsPerYear(DEFAULT_COMPOUND_INPUT.compoundsPerYear)
    setInflation(DEFAULT_COMPOUND_INPUT.annualInflationPct)
    setInflationRaw(String(DEFAULT_COMPOUND_INPUT.annualInflationPct))
    setShowBands(true)
    setShowReal(false)
    setHoverIdx(null)
  }

  const calcInput = createMemo(() => ({
    principal: principal(),
    monthlyContribution: monthly(),
    annualReturn: rate(),
    years: years(),
    compoundsPerYear: compoundsPerYear(),
    annualInflationPct: inflation(),
    realMode: showReal(),
  }))

  const projection = createMemo(() => projectCompoundInterest(calcInput()))
  const scenarios = createMemo(() => compoundScenarios(calcInput()))

  const headerMeta = createMemo(() => {
    const n = compoundsPerYear()
    const freqLabel = n === 12 ? 'Monthly' : n === 4 ? 'Quarterly' : 'Annual'
    return `${freqLabel} compounding · ${showReal() ? `Real (${inflation()}% inf)` : 'Nominal'}`
  })

  const maxScenarioBalance = createMemo(() =>
    Math.max(1, ...scenarios().rows.map((r) => r.end.balance))
  )

  const svgGeom = createMemo(() => {
    const phone = isNarrowChart()
    const W = chartBox.width()
    const H = chartBox.height()
    const pad = phone
      ? { top: 28, right: 56, bottom: 28, left: 48 }
      : { top: 28, right: 78, bottom: 28, left: 58 }
    const pw = W - pad.left - pad.right
    const ph = H - pad.top - pad.bottom

    const proj = projection()
    const scen = scenarios()
    const optEnd = scen.optimistic[scen.optimistic.length - 1]?.balance ?? 0
    const peakVal = Math.max(proj.finalBalance, showBands() ? optEnd : 0, 1000)
    const { step, yMax } = niceMax(peakVal * 1.06)
    // Every step once the plot is tall enough to give each one a row.
    const yTicks = ph < 150 ? [0, step * 2, yMax] : [0, step, step * 2, step * 3, yMax]

    const yrs = Math.max(1, years())
    const xPos = (yr: number) => pad.left + (yr / yrs) * pw
    const yPos = (val: number) => pad.top + ph - (Math.max(0, val) / Math.max(1, yMax)) * ph

    const xStepCount = Math.max(3, Math.min(8, Math.floor(pw / 90)))
    const xTickSet = new Set<number>([0, yrs])
    for (let i = 1; i < xStepCount; i++) {
      xTickSet.add(Math.round((yrs / xStepCount) * i))
    }
    const xTicks = Array.from(xTickSet).sort((a, b) => a - b)

    return { phone, W, H, pad, pw, ph, yMax, yTicks, xTicks, xPos, yPos }
  })

  const pathOf = (arr: CompoundPoint[], field: 'balance' | 'contributions'): string => {
    const g = svgGeom()
    return arr
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'}${g.xPos(p.year).toFixed(1)} ${g.yPos(p[field]).toFixed(1)}`
      )
      .join(' ')
  }

  const chartPaths = createMemo(() => {
    const pts = projection().points
    const g = svgGeom()
    return {
      balPath: pathOf(pts, 'balance'),
      contribPath: pathOf(pts, 'contributions'),
      // As long as the balance: faint up to what was paid in, lit for what it grew by.
      strings: stringsOfTwo(
        pts.map((p) => g.xPos(p.year)),
        pts.map((p) => g.yPos(p.balance)),
        pts.map((p) => g.yPos(p.contributions)),
        g.yPos(0),
        g.phone ? 4.4 : 5.4
      ),
    }
  })

  const bandPaths = createMemo(() => {
    if (!showBands()) return null
    const scen = scenarios()
    const g = svgGeom()
    const end4 = scen.conservative[scen.conservative.length - 1]?.balance ?? 0
    const end8 = scen.optimistic[scen.optimistic.length - 1]?.balance ?? 0
    const y4 = g.yPos(end4)
    const y8 = g.yPos(end8)
    return {
      p4: pathOf(scen.conservative, 'balance'),
      p8: pathOf(scen.optimistic, 'balance'),
      y4,
      y8,
    }
  })

  const milestone = createMemo(() => {
    const pts = projection().points
    const yrs = Math.max(1, years())
    const g = svgGeom()
    const curr = currency()
    let pt = pts.find((p) => p.year > 0 && p.interest >= p.contributions)
    let label = ''
    if (pt) {
      label = g.phone ? `Yr ${pt.year} · >50% growth` : `Yr ${pt.year} · Growth > Paid`
    } else if (yrs >= 4) {
      const idx = Math.min(pts.length - 1, Math.round(yrs * 0.65))
      pt = pts[idx]
      if (pt) label = `Yr ${pt.year} · ${compactMoney(pt.balance, curr)}`
    }
    if (!pt) return null
    const mx = g.xPos(pt.year)
    const my = g.yPos(pt.balance)
    const tagW = textWidth(label, 12, 500) + 24
    return { mx, my, tagW, label }
  })

  /**
   * The end value, the 4% and 8% ends and the milestone tag, placed so none covers another or a
   * dot (labelLayout.ts). A band label with no room is left off: the toggle above names the band.
   */
  const chartLabels = createMemo(() => {
    const g = svgGeom()
    const yrs = Math.max(1, years())
    const ex = g.xPos(yrs)
    const ey = g.yPos(projection().finalBalance)
    const endText = compactMoney(projection().finalBalance, currency())
    const bands = bandPaths()
    const m = milestone()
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
    if (bands) {
      for (const [id, y] of [
        ['8', bands.y8],
        ['4', bands.y4],
      ] as const) {
        requests.push({
          id,
          w: textWidth(`${id}%`),
          h: 14,
          priority: 50,
          anchor: { x: ex, y },
          candidates: [{ x: ex + 8, y: y - 7 }],
          slide: { step: 3, max: 45 },
        })
      }
    }
    if (m) {
      obstacles.push(dot(m.mx, m.my))
      requests.push({
        id: 'tag',
        w: m.tagW,
        h: 22,
        priority: 80,
        anchor: { x: m.mx, y: m.my },
        candidates: [
          { x: m.mx - m.tagW / 2, y: m.my - 38 },
          { x: m.mx - m.tagW - 12, y: m.my - 34 },
          { x: m.mx - m.tagW / 2, y: g.pad.top - 20 },
          { x: m.mx + 12, y: m.my + 12 },
          { x: m.mx - m.tagW / 2, y: m.my + 14 },
        ],
        slide: { step: 6, max: 60 },
      })
    }
    // The tag keeps off the balance, contribution and band lines when it can.
    const segments = (pts: CompoundPoint[], field: 'balance' | 'contributions'): Segment[] =>
      pts.slice(1).map((p, i) => ({
        x1: g.xPos(pts[i]!.year),
        y1: g.yPos(pts[i]![field]),
        x2: g.xPos(p.year),
        y2: g.yPos(p[field]),
      }))
    const lines = [
      ...segments(projection().points, 'balance'),
      ...segments(projection().points, 'contributions'),
    ]
    if (bands) {
      lines.push(...segments(scenarios().conservative, 'balance'))
      lines.push(...segments(scenarios().optimistic, 'balance'))
    }
    const { placed } = layoutLabels(requests, {
      bounds: { x: g.pad.left, y: 2, w: g.W - g.pad.left - 2, h: g.pad.top + g.ph - 2 },
      obstacles,
      lines,
      gap: 3,
      leaderAfter: 10,
    })
    const at = (id: string) => placed.find((p) => p.id === id) ?? null
    return { end: at('end'), endText, b8: at('8'), b4: at('4'), tag: at('tag') }
  })

  /** The milestone with where its tag landed, or null when the tag found no room. */
  const milestoneTag = createMemo(() => {
    const m = milestone()
    const tag = chartLabels().tag
    return m && tag ? { ...m, tx: tag.x, ty: tag.y, leader: tag.leader } : null
  })

  const hoverTooltip = createMemo(() => {
    const idx = hoverIdx()
    if (idx === null) return null
    const pt = projection().points[idx]
    if (!pt) return null
    const g = svgGeom()
    const curr = currency()
    const entries: TooltipEntry[] = [
      { label: 'Total balance', value: wholeMoney(pt.balance, curr) },
      { label: 'Contributed', value: wholeMoney(pt.contributions, curr) },
      {
        label: 'Interest',
        value: signedMoney(pt.interest, curr),
        tone: pt.interest < 0 ? 'negative' : 'positive',
      },
    ]
    return {
      cx: g.xPos(pt.year),
      xPercent: (g.xPos(pt.year) / g.W) * 100,
      yPercent: (g.yPos(pt.balance) / g.H) * 100,
      title: `Year ${pt.year}`,
      entries,
    }
  })

  const chartSentence = createMemo(() => {
    const p = projection()
    const curr = currency()
    return `Projected balance reaches ${wholeMoney(p.finalBalance, curr)} after ${years()} years, with ${wholeMoney(p.totalContributions, curr)} contributed and ${signedMoney(p.totalInterest, curr)} in interest.`
  })

  return (
    <div class={`${shell.page} ${styles.calcPage}`} data-test-id="compound-page">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.calcHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="compound-header"
        data-tour="compound-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle data-tour="calc-compound">Compound Interest</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label="Compound calculator mode">
            <For each={MODES}>
              {(item, idx) => (
                <button
                  ref={(el) => {
                    tabRefs[item.id] = el
                  }}
                  type="button"
                  role="tab"
                  class={shell.tabPill}
                  classList={{ [shell.tabPillActive]: mode() === item.id }}
                  aria-selected={mode() === item.id}
                  tabIndex={mode() === item.id ? 0 : -1}
                  data-test-id={item.testId}
                  data-read-only-ok=""
                  onClick={() => {
                    setMode(item.id)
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
          <span class={shell.headerMeta} data-test-id="compound-header-meta">
            {headerMeta()}
          </span>
          <button
            type="button"
            class={shell.ctrlBtn}
            data-test-id="compound-reset-defaults"
            data-read-only-ok=""
            onClick={resetDefaults}
          >
            Reset defaults
          </button>
          <GlobalHeaderActions page="compound" />
        </div>
      </header>

      <MobileVerdictBar
        target={() => kpiRef}
        leftLabel="Projected balance"
        leftValue={wholeMoney(projection().finalBalance, currency())}
        rightLabel="Interest earned"
        rightValue={signedMoney(projection().totalInterest, currency())}
        rightPositive={projection().totalInterest >= 0}
        testId="compound-mobile-verdict"
      />

      <div class={`${shell.pageGrid} ${styles.calcGrid}`}>
        {/* Unified 4-cell KPI Strip */}
        <div
          ref={kpiRef}
          class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.mobileFirstKpi}`}
          data-test-id="compound-kpi-strip"
        >
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>Projected balance</span>
            <span class={shell.kpiValue} data-test-id="compound-kpi-balance">
              {wholeMoney(projection().finalBalance, currency())}
            </span>
            <span class={shell.kpiSub}>
              {years()} yrs at {rate().toFixed(1)}%
            </span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>Total contributed</span>
            <span class={shell.kpiValue} data-test-id="compound-kpi-contrib">
              {wholeMoney(projection().totalContributions, currency())}
            </span>
            <span class={shell.kpiSub}>
              {compactMoney(principal(), currency())} + {wholeMoney(monthly(), currency())}/mo
            </span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>Interest earned</span>
            <span
              class={shell.kpiValue}
              classList={{ [shell.kpiPos]: projection().totalInterest >= 0 }}
              data-test-id="compound-kpi-interest"
            >
              {signedMoney(projection().totalInterest, currency())}
            </span>
            <span class={shell.kpiSub}>{projection().interestSharePct.toFixed(1)}% of balance</span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>Growth multiple</span>
            <span class={shell.kpiValue} data-test-id="compound-kpi-multiple">
              {projection().growthMultiple.toFixed(2)}x
            </span>
            <span class={shell.kpiSub}>
              {projection().rule72Years !== null
                ? `Doubles ~${projection().rule72Years!.toFixed(1)} yrs`
                : 'Zero return'}
            </span>
          </div>
        </div>

        {/* Left c-4: Interactive Assumptions Sliders */}
        <section class={`${shell.card} ${shell.c4}`} data-test-id="compound-assumptions">
          <div class={shell.cardHead}>
            <h2 class={shell.cardTitle}>Assumptions</h2>
          </div>
          <div class={shell.cardBody}>
            <div class={styles.sliderStack}>
              <SliderNumberField
                id="ci-principal-num"
                label="Initial investment"
                rawValue={principalRaw()}
                numericValue={principal()}
                scale={INITIAL_INVESTMENT_SCALE}
                inputMin={0}
                inputMax={10000000}
                prefix={currPrefix()}
                inputTestId="compound-principal-input"
                sliderTestId="compound-principal-slider"
                readOnlyOk
                onTextChange={(raw, parsed) => {
                  setPrincipalRaw(raw)
                  setPrincipal(parsed)
                }}
                onSliderChange={(val) => {
                  setPrincipal(val)
                  setPrincipalRaw(writeField(val, 'amount'))
                }}
              />

              <SliderNumberField
                id="ci-monthly-num"
                label="Monthly contribution"
                rawValue={monthlyRaw()}
                numericValue={monthly()}
                scale={MONTHLY_SAVING_SCALE}
                inputMin={0}
                inputMax={100000}
                prefix={currPrefix()}
                inputTestId="compound-monthly-input"
                sliderTestId="compound-monthly-slider"
                readOnlyOk
                onTextChange={(raw, parsed) => {
                  setMonthlyRaw(raw)
                  setMonthly(parsed)
                }}
                onSliderChange={(val) => {
                  setMonthly(val)
                  setMonthlyRaw(writeField(val, 'amount'))
                }}
              />

              <SliderNumberField
                id="ci-rate-num"
                label="Annual return"
                rawValue={rateRaw()}
                numericValue={rate()}
                min={0}
                max={15}
                step={0.5}
                inputMin={-30}
                inputMax={30}
                suffix="%"
                narrow
                inputTestId="compound-rate-input"
                sliderTestId="compound-rate-slider"
                readOnlyOk
                onTextChange={(raw, parsed) => {
                  setRateRaw(raw)
                  setRate(parsed)
                }}
                onSliderChange={(val) => {
                  setRate(val)
                  setRateRaw(writeField(val, 'quantity'))
                }}
              />

              <SliderNumberField
                id="ci-years-num"
                label="Time horizon"
                rawValue={yearsRaw()}
                numericValue={years()}
                min={1}
                max={45}
                step={1}
                inputMin={1}
                inputMax={50}
                suffix="yrs"
                narrow
                inputMode="numeric"
                inputTestId="compound-years-input"
                sliderTestId="compound-years-slider"
                readOnlyOk
                onTextChange={(raw, parsed) => {
                  setYearsRaw(raw)
                  const rounded = Math.max(1, Math.min(50, Math.round(parsed || 1)))
                  setYears(rounded)
                }}
                onSliderChange={(val) => {
                  const rounded = Math.max(1, Math.min(50, Math.round(val)))
                  setYears(rounded)
                  setYearsRaw(String(rounded))
                }}
              >
                <div class={styles.presetRow} role="group" aria-label="Horizon presets">
                  <For each={HORIZON_PRESETS}>
                    {(yr) => (
                      <button
                        type="button"
                        class={styles.presetChip}
                        classList={{ [styles.presetChipActive]: years() === yr }}
                        data-test-id={`compound-preset-${yr}y`}
                        data-read-only-ok=""
                        onClick={() => {
                          setYears(yr)
                          setYearsRaw(String(yr))
                        }}
                      >
                        {yr}y
                      </button>
                    )}
                  </For>
                </div>
              </SliderNumberField>
            </div>

            <Show when={mode() === 'advanced'}>
              <div class={styles.advToggleRow} data-test-id="compound-advanced-panel">
                <div class={`${styles.advGrid} ${styles.advGridFlush}`}>
                  <div class={styles.numBox}>
                    <label for="ci-compound-freq">Compounding</label>
                    <select
                      id="ci-compound-freq"
                      class={styles.boxSelect}
                      value={String(compoundsPerYear())}
                      data-test-id="compound-freq-select"
                      data-read-only-ok=""
                      onChange={(e) => {
                        const next = Number(e.currentTarget.value)
                        setCompoundsPerYear(next === 4 ? 4 : next === 1 ? 1 : 12)
                      }}
                    >
                      <option value="12">Monthly (12/yr)</option>
                      <option value="4">Quarterly (4/yr)</option>
                      <option value="1">Annually (1/yr)</option>
                    </select>
                  </div>
                  <div class={styles.numBox}>
                    <label for="ci-inflation-num">Inflation (%)</label>
                    <input
                      id="ci-inflation-num"
                      type="text"
                      inputmode="decimal"
                      class={styles.numInput}
                      value={inflationRaw()}
                      data-test-id="compound-inflation-input"
                      data-read-only-ok=""
                      onInput={(e) => {
                        const raw = e.currentTarget.value
                        setInflationRaw(raw)
                        const parsed = readField(raw, 'quantity')
                        setInflation(Math.max(0, Math.min(15, parsed)))
                      }}
                    />
                  </div>
                </div>
              </div>
            </Show>
          </div>
        </section>

        {/* Right c-8: Native Flat SVG Growth Projection Chart */}
        <section
          class={`${shell.card} ${shell.c8} ${styles.mobileFirstChart}`}
          data-test-id="compound-chart-card"
        >
          <div class={shell.cardHead}>
            <h2 class={shell.cardTitle}>Growth projection</h2>
          </div>

          <div class={shell.cardBody}>
            <div class={styles.chartToggles} role="group" aria-label="Projection display options">
              <button
                type="button"
                class={styles.toggleChip}
                classList={{ [styles.toggleChipActive]: showBands() }}
                aria-pressed={showBands()}
                data-test-id="compound-toggle-bands"
                data-read-only-ok=""
                onClick={() => {
                  setShowBands((v) => !v)
                }}
              >
                <Show when={showBands()}>
                  <CheckMark />
                </Show>
                4% / 8% bands
              </button>
              <button
                type="button"
                class={styles.toggleChip}
                classList={{ [styles.toggleChipActive]: showReal() }}
                aria-pressed={showReal()}
                data-test-id="compound-toggle-real"
                data-read-only-ok=""
                onClick={() => {
                  setShowReal((v) => !v)
                }}
              >
                <Show when={showReal()}>
                  <CheckMark />
                </Show>
                Today's money
              </button>
            </div>

            <div ref={chartBox.ref} class={chartBoxClass}>
              <ChartFrame
                sentence={chartSentence()}
                testId="compound-chart-frame"
                class={chartBoxFrameClass}
                style={chartBox.frameStyle()}
              >
                <svg
                  ref={chartSvg}
                  class={styles.chartSvg}
                  viewBox={`0 0 ${svgGeom().W} ${svgGeom().H}`}
                  role="img"
                  aria-label="Compound interest growth projection chart"
                  data-test-id="compound-chart-svg"
                  onMouseLeave={() => {
                    setHoverIdx(null)
                  }}
                >
                  {/* Horizontal gridlines & Y-axis ticks */}
                  <For each={svgGeom().yTicks}>
                    {(tv) => {
                      const y = () => svgGeom().yPos(tv)
                      return (
                        <>
                          <line
                            x1={svgGeom().pad.left}
                            y1={y().toFixed(1)}
                            x2={svgGeom().W - svgGeom().pad.right}
                            y2={y().toFixed(1)}
                            class={styles.gridLine}
                          />
                          <text
                            x={svgGeom().pad.left - 8}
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

                  {/* X-axis ticks */}
                  <For each={svgGeom().xTicks}>
                    {(yr) => (
                      <text
                        x={svgGeom().xPos(yr).toFixed(1)}
                        y={svgGeom().H - 6}
                        text-anchor="middle"
                        class={styles.axisText}
                      >
                        Yr {yr}
                      </text>
                    )}
                  </For>

                  <ChartStrings strings={chartPaths().strings} />

                  {/* Optional 4% / 8% reference lines */}
                  <Show when={bandPaths()}>
                    {(bands) => (
                      <>
                        <path d={bands().p4} class={styles.lineBandDashed} />
                        <path d={bands().p8} class={styles.lineBandDashed} />
                        <For each={[chartLabels().b8, chartLabels().b4]}>
                          {(r, i) => (
                            <Show when={r}>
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
                                    class={styles.endCaption}
                                    data-chart-label="band"
                                  >
                                    {i() === 0 ? '8%' : '4%'}
                                  </text>
                                </>
                              )}
                            </Show>
                          )}
                        </For>
                      </>
                    )}
                  </Show>

                  {/* Contributions line & Primary balance curve */}
                  <path d={chartPaths().contribPath} class={styles.lineSecondaryContrib} />
                  <path d={chartPaths().balPath} class={styles.linePrimary} data-string-line="" />

                  {/* Endpoint dot & direct label */}
                  <circle
                    cx={svgGeom().xPos(Math.max(1, years())).toFixed(1)}
                    cy={svgGeom().yPos(projection().finalBalance).toFixed(1)}
                    r="4.5"
                    class={styles.endpointDot}
                  />
                  <Show when={chartLabels().end}>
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
                          {chartLabels().endText}
                        </text>
                      </>
                    )}
                  </Show>

                  {/* Single warm milestone callout */}
                  <Show when={milestoneTag()}>
                    {(m) => (
                      <>
                        <Show when={m().leader}>
                          {(l) => (
                            <line
                              x1={l().x1}
                              y1={l().y1}
                              x2={l().x2}
                              y2={l().y2}
                              class={styles.guideDashed}
                            />
                          )}
                        </Show>
                        <circle
                          cx={m().mx.toFixed(1)}
                          cy={m().my.toFixed(1)}
                          r="4.5"
                          class={styles.warmMarkerDot}
                        />
                        <rect
                          x={m().tx.toFixed(1)}
                          y={m().ty.toFixed(1)}
                          width={m().tagW.toFixed(1)}
                          height="22"
                          rx="6"
                          class={styles.tagBg}
                          data-chart-label="crossing"
                        />
                        <circle
                          cx={(m().tx + 9).toFixed(1)}
                          cy={(m().ty + 11).toFixed(1)}
                          r="3.2"
                          class={styles.warmPillDot}
                        />
                        <text
                          x={(m().tx + 17).toFixed(1)}
                          y={(m().ty + 15).toFixed(1)}
                          class={styles.tagText}
                        >
                          {m().label}
                        </text>
                      </>
                    )}
                  </Show>

                  {/* Interactive hover crosshair */}
                  <Show when={hoverTooltip()}>
                    {(tip) => (
                      <line
                        x1={tip().cx.toFixed(1)}
                        y1={svgGeom().pad.top}
                        x2={tip().cx.toFixed(1)}
                        y2={svgGeom().pad.top + svgGeom().ph}
                        class={styles.crosshairLine}
                      />
                    )}
                  </Show>

                  {/* Keyboard-focusable hit columns */}
                  <For each={projection().points}>
                    {(pt, idx) => {
                      const colW = () =>
                        Math.max(10, svgGeom().pw / Math.max(1, projection().points.length))
                      const cx = () => svgGeom().xPos(pt.year)
                      return (
                        <rect
                          x={(cx() - colW() / 2).toFixed(1)}
                          y={svgGeom().pad.top}
                          width={colW().toFixed(1)}
                          height={svgGeom().ph}
                          class={styles.hitCol}
                          tabIndex={0}
                          role="button"
                          aria-label={`Year ${pt.year}: balance ${wholeMoney(pt.balance, currency())}, contributed ${wholeMoney(pt.contributions, currency())}`}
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
                Total balance
              </span>
              <span class={styles.legendItem}>
                <span class={styles.legendSwatchContrib} />
                Contributions
              </span>
              <For each={INTEREST.filter(({ kind }) => drawn(chartPaths().strings, kind))}>
                {(part) => <StringKey kind={part.kind}>{part.name}</StringKey>}
              </For>
              <Show when={showBands()}>
                <span class={styles.legendItem}>
                  <span class={styles.legendSwatchDashed} />
                  4% and 8% reference
                </span>
              </Show>
            </div>
          </div>
        </section>

        {/* Full-width c-12: Compact Return Rate Comparison Table */}
        <section class={`${shell.card} ${shell.c12}`} data-test-id="compound-scenarios-card">
          <div class={shell.cardHead}>
            <InfoTipRow>
              <h2 class={shell.cardTitle}>Return rate comparison</h2>
              <InfoTip
                text="Every row uses the same deposit and monthly saving. Only the return rate changes."
                label="About Return rate comparison"
                testId="compound-scenarios-info"
                overhang
              />
            </InfoTipRow>
          </div>
          <div class={`${shell.cardBody} ${shell.scrollXWrap} ${styles.tableBodyWrap}`}>
            <table class={styles.dataTable} data-test-id="compound-scenarios-table">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th class={`${styles.numCol} ${styles.hideSm}`}>Return</th>
                  <th class={styles.hideSm}>Principal vs. Growth</th>
                  <th class={styles.numCol}>Final balance</th>
                  <th class={styles.numCol}>Interest</th>
                </tr>
              </thead>
              <tbody>
                <For each={scenarios().rows}>
                  {(row) => {
                    const contribW = () =>
                      Math.round((row.end.contributions / maxScenarioBalance()) * 100)
                    const growthW = () =>
                      Math.max(0, Math.round((row.end.interest / maxScenarioBalance()) * 100))
                    return (
                      <tr>
                        <td>
                          <strong>{row.name}</strong>
                          <Show when={row.isCurrent}>
                            <span class={styles.planBadge}>Active</span>
                          </Show>
                          <span class={styles.mobileOnlyRate}>{row.rate.toFixed(1)}% return</span>
                        </td>
                        <td class={`${styles.numCol} ${styles.hideSm}`}>{row.rate.toFixed(1)}%</td>
                        <td class={styles.hideSm}>
                          <div
                            class={styles.splitBar}
                            title={`Contributions ${wholeMoney(row.end.contributions, currency())} / Interest ${signedMoney(row.end.interest, currency())}`}
                          >
                            <div
                              class={styles.splitSegContrib}
                              style={{ width: `${contribW()}%` }}
                            />
                            <div class={styles.splitSegGrowth} style={{ width: `${growthW()}%` }} />
                          </div>
                        </td>
                        <td class={styles.numCol}>
                          <strong>{wholeMoney(row.end.balance, currency())}</strong>
                        </td>
                        <td
                          class={styles.numCol}
                          classList={{ [styles.posText]: row.end.interest >= 0 }}
                        >
                          {signedMoney(row.end.interest, currency())}
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}

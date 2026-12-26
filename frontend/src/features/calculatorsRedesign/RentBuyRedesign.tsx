/**
 * Redesigned Rent vs buy calculator (Wave-3c).
 *
 * - Synchronous createMemo math (zero 400ms loading flicker; only localStorage write debounced).
 * - Preserves props.currency override + falls back to reactive getLocalCurrency().
 * - Preserves all 17+ data-test-id hooks required by frontend/tests/rent-buy.spec.ts and
 *   s11-base-currency.spec.ts, keeping the 8 core rent & buy inputs upfront and tucking the
 *   4 ownership holding-cost inputs under the collapsible Ownership costs / Advanced panel.
 * - Fixes legacy "Annual HOA Fees" mislabeling -> "Monthly HOA" (since formula multiplies by 12).
 * - Flat native SVG crossover chart with Net cost | Total cash paid | Equity vs. invested modes.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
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
  stringsBetween,
  textWidth,
} from '../../components/charts'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { useAppState } from '../../core/appStore'
import { isExampleProfileName } from '../../core/demoMode'
import { deviceOwner } from '../../core/deviceOwner'
import { signalPageReady } from '../../core/pageTransition'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { DOWN_PAYMENT_SCALE, HOME_PRICE_SCALE } from '../../utils/sliderScale'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  compactMoney,
  computeRentBuy,
  DEFAULT_RENT_BUY_INPUT,
  percentOf,
  readField,
  signedAxis,
  tickMoney,
  useBaseCurrency,
  wholeMoney,
  writeField,
} from './calcHelpers'
import { CALCULATORS } from './calculators.messages'
import styles from './CalculatorsRedesign.module.css'
import MobileVerdictBar from './MobileVerdictBar'
import { RENT_BUY } from './rentBuy.messages'
import { readRentBuy, saveRentBuy } from './rentBuySaved'
import SliderNumberField from './SliderNumberField'
import StringKey, { drawn } from './StringKey'
import type { LabelRequest, TooltipEntry } from '../../components/charts'
import type { NumberKind } from '../../core/typedNumber'
import type * as Models from '../../types/models'
import type { RentBuyInput, RentBuyYearRow } from './calcHelpers'

interface Props {
  currency?: Models.Currency
}

type CalcMode = 'simple' | 'advanced'
type ChartMetric = 'net' | 'paid' | 'wealth'

interface FormStrings {
  rentMonthly: string
  rentIncrease: string
  investReturn: string
  appreciation: string
  horizon: string
  homePrice: string
  downPayment: string
  loanTerm: string
  interestRate: string
  propertyTax: string
  insurance: string
  maintenance: string
  hoa: string
}

/** What each field holds: money, or a rate or a count of years. */
const KINDS: Record<keyof FormStrings, NumberKind> = {
  rentMonthly: 'amount',
  rentIncrease: 'quantity',
  investReturn: 'quantity',
  appreciation: 'quantity',
  horizon: 'quantity',
  homePrice: 'amount',
  downPayment: 'amount',
  loanTerm: 'quantity',
  interestRate: 'quantity',
  propertyTax: 'amount',
  insurance: 'amount',
  maintenance: 'quantity',
  hoa: 'amount',
}

/**
 * A saved value as its field shows it. The page saves numbers, which are written for their kind: a
 * rent saved as 123.456 opens as "123.46", which the field reads back as itself. A text kept by an
 * older version is read as that version read it (its first comma the decimal point, then up to
 * the first character that is not part of a number), so "250.000" stays the 250 it was.
 */
function savedText(key: keyof FormStrings, saved: unknown): string | null {
  if (typeof saved === 'number')
    return Number.isFinite(saved) ? writeField(saved, KINDS[key]) : null
  if (typeof saved !== 'string' || saved.trim() === '') return null
  const before = Number.parseFloat(saved.trim().replace(',', '.'))
  return Number.isFinite(before) ? writeField(before, KINDS[key]) : null
}

const DEFAULT_STRINGS: FormStrings = {
  rentMonthly: String(DEFAULT_RENT_BUY_INPUT.rentMonthly),
  rentIncrease: String(DEFAULT_RENT_BUY_INPUT.rentIncrease),
  investReturn: String(DEFAULT_RENT_BUY_INPUT.investReturn),
  appreciation: String(DEFAULT_RENT_BUY_INPUT.appreciation),
  horizon: String(DEFAULT_RENT_BUY_INPUT.horizon),
  homePrice: String(DEFAULT_RENT_BUY_INPUT.homePrice),
  downPayment: String(DEFAULT_RENT_BUY_INPUT.downPayment),
  loanTerm: String(DEFAULT_RENT_BUY_INPUT.loanTerm),
  interestRate: String(DEFAULT_RENT_BUY_INPUT.interestRate),
  propertyTax: String(DEFAULT_RENT_BUY_INPUT.propertyTax),
  insurance: String(DEFAULT_RENT_BUY_INPUT.insurance),
  maintenance: String(DEFAULT_RENT_BUY_INPUT.maintenance),
  hoa: String(DEFAULT_RENT_BUY_INPUT.hoa),
}

const MODES = [
  { id: 'simple', testId: 'rent-buy-mode-simple' },
  { id: 'advanced', testId: 'rent-buy-mode-advanced' },
] as const

const CHART_VIEWS = [
  { id: 'net', testId: 'rent-buy-chart-net' },
  { id: 'paid', testId: 'rent-buy-chart-paid' },
  { id: 'wealth', testId: 'rent-buy-chart-wealth' },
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

/** The two lines of each view, by where a year keeps them. */
const SERIES = {
  net: { buyKey: 'buyNetCost', rentKey: 'rentNetCost' },
  paid: { buyKey: 'buyCumulative', rentKey: 'rentCumulative' },
  wealth: { buyKey: 'buyEquity', rentKey: 'rentInvestmentValue' },
} as const satisfies Record<ChartMetric, Record<string, keyof RentBuyYearRow>>

/** Whose lead the strings between the two lines are; the key names those that are drawn. */
const LEADS = [
  { kind: 'kept', name: () => RENT_BUY.buyingAhead },
  { kind: 'below', name: () => RENT_BUY.rentingAhead },
] as const

export default function RentBuyRedesign(props: Props) {
  const currency = useBaseCurrency('rentBuy', () => props.currency)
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

  const [form, setForm] = createSignal<FormStrings>({ ...DEFAULT_STRINGS })
  const [advOpen, setAdvOpen] = createSignal(false)
  const [chartView, setChartView] = createViewChoice<ChartMetric>('rentBuy.chart', 'net')
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null)

  const mode = (): CalcMode => (advOpen() ? 'advanced' : 'simple')

  const state = useAppState()
  /** Whose figures are on screen. Kept under this one, also while another profile is being opened. */
  let owner = ''
  /** The numbers the page opened with: a field still showing one as it opened stands for it. */
  let opened: Partial<Record<keyof FormStrings, number>> = {}

  /** Open the figures kept for the active profile, or the page's own. */
  const open = () => {
    owner = deviceOwner()
    // The example profiles don't take what was typed before each profile had its own.
    const kept = readRentBuy(owner, !isExampleProfileName(state.currentProfile?.name))
    const next: FormStrings = { ...DEFAULT_STRINGS }
    opened = {}
    for (const key of Object.keys(DEFAULT_STRINGS) as (keyof FormStrings)[]) {
      const value = kept[key]
      const text = savedText(key, value)
      if (text === null) continue
      next[key] = text
      if (typeof value === 'number') opened[key] = value
    }
    setForm(next)
  }
  open()

  onMount(() => {
    signalPageReady('rentBuy')
  })

  const parsedInput = createMemo<RentBuyInput>(() => {
    const f = form()
    /** A field as typed, or the saved number while the field still shows it as it opened. */
    const read = (key: keyof FormStrings, fallback: number): number => {
      const kept = opened[key]
      if (kept !== undefined && f[key] === writeField(kept, KINDS[key])) return kept
      return readField(f[key], KINDS[key], fallback)
    }
    const horizon = Math.max(1, Math.min(50, Math.round(read('horizon', 30)) || 30))
    return {
      rentMonthly: read('rentMonthly', 0),
      rentIncrease: read('rentIncrease', 0),
      investReturn: read('investReturn', 7),
      appreciation: read('appreciation', 0),
      horizon,
      homePrice: read('homePrice', 0),
      downPayment: read('downPayment', 0),
      loanTerm: Math.max(0, Math.round(read('loanTerm', 0))),
      interestRate: read('interestRate', 0),
      propertyTax: read('propertyTax', 0),
      insurance: read('insurance', 0),
      maintenance: read('maintenance', 0),
      hoa: read('hoa', 0),
    }
  })

  // Debounce localStorage persistence only; math updates synchronously in createMemo.
  let saveTimer: number | undefined
  let unsaved: (() => void) | null = null
  const saveNow = () => {
    clearTimeout(saveTimer)
    unsaved?.()
    unsaved = null
  }
  createEffect(
    on(
      parsedInput,
      (input) => {
        const whose = owner
        unsaved = () => {
          saveRentBuy(whose, input)
        }
        clearTimeout(saveTimer)
        saveTimer = window.setTimeout(saveNow, 250)
      },
      { defer: true }
    )
  )
  onCleanup(saveNow)

  // Another profile opens with its own figures, never with the last one's.
  createEffect(
    on(
      () => [state.profileVersion, state.currentProfile?.id],
      () => {
        if (deviceOwner() === owner) return
        saveNow()
        open()
      },
      { defer: true }
    )
  )

  const updateField = (field: keyof FormStrings, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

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
    setAdvOpen(nextMode === 'advanced')
    tabRefs[nextMode]?.focus()
  }

  const resetDefaults = () => {
    setForm({ ...DEFAULT_STRINGS })
    setChartView('net')
    setHoverIdx(null)
  }

  const calc = createMemo(() => computeRentBuy(parsedInput()))

  const downPct = createMemo(() => {
    const inp = parsedInput()
    return inp.homePrice > 0 ? Math.round((inp.downPayment / inp.homePrice) * 100) : 0
  })

  /** What each view draws of a year: its key for buying, and for renting. */
  const seriesKeys = createMemo(() => SERIES[chartView()])

  /** What stands at the lines' ends. The view above the chart already says that it is cash paid. */
  const endTexts = createMemo(() => {
    const { last } = calc()
    const { buyKey, rentKey } = seriesKeys()
    return {
      buy: RENT_BUY.buyEnd(chartView(), { amount: compactMoney(last[buyKey], currency()) }),
      rent: RENT_BUY.rentEnd(chartView(), { amount: compactMoney(last[rentKey], currency()) }),
    }
  })

  const svgGeom = createMemo(() => {
    const phone = isNarrowChart()
    // Room for the labels past the last string: 8 before them, 4 after.
    const texts = Math.max(textWidth(endTexts().buy, 12, 600), textWidth(endTexts().rent, 12, 400))
    const right = Math.max(phone ? 64 : 92, Math.ceil(texts) + 12)
    const W = chartBox.width()
    const H = chartBox.height()
    const pad = phone
      ? { top: 28, right, bottom: 28, left: 48 }
      : { top: 28, right, bottom: 28, left: 58 }
    const pw = W - pad.left - pad.right
    const ph = H - pad.top - pad.bottom

    const { rows } = calc()
    const meta = seriesKeys()
    const peakVal = Math.max(...rows.map((p) => Math.max(p[meta.buyKey], p[meta.rentKey])), 10000)
    const lowVal = Math.min(...rows.map((p) => Math.min(p[meta.buyKey], p[meta.rentKey])), 0)
    // Negative net cost or a renter shortfall is drawn below a zero line, not flattened onto it.
    const axis = signedAxis(lowVal * 1.08, peakVal * 1.08, 10000)
    const { step, yMin, yMax } = axis
    const yTicks =
      yMin < 0 ? (phone ? [yMin, 0, yMax] : axis.ticks) : phone ? [0, step * 2, yMax] : axis.ticks

    const horizon = Math.max(1, parsedInput().horizon)
    const xPos = (yr: number) =>
      horizon <= 1 ? pad.left + pw / 2 : pad.left + ((yr - 1) / (horizon - 1)) * pw
    const yPos = (val: number) => pad.top + ph - ((val - yMin) / Math.max(1, yMax - yMin)) * ph

    // 38 px a year: "Yr 20" is 29 wide.
    const xStepCount = Math.max(
      1,
      Math.min(8, Math.max(3, Math.floor(pw / 90)), Math.floor(pw / 38))
    )
    const xTickSet = new Set<number>([1, horizon])
    for (let i = 1; i < xStepCount; i++) {
      xTickSet.add(Math.max(1, Math.round(1 + ((horizon - 1) / xStepCount) * i)))
    }
    const xTicks = Array.from(xTickSet).sort((a, b) => a - b)

    return { phone, W, H, pad, pw, ph, yMin, yMax, yTicks, xTicks, xPos, yPos }
  })

  const paths = createMemo(() => {
    const { rows } = calc()
    const meta = seriesKeys()
    const g = svgGeom()
    const buyPath = rows
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'}${g.xPos(p.year).toFixed(1)} ${g.yPos(p[meta.buyKey]).toFixed(1)}`
      )
      .join(' ')
    const rentPath = rows
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'}${g.xPos(p.year).toFixed(1)} ${g.yPos(p[meta.rentKey]).toFixed(1)}`
      )
      .join(' ')
    // The strings are the lead: lit while buying is ahead, dashed while renting is.
    const strings = stringsBetween(
      rows.map((p) => g.xPos(p.year)),
      rows.map((p) => g.yPos(p[meta.buyKey])),
      rows.map((p) => g.yPos(p[meta.rentKey])),
      g.phone ? 4.4 : 5.4,
      chartView() === 'wealth' ? 'higher' : 'lower'
    )
    return { buyPath, rentPath, strings }
  })

  /**
   * The two end labels and the break-even tag, placed so none covers another or a dot
   * (labelLayout.ts). Two lines that finish together stack their labels with a leader.
   */
  const endLabels = createMemo(() => {
    const { last, rows, breakEvenYear } = calc()
    const meta = seriesKeys()
    const g = svgGeom()
    const ex = g.xPos(last.year)
    const eyBuy = g.yPos(last[meta.buyKey])
    const eyRent = g.yPos(last[meta.rentKey])
    const { buy: buyText, rent: rentText } = endTexts()
    const dot = (x: number, y: number) => ({ x: x - 6, y: y - 6, w: 12, h: 12 })
    const obstacles = [dot(ex, eyBuy), dot(ex, eyRent)]
    const endReq = (id: string, text: string, y: number, priority: number, weight: 400 | 600) => ({
      id,
      w: textWidth(text, 12, weight),
      h: 14,
      priority,
      anchor: { x: ex, y },
      candidates: [
        { x: ex + 8, y: y - 7 },
        { x: ex + 8, y: y - 20 },
        { x: ex + 8, y: y + 6 },
      ],
      slide: { step: 3, max: 60 },
    })
    const requests: LabelRequest[] = [
      endReq('buy', buyText, eyBuy, 100, 600),
      endReq('rent', rentText, eyRent, 90, 400),
    ]
    let breakEven: { bx: number; by: number; label: string; tagW: number } | null = null
    const row = breakEvenYear ? rows[breakEvenYear - 1] : undefined
    if (chartView() === 'net' && breakEvenYear && row) {
      const bx = g.xPos(breakEvenYear)
      const by = g.yPos((row.buyNetCost + row.rentNetCost) / 2)
      const label = RENT_BUY.breakEvenTag({ year: breakEvenYear })
      const tagW = textWidth(label, 12, 500) + 24
      breakEven = { bx, by, label, tagW }
      obstacles.push(dot(bx, by))
      requests.push({
        id: 'breakEven',
        w: tagW,
        h: 22,
        priority: 80,
        anchor: { x: bx, y: by },
        candidates: [
          { x: bx - tagW / 2, y: by - 36 },
          { x: bx - tagW / 2, y: by + 14 },
          { x: bx - tagW / 2, y: g.pad.top - 20 },
        ],
        slide: { step: 6, max: 60 },
      })
    }
    const { placed } = layoutLabels(requests, {
      bounds: { x: g.pad.left, y: 2, w: g.W - g.pad.left - 2, h: g.pad.top + g.ph - 2 },
      obstacles,
      gap: 3,
      leaderAfter: 10,
    })
    const at = (id: string) => placed.find((p) => p.id === id) ?? null
    const tag = at('breakEven')
    return {
      ex,
      eyBuy,
      eyRent,
      buy: at('buy'),
      rent: at('rent'),
      buyText,
      rentText,
      breakEven:
        breakEven && tag ? { ...breakEven, tx: tag.x, ty: tag.y, leader: tag.leader } : null,
    }
  })

  const breakEvenText = () => {
    const year = calc().breakEvenYear
    return year === null ? RENT_BUY.notReached : CALCULATORS.year({ year })
  }

  const hoverTooltip = createMemo(() => {
    const idx = hoverIdx()
    if (idx === null) return null
    const row = calc().rows[idx]
    if (!row) return null
    const g = svgGeom()
    const meta = seriesKeys()
    const curr = currency()
    const diff = row.rentNetCost - row.buyNetCost
    const entries: TooltipEntry[] = [
      { label: RENT_BUY.buyName(chartView()), value: wholeMoney(row[meta.buyKey], curr) },
      { label: RENT_BUY.rentName(chartView()), value: wholeMoney(row[meta.rentKey], curr) },
    ]
    if (chartView() === 'net') {
      entries.push({
        label: diff >= 0 ? RENT_BUY.buyingAhead : RENT_BUY.rentingAhead,
        value: wholeMoney(Math.abs(diff), curr),
        tone: 'positive',
      })
    }
    const cx = g.xPos(row.year)
    const cy = g.yPos(Math.min(row[meta.buyKey], row[meta.rentKey]))
    return {
      cx,
      xPercent: (cx / g.W) * 100,
      yPercent: (cy / g.H) * 100,
      title: CALCULATORS.year({ year: row.year }),
      entries,
    }
  })

  const chartSentence = createMemo(() => {
    const res = calc()
    const curr = currency()
    const { horizon } = parsedInput()
    const leaves = res.winner === 'buy' ? RENT_BUY.buyingLeaves : RENT_BUY.rentingLeaves
    return RENT_BUY.says({
      verdict: leaves(horizon, { amount: wholeMoney(res.savings, curr) }),
      breakEven: res.breakEvenYear
        ? RENT_BUY.breakEvenAt({ year: res.breakEvenYear })
        : RENT_BUY.breakEvenNever(horizon),
    })
  })

  return (
    <div class={`${shell.page} ${styles.calcPage}`} data-test-id="rent-buy-page">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.calcHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="rent-buy-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle data-tour="calc-rentbuy">{RENT_BUY.title}</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label={RENT_BUY.modes}>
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
                    setAdvOpen(item.id === 'advanced')
                  }}
                  onKeyDown={(e) => {
                    handleModeKeyDown(e, idx())
                  }}
                >
                  {CALCULATORS[item.id]}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <span class={shell.headerMeta} data-test-id="rent-buy-header-meta">
            {RENT_BUY.basis({ n: parsedInput().horizon })}
          </span>
          <button
            type="button"
            class={shell.ctrlBtn}
            data-test-id="rent-buy-reset-defaults"
            data-read-only-ok=""
            onClick={resetDefaults}
          >
            {CALCULATORS.resetDefaults}
          </button>
          <GlobalHeaderActions page="rentBuy" />
        </div>
      </header>

      <MobileVerdictBar
        target={() => kpiRef}
        leftLabel={RENT_BUY.verdict}
        leftValue={calc().winner === 'buy' ? RENT_BUY.buying : RENT_BUY.renting}
        leftPositive={calc().winner === 'buy'}
        rightLabel={RENT_BUY.breakEven}
        rightValue={breakEvenText()}
        testId="rent-buy-mobile-verdict"
      />

      <div class={`${shell.pageGrid} ${styles.calcGrid}`}>
        {/* Unified 4-cell KPI Verdict Strip */}
        <div
          ref={kpiRef}
          class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.mobileFirstKpi}`}
          data-test-id="comparison-card"
        >
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>{RENT_BUY.verdict}</span>
            <span
              class={shell.kpiValue}
              classList={{ [shell.kpiPos]: calc().winner === 'buy' }}
              data-test-id="winner-value"
            >
              {calc().winner === 'buy' ? RENT_BUY.buying : RENT_BUY.renting}
            </span>
            <span class={shell.kpiSub} data-test-id="savings-value">
              {RENT_BUY.ahead({ amount: wholeMoney(calc().savings, currency()) })}
            </span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>{RENT_BUY.breakEven}</span>
            <span
              class={`${shell.kpiValue} ${styles.kpiValueInline}`}
              data-test-id="break-even-value"
            >
              <Show when={calc().breakEvenYear !== null}>
                <span class={styles.warmDot} aria-hidden="true" />
              </Show>
              {breakEvenText()}
            </span>
            <span class={shell.kpiSub}>
              {calc().breakEvenYear !== null
                ? RENT_BUY.turnsCheaper
                : RENT_BUY.over(parsedInput().horizon)}
            </span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>{RENT_BUY.rentNetCost}</span>
            <span class={shell.kpiValue} data-test-id="rent-buy-kpi-rent-net">
              {wholeMoney(calc().last.rentNetCost, currency())}
            </span>
            <span class={shell.kpiSub}>
              {RENT_BUY.rentTerms({
                rent: wholeMoney(parsedInput().rentMonthly, currency()),
                percent: percentOf(parsedInput().rentIncrease),
              })}
            </span>
          </div>
          <div class={shell.kpiCell}>
            <span class={shell.kpiLabel}>{RENT_BUY.buyNetCost}</span>
            <span class={shell.kpiValue} data-test-id="rent-buy-kpi-buy-net">
              {wholeMoney(calc().last.buyNetCost, currency())}
            </span>
            <span class={shell.kpiSub}>
              {RENT_BUY.mortgage({ payment: wholeMoney(calc().monthlyPayment, currency()) })}
            </span>
          </div>
        </div>

        {/* Left c-4: Assumptions (8 core inputs upfront + collapsible Ownership costs) */}
        <section class={`${shell.card} ${shell.c4}`} data-test-id="rent-buy-assumptions">
          <div class={shell.cardHead}>
            <h2 class={shell.cardTitle}>{CALCULATORS.assumptions}</h2>
          </div>

          <div class={shell.cardBody}>
            <div class={styles.sliderStack}>
              <div class={styles.subGroupLabel}>
                <span>{RENT_BUY.rentScenario}</span>
                <span>{CALCULATORS.years(parsedInput().horizon)}</span>
              </div>

              <SliderNumberField
                id="rb-rent-num"
                label={RENT_BUY.monthlyRent}
                rawValue={form().rentMonthly}
                numericValue={parsedInput().rentMonthly}
                min={300}
                max={5000}
                step={50}
                inputMin={0}
                inputMax={50000}
                prefix={currPrefix()}
                inputTestId="rent-monthly-input"
                sliderTestId="rent-monthly-slider"
                readOnlyOk
                onTextChange={(raw) => {
                  updateField('rentMonthly', raw)
                }}
                onSliderChange={(val) => {
                  updateField('rentMonthly', writeField(val, 'amount'))
                }}
              />

              <div class={styles.advGridCompactPair}>
                <div class={styles.numBox}>
                  <label for="rb-rent-inc">{RENT_BUY.rentIncrease}</label>
                  <input
                    id="rb-rent-inc"
                    type="text"
                    inputmode="decimal"
                    class={styles.numInput}
                    data-test-id="rent-increase-input"
                    data-read-only-ok=""
                    value={form().rentIncrease}
                    onInput={(e) => {
                      updateField('rentIncrease', e.currentTarget.value)
                    }}
                  />
                </div>
                <div class={styles.numBox}>
                  <label for="rb-invest-ret">{RENT_BUY.investReturn}</label>
                  <input
                    id="rb-invest-ret"
                    type="text"
                    inputmode="decimal"
                    class={styles.numInput}
                    data-test-id="invest-return-input"
                    data-read-only-ok=""
                    value={form().investReturn}
                    onInput={(e) => {
                      updateField('investReturn', e.currentTarget.value)
                    }}
                  />
                </div>
              </div>

              <SliderNumberField
                id="rb-horizon-num"
                label={CALCULATORS.timeHorizon}
                rawValue={form().horizon}
                numericValue={parsedInput().horizon}
                min={5}
                max={40}
                step={1}
                inputMin={1}
                inputMax={50}
                suffix={CALCULATORS.yearUnit(parsedInput().horizon)}
                narrow
                inputMode="numeric"
                inputTestId="horizon-input"
                sliderTestId="horizon-slider"
                readOnlyOk
                onTextChange={(raw) => {
                  updateField('horizon', raw)
                }}
                onSliderChange={(val) => {
                  updateField('horizon', String(Math.round(val)))
                }}
              />

              <div class={styles.subGroupLabel}>
                <span>{RENT_BUY.buyScenario}</span>
                <span>{RENT_BUY.down({ percent: percentOf(downPct()) })}</span>
              </div>

              <SliderNumberField
                id="rb-price-num"
                label={RENT_BUY.homePrice}
                rawValue={form().homePrice}
                numericValue={parsedInput().homePrice}
                scale={HOME_PRICE_SCALE}
                inputMin={0}
                inputMax={10000000}
                prefix={currPrefix()}
                inputTestId="home-price-input"
                sliderTestId="home-price-slider"
                readOnlyOk
                onTextChange={(raw) => {
                  updateField('homePrice', raw)
                }}
                onSliderChange={(val) => {
                  updateField('homePrice', writeField(val, 'amount'))
                }}
              />

              <SliderNumberField
                id="rb-down-num"
                label={RENT_BUY.downPayment}
                rawValue={form().downPayment}
                numericValue={parsedInput().downPayment}
                scale={DOWN_PAYMENT_SCALE}
                inputMin={0}
                inputMax={10000000}
                prefix={currPrefix()}
                inputTestId="down-payment-input"
                sliderTestId="down-payment-slider"
                readOnlyOk
                onTextChange={(raw) => {
                  updateField('downPayment', raw)
                }}
                onSliderChange={(val) => {
                  updateField('downPayment', writeField(val, 'amount'))
                }}
              />

              <div class={styles.advGridCompactPair}>
                <div class={styles.numBox}>
                  <label for="rb-rate-num">{RENT_BUY.interestRate}</label>
                  <input
                    id="rb-rate-num"
                    type="text"
                    inputmode="decimal"
                    class={styles.numInput}
                    data-test-id="interest-rate-input"
                    data-read-only-ok=""
                    value={form().interestRate}
                    onInput={(e) => {
                      updateField('interestRate', e.currentTarget.value)
                    }}
                  />
                </div>
                <div class={styles.numBox}>
                  <label for="rb-term-num">{RENT_BUY.loanTerm}</label>
                  <input
                    id="rb-term-num"
                    type="text"
                    inputmode="numeric"
                    class={styles.numInput}
                    data-test-id="loan-term-input"
                    data-read-only-ok=""
                    value={form().loanTerm}
                    onInput={(e) => {
                      updateField('loanTerm', e.currentTarget.value)
                    }}
                  />
                </div>
                <div class={styles.numBox}>
                  <label for="rb-appreciation-num">{RENT_BUY.appreciation}</label>
                  <input
                    id="rb-appreciation-num"
                    type="text"
                    inputmode="decimal"
                    class={styles.numInput}
                    data-test-id="appreciation-input"
                    data-read-only-ok=""
                    value={form().appreciation}
                    onInput={(e) => {
                      updateField('appreciation', e.currentTarget.value)
                    }}
                  />
                </div>
              </div>
            </div>

            <div class={styles.advToggleRow}>
              <button
                type="button"
                class={styles.advDisclosureBtn}
                aria-expanded={advOpen()}
                data-test-id="rent-buy-ownership-toggle"
                data-read-only-ok=""
                onClick={() => {
                  setAdvOpen((v) => !v)
                }}
              >
                <span>{RENT_BUY.ownership}</span>
                <svg
                  class={styles.advChevron}
                  classList={{ [styles.advChevronOpen]: advOpen() }}
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>

              <Show when={advOpen()}>
                <div class={styles.advGrid} data-test-id="rent-buy-ownership-panel">
                  <div class={styles.numBox}>
                    <label for="rb-tax-num">{RENT_BUY.propertyTax}</label>
                    <input
                      id="rb-tax-num"
                      type="text"
                      inputmode="decimal"
                      class={styles.numInput}
                      data-test-id="property-tax-input"
                      data-read-only-ok=""
                      value={form().propertyTax}
                      onInput={(e) => {
                        updateField('propertyTax', e.currentTarget.value)
                      }}
                    />
                  </div>
                  <div class={styles.numBox}>
                    <label for="rb-ins-num">{RENT_BUY.insurance}</label>
                    <input
                      id="rb-ins-num"
                      type="text"
                      inputmode="decimal"
                      class={styles.numInput}
                      data-test-id="insurance-input"
                      data-read-only-ok=""
                      value={form().insurance}
                      onInput={(e) => {
                        updateField('insurance', e.currentTarget.value)
                      }}
                    />
                  </div>
                  <div class={styles.numBox}>
                    <label for="rb-maint-num">{RENT_BUY.maintenance}</label>
                    <input
                      id="rb-maint-num"
                      type="text"
                      inputmode="decimal"
                      class={styles.numInput}
                      data-test-id="maintenance-input"
                      data-read-only-ok=""
                      value={form().maintenance}
                      onInput={(e) => {
                        updateField('maintenance', e.currentTarget.value)
                      }}
                    />
                  </div>
                  <div class={styles.numBox}>
                    <label for="rb-hoa-num">{RENT_BUY.hoa}</label>
                    <input
                      id="rb-hoa-num"
                      type="text"
                      inputmode="decimal"
                      class={styles.numInput}
                      data-test-id="hoa-input"
                      data-read-only-ok=""
                      value={form().hoa}
                      onInput={(e) => {
                        updateField('hoa', e.currentTarget.value)
                      }}
                    />
                  </div>
                </div>
              </Show>
            </div>
          </div>
        </section>

        {/* Right c-8: Native Flat SVG Crossover Chart + Scenario Breakdown */}
        <section
          class={`${shell.card} ${shell.c8} ${styles.mobileFirstChart}`}
          data-test-id="rent-buy-chart-card"
        >
          <div class={shell.cardHead}>
            <InfoTipRow>
              <h2 class={shell.cardTitle}>{RENT_BUY.netCostCard}</h2>
              <InfoTip
                text={RENT_BUY.lead(chartView())}
                label={RENT_BUY.aboutNetCost}
                testId="rent-buy-chart-info"
                overhang
              />
            </InfoTipRow>
            <span class={shell.headerMeta}>
              {chartView() === 'wealth' ? RENT_BUY.higherIsBetter : RENT_BUY.lowerIsBetter}
            </span>
          </div>

          <div class={shell.cardBody}>
            <div class={styles.chartToggles} role="group" aria-label={RENT_BUY.views}>
              <For each={CHART_VIEWS}>
                {(item) => (
                  <button
                    type="button"
                    class={styles.toggleChip}
                    classList={{ [styles.toggleChipActive]: chartView() === item.id }}
                    aria-pressed={chartView() === item.id}
                    data-test-id={item.testId}
                    data-read-only-ok=""
                    onClick={() => {
                      setChartView(item.id)
                      setHoverIdx(null)
                    }}
                  >
                    <Show when={chartView() === item.id}>
                      <CheckMark />
                    </Show>
                    {RENT_BUY.view(item.id)}
                  </button>
                )}
              </For>
            </div>

            <div ref={chartBox.ref} class={chartBoxClass}>
              <ChartFrame
                sentence={chartSentence()}
                testId="rent-buy-chart"
                class={chartBoxFrameClass}
                style={chartBox.frameStyle()}
              >
                <svg
                  ref={chartSvg}
                  class={styles.chartSvg}
                  viewBox={`0 0 ${svgGeom().W} ${svgGeom().H}`}
                  role="img"
                  aria-label={RENT_BUY.chart}
                  data-test-id="rent-buy-chart-svg"
                  onMouseLeave={() => {
                    setHoverIdx(null)
                  }}
                >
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

                  <For each={svgGeom().xTicks}>
                    {(yr) => (
                      <text
                        x={svgGeom().xPos(yr).toFixed(1)}
                        y={svgGeom().H - 6}
                        text-anchor="middle"
                        class={styles.axisText}
                      >
                        {CALCULATORS.yearTick({ year: yr })}
                      </text>
                    )}
                  </For>

                  {/* Break-even vertical guide in Net cost mode */}
                  <Show when={endLabels().breakEven}>
                    {(be) => (
                      <line
                        x1={be().bx.toFixed(1)}
                        y1={svgGeom().pad.top}
                        x2={be().bx.toFixed(1)}
                        y2={svgGeom().pad.top + svgGeom().ph}
                        class={styles.guideDashed}
                      />
                    )}
                  </Show>

                  {/* What parts the two, and the two themselves */}
                  <ChartStrings strings={paths().strings} />
                  <path d={paths().rentPath} class={styles.lineRentDashed} />
                  <path d={paths().buyPath} class={styles.linePrimary} data-string-line="" />

                  {/* Collision-checked right-edge endpoint dots & direct labels */}
                  <circle
                    cx={endLabels().ex.toFixed(1)}
                    cy={endLabels().eyRent.toFixed(1)}
                    r="3.5"
                    class={styles.endpointDotSecondary}
                  />
                  <circle
                    cx={endLabels().ex.toFixed(1)}
                    cy={endLabels().eyBuy.toFixed(1)}
                    r="4.5"
                    class={styles.endpointDot}
                  />
                  <For
                    each={[
                      { box: endLabels().rent, text: endLabels().rentText, cls: styles.endCaption },
                      { box: endLabels().buy, text: endLabels().buyText, cls: styles.endLabel },
                    ]}
                  >
                    {(item) => (
                      <Show when={item.box}>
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
                              class={item.cls}
                              data-chart-label="end"
                            >
                              {item.text}
                            </text>
                          </>
                        )}
                      </Show>
                    )}
                  </For>

                  {/* Single warm break-even pill */}
                  <Show when={endLabels().breakEven}>
                    {(be) => (
                      <>
                        <Show when={be().leader}>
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
                        <circle
                          cx={be().bx.toFixed(1)}
                          cy={be().by.toFixed(1)}
                          r="5"
                          class={styles.warmMarkerDot}
                        />
                        <rect
                          x={be().tx.toFixed(1)}
                          y={be().ty.toFixed(1)}
                          width={be().tagW.toFixed(1)}
                          height="22"
                          rx="6"
                          class={styles.tagBg}
                          data-chart-label="crossing"
                        />
                        <circle
                          cx={(be().tx + 9).toFixed(1)}
                          cy={(be().ty + 11).toFixed(1)}
                          r="3.2"
                          class={styles.warmPillDot}
                        />
                        <text
                          x={(be().tx + 17).toFixed(1)}
                          y={(be().ty + 15).toFixed(1)}
                          class={styles.tagText}
                        >
                          {be().label}
                        </text>
                      </>
                    )}
                  </Show>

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

                  <For each={calc().rows}>
                    {(row, idx) => {
                      const colW = () => Math.max(8, svgGeom().pw / Math.max(1, calc().rows.length))
                      const cx = () => svgGeom().xPos(row.year)
                      return (
                        <rect
                          x={(cx() - colW() / 2).toFixed(1)}
                          y={svgGeom().pad.top}
                          width={colW().toFixed(1)}
                          height={svgGeom().ph}
                          class={styles.hitCol}
                          tabIndex={0}
                          role="button"
                          aria-label={RENT_BUY.yearRead(chartView(), {
                            year: row.year,
                            buy: wholeMoney(row[seriesKeys().buyKey], currency()),
                            rent: wholeMoney(row[seriesKeys().rentKey], currency()),
                          })}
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
                {RENT_BUY.buyLegend(chartView())}
              </span>
              <span class={styles.legendItem}>
                <span class={styles.legendSwatchDashed} />
                {RENT_BUY.rentLegend(chartView())}
              </span>
              <For each={LEADS.filter(({ kind }) => drawn(paths().strings, kind))}>
                {(lead) => <StringKey kind={lead.kind}>{lead.name()}</StringKey>}
              </For>
              <Show when={chartView() === 'net'}>
                <span class={styles.legendItem}>
                  <span class={styles.warmDot} />
                  {RENT_BUY.breakEvenYear}
                </span>
              </Show>
            </div>

            <div class={styles.breakdownWrap}>
              <div class={styles.verdictNote} data-test-id="break-even-message">
                <Show
                  when={calc().breakEvenYear !== null}
                  fallback={
                    <>
                      <InfoTipRow as="span">
                        <strong>{RENT_BUY.rentingWins({ n: parsedInput().horizon })}</strong>
                        <InfoTip
                          text={RENT_BUY.whyRentingText}
                          label={RENT_BUY.whyRenting}
                          testId="rent-buy-verdict-info"
                          overhang
                        />
                      </InfoTipRow>
                    </>
                  }
                >
                  <strong>{RENT_BUY.buyingWins({ year: calc().breakEvenYear! })}</strong>
                  <span class={styles.verdictNoteSub}>
                    {RENT_BUY.buyingWinsBy({
                      equity: wholeMoney(calc().last.buyEquity, currency()),
                      invested: wholeMoney(calc().last.rentInvestmentValue, currency()),
                    })}
                  </span>
                </Show>
              </div>

              <div class={styles.comparePair}>
                <div class={styles.compareCol} data-test-id="rent-scenario-card">
                  <div class={styles.compareColHead}>
                    <span>{RENT_BUY.rentTotals(parsedInput().horizon)}</span>
                  </div>
                  <div class={styles.kvRow} data-test-id="total-rent-paid">
                    <span class={styles.kvKey}>{RENT_BUY.rentPaid}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.rentCumulative, currency())}
                    </span>
                  </div>
                  <div class={styles.kvRow} data-test-id="rent-investments">
                    <span class={styles.kvKey}>{RENT_BUY.investments}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.rentInvestmentValue, currency())}
                    </span>
                  </div>
                  <div class={`${styles.kvRow} ${styles.kvTotal}`} data-test-id="rent-net-cost">
                    <span class={styles.kvKey}>{RENT_BUY.netCost}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.rentNetCost, currency())}
                    </span>
                  </div>
                </div>

                <div class={styles.compareCol} data-test-id="buy-scenario-card">
                  <div class={styles.compareColHead}>
                    <span>{RENT_BUY.buyTotals(parsedInput().horizon)}</span>
                  </div>
                  <div class={styles.kvRow} data-test-id="total-mortgage-costs">
                    <span class={styles.kvKey}>{RENT_BUY.buyPaid}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.buyCumulative, currency())}
                    </span>
                  </div>
                  <div class={styles.kvRow} data-test-id="buy-equity">
                    <span class={styles.kvKey}>{RENT_BUY.equity}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.buyEquity, currency())}
                    </span>
                  </div>
                  <div class={`${styles.kvRow} ${styles.kvTotal}`} data-test-id="buy-net-cost">
                    <span class={styles.kvKey}>{RENT_BUY.netCost}</span>
                    <span class={styles.kvValue}>
                      {wholeMoney(calc().last.buyNetCost, currency())}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

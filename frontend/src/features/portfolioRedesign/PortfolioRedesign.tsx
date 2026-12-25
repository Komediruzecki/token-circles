/**
 * Redesigned Portfolio page (Wave-3b).
 *
 * - Takes the theme's own tokens and materials, from RedesignShell.
 * - Sticky header with Portfolio title (no legacy subtitle), dynamic asset-class pill filter
 *   derived from actual holdings, Refresh prices action, and OrbitAdd page registration.
 * - Unified 4-cell flat hairline KPI strip (Portfolio value, Cost basis, Total return, Day change).
 * - Side-by-side equal-height desktop cards: 6-column Holdings table (mobile stacked cards
 *   with zero horizontal overflow) + Allocation card using single-hue RankedBars with
 *   Holding | Class segmented toggle (replacing deprecated CategoryOrbits donut).
 * - Clicking a holding opens HoldingDetailDrawer: its figures, Edit (the page's form) and Delete.
 */
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import { RankedBars } from '../../components/charts'
import { Figure, FigureLine, readState } from '../../components/Figure'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { Writable } from '../../components/WriteGate'
import {
  apiDelete,
  apiHouseholdGet,
  apiPost,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { createHoldingForm } from '../holdingForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import HoldingDetailDrawer from './HoldingDetailDrawer'
import {
  dynamicClassFilters,
  enrichHoldings,
  formatShares,
  formatSignedPct,
  signedWholeMoney,
  wholePortfolioMoney,
} from './portfolioModel'
import styles from './PortfolioRedesign.module.css'
import type { RankedBarItem } from '../../components/charts'
import type { PortfolioHolding, PortfolioSummary } from '../../types/models'
import type { EnrichedHolding, HoldingAssetClass, LiveQuote } from './portfolioModel'

export default function PortfolioRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const filterRefs: Partial<Record<'all' | HoldingAssetClass, HTMLButtonElement>> = {}

  const [holdings, setHoldings] = createSignal<PortfolioHolding[]>([])
  const [summary, setSummary] = createSignal<PortfolioSummary | null>(null)
  const [initialLoad, setInitialLoad] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)
  /** Whether the holdings were read once: the strip waits for that, a failure is a dash. */
  const [holdingsRead, setHoldingsRead] = createSignal(false)
  const figures = () => readState({ answered: holdingsRead(), failed: loadError() !== null })
  const [priceLoading, setPriceLoading] = createSignal(false)
  const [prices, setPrices] = createSignal<Record<string, LiveQuote>>({})
  const [lastQuoteTime, setLastQuoteTime] = createSignal<string | null>(null)

  const [classFilter, setClassFilter] = createSignal<'all' | HoldingAssetClass>('all')
  const [allocMode, setAllocMode] = createViewChoice<'holding' | 'class'>(
    'portfolio.allocation',
    'holding'
  )
  const [drawerHoldingId, setDrawerHoldingId] = createSignal<number | null>(null)

  const holdingForm = createHoldingForm({ holdings })
  useSheetViewport(() => holdingForm.isOpen())

  let loadSeq = 0
  const loadData = async () => {
    const seq = ++loadSeq
    setLoadError(null)
    try {
      const [holdingsRes, summaryRes] = await Promise.all([
        apiHouseholdGet<PortfolioHolding[]>('/api/portfolio/holdings'),
        apiHouseholdGet<PortfolioSummary>('/api/portfolio/summary'),
      ])
      if (seq !== loadSeq) return
      setHoldings(Array.isArray(holdingsRes) ? holdingsRes : [])
      setSummary(summaryRes)
      setHoldingsRead(true)
    } catch (err) {
      if (seq !== loadSeq) return
      setLoadError(plainMessage(err, "Couldn't load your portfolio. Try again."))
    } finally {
      if (seq === loadSeq) {
        setInitialLoad(false)
        signalPageReady('portfolio')
      }
    }
  }

  refetchOnActive(
    'portfolio',
    () => [state.profileVersion, entityVersion('portfolio')],
    () => {
      void loadData()
    }
  )

  usePageAdds('portfolio', {
    holding: () => {
      if (!activeIsReadOnly()) holdingForm.openNew()
    },
  })

  const enriched = createMemo(() => enrichHoldings(holdings(), prices(), getLocalCurrency()))

  const classFilters = createMemo(() => dynamicClassFilters(enriched()))
  const distinctClassCount = createMemo(() => Math.max(0, classFilters().length - 1))

  // Fall back to 'all' if the active class filter becomes empty after a delete or edit.
  createEffect(() => {
    const active = classFilter()
    if (active !== 'all' && !classFilters().some((opt) => opt.id === active)) {
      setClassFilter('all')
    }
  })

  const visibleHoldings = createMemo(() => {
    const active = classFilter()
    const list = active === 'all' ? enriched() : enriched().filter((h) => h.assetClass === active)
    return [...list].sort((a, b) => b.marketValue - a.marketValue)
  })

  const totals = createMemo(() => {
    const list = enriched()
    if (list.length === 0) {
      const s = summary()
      return {
        totalValue: s?.totalValue ?? 0,
        totalCostBasis: s?.totalCostBasis ?? 0,
        totalGain: s?.totalGain ?? 0,
        totalGainPercent: s?.totalGainPercent ?? 0,
        dayDelta: null as number | null,
        dayPct: null as number | null,
      }
    }
    const totalValue = list.reduce((sum, h) => sum + h.marketValue, 0)
    const totalCostBasis = list.reduce((sum, h) => sum + h.costBasis, 0)
    const totalGain = totalValue - totalCostBasis
    const totalGainPercent = totalCostBasis > 0 ? (totalGain / totalCostBasis) * 100 : 0

    const pricedDeltas = list.filter((h) => h.dayDelta !== null)
    const dayDelta =
      pricedDeltas.length > 0 ? pricedDeltas.reduce((sum, h) => sum + (h.dayDelta ?? 0), 0) : null
    const dayPct =
      dayDelta !== null && totalValue - dayDelta > 0
        ? (dayDelta / (totalValue - dayDelta)) * 100
        : null

    return { totalValue, totalCostBasis, totalGain, totalGainPercent, dayDelta, dayPct }
  })

  const allocationBars = createMemo<RankedBarItem[]>(() => {
    const list = enriched()
    const totalVal = totals().totalValue
    if (list.length === 0 || totalVal <= 0) return []

    if (allocMode() === 'holding') {
      return [...list]
        .sort((a, b) => b.marketValue - a.marketValue)
        .map((h) => ({
          id: h.id,
          label: `${h.ticker} · ${h.weightPct.toFixed(1)}%`,
          amount: h.marketValue,
        }))
    }

    const byClass = new Map<HoldingAssetClass, number>()
    for (const h of list) {
      byClass.set(h.assetClass, (byClass.get(h.assetClass) ?? 0) + h.marketValue)
    }
    return [...byClass.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([cls, value]) => ({
        id: cls,
        label: `${cls} · ${((value / totalVal) * 100).toFixed(1)}%`,
        amount: value,
      }))
  })

  const selectedHolding = createMemo<EnrichedHolding | null>(() => {
    const id = drawerHoldingId()
    if (id === null) return null
    return enriched().find((h) => h.id === id) ?? null
  })

  const refreshPrices = async () => {
    setPriceLoading(true)
    try {
      const tickers = holdings().map((h) => h.ticker)
      if (tickers.length > 0) {
        const res = await apiPost<Record<string, LiveQuote>>('/api/portfolio/prices', { tickers })
        const map = res && typeof res === 'object' ? res : {}
        const upper: Record<string, LiveQuote> = {}
        for (const [k, v] of Object.entries(map)) upper[k.toUpperCase()] = v
        setPrices(upper)
        const now = new Date()
        setLastQuoteTime(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        )
        const n = Object.keys(upper).length
        if (n > 0) {
          showToast(`Updated ${n} price${n === 1 ? '' : 's'}`, 'success')
        } else {
          showToast('No live prices available right now', 'info')
        }
      }
    } catch (err) {
      showToast(plainMessage(err, "Couldn't refresh the prices. Try again."), 'error')
    } finally {
      setPriceLoading(false)
    }
  }

  const deleteHolding = async (holding: EnrichedHolding) => {
    if (activeIsReadOnly()) return
    try {
      await apiDelete(`/api/portfolio/holdings/${holding.id}`)
      if (drawerHoldingId() === holding.id) setDrawerHoldingId(null)
      showToast('Holding deleted', 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        await loadData()
        if (!holdings().some((h) => h.id === holding.id)) {
          if (drawerHoldingId() === holding.id) setDrawerHoldingId(null)
          showToast('That holding was already deleted.', 'info')
          return
        }
      }
      showToast(plainMessage(err, "Couldn't delete the holding. Try again."), 'error')
    }
  }

  const handleFilterKeyDown = (e: KeyboardEvent, index: number) => {
    const opts = classFilters()
    if (
      opts.length <= 1 ||
      (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')
    ) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIdx = index
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % opts.length
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + opts.length) % opts.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = opts.length - 1
    const next = opts[nextIdx]!.id
    setClassFilter(next)
    filterRefs[next]?.focus()
  }

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  return (
    <div class={shell.page} data-test-id="page-portfolio">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.portfolioHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
      >
        <div class={shell.titleWrap}>
          <h1 data-test-id="portfolio-header" data-tour="portfolio-header">
            Portfolio
          </h1>
        </div>

        <Show when={classFilters().length > 1}>
          <div class={`${shell.tabPillsWrap} ${styles.portfolioTabWrap}`}>
            <div class={shell.tabPills} role="tablist" aria-label="Filter holdings by asset class">
              <For each={classFilters()}>
                {(opt, index) => {
                  const active = () => classFilter() === opt.id
                  return (
                    <button
                      ref={(el) => {
                        filterRefs[opt.id] = el
                      }}
                      id={`portfolio-filter-${opt.id}`}
                      type="button"
                      role="tab"
                      data-read-only-ok="true"
                      class={shell.tabPill}
                      classList={{ [shell.tabPillActive]: active() }}
                      aria-selected={active()}
                      tabIndex={active() ? 0 : -1}
                      data-test-id={`portfolio-filter-${opt.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                      onClick={() => setClassFilter(opt.id)}
                      on:keydown={(e) => {
                        handleFilterKeyDown(e, index())
                      }}
                    >
                      {opt.label}
                      <Show when={opt.id === 'all'}>
                        <span class={styles.tabCount}>{opt.count}</span>
                      </Show>
                    </button>
                  )
                }}
              </For>
            </div>
          </div>
        </Show>

        <div class={`${shell.headerRight} ${styles.portfolioHeaderRight}`}>
          <Show when={lastQuoteTime()}>
            {(stamp) => <span class={styles.headerStamp}>Quotes {stamp()}</span>}
          </Show>
          <Show when={holdings().length > 0}>
            <button
              type="button"
              class={shell.ctrlBtn}
              data-read-only-ok="true"
              data-test-id="refresh-prices-btn"
              data-tour="portfolio-refresh"
              disabled={priceLoading()}
              onClick={() => void refreshPrices()}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
              </svg>
              {priceLoading() ? 'Refreshing...' : 'Refresh prices'}
            </button>
          </Show>
          <Show when={headerAddsShown()}>
            <Writable>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="add-holding-btn"
                onClick={() => {
                  holdingForm.openNew()
                }}
              >
                Add holding
              </button>
            </Writable>
          </Show>
          <GlobalHeaderActions page="portfolio" />
        </div>
      </header>

      <Show when={loadError()}>
        {(msg) => (
          <div class={styles.errorBanner} role="alert" data-test-id="portfolio-load-error">
            <span>{msg()}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-read-only-ok="true"
              onClick={() => void loadData()}
            >
              Retry
            </button>
          </div>
        )}
      </Show>

      <div class={`${shell.pageGrid} ${styles.portfolioSplitGrid}`}>
        {/* Unified 4-cell flat hairline KPI strip */}
        <section
          class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.portfolioKpiStrip}`}
          aria-label="Portfolio summary"
          aria-busy={figures() === 'waiting' ? 'true' : undefined}
          data-test-id="portfolio-summary"
        >
          <div
            class={`${shell.kpiCell} ${styles.portfolioKpiCell}`}
            data-test-id="kpi-portfolio-value"
          >
            <span class={shell.kpiLabel}>Portfolio value</span>
            <span class={`${shell.kpiValue} ${styles.portfolioKpiValue}`}>
              <Figure state={figures()}>{wholePortfolioMoney(totals().totalValue)}</Figure>
            </span>
            <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
              <FigureLine state={figures()}>
                {holdings().length} {holdings().length === 1 ? 'holding' : 'holdings'}
                <Show when={distinctClassCount() > 0}>
                  {' · '}
                  {distinctClassCount()} {distinctClassCount() === 1 ? 'class' : 'classes'}
                </Show>
              </FigureLine>
            </span>
          </div>

          <div class={`${shell.kpiCell} ${styles.portfolioKpiCell}`} data-test-id="kpi-cost-basis">
            <span class={shell.kpiLabel}>Cost basis</span>
            <span class={`${shell.kpiValue} ${styles.portfolioKpiValue}`}>
              <Figure state={figures()}>{wholePortfolioMoney(totals().totalCostBasis)}</Figure>
            </span>
            <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>Invested capital</span>
          </div>

          <div
            class={`${shell.kpiCell} ${styles.portfolioKpiCell}`}
            data-test-id="kpi-total-return"
          >
            <span class={shell.kpiLabel}>Total return</span>
            <span
              class={`${shell.kpiValue} ${styles.portfolioKpiValue}`}
              classList={{
                [shell.kpiIncome]: totals().totalGain > 0,
                [shell.kpiExpense]: totals().totalGain < 0,
              }}
            >
              <Figure state={figures()}>{signedWholeMoney(totals().totalGain)}</Figure>
            </span>
            <span
              class={`${shell.kpiSub} ${styles.kpiSubHide}`}
              classList={{
                [styles.toneIncome]: totals().totalGain > 0,
                [styles.toneExpense]: totals().totalGain < 0,
              }}
            >
              <FigureLine state={figures()}>
                {formatSignedPct(totals().totalGainPercent)} unrealized
              </FigureLine>
            </span>
          </div>

          <div class={`${shell.kpiCell} ${styles.portfolioKpiCell}`} data-test-id="kpi-day-change">
            <span class={shell.kpiLabel}>Day change</span>
            <Show
              when={totals().dayDelta !== null}
              fallback={
                <>
                  <span class={`${shell.kpiValue} ${styles.portfolioKpiValue}`}>
                    <Figure state={figures()} chars={6}>
                      {holdings().length} {holdings().length === 1 ? 'position' : 'positions'}
                    </Figure>
                  </span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    Refresh for live quotes
                  </span>
                </>
              }
            >
              <span
                class={`${shell.kpiValue} ${styles.portfolioKpiValue}`}
                classList={{
                  [shell.kpiIncome]: (totals().dayDelta ?? 0) > 0,
                  [shell.kpiExpense]: (totals().dayDelta ?? 0) < 0,
                }}
              >
                {signedWholeMoney(totals().dayDelta ?? 0)}
              </span>
              <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                {totals().dayPct !== null
                  ? `${formatSignedPct(totals().dayPct!)} live quotes`
                  : 'Live quotes'}
              </span>
            </Show>
          </div>
        </section>

        <Show
          when={!initialLoad() || holdings().length > 0}
          fallback={
            <div class={`${shell.card} ${shell.c12}`} data-test-id="loading-state" aria-busy="true">
              <div class={styles.loadingBlock} />
            </div>
          }
        >
          <Show
            when={holdings().length > 0}
            fallback={
              <Show when={holdingsRead()}>
                <section
                  class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                  data-test-id="portfolio-empty"
                  data-tour="portfolio-holdings"
                  data-tour-empty="true"
                >
                  <h2 class={shell.emptyTitle}>No holdings yet</h2>
                  <p class={shell.emptyCopy}>
                    Add your first stock, ETF, bond, or commodity holding to track cost basis, live
                    prices, and allocation.
                  </p>
                  <Writable>
                    <button
                      type="button"
                      class={shell.btnPrimary}
                      onClick={() => {
                        holdingForm.openNew()
                      }}
                    >
                      Add holding
                    </button>
                  </Writable>
                </section>
              </Show>
            }
          >
            {/* Left: Holdings Table (Desktop) / Compact Cards (Mobile) */}
            <section
              class={`${shell.card} ${shell.c8}`}
              data-test-id="portfolio-holdings-card"
              data-tour="portfolio-holdings"
            >
              <div class={shell.cardHead}>
                <InfoTipRow>
                  <h2 class={shell.cardTitle}>Holdings</h2>
                  <InfoTip
                    text={`Values are live quotes converted to ${getLocalCurrency()}. Return is measured against your average cost.`}
                    label="About Holdings"
                    testId="portfolio-holdings-info"
                    overhang
                  />
                </InfoTipRow>
              </div>

              {/* Desktop 6-column table */}
              <div class={styles.holdingsTableWrap}>
                <table class={styles.holdingsTable} data-test-id="portfolio-holdings">
                  <colgroup>
                    <col class={styles.colHolding} />
                    <col class={styles.colShares} />
                    <col class={styles.colCost} />
                    <col class={styles.colPrice} />
                    <col class={styles.colValue} />
                    <col class={styles.colReturn} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Holding</th>
                      <th class={styles.numCol}>Shares</th>
                      <th class={styles.numCol}>Avg cost</th>
                      <th class={styles.numCol}>Price</th>
                      <th class={styles.numCol}>Value</th>
                      <th class={styles.numCol}>Return</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={visibleHoldings()}>
                      {(h) => {
                        const positive = () => h.gain >= 0
                        return (
                          <tr
                            data-test-id="portfolio-holding-row"
                            onClick={() => setDrawerHoldingId(h.id)}
                          >
                            <td>
                              <div class={styles.holdingCell}>
                                <span class={styles.tickerTile} data-test-id="portfolio-ticker">
                                  {h.ticker}
                                </span>
                                <div class={styles.holdingNameWrap}>
                                  <button
                                    type="button"
                                    class={styles.holdingOpenBtn}
                                    data-test-id="portfolio-row-name"
                                    data-read-only-ok="true"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setDrawerHoldingId(h.id)
                                    }}
                                  >
                                    {h.displayName}
                                  </button>
                                  <span class={styles.holdingMeta}>
                                    {h.assetClass} · {h.weightPct.toFixed(1)}%
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td class={styles.numCol}>{formatShares(h.shares)}</td>
                            <td class={styles.numCol}>{money(h.purchase_price)}</td>
                            <td class={styles.numCol}>{money(h.unitPrice)}</td>
                            <td class={`${styles.numCol} ${styles.valueCell}`}>
                              {wholePortfolioMoney(h.marketValue)}
                            </td>
                            <td
                              class={`${styles.numCol} ${styles.valueCell}`}
                              classList={{
                                [styles.toneIncome]: positive(),
                                [styles.toneExpense]: !positive(),
                              }}
                            >
                              {signedWholeMoney(h.gain)}
                              <span class={styles.gainSub}>
                                {formatSignedPct(h.gainPercent, 1)}
                              </span>
                            </td>
                          </tr>
                        )
                      }}
                    </For>
                  </tbody>
                </table>
              </div>

              {/* Mobile compact holding cards (<= 768px, zero horizontal scroll) */}
              <div class={styles.mobileHoldingsList} data-test-id="portfolio-mobile-list">
                <For each={visibleHoldings()}>
                  {(h) => {
                    const positive = () => h.gain >= 0
                    return (
                      <div
                        class={styles.mobileHoldingRow}
                        data-test-id="portfolio-mobile-row"
                        onClick={() => setDrawerHoldingId(h.id)}
                      >
                        <div class={styles.holdingCell}>
                          <span class={styles.tickerTile}>{h.ticker}</span>
                          <div class={styles.holdingNameWrap}>
                            <button
                              type="button"
                              class={styles.holdingOpenBtn}
                              data-test-id="portfolio-row-name"
                              data-read-only-ok="true"
                              onClick={(e) => {
                                e.stopPropagation()
                                setDrawerHoldingId(h.id)
                              }}
                            >
                              {h.displayName}
                            </button>
                            <span class={styles.holdingMeta}>
                              {formatShares(h.shares)} sh · {money(h.unitPrice)}
                            </span>
                          </div>
                        </div>
                        <div class={styles.mobileEnd}>
                          <div class={styles.mobileAmountCol}>
                            <span class={styles.mobileValue}>
                              {wholePortfolioMoney(h.marketValue)}
                            </span>
                            <span
                              class={styles.gainSub}
                              classList={{
                                [styles.toneIncome]: positive(),
                                [styles.toneExpense]: !positive(),
                              }}
                            >
                              {signedWholeMoney(h.gain)} ({formatSignedPct(h.gainPercent, 1)})
                            </span>
                          </div>
                          <span class={styles.chev} aria-hidden="true">
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                            >
                              <path d="M9 6l6 6-6 6" />
                            </svg>
                          </span>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </div>
            </section>

            {/* Right: Flat Single-Hue RankedBars Allocation (replaces deprecated CategoryOrbits) */}
            <section class={`${shell.card} ${shell.c4}`} data-test-id="portfolio-allocation-card">
              <div class={shell.cardHead}>
                <h2 class={shell.cardTitle}>Allocation</h2>
                <div class={styles.miniSeg} role="group" aria-label="Allocation breakdown">
                  <button
                    type="button"
                    class={styles.miniSegBtn}
                    classList={{ [styles.miniSegBtnActive]: allocMode() === 'holding' }}
                    data-read-only-ok="true"
                    data-test-id="alloc-mode-holding"
                    aria-pressed={allocMode() === 'holding'}
                    onClick={() => setAllocMode('holding')}
                  >
                    Holding
                  </button>
                  <button
                    type="button"
                    class={styles.miniSegBtn}
                    classList={{ [styles.miniSegBtnActive]: allocMode() === 'class' }}
                    data-read-only-ok="true"
                    data-test-id="alloc-mode-class"
                    aria-pressed={allocMode() === 'class'}
                    onClick={() => setAllocMode('class')}
                  >
                    Class
                  </button>
                </div>
              </div>
              <p class={`${shell.cardDesc} ${styles.mobileHideDesc}`}>
                Share of {wholePortfolioMoney(totals().totalValue)} total market value.
              </p>
              <div class={shell.cardBody} data-test-id="portfolio-allocation">
                <RankedBars
                  sentence={`Portfolio allocation by ${allocMode() === 'holding' ? 'holding' : 'asset class'} totaling ${wholePortfolioMoney(totals().totalValue)}.`}
                  items={allocationBars()}
                  testId="portfolio-allocation-bars"
                  onItemTrace={(item) => {
                    if (allocMode() === 'holding') {
                      setDrawerHoldingId(Number(item.id))
                    } else {
                      const cls = item.id as HoldingAssetClass
                      setClassFilter((cur) => (cur === cls ? 'all' : cls))
                    }
                  }}
                />
              </div>
            </section>
          </Show>
        </Show>
      </div>

      {/* Holding Detail Slide-Over / Bottom Sheet Drawer */}
      <Show when={selectedHolding()} keyed>
        {(holding) => (
          <HoldingDetailDrawer
            holding={holding}
            onClose={() => setDrawerHoldingId(null)}
            onEdit={(target) => {
              setDrawerHoldingId(null)
              holdingForm.openEdit(target)
            }}
            onDelete={deleteHolding}
          />
        )}
      </Show>

      {/* Add Holding Modal (reuses createHoldingForm + merge-buy choice dialog) */}
      <Show when={holdingForm.isOpen()}>
        <div
          data-test-id="portfolio-modal-overlay"
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) holdingForm.close()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, {
                onEscape: () => {
                  holdingForm.close()
                },
              })
            }}
            data-test-id="portfolio-modal"
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="portfolio-modal-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2
                id="portfolio-modal-heading"
                data-test-id="portfolio-modal-title"
                class={shell.modalTitle}
              >
                {holdingForm.editing() ? 'Edit Holding' : 'Add Holding'}
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close holding dialog"
                onClick={() => {
                  holdingForm.close()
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
            <form class={shell.formGrid} {...holdingForm.attrs} data-test-id="portfolio-form">
              <FormNotice form={holdingForm} testId="portfolio-form-notice" />
              <Field
                form={holdingForm}
                name="ticker"
                label="Ticker Symbol"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder="e.g., VWCE, AAPL, MSFT"
                    data-test-id="portfolio-form-ticker"
                    value={holdingForm.values.ticker}
                    onInput={(e) => holdingForm.set('ticker', e.currentTarget.value.toUpperCase())}
                    required
                  />
                )}
              </Field>
              <div class={shell.formTwoCol}>
                <Field
                  form={holdingForm}
                  name="shares"
                  label="Shares"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder="Number of shares"
                      data-test-id="portfolio-form-shares"
                      value={holdingForm.values.shares}
                      onInput={(e) => holdingForm.set('shares', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
                <Field
                  form={holdingForm}
                  name="purchase_price"
                  label={`Purchase Price (${getLocalCurrency()})`}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputMode="decimal"
                      class={shell.textInput}
                      placeholder="0.00"
                      data-test-id="portfolio-form-price"
                      value={holdingForm.values.purchase_price}
                      onInput={(e) => holdingForm.set('purchase_price', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
              </div>
              <Field
                form={holdingForm}
                name="purchase_date"
                label="Purchase Date"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={shell.textInput}
                    data-test-id="portfolio-form-date"
                    value={holdingForm.values.purchase_date}
                    onInput={(e) => holdingForm.set('purchase_date', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={holdingForm}
                name="notes"
                label="Notes"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder="Optional notes"
                    data-test-id="portfolio-form-notes"
                    value={holdingForm.values.notes}
                    onInput={(e) => holdingForm.set('notes', e.currentTarget.value)}
                  />
                )}
              </Field>
              <div class={shell.modalFooter}>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  onClick={() => {
                    holdingForm.close()
                  }}
                >
                  Cancel
                </button>
                <SubmitButton
                  data-test-id="portfolio-modal-submit"
                  class={shell.btnPrimary}
                  busy={holdingForm.submitting()}
                  savingLabel={holdingForm.editing() ? 'Saving...' : 'Adding...'}
                >
                  {holdingForm.editing() ? 'Update' : 'Add'} Holding
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  )
}

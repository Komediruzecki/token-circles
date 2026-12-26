import { createMemo, createResource, For, Show } from 'solid-js'
import { isMoneyAccount } from '../../../../shared/accountKinds'
import { formatPercent } from '../../../../shared/i18n/format'
import { LineChart, RankedBars } from '../../components/charts'
import SavingsGauge from '../../components/Dashboard/SavingsGauge'
import { GAUGE } from '../../components/Dashboard/savingsGauge.messages'
import { Figure } from '../../components/Figure'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { knownAccountType } from '../../core/accountTypes'
import { answered } from '../../core/answered'
import { api, formatCurrency, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { cardFailure, withinTime } from '../../core/loadFailure'
import { gatedSource } from '../../core/pageVisibility'
import { householdHoldings } from '../../core/portfolioHoldings'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import DashboardCard from './DashboardCard'
import { holdsMoreThanMoney, netWorthLine } from './netWorthParts'
import { shortMonthTick } from './OverviewHero'
import { WEALTH } from './wealth.messages'
import styles from './WealthView.module.css'
import type { RankedBarItem } from '../../components/charts'
import type { ReadState } from '../../components/Figure'
import type { GuidanceView } from '../../core/guidance'
import type * as Models from '../../types/models'
import type { MonthChange } from '../dashboardMonth'

interface Holding {
  id: number
  ticker: string
  shares: number
  purchase_price: number
}

export interface WealthViewProps {
  periodLabel: string
  netWorth: number
  netWorthDelta?: MonthChange | null
  /** Net worth's parts: the accounts card says what property and loans add to its money. */
  netWorthParts?: Models.DashboardMetrics['netWorth']
  peopleLoans?: Models.DashboardMetrics['peopleLoans']
  /** The summary's read `netWorth` comes from: a bar while it is out, a dash when it failed. */
  figures?: ReadState
  monthlyData: Models.DashboardChartData | null
  loadingCharts: boolean
  chartsError: string | null
  onRetryCharts: () => void
  /** Open the net worth drawer: for a tapped point's month, or (no point) for today. */
  onTraceNetWorth: (point?: { label: string; value: number; index: number }) => void
  guidance: GuidanceView | null
  profile: string | null
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
/** "12.3%", rounded as toFixed does. */
const shareText = (percent: number) =>
  formatPercent(Number(percent.toFixed(1)), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

function accountTypeLabel(type: string): string {
  const known = knownAccountType(type)
  if (known) return WEALTH.accountType(known)
  const clean = type.replace(/_/g, ' ').trim()
  if (!clean) return WEALTH.account
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

export default function WealthView(props: WealthViewProps) {
  const state = useAppState()

  const [accountsResource, { refetch: refetchAccounts }] = createResource(
    gatedSource('dashboard', () => ({
      pv: state.profileVersion,
      v: entityVersion('accounts'),
      // The profile list can land after a read was refused: once it says the profile is shared as
      // totals only, read again (which asks for nothing), so the refusal gives way to the note.
      to: activeIsTotalsOnly(),
    })),
    async () => {
      if (activeIsTotalsOnly()) return [] as Models.Account[]
      const rows = await withinTime(api.getAccounts())
      return Array.isArray(rows) ? rows : []
    }
  )

  const [holdingsResource, { refetch: refetchHoldings }] = createResource(
    gatedSource('dashboard', () => ({
      pv: state.profileVersion,
      v: entityVersion('portfolio'),
      to: activeIsTotalsOnly(),
    })),
    async () => {
      if (activeIsTotalsOnly()) return [] as Holding[]
      const rows = await withinTime(householdHoldings<Holding[]>())
      return Array.isArray(rows) ? rows : []
    }
  )

  const netWorthPoints = createMemo(() => {
    const data = props.monthlyData
    if (!data) return []
    const labels = data.labels.slice(-12)
    const values = data.netWorth.slice(-12)
    return labels.map((fullLabel, i) => ({
      label: shortMonthTick(fullLabel),
      tooltipTitle: fullLabel,
      value: values[i] ?? 0,
    }))
  })

  // Money open with people stays out of the net worth total on purpose, so the line under the
  // chart says so in words. Each currency in its own money, a side that is zero left out.
  const peopleLoansLine = createMemo(() => {
    const parts = (props.peopleLoans?.byCurrency ?? [])
      .map((entry) =>
        [
          entry.owedToYou >= 0.005
            ? WEALTH.owedToYou({ amount: formatCurrency(entry.owedToYou, entry.currency) })
            : '',
          entry.youOwe >= 0.005
            ? WEALTH.youOwe({ amount: formatCurrency(entry.youOwe, entry.currency) })
            : '',
        ]
          .filter(Boolean)
          .join(', ')
      )
      .filter(Boolean)
    return parts.length > 0 ? parts.join(' · ') : null
  })

  const figures = (): ReadState => props.figures ?? 'ready'
  const netWorthSentence = createMemo((): string | undefined => {
    const pts = netWorthPoints()
    if (pts.length < 2) {
      if (figures() !== 'ready') return undefined
      return WEALTH.now({ amount: money(props.netWorth) })
    }
    const first = pts[0]!.value
    const last = pts[pts.length - 1]!.value
    const diff = last - first
    if (Math.abs(diff) < 1) {
      return WEALTH.level(pts.length, { amount: money(last) })
    }
    const moved = { amount: money(last), change: money(Math.abs(diff)) }
    return diff > 0 ? WEALTH.up(pts.length, moved) : WEALTH.down(pts.length, moved)
  })

  const accountsLatest = () => answered(accountsResource)
  const holdingsLatest = () => answered(holdingsResource)

  // The accounts money moves through: a home or a car is said beside their total, not ranked as
  // one of them.
  const rankedAccounts = createMemo(() =>
    [...(accountsLatest() ?? [])]
      .filter((a) => isMoneyAccount(a.type))
      .sort((a, b) => b.balance - a.balance)
  )
  const partsLine = () =>
    holdsMoreThanMoney(props.netWorthParts) ? netWorthLine(props.netWorthParts) : null

  const accountsTotal = createMemo(() =>
    rankedAccounts().reduce((sum, acc) => sum + (acc.balance || 0), 0)
  )

  const holdingItems = createMemo<RankedBarItem[]>(() => {
    const rows = (holdingsLatest() ?? [])
      .map((h) => ({
        id: h.id,
        label: h.ticker || WEALTH.holding,
        amount: Math.max(0, (h.shares || 0) * (h.purchase_price || 0)),
      }))
      .filter((h) => h.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8)
    return rows
  })

  const holdingsTotal = createMemo(() =>
    (holdingsLatest() ?? []).reduce(
      (sum, h) => sum + Math.max(0, (h.shares || 0) * (h.purchase_price || 0)),
      0
    )
  )

  return (
    <div class={styles.grid} data-test-id="dashboard-wealth-view">
      <DashboardCard
        title={WEALTH.netWorth}
        sentence={netWorthSentence()}
        sentenceWaiting={figures() === 'waiting'}
        headerAction={
          <div class={styles.nwHeaderStat}>
            <span class={styles.nwHeaderValue}>
              <Figure state={figures()} chars={6}>
                {money(props.netWorth)}
              </Figure>
            </span>
            <Show when={props.netWorthDelta}>
              {(delta) => (
                <span
                  class={styles.nwHeaderDelta}
                  classList={{
                    [styles.deltaPositive]: delta().direction === 'up',
                    [styles.deltaNegative]: delta().direction === 'down',
                  }}
                >
                  {delta().arrow} {delta().amount.replace(/[.,]00(?=\D*$)/, '')} {delta().against}
                </span>
              )}
            </Show>
          </div>
        }
        loading={props.loadingCharts}
        loadingVariant="plot"
        minBodyHeight={260}
        error={props.chartsError}
        onRetry={props.onRetryCharts}
        empty={!props.loadingCharts && netWorthPoints().length === 0}
        emptyMessage={WEALTH.noHistory}
        testId="wealth-networth-card"
        class={styles.nwCol}
      >
        <LineChart
          sentence={netWorthSentence() ?? WEALTH.netWorth}
          seriesLabel={WEALTH.netWorth}
          points={netWorthPoints()}
          includeZero={false}
          height={240}
          testId="wealth-networth-line"
          onPointTrace={(pt, index) => {
            props.onTraceNetWorth({ label: pt.tooltipTitle ?? pt.label, value: pt.value, index })
          }}
        />
        <Show when={peopleLoansLine()}>
          {(open) => (
            <p class={styles.peopleLoansLine} data-test-id="wealth-people-loans">
              {WEALTH.notCounted({ open: open() })}{' '}
              <a href="#people" class={styles.peopleLoansLink}>
                {WEALTH.whoOwesWhom}
              </a>
            </p>
          )}
        </Show>
      </DashboardCard>

      <DashboardCard
        title={WEALTH.accounts}
        loading={accountsResource.loading && !accountsLatest()}
        minBodyHeight={260}
        error={accountsResource.error ? cardFailure(accountsResource.error) : null}
        onRetry={() => void refetchAccounts()}
        empty={!accountsResource.loading && !activeIsTotalsOnly() && rankedAccounts().length === 0}
        emptyTitle={WEALTH.noAccounts}
        emptyMessage={WEALTH.addAccounts}
        testId="wealth-accounts-card"
        class={styles.accountsCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="accounts" title={WEALTH.accounts} />}
        >
          <div class={styles.totalBand}>
            <span class={styles.totalLabel}>{WEALTH.accountsTotal(rankedAccounts().length)}</span>
            <span class={styles.totalValue}>{money(accountsTotal())}</span>
            <Show when={partsLine()}>
              {(line) => (
                <span class={styles.totalParts} data-test-id="wealth-networth-parts">
                  {line().text}
                </span>
              )}
            </Show>
          </div>
          <div class={styles.listRows}>
            <For each={rankedAccounts().slice(0, 6)}>
              {(acc) => {
                const positiveTotal = () =>
                  rankedAccounts().reduce((s, a) => s + Math.max(0, a.balance || 0), 0)
                const sharePct = () => {
                  const total = positiveTotal()
                  if (total <= 0 || acc.balance <= 0) return 0
                  return Math.min(100, (acc.balance / total) * 100)
                }
                return (
                  <div class={styles.listRow} data-test-id="wealth-account-row">
                    <div class={styles.accountRowHead}>
                      <span class={styles.rowPrimary}>{acc.name}</span>
                      <span
                        class={styles.rowAmount}
                        classList={{ [styles.rowNegative]: acc.balance < 0 }}
                      >
                        {money(acc.balance)}
                      </span>
                    </div>
                    <div class={styles.accountTrack} aria-hidden="true">
                      <div
                        class={styles.accountFill}
                        style={{ width: `${sharePct().toFixed(1)}%` }}
                      />
                    </div>
                    <div class={styles.rowMeta}>
                      {accountTypeLabel(acc.type)}
                      {sharePct() > 0 ? ` · ${shareText(sharePct())}` : ''}
                    </div>
                  </div>
                )
              }}
            </For>
          </div>
          <a href="#accounts" class={styles.ctaLink}>
            {WEALTH.openAccounts}
          </a>
        </Show>
      </DashboardCard>

      <WidgetBoundary id="savings-gauge" title={GAUGE.title} class={styles.savingsCol}>
        <div class={styles.savingsCol} data-test-id="wealth-savings-card">
          <SavingsGauge view={props.guidance} profile={props.profile} />
        </div>
      </WidgetBoundary>

      <DashboardCard
        title={WEALTH.holdings}
        sentence={
          holdingItems().length > 0
            ? WEALTH.holdingsTotal(holdingsLatest()?.length ?? 0, {
                amount: money(holdingsTotal()),
              })
            : undefined
        }
        loading={holdingsResource.loading && !holdingsLatest()}
        minBodyHeight={220}
        error={holdingsResource.error ? cardFailure(holdingsResource.error) : null}
        onRetry={() => void refetchHoldings()}
        empty={!holdingsResource.loading && !activeIsTotalsOnly() && holdingItems().length === 0}
        emptyTitle={WEALTH.noHoldings}
        emptyMessage={WEALTH.addHoldings}
        testId="wealth-holdings-card"
        class={styles.holdingsCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="portfolio" title={WEALTH.holdings} />}
        >
          <RankedBars
            sentence={WEALTH.holdingsChart({ amount: money(holdingsTotal()) })}
            items={holdingItems()}
            testId="wealth-holdings-bars"
          />
          <a href="#portfolio" class={styles.ctaLink}>
            {WEALTH.openPortfolio}
          </a>
        </Show>
      </DashboardCard>
    </div>
  )
}

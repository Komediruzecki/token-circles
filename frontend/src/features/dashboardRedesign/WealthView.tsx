import { createMemo, createResource, For, Show } from 'solid-js'
import { isMoneyAccount } from '../../../../shared/accountKinds'
import { LineChart, RankedBars } from '../../components/charts'
import SavingsGauge from '../../components/Dashboard/SavingsGauge'
import { Figure } from '../../components/Figure'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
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

function accountTypeLabel(type: string): string {
  const clean = type.replace(/_/g, ' ').trim()
  if (!clean) return 'Account'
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
            ? `${formatCurrency(entry.owedToYou, entry.currency)} owed to you`
            : '',
          entry.youOwe >= 0.005 ? `${formatCurrency(entry.youOwe, entry.currency)} you owe` : '',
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
      return `Current net worth stands at ${money(props.netWorth)}.`
    }
    const first = pts[0]!.value
    const last = pts[pts.length - 1]!.value
    const diff = last - first
    if (Math.abs(diff) < 1) {
      return `Net worth stands at ${money(last)} across the last ${pts.length} months.`
    }
    const dir = diff > 0 ? 'up' : 'down'
    return `Net worth is ${money(last)}, ${dir} ${money(Math.abs(diff))} over the last ${pts.length} months.`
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
        label: h.ticker || 'Holding',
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
        title="Net worth"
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
                  {delta().arrow} {delta().amount.replace(/[.,]00(?=\D*$)/, '')}{' '}
                  {delta().against.replace(/\b([A-Z][a-z]{2})[a-z]+\b/, '$1')}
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
        emptyMessage="No net worth history recorded yet."
        testId="wealth-networth-card"
        class={styles.nwCol}
      >
        <LineChart
          sentence={netWorthSentence() ?? 'Net worth'}
          seriesLabel="Net worth"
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
              Not counted in net worth: {open()}.{' '}
              <a href="#people" class={styles.peopleLoansLink}>
                Who owes whom
              </a>
            </p>
          )}
        </Show>
      </DashboardCard>

      <DashboardCard
        title="Accounts"
        loading={accountsResource.loading && !accountsLatest()}
        minBodyHeight={260}
        error={accountsResource.error ? cardFailure(accountsResource.error) : null}
        onRetry={() => void refetchAccounts()}
        empty={!accountsResource.loading && !activeIsTotalsOnly() && rankedAccounts().length === 0}
        emptyTitle="No accounts added yet."
        emptyMessage="Add checking, savings, or investment accounts on the Accounts page."
        testId="wealth-accounts-card"
        class={styles.accountsCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="accounts" title="Accounts" />}
        >
          <div class={styles.totalBand}>
            <span class={styles.totalLabel}>Total across {rankedAccounts().length} accounts</span>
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
                      {sharePct() > 0 ? ` · ${sharePct().toFixed(1)}%` : ''}
                    </div>
                  </div>
                )
              }}
            </For>
          </div>
          <a href="#accounts" class={styles.ctaLink}>
            Open Accounts
          </a>
        </Show>
      </DashboardCard>

      <WidgetBoundary id="savings-gauge" title="Savings rate" class={styles.savingsCol}>
        <div class={styles.savingsCol} data-test-id="wealth-savings-card">
          <SavingsGauge view={props.guidance} profile={props.profile} />
        </div>
      </WidgetBoundary>

      <DashboardCard
        title="Holdings"
        sentence={
          holdingItems().length > 0
            ? `${money(holdingsTotal())} across ${holdingsLatest()?.length ?? 0} holdings at cost basis.`
            : undefined
        }
        loading={holdingsResource.loading && !holdingsLatest()}
        minBodyHeight={220}
        error={holdingsResource.error ? cardFailure(holdingsResource.error) : null}
        onRetry={() => void refetchHoldings()}
        empty={!holdingsResource.loading && !activeIsTotalsOnly() && holdingItems().length === 0}
        emptyTitle="No portfolio holdings recorded yet."
        emptyMessage="Add holdings on the Portfolio page to track positions here."
        testId="wealth-holdings-card"
        class={styles.holdingsCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="portfolio" title="Holdings" />}
        >
          <RankedBars
            sentence={`Portfolio holdings totalling ${money(holdingsTotal())}.`}
            items={holdingItems()}
            testId="wealth-holdings-bars"
          />
          <a href="#portfolio" class={styles.ctaLink}>
            Open Portfolio
          </a>
        </Show>
      </DashboardCard>
    </div>
  )
}

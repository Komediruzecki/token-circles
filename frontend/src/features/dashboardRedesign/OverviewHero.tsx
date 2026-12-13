import { createMemo, Show } from 'solid-js'
import { BarChart, formatAxisAmount, LineChart } from '../../components/charts'
import DashboardCard from './DashboardCard'
import type * as Models from '../../types/models'
import type { SummaryMetric } from './SummaryCard'

export interface OverviewHeroProps {
  metric: SummaryMetric
  periodLabel: string
  income: number
  expenses: number
  kept: number
  netWorth: number
  monthlyData: Models.DashboardChartData | null
  loading: boolean
  error: string | null
  onRetry: () => void
  onMonthTrace: (metric: SummaryMetric, label: string, value: number, monthIso?: string) => void
  animateDraw?: boolean
  class?: string
}

export default function OverviewHero(props: OverviewHeroProps) {
  const title = () => {
    if (props.metric === 'networth') return 'Net worth'
    if (props.metric === 'income') return 'Income each month'
    if (props.metric === 'expenses') return 'Expenses each month'
    return 'Kept each month'
  }

  const sentence = () => {
    if (props.metric === 'networth') {
      return `Net worth stands at ${formatAxisAmount(props.netWorth)} across the last 12 months.`
    }
    if (props.metric === 'income') {
      return `You brought in ${formatAxisAmount(props.income)} in ${props.periodLabel}.`
    }
    if (props.metric === 'expenses') {
      return `You spent ${formatAxisAmount(props.expenses)} in ${props.periodLabel}.`
    }
    return `You kept ${formatAxisAmount(props.kept)} of ${formatAxisAmount(props.income)} in ${props.periodLabel}.`
  }

  const netWorthPoints = createMemo(() => {
    const data = props.monthlyData
    if (!data) return []
    const labels = data.labels.slice(-12)
    const values = data.netWorth.slice(-12)
    return labels.map((label, i) => ({
      label,
      value: values[i] ?? 0,
    }))
  })

  const monthlyBars = createMemo(() => {
    const data = props.monthlyData
    if (!data) return []
    const months = data.months?.slice(-12) ?? []
    const labels = data.monthlyLabels.slice(-12)
    const income = data.income.slice(-12)
    const expenses = data.expenses.slice(-12)

    return labels.map((label, i) => {
      const inc = income[i] ?? 0
      const exp = expenses[i] ?? 0
      let value = inc - exp
      if (props.metric === 'income') value = inc
      else if (props.metric === 'expenses') value = exp
      return {
        label,
        value,
        monthIso: months[i]?.month,
      }
    })
  })

  const isEmpty = () => {
    if (props.loading) return false
    return props.metric === 'networth' ? netWorthPoints().length === 0 : monthlyBars().length === 0
  }

  return (
    <DashboardCard
      title={title()}
      sentence={sentence()}
      loading={props.loading}
      loadingVariant="plot"
      minBodyHeight={260}
      error={props.error}
      onRetry={props.onRetry}
      empty={isEmpty()}
      emptyMessage={`No monthly history available for ${props.periodLabel} yet.`}
      testId="dashboard-charts"
      tourAnchor="dashboard-charts"
      class={props.class}
    >
      <Show
        when={props.metric === 'networth'}
        fallback={
          <BarChart
            sentence={sentence()}
            seriesLabel={
              props.metric === 'income'
                ? 'Income'
                : props.metric === 'expenses'
                  ? 'Expenses'
                  : 'Kept'
            }
            tone={
              props.metric === 'income' ? 'income' : props.metric === 'expenses' ? 'expense' : 'ink'
            }
            bars={monthlyBars()}
            animateDraw={props.animateDraw}
            height={240}
            testId="overview-hero-bars"
            onBarTrace={(bar, idx) => {
              props.onMonthTrace(props.metric, bar.label, bar.value, monthlyBars()[idx]?.monthIso)
            }}
          />
        }
      >
        <LineChart
          sentence={sentence()}
          seriesLabel="Net worth"
          points={netWorthPoints()}
          includeZero={false}
          animateDraw={props.animateDraw}
          height={240}
          testId="overview-hero-line"
          onPointTrace={(pt) => {
            props.onMonthTrace('networth', pt.label, pt.value)
          }}
        />
      </Show>
    </DashboardCard>
  )
}

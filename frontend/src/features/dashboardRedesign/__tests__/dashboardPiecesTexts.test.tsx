/**
 * What Dashboard's pieces say themselves, wherever they stand: a card while it loads, when it takes long
 * and with nothing in it; a month's figures beside the strings of income and expenses; a day of the
 * spending calendar. Each in English, and no plain word left in the test language. Invented amounts.
 */
import { describe, expect, it } from 'vitest'
import {
  draw,
  holdTime,
  later,
  noPlainWordIsLeft,
  one,
  play,
  setTheStage,
  settle,
  words,
} from '../../../__tests__/scenes'
import HeatGrid from '../../../components/charts/HeatGrid'
import IncomeExpenseChart from '../../../components/charts/IncomeExpenseChart'
import DashboardCard, { CARD_LOADING_HOLD_MS, CARD_LOADING_STALL_MS } from '../DashboardCard'
import type { Scene } from '../../../__tests__/scenes'
import type { HeatGridProps } from '../../../components/charts/HeatGrid'
import type { IncomeExpenseChartProps } from '../../../components/charts/IncomeExpenseChart'
import type { DashboardCardProps } from '../DashboardCard'

const card = (name: string, own: Partial<DashboardCardProps>, waits?: number): Scene => [
  name,
  {},
  async () => {
    if (waits !== undefined) holdTime()
    await draw(() => (
      <DashboardCard title="TITLE-A" onRetry={() => {}} {...own}>
        <p>BODY-A</p>
      </DashboardCard>
    ))
    if (waits !== undefined) await later(waits)
  },
]
const CARDS: readonly Scene[] = [
  card('a card that loads', { loading: true }, CARD_LOADING_HOLD_MS),
  card('a card that loads for long', { loading: true }, CARD_LOADING_STALL_MS),
  card('a card that did not load', { error: 'REASON-A', info: 'ABOUT-A' }),
  card('a card with nothing in it', { empty: true }),
]

const month = (name: string, income: number, expense: number, transfer?: number) => ({
  ...{ name, label: name, income, expense, transfer },
})
const strings = (name: string, own: Partial<IncomeExpenseChartProps>): Scene => [
  name,
  {},
  () =>
    draw(() => (
      <IncomeExpenseChart
        sentence="SENTENCE-A"
        months={[month('MONTH-A', 900, 700), month('MONTH-B', 800, 1000)]}
        {...own}
      />
    )),
]
const moved = [month('MONTH-A', 900, 700, 40), month('MONTH-B', 800, 1000, 60)]
const CHARTS: readonly Scene[] = [
  strings('the strings', {}),
  strings('the strings, with transfers', { months: moved }),
  strings('the strings, where a page says net', { netName: 'Net' }),
  strings('the strings, where a page says net, with transfers', { netName: 'Net', months: moved }),
]

const calendar = (name: string, own: Partial<HeatGridProps>, over?: string): Scene => [
  name,
  {},
  async () => {
    await draw(() => (
      <HeatGrid
        {...{ sentence: 'SENTENCE-A', mode: 'month', year: 2026, month: 11, today: '2026-12-13' }}
        days={[{ date: '2026-12-02', amount: 30 }]}
        {...own}
      />
    ))
    if (over === undefined) return
    one(`[data-date="${over}"]`).dispatchEvent(new MouseEvent('mouseenter'))
    await settle()
  },
]
const DAYS: readonly Scene[] = [
  calendar('a month of the calendar', {}, '2026-12-02'),
  calendar('a year of the calendar', { mode: 'year', month: undefined }, '2026-12-02'),
]

const SCENES = [...CARDS, ...CHARTS, ...DAYS]
/** Every other day of the calendar says the same with another date. */
const asked = (texts: string[]) =>
  texts.filter((text) => !/^\d+$/.test(text) && !/^(?!(2|13|14) Dec)\d+ \w+ 2026/.test(text))

setTheStage({ now: new Date(2026, 11, 13, 12) })

describe('in English', () => {
  it.each(SCENES)('%s', async (name) => {
    await play(SCENES, name)
    expect(asked(words())).toMatchSnapshot()
  })
  it('a month read aloud', async () => {
    const aloud: Record<string, string | null> = {}
    for (const [name] of CHARTS) {
      await play(CHARTS, name)
      const sliders = document.body.querySelectorAll('[role="slider"]')
      aloud[name] = sliders[sliders.length - 1].getAttribute('aria-valuetext')
    }
    expect(aloud).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...['TITLE-A', 'REASON-A', 'ABOUT-A', 'SENTENCE-A', 'MONTH-A', 'MONTH-B'],
])

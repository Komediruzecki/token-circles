/**
 * What a period is called, the bar and the picker that say so, and Add transaction, in words: each
 * sentence in English, and no plain word left in the test language. Which period a press leads to is
 * held by period.test.ts and the picker's own tests, and what is saved by the quickEntry tests.
 */
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  draw,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  strike,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'
import {
  fromPill,
  label,
  monthPeriod,
  monthSpanLabel,
  periodPills,
  stepLabel,
  yearPeriod,
  yearPill,
} from '../../utils/period'
import { GuidedOrbit } from '../GuidedOrbit'
import PeriodBar from '../PeriodBar'
import PeriodOrbit from '../PeriodOrbit'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'
import type { QuickAccount, QuickCategory, QuickEntryList } from '../../core/quickEntryLists'
import type { Period } from '../../utils/period'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const PRESETS = ['thisMonth', 'lastMonth', 'ytd', 'last30', 'last90', 'all'] as const
const days = (from: string, to: string): Period => ({
  ...{ mode: 'range', year: Number(from.slice(0, 4)), from, to, preset: 'custom' },
})

const open = () => {
  const mine = { id: 1, name: 'PROFILE-A' }
  setProfiles([mine] as never)
  setCurrentProfile(mine as never)
  setPage('dashboard')
}
const bar = (name: string, period: Period, then?: () => Promise<unknown>): Scene => [
  name,
  {},
  async () => {
    open()
    setPeriod(period)
    await draw(() => <PeriodBar />)
    await then?.()
    await settle()
  },
]
const picker = (
  name: string,
  period: Period,
  props: { allowYear?: boolean; yearNote?: string } = {}
): Scene => [
  name,
  {},
  async () => {
    open()
    setPeriod(period)
    await draw(() => <PeriodOrbit onClose={() => {}} {...props} />)
    await settle()
  },
]
const PERIODS: readonly Scene[] = [
  ...PRESETS.map((preset) => bar(`the bar on ${preset}`, fromPill(preset, NOW))),
  bar('the bar on a year', yearPeriod(2039)),
  bar('the bar on a few days', days('2040-12-20', '2041-01-05')),
  bar('the picker from the bar', monthPeriod(2041, 1), () => press('period-label')),
  picker('the picker on a year gone by', yearPeriod(2039)),
  picker('the picker where a year is no choice', yearPeriod(2039), {
    ...{ allowYear: false, yearNote: 'NOTE-A' },
  }),
  picker('the picker on days', days('2041-02-03', '2041-02-20')),
  picker('the picker on days, none picked yet', { mode: 'range', year: 2041, preset: 'custom' }),
]

type State = 'loading' | 'ready' | 'error'
const listOf = <T,>(items: T[], status: State, current: boolean): QuickEntryList<T> => {
  const [now] = createSignal(status)
  return {
    ...{ items: () => items, status: now, profileId: () => 1 },
    ...{ isCurrent: () => current, reload: () => {} },
  }
}
interface Form {
  categories?: State
  accounts?: State
  /** The categories, the accounts are of another profile by the time it is saved. */
  stale?: 'categories' | 'accounts'
  empty?: boolean
  answers?: Readonly<Record<string, Answer>>
}
const entry = (
  name: string,
  { categories = 'ready', accounts = 'ready', stale, empty, answers = {} }: Form,
  then?: () => Promise<unknown>
): Scene => [
  name,
  answers,
  async () => {
    open()
    const CATEGORIES = [{ id: 11, name: 'CATEGORY-A', type: 'expense', color: '#70b0f1' }]
    const ACCOUNTS = [
      { id: 41, name: 'ACCOUNT-A' },
      { id: 42, name: 'ACCOUNT-B' },
    ]
    await draw(() => (
      <GuidedOrbit
        isOpen={() => true}
        onClose={() => {}}
        onSave={() => {}}
        categories={listOf(
          (empty ? [] : CATEGORIES) as unknown as QuickCategory[],
          categories,
          stale !== 'categories'
        )}
        accounts={listOf(
          (empty ? [] : ACCOUNTS) as unknown as QuickAccount[],
          accounts,
          stale !== 'accounts'
        )}
      />
    ))
    await then?.()
    await settle()
  },
]
const SAVED = {
  ...{ id: 900, description: 'CATEGORY-A', amount: 42, date: '2041-03-09', type: 'expense' },
  ...{ beneficiary: '', payor: '', notes: '', category_id: 11, account_id: 41, profile_id: 1 },
  ...{ currency: 'EUR', amount_local: 42, exchange_rate: 1, created_at: '', updated_at: '' },
}
const buttons = () => [...document.body.querySelectorAll<HTMLElement>('[role="dialog"] button')]
/** The button that moves on, and at the end adds: the last but the door to the full form. */
const goOn = async () => {
  buttons().at(-2)!.click()
  await settle()
}
const amount = async () => {
  for (const key of ['4', '2'])
    buttons()
      .find((button) => button.textContent === key)!
      .click()
  await goOn()
}
const last = async () => {
  await amount()
  await press('orbit-category')
}
const ENTRIES: readonly Scene[] = [
  entry('an amount', {}),
  entry('a category', {}, amount),
  entry('a category, still being read', { categories: 'loading' }, amount),
  entry('a category, not read', { categories: 'error' }, amount),
  entry('no category yet', { empty: true }, amount),
  entry('no category of income yet', {}, async () => {
    buttons()
      .filter((button) => button.hasAttribute('aria-pressed'))[1]!
      .click()
    await amount()
  }),
  entry('the last step', {}, last),
  entry('the last step, its accounts still being read', { accounts: 'loading' }, last),
  entry('the last step, its accounts not read', { accounts: 'error' }, last),
  entry('being added', { answers: { 'POST /api/transactions': 'waits' } }, async () => {
    await last()
    await goOn()
  }),
  entry('refused without a word', { answers: { 'POST /api/transactions': 400 } }, async () => {
    await last()
    await goOn()
  }),
  entry(
    'answered in another shape',
    { answers: { 'POST /api/transactions': { id: 1 } } },
    async () => {
      await last()
      await goOn()
    }
  ),
  entry('added', { answers: { 'POST /api/transactions': SAVED } }, async () => {
    const moved = { finished: Promise.resolve(), cancel: () => {} }
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }))
    HTMLElement.prototype.animate = () => moved as unknown as Animation
    await last()
    await goOn()
  }),
  entry('a category of another profile', { stale: 'categories' }, async () => {
    await last()
    await goOn()
  }),
  entry('an account of another profile', { stale: 'accounts' }, async () => {
    await last()
    await goOn()
  }),
]

const SCENES = [...PERIODS, ...ENTRIES]

setTheStage({ now: NOW })

afterEach(() => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate
})

describe('in English', () => {
  it.each(SCENES.map(([name]) => name))('%s', async (name) => {
    await play(SCENES, name)
    expect(words(await said())).toMatchSnapshot()
    strike()
  })
  it('what a period is called, and the arrows beside it', () => {
    const periods = [
      ...PRESETS.map((preset) => fromPill(preset, NOW)),
      ...[monthPeriod(2039, 11), yearPeriod(2039), days('2041-02-03', '2041-02-20')],
      ...[days('2040-12-20', '2041-01-05'), { mode: 'range', year: 2041 } as Period],
    ]
    expect(
      periods.map((period) => [label(period, NOW), stepLabel(period, -1), stepLabel(period, 1)])
    ).toMatchSnapshot()
    expect(periodPills(NOW)).toMatchSnapshot()
    expect([yearPill(2041, NOW), yearPill(2039, NOW)]).toMatchSnapshot()
    expect([
      monthSpanLabel({ from: '2041-02-01', to: '2041-02-28' }),
      monthSpanLabel({ from: '2040-03-01', to: '2041-02-28' }),
    ]).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [...['PROFILE-A', 'NOTE-A', 'CATEGORY-A', 'ACCOUNT-A', 'ACCOUNT-B']])

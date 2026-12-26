/**
 * The calendar of Bills, its wheel and the sheet of one item, in words: each sentence in English, and no
 * plain word left in the test language. What they do is held by recurringOrbit.test.tsx and the tests
 * of the page. Invented bills.
 */
import { describe, expect, it, vi } from 'vitest'
import { CATEGORY_COLORS } from '../../../../../shared/categoryColors'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  strike,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { setPeriod } from '../../../core/periodStore'
import { clusterRecurringItems } from '../clusterRecurringItems'
import RecurringCalendar from '../RecurringCalendar'
import RecurringDetailDrawer from '../RecurringDetailDrawer'
import RecurringOrbit from '../RecurringOrbit'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { RecurringRecord } from '../clusterRecurringItems'
import type { RecurringOrbitProps } from '../RecurringOrbit'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const TODAY = '2026-12-10'
const open = () => {
  const mine = { id: 1, name: 'PROFILE-A' }
  setProfiles([mine] as never)
  setCurrentProfile(mine as never)
  setPeriod({ mode: 'month', year: 2026, month: 11 } as never)
  setPage('bills')
}
const record = (id: number, more: Partial<RecurringRecord> = {}): RecurringRecord => ({
  ...{ id, name: `BILL-${id}`, amount: 10 * id, due_date: '2026-12-28', profile_id: 1 },
  ...{ next_due_date: '2026-12-28', frequency: 'monthly', paid: false, autopay: false },
  ...{ category_name: 'CAT-A', category_color: null, is_active: 1 },
  ...more,
})
const nothing = async () => {}

const charge = (id: number, more = {}) => ({
  ...{ id, name: `BILL-${id}`, amount: 10 * id, frequency: 'monthly', category_name: 'CAT-A' },
  ...{ date: '2026-12-15', paid: false, type: 'bill', is_overdue: false, ...more },
})
const MONTH = {
  ...{ year: 2026, month: 12, monthLabel: 'December 2026', firstDow: 2 },
  days: {
    // Paid just now, so what was read still calls it late.
    5: [
      charge(1, { paid: true, is_overdue: true }),
      charge(2, { category_name: '', is_overdue: true }),
    ],
    15: [charge(3, { category_name: '', type: 'subscription' })],
    28: [charge(4)],
  },
  summary: { totalAmount: 100, paidAmount: 10, billCount: 4 },
}
const ALL = [
  record(1, { paid: true, next_due_date: '2027-01-05' }),
  record(2, { next_due_date: '2026-12-05' }),
  record(3, { next_due_date: '2026-12-15' }),
  record(4),
]
const calendar = (
  name: string,
  { full = true, answer = MONTH as Answer, paying = [] as number[] } = {},
  then?: () => Promise<unknown>
): Scene => [
  name,
  {
    'GET /api/bills/calendar?year=2026&month=12': answer,
    'GET /api/bills/calendar?year=2027&month=1': 'waits',
  },
  async () => {
    open()
    await draw(() => (
      <RecurringCalendar
        fullView={full}
        bills={ALL}
        soonestItemId={3}
        markingPaid={() => new Set(paying)}
        onMarkPaid={nothing}
        onOpenItem={() => {}}
        monthlyPaceTotal={100}
      />
    ))
    await settle()
    await then?.()
    await settle()
  },
]
const CALENDAR: readonly Scene[] = [
  calendar('a month'),
  calendar('a month beside the wheel', { full: false }),
  calendar('a month that is still read', { answer: 'waits' }),
  calendar('the next month, still being read', {}, () => press('cal-next-month')),
  calendar('a day with a bill that is late', { paying: [1] }, () => press('cal-day-5')),
  calendar('a day with one subscription, being paid', { paying: [3] }, () => press('cal-day-15')),
]

const many = Array.from({ length: 12 }, (_, at) => record(20 + at, { category_name: 'CAT-B' }))
const wheel = (
  name: string,
  records: readonly RecurringRecord[],
  more: Partial<RecurringOrbitProps> = {},
  then?: () => Promise<unknown>
): Scene => [
  name,
  {},
  async () => {
    open()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, 620, 620)
    )
    await draw(() => (
      <RecurringOrbit
        model={clusterRecurringItems([...records], TODAY)}
        lockedClusterId={null}
        onLockCluster={() => {}}
        onOpenItem={() => {}}
        today={TODAY}
        {...more}
      />
    ))
    await settle()
    await then?.()
    await settle()
  },
]
const WHEEL: readonly Scene[] = [
  wheel('two categories', [record(1), ...many]),
  wheel('one bill', [record(1)]),
  wheel('one bill, paid', [record(1, { paid: true, next_due_date: '2027-06-28' })]),
  wheel('a category to colour', [record(1, { category_color: CATEGORY_COLORS[2].color })], {
    painting: true,
    onPaint: () => {},
  }),
]

const sheet = (
  name: string,
  item: Partial<RecurringRecord>,
  answer: Answer = {},
  then?: () => Promise<unknown>
): Scene => [
  name,
  { 'GET /api/bills/1': answer },
  async () => {
    open()
    await draw(() => (
      <RecurringDetailDrawer
        item={record(1, item)}
        markingPaid={() => new Set(name.endsWith('being paid') ? [1] : [])}
        returnFocusTo={() => null}
        onClose={() => {}}
        onMarkPaid={nothing}
        onTogglePause={nothing}
        onEdit={() => {}}
        onDelete={nothing}
      />
    ))
    await settle()
    await then?.()
    await settle()
  },
]
/** What is rare about an item is behind the three dots. */
const openMenu = () => click('[data-test-id="recurring-detail-drawer"] [aria-haspopup="menu"]')
const latest_payment = { id: 91, kind: 'outside', paid_date: '2026-12-08' }
const SHEET: readonly Scene[] = [
  sheet('an item due soon', { next_due_date: '2026-12-11' }),
  sheet('an item that is paused', { is_active: 0 }),
  sheet('an item paid outside the app', { paid: true }, { id: 1, latest_payment }),
  sheet('an item paid, with nothing on how', { paid: true }, { id: 1 }),
  sheet('a subscription by the year, on autopay', {
    ...{ type: 'subscription', frequency: 'yearly', autopay: true },
  }),
  sheet('an item being paid', {}),
  sheet('what an item has in its menu', {}, {}, openMenu),
  sheet('an item about to be deleted', {}, {}, async () => {
    await openMenu()
    await press('drawer-delete-btn')
  }),
]

const SCENES = [...CALENDAR, ...WHEEL, ...SHEET]

setTheStage({ now: new Date(2026, 11, 10, 12) })

describe('in English', () => {
  it.each(SCENES.map(([name]) => name))('%s', async (name) => {
    await play(SCENES, name)
    expect(words(await said())).toMatchSnapshot()
    strike()
  })
  it('an item says its kind once, where its category is called the same', async () => {
    const kinds: string[][] = []
    for (const [type, category_name] of [
      ['bill', 'Regular bills'],
      ['bill', 'Subscriptions'],
      ['subscription', 'Subscriptions'],
      ['subscription', 'regular bills'],
    ]) {
      await play([sheet('its kind', { type, category_name })], 'its kind')
      kinds.push(words(byId('recurring-detail-drawer')).slice(0, 4))
      strike()
    }
    expect(kinds).toMatchInlineSnapshot(`
      [
        [
          "BILL-1",
          "Regular bill",
          "More actions for BILL-1",
          "Close item details",
        ],
        [
          "BILL-1",
          "Subscriptions · Regular bill",
          "More actions for BILL-1",
          "Close item details",
        ],
        [
          "BILL-1",
          "Subscription",
          "More actions for BILL-1",
          "Close item details",
        ],
        [
          "BILL-1",
          "regular bills · Subscription",
          "More actions for BILL-1",
          "Close item details",
        ],
      ]
    `)
  })
  it('a colour is called what it was', () => {
    expect(CATEGORY_COLORS.map(({ name, color }) => `${name} ${color}`)).toEqual([
      ...['Rose #eb8d86', 'Amber #dd9b58', 'Sage #8bbb70', 'Blue #70b0f1', 'Violet #bc98e5'],
    ])
  })
})

noPlainWordIsLeft(SCENES, [
  ...['PROFILE-A', 'CAT-A', 'CAT-B'],
  ...Array.from({ length: 32 }, (_, at) => `BILL-${32 - at}`),
  // When an item is due and how often, in short: they move with the rest of Bills (clusterRecurringItems.ts).
  ...['Due in 18d', 'Due in 5d', '5d overdue', 'Paid until', '/mo'],
])

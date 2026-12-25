/**
 * Progress in words: the years with their prints, what is worth a look, the badges, the articles, and
 * what opens over the page. Each sentence in English, and no plain word left in the test language. What
 * the parts do is held by prints.test.tsx, badges.test.tsx, look.test.tsx and progressPage.test.tsx, and
 * the circles by circleTexts.test.tsx. Invented entries.
 */
import { createMemo } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { language } from '../../../../../shared/i18n/languages'
import { trackedMonthsOf } from '../../../../../shared/trackedMonths'
import {
  byId,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  words,
} from '../../../__tests__/scenes'
import { facts, viewOf } from '../../../core/__tests__/guidanceFixtures'
import { shareBadge } from '../../../core/achievements/shareCard'
import { setCurrentProfile } from '../../../core/appStore'
import { sharePrint } from '../../../core/prints/share'
import { toasts } from '../../../core/toastStore'
import Progress from '../../Progress'
import { printLine } from '../PrintSheet'
import type { Scene } from '../../../__tests__/scenes'

vi.mock('../../../core/prints/share', () => ({ sharePrint: vi.fn() }))
vi.mock('../../../core/achievements/shareCard', async (load) => ({
  ...(await load<object>()),
  shareBadge: vi.fn(),
}))
vi.mock('../../../core/guidance', () => ({
  useGuidance: () =>
    createMemo(() => {
      void language()
      return kept.waits ? null : viewOf(facts())
    }),
  takeAnswers: vi.fn(),
  readInputsAgain: vi.fn(),
}))
const kept = vi.hoisted(() => ({
  snapshot: null as unknown,
  unlocks: [] as { id: string; earnedOn: string; unlockedAt: string }[],
  streak: 0,
  dismissed: [] as string[],
  /** The circles are still being worked out. */
  waits: false,
}))
vi.mock('../../../core/achievementsStore', () => ({
  snapshot: () => kept.snapshot,
  evaluationFailure: () => null,
  unlocks: () => kept.unlocks,
  streak: () => kept.streak,
  dismissedAdvice: () => kept.dismissed,
  dismissAdvice: vi.fn(),
  restoreAdvice: vi.fn(),
}))

const PAY = 1
const RENT = 2
const FOOD = 3
const GONE = 9
const CATEGORIES = [
  { id: PAY, name: 'Allowance', type: 'income' },
  { id: RENT, name: 'Rent', type: 'expense' },
  { id: FOOD, name: 'Snacks', type: 'expense' },
]
type Entry = { date: string; type: string; amount: number; category_id: number | null }
const entry = (date: string, amount: number, category: number | null, type = 'expense'): Entry => ({
  ...{ date, type, amount },
  category_id: category,
})
/** Three entries a month: what came in, the rent and one shop. 100 kept where nothing else is said. */
const aMonth = (month: string, pay = 1000, shop = 400): Entry[] => [
  entry(`${month}-01`, pay, PAY, 'income'),
  entry(`${month}-02`, 500, RENT),
  entry(`${month}-10`, shop, FOOD),
]
const month = (year: number, m: number) => `${String(year)}-${String(m).padStart(2, '0')}`
const months = (year: number, from: number, to: number, pay?: number): Entry[] =>
  Array.from({ length: to - from + 1 }, (_, i) => aMonth(month(year, from + i), pay)).flat()

interface Given {
  entries?: Entry[]
  today?: string
  streak?: number
  badges?: [id: string, month: string][]
  /** Budgets, goals and bills. */
  plans?: Record<string, unknown[]>
  dismissed?: string[]
  shared?: boolean
  hash?: string
  wide?: boolean
  currency?: string
  then?: () => Promise<unknown>
}
const page = (name: string, given: Given): Scene => [
  name,
  {},
  async () => {
    const { entries = [], today = '2026-03-20' } = given
    localStorage.setItem('localCurrency', given.currency ?? 'EUR')
    setCurrentProfile({
      id: 1,
      name: 'Home',
      is_owner: !given.shared,
      role: given.shared ? 'viewer' : 'owner',
    } as never)
    kept.snapshot = {
      ...{ profileId: 1, transactions: entries, categories: CATEGORIES, today },
      ...{ budgets: [], goals: [], importLogs: [], loans: [], bills: [], ...given.plans },
      evaluation: {
        trackedMonths: trackedMonthsOf(
          entries.map(({ date }) => date),
          today
        ),
      },
    }
    kept.unlocks = (given.badges ?? []).map(([id, on]) => ({
      ...{ id, earnedOn: `${on}-01`, unlockedAt: '2026-01-01T00:00:00.000Z' },
    }))
    kept.streak = given.streak ?? 0
    kept.dismissed = given.dismissed ?? []
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(given.wide ? 1200 : 390)
    history.replaceState(null, '', given.hash ?? '#progress')
    await draw(() => <Progress />)
    // The page is drawn a part to a task, and a print's drawing comes a task after its sheet.
    await vi.waitFor(() => {
      expect(byId(kept.waits ? 'progress-circles' : 'badges-all')).not.toBeNull()
    })
    await settle()
    await given.then?.()
  },
]

const YEARS = [
  ...months(2023, 1, 12, 1100),
  ...months(2024, 1, 12, 800),
  ...months(2025, 1, 12),
  ...months(2026, 1, 2, 850),
]
const BADGES: [string, string][] = [
  ['first-entry', '2023-01'],
  ['a-year', '2023-12'],
]
const petal = (at: number) => () => {
  const petals = [...document.querySelectorAll('[data-test-id="prints-wedge"]')]
  petals[at].dispatchEvent(new MouseEvent('click', { bubbles: true }))
  return settle()
}
/**
 * A budget past its limit and one on its way there, two goals too slow, last month in the red, spending
 * without a budget, and an entry without a category.
 */
const LOOK: Given = {
  entries: [
    ...aMonth('2026-02', 700),
    entry('2026-03-03', 120, FOOD),
    entry('2026-03-04', 300, RENT),
    entry('2026-03-05', 40, null),
    entry('2026-03-06', 90, GONE),
  ],
  plans: {
    budgets: [
      [FOOD, 100],
      [RENT, 320],
    ].map(([category_id, amount]) => ({
      ...{ category_id, amount, period: 'monthly', start_date: '2026-03-01', end_date: null },
      created_at: '2026-03-01T00:00:00Z',
    })),
    goals: [
      {
        ...{ name: 'Beach house', target_amount: 5000, current_amount: 100 },
        ...{ deadline: '2026-08-31', created_at: '2025-03-01T00:00:00Z' },
      },
      {
        ...{ name: '', target_amount: 900, current_amount: 0 },
        ...{ deadline: '2026-04-30', created_at: '2025-03-01T00:00:00Z' },
      },
    ],
  },
  then: () => press('advice-toggle'),
}
const ENDING: Given = {
  entries: [...months(2026, 1, 2), entry('2026-03-03', 5, FOOD)],
  streak: 14,
}

const SCENES: readonly Scene[] = [
  page('several years', { entries: YEARS, streak: 38, badges: BADGES, wide: true }),
  page('what the line of years is', { entries: YEARS, then: () => press('progress-years-help') }),
  page('a print across two years', {
    entries: [...months(2025, 4, 12), ...months(2026, 1, 3)],
    ...{ today: '2026-04-05', streak: 1 },
  }),
  page('the same with room for its months', {
    entries: [...months(2025, 4, 12), ...months(2026, 1, 3)],
    ...{ today: '2026-04-05', streak: 1, wide: true },
  }),
  page('a year that lost money', { entries: months(2025, 1, 12, 800), today: '2026-01-05' }),
  page('a year without a category', {
    entries: months(2025, 1, 12).map((one) => ({ ...one, category_id: GONE })),
    today: '2026-01-05',
  }),
  page('nothing yet', {}),
  page('a first print filling in', { entries: months(2025, 10, 12), today: '2026-01-05' }),
  page('nothing yet, shared', { shared: true }),
  page('worth a look', LOOK),
  page('worth a look, shared', { ...LOOK, shared: true }),
  page('a run of months about to end', { ...ENDING, today: '2026-03-28' }),
  page('the last day of it', { ...ENDING, today: '2026-03-31' }),
  page('nothing to look at', {
    entries: aMonth('2026-03'),
    dismissed: ['uncategorised:2026-03', 'unbudgeted-category:2:2026-03'],
  }),
  page('a print', { entries: YEARS, hash: '#progress/prints/2025-01' }),
  page('a print, one month read', {
    entries: YEARS,
    hash: '#progress/prints/2024-01',
    then: petal(2),
  }),
  page('a print, a month that kept money', {
    ...{ entries: YEARS, hash: '#progress/prints/2023-01', then: petal(2) },
  }),
  page('a print in letters', { entries: YEARS, hash: '#progress/prints/2025-01', currency: 'HUF' }),
  page('the next print, begun', { entries: YEARS, hash: '#progress/prints/next' }),
  page('the next print, on its way', {
    ...{ entries: [...YEARS, ...aMonth('2026-03')], hash: '#progress/prints/next' },
  }),
  page('the next print, not begun', {
    entries: months(2025, 1, 12),
    ...{ today: '2026-01-05', hash: '#progress/prints/next' },
  }),
  page('the next print, after a gap', {
    entries: [...months(2024, 1, 12), entry('2025-01-05', 5, FOOD)],
    ...{ today: '2025-03-05', hash: '#progress/prints/next' },
  }),
  page('the first print, stopped', {
    entries: [...months(2025, 1, 6), entry('2025-07-05', 5, FOOD)],
    ...{ today: '2025-09-05', hash: '#progress/prints/next' },
  }),
  page('the first print, stopped by a month with nothing', {
    entries: months(2025, 1, 6),
    ...{ today: '2025-09-05', hash: '#progress/prints/next' },
  }),
  page('the first print, before it starts', { hash: '#progress/prints/next' }),
  page('a year in review', { entries: YEARS, hash: '#progress/year/2026' }),
  page('a year in review that kept money', { entries: YEARS, hash: '#progress/year/2025' }),
  page('all badges', { badges: BADGES, hash: '#progress/badges' }),
  page('a badge', { badges: BADGES, hash: '#progress/badges/a-year' }),
  page('a badge there is none of', { hash: '#progress/badges/no-such-badge' }),
  page('a badge not earned yet', { hash: '#progress/badges/first-budget' }),
  page('a badge some months away', { streak: 4, hash: '#progress/badges/half-a-year' }),
  page('a badge one month away', { streak: 5, hash: '#progress/badges/half-a-year' }),
  page('a print saved', {
    entries: YEARS,
    then: async () => {
      vi.mocked(sharePrint).mockResolvedValue('downloaded')
      await press('prints-share')
    },
  }),
  page('a print that would not be drawn', {
    entries: YEARS,
    then: async () => {
      vi.mocked(sharePrint).mockRejectedValue(new Error('no'))
      await press('prints-share')
    },
  }),
  page('a badge saved', {
    ...{ badges: BADGES, hash: '#progress/badges/a-year' },
    then: async () => {
      vi.mocked(shareBadge).mockResolvedValue('downloaded')
      await press('badge-share')
    },
  }),
  page('a badge that would not be drawn', {
    ...{ badges: BADGES, hash: '#progress/badges/a-year' },
    then: async () => {
      vi.mocked(shareBadge).mockRejectedValue(new Error('no'))
      await press('badge-share')
    },
  }),
]

setTheStage({ now: new Date('2026-03-20T09:00:00') })
beforeEach(() => {
  kept.waits = false
  // jsdom has neither.
  vi.stubGlobal('matchMedia', (media: string) => ({
    ...{ matches: false, media, onchange: null },
    ...{ addEventListener: () => {}, removeEventListener: () => {} },
  }))
  Element.prototype.scrollIntoView = vi.fn()
})

noPlainWordIsLeft(SCENES, ['Home', 'Allowance', 'Rent', 'Snacks', 'Beach house', 'EUR', 'HUF'])

const PARTS = {
  years: 'progress-prints',
  line: 'progress-years',
  look: 'advice',
  badges: 'progress-badges',
  articles: 'progress-articles',
  print: 'print-view',
  year: 'review-view',
  album: 'badge-album',
  badge: 'badge-view',
} as const

/** What a part says in a scene. A table of months keeps its head and its first month. */
async function says(name: string, part: keyof typeof PARTS) {
  await play(SCENES, name)
  const shown = byId(PARTS[part]).cloneNode(true) as HTMLElement
  for (const row of [...shown.querySelectorAll('tbody tr')].slice(1)) row.remove()
  return words(shown)
}

/** What the (i) with this name says, by its own panel: one that was open before may still be there. */
const behind = async (button: string) => {
  await press(button)
  return byId(`${button}-panel`).textContent
}

describe('the years', () => {
  it('a year on its print, and the one running', async () => {
    expect(await says('several years', 'years')).toMatchInlineSnapshot(`
      [
        "2025",
        "About prints",
        "Share the print for 2025",
        "Open the print for 2025",
        "€1,200",
        "kept of €12,000",
        "Spent",
        "€10,800",
        "Best month",
        "January, €100 kept",
        "Top category",
        "Rent, €6,000",
        "2026 so far",
        "€100 more out than in",
      ]
    `)
  })
  it('the line of what each year kept', async () => {
    expect(await says('several years', 'line')).toMatchInlineSnapshot(`
      [
        "Kept each year",
        "About this line",
        "38 months in a row",
        "Year",
        "2023",
        "2025",
        "2024",
        "€1,200 more out than in",
      ]
    `)
    expect(one('[data-test-id="progress-years"] input').getAttribute('aria-valuetext')).toBe(
      '2024, €1,200 more out than in'
    )
  })
  it('a print across two years, short on a phone and in full where there is room', async () => {
    expect(await says('a print across two years', 'years')).toMatchInlineSnapshot(`
      [
        "Apr 2025 to Mar 2026",
        "About prints",
        "Share the print for April 2025 to March 2026",
        "Open the print for April 2025 to March 2026",
        "€1,200",
        "kept of €12,000",
        "Spent",
        "€10,800",
        "Best month",
        "April 2025, €100 kept",
        "Top category",
        "Rent, €6,000",
        "Streak",
        "1 month in a row",
        "2026 so far",
        "€300 kept",
      ]
    `)
  })
  it('its title where there is room', async () => {
    expect((await says('the same with room for its months', 'years'))[0]).toBe(
      'April 2025 to March 2026'
    )
  })
  it('a year that lost money', async () => {
    expect(await says('a year that lost money', 'years')).toMatchInlineSnapshot(`
      [
        "2025",
        "About prints",
        "Share the print for 2025",
        "Open the print for 2025",
        "€1,200",
        "more out than in",
        "Came in",
        "€9,600",
        "Spent",
        "€10,800",
        "Top category",
        "Rent, €6,000",
        "Streak",
        "Start a streak",
      ]
    `)
  })
  it('spending without a category', async () => {
    expect(await says('a year without a category', 'years')).toContain('Uncategorised, €10,800')
  })
  it('before the first print', async () => {
    expect(await says('nothing yet', 'years')).toEqual([
      ...['Your first print', '0 of 12 months', 'About prints'],
    ])
  })
  it('the first print while it fills in', async () => {
    expect(await says('a first print filling in', 'years')).toMatchInlineSnapshot(`
      [
        "Your first print",
        "3 of 12 months",
        "About prints",
        "€300",
        "kept of €3,000",
        "Spent",
        "€2,700",
        "Best month",
        "October 2025, €100 kept",
        "Top category",
        "Rent, €1,500",
        "Streak",
        "Start a streak",
      ]
    `)
  })
  const PRINT =
    'One print for every twelve months in a row. Read it like a clock, from the top: one petal for each month, longer the more that month spent. The woven band swells where a month kept money and turns copper where it spent more than came in. Only the shape of your year is on a print.'
  it('what stands behind each (i)', async () => {
    await play(SCENES, 'several years')
    expect(await behind('prints-info')).toBe(PRINT)
    expect(await behind('progress-years-help')).toBe(
      'What came in, less what went out. A month counts once it holds three entries.'
    )
    expect(await behind('badges-info')).toBe(
      "Badges are worked out from this profile's data, on this device. Nothing leaves it unless you tap Share."
    )
  })
  it('what stands behind the (i) of the first print', async () => {
    await play(SCENES, 'nothing yet')
    expect(await behind('prints-info')).toBe(PRINT)
  })
})

describe('worth a look', () => {
  it('a goal, two budgets, a month in the red and what has no category or budget', async () => {
    expect(await says('worth a look', 'look')).toMatchInlineSnapshot(`
      [
        "Worth a look",
        "Beach house",
        "of €980 a month",
        "€8",
        "Set to miss August 2026",
        "€4,900 to go in 5 months.",
        "Savings Goals",
        "Counts toward Breathing room",
        "Breathing room",
        "Dismiss: Beach house will miss its date",
        "Dismiss",
        "a savings goal",
        "of €900 a month",
        "€0",
        "Set to miss April 2026",
        "€900 to go in 1 month.",
        "Savings Goals",
        "Counts toward Breathing room",
        "Breathing room",
        "Dismiss: a savings goal will miss its date",
        "Dismiss",
        "Rent",
        "of €320",
        "€300",
        "On course for €465,",
        "€145 over",
        "€20 left for 11 days.",
        "Budgets",
        "Counts toward Paying your way",
        "Paying your way",
        "Dismiss: Rent is running hot",
        "Dismiss",
        "Snacks",
        "of €100",
        "€120",
        "€20 over",
        "11 days of March to go.",
        "Budgets",
        "Counts toward Paying your way",
        "Paying your way",
        "Dismiss: Snacks is over budget",
        "Dismiss",
        "February 2026",
        "more out than in",
        "€200",
        "€700 came in, €900 was spent",
        "A month in the red breaks a saving streak.",
        "A month in the red",
        "(lesson, opens in a new tab)",
        "Analytics",
        "Counts toward Paying your way",
        "Paying your way",
        "Dismiss: February 2026 spent more than it earned",
        "Dismiss",
        "an uncategorised category",
        "€90",
        "No budget yet",
        "Your biggest spending without a budget.",
        "Budgets",
        "Counts toward Paying your way",
        "Paying your way",
        "Dismiss: an uncategorised category has no budget",
        "Dismiss",
        "No category",
        "1 entry",
        "March 2026",
        "Categorise it and this month counts toward "Named everything".",
        "Transactions",
        "Counts toward Clear picture",
        "Clear picture",
        "Dismiss: One entry has no category",
        "Dismiss",
        "Show fewer",
      ]
    `)
  })
  it('a run of months about to end', async () => {
    expect(await says('a run of months about to end', 'look')).toMatchInlineSnapshot(`
      [
        "Worth a look",
        "14 months in a row",
        "to go",
        "2 entries",
        "3 days left this month",
        "A month counts once it holds 3 entries, and this one is nearly over.",
        "Transactions",
        "Counts toward Clear picture",
        "Clear picture",
        "Dismiss: Your 14-month streak needs this month",
        "Dismiss",
        "Snacks",
        "€5",
        "No budget yet",
        "Your biggest spending without a budget.",
        "Budgets",
        "Counts toward Paying your way",
        "Paying your way",
        "Dismiss: Snacks has no budget",
        "Dismiss",
      ]
    `)
  })
  it('the last day of it', async () => {
    expect(await says('the last day of it', 'look')).toContain('Last day of the month')
  })
  it('nothing, with what was dismissed', async () => {
    expect(await says('nothing to look at', 'look')).toEqual([
      ...['Worth a look', 'Restore dismissed', 'Nothing needs your attention this month.'],
    ])
  })
})

/** What a sheet says above its table of months. */
const sheet = async (name: string, part: keyof typeof PARTS) => {
  const all = await says(name, part)
  return all.includes('Month by month') ? all.slice(0, all.indexOf('Month by month')) : all
}

describe('a print in its sheet', () => {
  it('with its months', async () => {
    expect(await says('a print', 'print')).toMatchInlineSnapshot(`
      [
        "Previous",
        "Print 3 of 3",
        "Next",
        "A seal of twelve petals in a woven band, January 2025 to December 2025. Every month spent about the same. Every month kept money or came out about even.",
        "2025",
        "Most kept in January, most spent in January.",
        "€1,200",
        "kept",
        "€10,800",
        "spent",
        "Month by month",
        "Month",
        "In",
        "Spent",
        "Kept",
        "Jan 2025",
        "€1,000",
        "€900",
        "€100",
        "Share",
      ]
    `)
  })
  it('one month of a year that lost money', async () => {
    expect(await sheet('a print, one month read', 'print')).toMatchInlineSnapshot(`
      [
        "Previous",
        "Print 2 of 3",
        "Next",
        "A seal of twelve petals in a woven band, January 2024 to December 2024. Every month spent about the same. The band turns copper for January 2024, February 2024, March 2024, April 2024, May 2024, June 2024, July 2024, August 2024, September 2024, October 2024, November 2024 and December 2024, which each spent more than came in.",
        "2024",
        "March 2024: €800 in, €900 spent, €100 more out than in",
        "€1,200",
        "more out than in",
        "€10,800",
        "spent",
      ]
    `)
  })
  it('a month that kept money', async () => {
    expect(await sheet('a print, a month that kept money', 'print')).toContain(
      'March 2023: €1,100 in, €900 spent, €200 kept'
    )
  })
  it('a currency in letters, said once over the table', async () => {
    expect(await says('a print in letters', 'print')).toContain('In HUF')
  })
  it('the next one, begun', async () => {
    expect(await sheet('the next print, begun', 'print')).toMatchInlineSnapshot(`
      [
        "Previous",
        "Next print",
        "Next",
        "A seal with 2 of its 12 petals so far, January 2026 to February 2026. Every month spent about the same. The band turns copper for January 2026 and February 2026, which each spent more than came in.",
        "Next print",
        "2 of 12 months. Ten more tracked months in a row finish it.",
        "€100",
        "more out than in",
        "€1,800",
        "spent",
      ]
    `)
  })
  it('the next one, with this month on it', async () => {
    expect(await sheet('the next print, on its way', 'print')).toMatchInlineSnapshot(`
      [
        "Previous",
        "Next print",
        "Next",
        "A seal with 3 of its 12 petals so far, January 2026 to March 2026. Every month spent about the same. The band turns copper for January 2026 and February 2026, which each spent more than came in.",
        "Next print",
        "3 of 12 months. Nine more tracked months in a row finish it.",
        "March 2026 is still running, so its petal can still change.",
        "€0",
        "kept",
        "€2,700",
        "spent",
      ]
    `)
  })
  it.each([
    ['the next print, not begun', 'Next print', 'Starts with January 2026.'],
    [
      'the next print, after a gap',
      'Next print',
      'Starts with your next tracked month. January 2025 has 1 entry; a month counts once it holds three.',
    ],
    [
      'the first print, stopped',
      'Your first print',
      '6 of 12 months, up to June 2025. July 2025 has 1 entry; a month counts once it holds three.',
    ],
    [
      'the first print, stopped by a month with nothing',
      'Your first print',
      '6 of 12 months, up to June 2025. July 2025 has no entries yet; a month counts once it holds three.',
    ],
    [
      'the first print, before it starts',
      'Your first print',
      'It fills in here, one petal for each month you track. A month counts once it holds three entries.',
    ],
  ])('%s', async (name, title, line) => {
    expect(await sheet(name, 'print')).toEqual(expect.arrayContaining([title, line]))
  })
  it('an empty plate', async () => {
    expect((await sheet('the first print, before it starts', 'print'))[0]).toBe(
      'An empty seal with twelve places, one for each month you track.'
    )
  })
})

describe('a year in review', () => {
  it('one that is running', async () => {
    expect(await says('a year in review', 'year')).toMatchInlineSnapshot(`
      [
        "Year in review",
        "2026",
        "€100",
        "more out than in",
        "Tracked months",
        "2",
        "Entries",
        "6",
        "Came in",
        "€1,700",
        "Spent",
        "€1,800",
        "Top category",
        "Rent, €1,000",
        "Month by month",
        "Month",
        "In",
        "Spent",
        "Kept",
        "Jan 2026",
        "€850",
        "€900",
        "-€50",
      ]
    `)
  })
  it('one that kept money', async () => {
    expect(await sheet('a year in review that kept money', 'year')).toMatchInlineSnapshot(`
      [
        "Year in review",
        "2025",
        "€1,200",
        "kept of €12,000",
        "Tracked months",
        "12",
        "Entries",
        "36",
        "Spent",
        "€10,800",
        "Best month",
        "January, €100 kept",
        "Top category",
        "Rent, €6,000",
      ]
    `)
  })
})

describe('the badges', () => {
  it('on the page', async () => {
    expect(await says('several years', 'badges')).toMatchInlineSnapshot(`
      [
        "Badges",
        "About badges",
        "A year, earned December 2023",
        "A year",
        "2023",
        "First entry, earned January 2023",
        "First entry",
        "2023",
        "2 of 34 earned",
      ]
    `)
  })
  it('all of them, by band', async () => {
    expect(await says('all badges', 'album')).toMatchInlineSnapshot(`
      [
        "2 of 34 badges",
        "Beginnings",
        "Beginnings",
        "1 of 6",
        "First entry, earned January 2023",
        "First entry",
        "First import, not earned yet",
        "First import",
        "First budget, not earned yet",
        "First budget",
        "Named everything, not earned yet",
        "Named everything",
        "A goal in sight, not earned yet",
        "A goal in sight",
        "A hundred entries, not earned yet",
        "A hundred entries",
        "Building",
        "Building",
        "0 of 11",
        "One month, not earned yet",
        "One month",
        "A quarter, not earned yet",
        "A quarter",
        "Saver x3, not earned yet",
        "Saver x3",
        "Held the line, not earned yet",
        "Held the line",
        "Goal reached, not earned yet",
        "Goal reached",
        "The comeback, not earned yet",
        "The comeback",
        "Clean sweep, not earned yet",
        "Clean sweep",
        "Reconciled, not earned yet",
        "Reconciled",
        "Ahead of plan, not earned yet",
        "Ahead of plan",
        "The full picture, not earned yet",
        "The full picture",
        "A thousand entries, not earned yet",
        "A thousand entries",
        "Mastery",
        "Mastery",
        "1 of 13",
        "A year, earned December 2023",
        "A year",
        "Half a year, not earned yet",
        "Half a year",
        "Saver x6, not earned yet",
        "Saver x6",
        "Two years, not earned yet",
        "Two years",
        "A perfect year, not earned yet",
        "A perfect year",
        "Six months under, not earned yet",
        "Six months under",
        "Rainy day, not earned yet",
        "Rainy day",
        "Debt free, not earned yet",
        "Debt free",
        "Every month of a year, not earned yet",
        "Every month of a year",
        "Three years, not earned yet",
        "Three years",
        "Five thousand entries, not earned yet",
        "Five thousand entries",
        "Ten thousand entries, not earned yet",
        "Ten thousand entries",
        "Own the stack, not earned yet",
        "Own the stack",
        "Legacy",
        "Legacy",
        "0 of 4",
        "Five years, not earned yet",
        "Five years",
        "Ten years, not earned yet",
        "Ten years",
        "Twenty years, not earned yet",
        "Twenty years",
        "Twenty thousand entries, not earned yet",
        "Twenty thousand entries",
      ]
    `)
  })
  it.each([
    ['a badge', ['A year', 'Twelve tracked months in a row.', 'Earned in December 2023', 'Share']],
    ['a badge not earned yet', ['First budget', 'One budget created.', 'Not earned yet']],
    [
      'a badge some months away',
      ['Half a year', 'Six tracked months in a row.', '2 more tracked months'],
    ],
    [
      'a badge one month away',
      ['Half a year', 'Six tracked months in a row.', '1 more tracked month'],
    ],
  ])('%s, in its sheet', async (name, sentences) => {
    expect((await says(name, 'badge')).slice(3)).toEqual(sentences)
  })
})

it('the articles', async () => {
  expect(await says('nothing yet', 'articles')).toMatchInlineSnapshot(`
    [
      "Articles",
      "What Token Circles is",
      "(opens in a new tab)",
      "Getting a year out of your bank",
      "Lesson",
      "(opens in a new tab)",
      "Why one month lies",
      "Lesson",
      "(opens in a new tab)",
      "A month in the red",
      "Lesson",
      "(opens in a new tab)",
      "Your first cushion",
      "Lesson",
      "(opens in a new tab)",
      "Debt or savings first",
      "Lesson",
      "(opens in a new tab)",
      "What your savings rate buys",
      "Lesson",
      "(opens in a new tab)",
      "When work becomes optional",
      "Lesson",
      "(opens in a new tab)",
      "Your number for enough",
      "Lesson",
      "(opens in a new tab)",
    ]
  `)
})

describe('the page to a screen reader', () => {
  const called = (part: string) => byId(part).getAttribute('aria-label')

  it('names its parts, and says where somebody stands', async () => {
    await play(SCENES, 'worth a look')
    expect(byId('progress-header').textContent?.trim()).toBe('Progress')
    expect(called('progress-circles')).toBe(`Your seven circles. ${viewOf(facts()).status.line}`)
    expect([called('advice'), called('progress-badges'), called('progress-articles')]).toEqual([
      'Worth a look',
      'Badges',
      'Articles',
    ])
    await play(SCENES, 'several years')
    expect(called('progress-years')).toBe('Kept each year')
    await play(SCENES, 'nothing yet')
    expect(called('progress-prints')).toBe('Your first print')
  })

  it('names the circles before it knows where somebody stands', async () => {
    kept.waits = true
    await play(SCENES, 'nothing yet')
    expect(called('progress-circles')).toBe('Your seven circles.')
  })

  it('counts the entries of a month on its row', async () => {
    await play(SCENES, 'a print')
    expect(byId('print-view').querySelector('tbody th')?.getAttribute('title')).toBe('3 entries')
  })
})

describe('what stands out on a print', () => {
  const slot = (kept: number, spent: number) => ({ kept, spent }) as never
  it.each([
    [[slot(1, 2), slot(3, 1)], 'Most kept in February, most spent in January.'],
    [[slot(0, 2), slot(0, 4)], 'Most spent in February.'],
    [[slot(3, 0), slot(1, 0)], 'Most kept in January.'],
    [[null], ''],
  ])('in words, %#', (slots, said) => {
    expect(printLine(slots, '2025-01')).toBe(said)
  })
})

describe('what a sheet is called', () => {
  it.each([
    ['the next print, begun', 'Next print'],
    ['the first print, before it starts', 'Your first print'],
    ['a year in review', '2026 in review'],
    ['all badges', 'Badges'],
    ['a badge', 'A year'],
    // One there is none of opens all of them.
    ['a badge there is none of', 'Badges'],
  ])('%s', async (scene, name) => {
    await play(SCENES, scene)
    expect(one('[role="dialog"]').getAttribute('aria-label')).toBe(name)
  })
})

describe('what is said once a picture is saved, or is not', () => {
  it.each([
    ['a print saved', 'Print saved as a PNG.'],
    ['a print that would not be drawn', 'Could not draw the print as an image.'],
    ['a badge saved', 'Share card saved as a PNG.'],
    ['a badge that would not be drawn', 'Could not build the share card.'],
  ])('%s', async (name, sentence) => {
    await play(SCENES, name)
    expect(toasts().map(({ message }) => message)).toEqual([sentence])
  })
})

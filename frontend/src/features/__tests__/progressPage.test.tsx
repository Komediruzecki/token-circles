import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'solid-js'
import type * as AppStoreModule from '../../core/appStore'

vi.mock('../../core/appStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AppStoreModule>()
  return { ...actual, setPage: vi.fn() }
})
// The circles have tests of their own (progressCircles.test.tsx); here they stand still.
vi.mock('../../core/guidance', async () => {
  const { facts, viewOf } = await import('../../core/__tests__/guidanceFixtures')
  const view = viewOf(facts())
  return { useGuidance: () => () => view, takeAnswers: vi.fn() }
})
const thisMonth = new Date().toISOString().slice(0, 7)
const today = new Date().toISOString().slice(0, 10)
const month = (m: string, n = 3, over: Record<string, unknown> = {}) =>
  Array.from({ length: n }, (_, i) => ({
    date: `${m}-0${3 + i}`,
    type: 'expense',
    amount: 60,
    category_id: 1,
    ...over,
  }))

vi.mock('../../core/achievementsStore', () => ({
  evaluationFailure: () => null,
  snapshot: () => ({
    transactions: [
      ...(globalThis as never as { __snap: { transactions: unknown[] } }).__snap.transactions,
    ],
    budgets: [
      {
        category_id: 1,
        amount: 100,
        period: 'monthly',
        start_date: `${(globalThis as never as { __snap: { month: string } }).__snap.month}-01`,
        end_date: null,
        created_at: '2020-01-01T00:00:00Z',
      },
    ],
    goals: [],
    importLogs: [],
    categories: [{ id: 1, name: 'Food' }],
    bills: [],
    evaluation: {
      earned: [],
      streak: (globalThis as never as { __snap: { streak?: number } }).__snap.streak ?? 2,
      trackedMonths: (globalThis as never as { __snap: { month: string; tracked?: string[] } })
        .__snap.tracked ?? [(globalThis as never as { __snap: { month: string } }).__snap.month],
    },
    today: (globalThis as never as { __snap: { today: string } }).__snap.today,
  }),
  unlocks: () => [
    { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-08-01T00:00:00.000Z' },
  ],
  streak: () => (globalThis as never as { __snap: { streak?: number } }).__snap.streak ?? 2,
  // A test that needs dismissals to take effect puts a signal on globalThis.__dismissed.
  dismissedAdvice: () =>
    (globalThis as never as { __dismissed?: () => string[] }).__dismissed?.() ?? [],
  dismissAdvice: vi.fn(async (id: string) => {
    ;(globalThis as never as { __dismiss?: (id: string) => void }).__dismiss?.(id)
  }),
  restoreAdvice: vi.fn(),
}))

;(globalThis as never as { __snap: Record<string, unknown> }).__snap = {
  month: thisMonth,
  today,
  transactions: [
    ...month(thisMonth),
    { date: `${thisMonth}-19`, type: 'expense', amount: 5, category_id: null },
  ],
}

import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { dismissAdvice } from '../../core/achievementsStore'
import { setCurrentProfile, setPage } from '../../core/appStore'
import Progress from '../Progress'

let host: HTMLDivElement
beforeEach(() => {
  // jsdom has no matchMedia, and the header asks it how wide the window is.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
})
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
  setCurrentProfile(null)
})
/** The page once all of it is drawn, which takes a few tasks. */
const mount = async (el: () => JSX.Element): Promise<HTMLDivElement> => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="badges-all"]')).not.toBeNull()
  })
  return host
}

describe('Progress page', () => {
  it('shows the year so far, the newest badges and the way to all of them', async () => {
    const c = await mount(() => <Progress />)
    expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe(
      '2 months in a row'
    )
    const badges = c.querySelector('[data-test-id="progress-badges"]')!
    expect(
      [...badges.querySelectorAll<HTMLAnchorElement>('[data-badge]')].map((a) => [
        a.textContent,
        a.getAttribute('aria-label'),
        a.getAttribute('href'),
      ])
    ).toEqual([
      ['1First entry2026', 'First entry, earned July 2026', '#progress/badges/first-entry'],
    ])
    const all = badges.querySelector('[data-test-id="badges-all"]')!
    expect(all.textContent).toBe(`1 of ${ACHIEVEMENTS.length} earned`)
    expect(all.getAttribute('href')).toBe('#progress/badges')
    // What a badge is made from is behind the (i).
    expect(c.textContent).not.toContain('Nothing leaves it')
    badges.querySelector<HTMLElement>('[data-test-id="badges-info"]')!.click()
    expect(document.querySelector('[role="tooltip"]')!.textContent).toContain('Nothing leaves it')
  })

  it('ends with the articles', async () => {
    const c = await mount(() => <Progress />)
    const sections = [...c.querySelectorAll('section')].map((s) => s.dataset.testId)
    expect(sections.slice(-2)).toEqual(['progress-badges', 'progress-articles'])
  })

  it('says what the badge rail says when no streak is running', async () => {
    const snap = (globalThis as never as { __snap: { streak?: number } }).__snap
    snap.streak = 0
    try {
      const c = await mount(() => <Progress />)
      expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe(
        'Start a streak'
      )
    } finally {
      delete snap.streak
    }
  })

  it('builds advice from the snapshot and can dismiss a card', async () => {
    const c = await mount(() => <Progress />)
    const cards = [...c.querySelectorAll('[data-advice-card]')]
    expect(cards.length).toBeGreaterThan(0)
    expect(c.textContent).toContain('Food')
    ;(cards[0].querySelector('[aria-label^="Dismiss"]') as HTMLButtonElement).click()
    expect(vi.mocked(dismissAdvice)).toHaveBeenCalled()
  })

  it('shows advice money in whole units of the base currency', async () => {
    localStorage.setItem('localCurrency', 'EUR')
    const c = await mount(() => <Progress />)
    const food = c.querySelector('[data-advice^="budget-drift"]')!
    // Three entries of 60 against Food's budget of 100.
    expect(food.querySelector('summary')!.textContent).toBe('Food€180 of €100 €80 over')
  })

  it('shows three cards of advice and keeps the rest behind a button', async () => {
    const snap = (globalThis as never as { __snap: { transactions: unknown[] } }).__snap
    const before = snap.transactions
    const d = new Date(`${thisMonth}-15T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - 1)
    const lastMonth = d.toISOString().slice(0, 7)
    // Four things to say: Food over budget, last month in the red, a category with no budget,
    // and an entry with no category.
    snap.transactions = [
      ...before,
      ...month(lastMonth, 3, { amount: 900 }),
      { date: `${thisMonth}-20`, type: 'expense', amount: 40, category_id: 2 },
    ]
    try {
      const c = await mount(() => <Progress />)
      expect(c.querySelectorAll('[data-advice-card]')).toHaveLength(3)
      const toggle = c.querySelector('[data-test-id="advice-toggle"]') as HTMLButtonElement
      expect(toggle.textContent).toBe('Show 1 more')
      toggle.click()
      expect(c.querySelectorAll('[data-advice-card]')).toHaveLength(4)
    } finally {
      snap.transactions = before
    }
  })

  it('says nothing about the month before there is an entry to look at', async () => {
    const snap = (globalThis as never as { __snap: { transactions: unknown[]; streak?: number } })
      .__snap
    const before = snap.transactions
    snap.transactions = []
    // No entries, no months in a row: with some, the month's last days would ask for this one.
    snap.streak = 0
    try {
      const c = await mount(() => <Progress />)
      expect(c.textContent).not.toContain('Nothing needs your attention')
      expect(c.querySelector('[data-test-id="advice"]')).toBeNull()
    } finally {
      snap.transactions = before
      delete snap.streak
    }
  })

  it('moves focus to the empty note when the last card is dismissed', async () => {
    const g = globalThis as never as {
      __dismissed?: () => string[]
      __dismiss?: (id: string) => void
    }
    const [dismissed, setDismissed] = createSignal<string[]>([])
    g.__dismissed = dismissed
    g.__dismiss = (id) => setDismissed((d) => [...d, id])
    try {
      const c = await mount(() => <Progress />)
      let button: HTMLButtonElement | null
      while ((button = c.querySelector('[data-advice-card] [aria-label^="Dismiss"]'))) {
        button.focus()
        button.click()
        await Promise.resolve()
      }
      const empty = c.querySelector('[data-test-id="advice-empty"]')!
      expect(document.activeElement).toBe(empty)
    } finally {
      delete g.__dismissed
      delete g.__dismiss
    }
  })

  it('sends a card link to the page it names', async () => {
    const c = await mount(() => <Progress />)
    const link = [...c.querySelectorAll('[data-advice-card] button')].find(
      (b) => b.textContent === 'Budgets'
    ) as HTMLButtonElement
    link.click()
    expect(vi.mocked(setPage)).toHaveBeenCalledWith('budgets')
  })

  it('hides streak nudges, write-actionable advice, and dismiss/restore controls on View only', async () => {
    const g = globalThis as never as {
      __snap: Record<string, unknown>
      __dismissed?: () => string[]
    }
    const before = { ...g.__snap }
    g.__snap.streak = 0
    g.__dismissed = () => ['some-old-card']
    setCurrentProfile({
      id: 2,
      name: 'Robin Sample',
      created_at: '2026-01-01T00:00:00.000Z',
      visibility: 'household_view',
      is_owner: false,
    })
    try {
      const c = await mount(() => <Progress />)
      expect(c.querySelector('[data-test-id="progress-next-step"]')).toBeNull()
      expect(c.querySelector('[data-test-id="next-step-card"]')).toBeNull()
      expect(c.querySelector('a[href="#import"]')).toBeNull()
      expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe('No streak yet')
      expect(c.textContent).not.toContain('Start a streak')
      expect(c.querySelector('[data-advice^="uncategorised"]')).toBeNull()
      expect(c.textContent).not.toContain('Restore dismissed')
      expect(c.querySelectorAll('[data-dismiss]')).toHaveLength(0)
      // Advice that only observes, like a budget past its limit, and the circles are still there.
      expect(c.querySelector('[data-advice^="budget-drift"]')!.textContent).toContain('Food')
      expect(c.querySelector('[data-test-id="progress-circles"]')).not.toBeNull()
    } finally {
      for (const key of Object.keys(g.__snap)) delete g.__snap[key]
      Object.assign(g.__snap, before)
      delete g.__dismissed
    }
  })
})

describe('#progress/prints', () => {
  /** jsdom has no scrollIntoView: each call is recorded by the id of what it scrolled to. */
  let scrolled: string[] = []
  beforeEach(() => {
    scrolled = []
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id)
    }
  })
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView
    window.location.hash = ''
    vi.useRealTimers()
  })

  it('opens the page scrolled to its Prints section, and goes back there when asked again', async () => {
    window.location.hash = '#progress/prints'
    // The address's own hashchange fires a task later; let it pass before the page mounts.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const whole = mount(() => <Progress />)
    // At once, and again when what is over them stands and they are drawn.
    expect(scrolled).toEqual(['progress-sec-prints'])
    await whole
    await vi.waitFor(() => {
      expect(scrolled).toEqual(['progress-sec-prints', 'progress-sec-prints'])
    })
    vi.useFakeTimers()
    scrolled = []
    // Asked again from a toast while there: the page is told again and scrolls back.
    vi.advanceTimersByTime(5000)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(scrolled).toEqual(['progress-sec-prints'])
  })

  it('leaves the page where it is on its plain address', async () => {
    window.location.hash = '#progress'
    await mount(() => <Progress />)
    expect(scrolled).toEqual([])
  })
})

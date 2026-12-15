import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'solid-js'
import type * as AppStoreModule from '../../core/appStore'

vi.mock('../../core/appStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AppStoreModule>()
  return { ...actual, setPage: vi.fn() }
})
// The circles have tests of their own (progressCircles.test.tsx); here they are not worked out yet.
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))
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
      streak: 2,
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
import { addMonths } from '../../core/achievements/months'
import { dismissAdvice } from '../../core/achievementsStore'
import { setCurrentProfile, setPage } from '../../core/appStore'
import Progress from '../Progress'

let host: HTMLDivElement
beforeEach(() => {
  // jsdom has no matchMedia, and the OrbitalDivider between sections asks it about
  // prefers-reduced-motion the moment it mounts.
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
const mount = (el: () => JSX.Element): HTMLDivElement => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  return host
}

describe('Progress page', () => {
  it('shows the record over twelve months, the badges and the year in review', () => {
    const c = mount(() => <Progress />)
    expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe(
      '2 months in a row'
    )
    expect(c.querySelectorAll('[data-month-cell]')).toHaveLength(12)
    expect(c.querySelectorAll('[data-month-cell][data-tracked="true"]')).toHaveLength(1)
    // Every badge in the set, however many that is: the gallery renders all four bands. Scoped
    // past the timeline, which draws a medallion of its own for each badge already earned.
    const gallery = c.querySelector('[aria-label="Every badge"]')!
    expect(gallery.querySelectorAll('[data-band]')).toHaveLength(ACHIEVEMENTS.length)
    expect(gallery.querySelectorAll('[data-lit="true"]')).toHaveLength(1)
    // The one earned badge appears on the timeline too, dated to the month it was earned.
    const timeline = c.querySelector('[data-test-id="badge-timeline"]')!
    expect(timeline.querySelectorAll('[data-timeline-stop]')).toHaveLength(1)
    // The five section headings are the brand's orbit dividers, not plain rules, in page order.
    expect(
      [...c.querySelectorAll('[data-test-id^="progress-divider-"]')].map((d) =>
        d.getAttribute('data-test-id')
      )
    ).toEqual([
      'progress-divider-circles',
      'progress-divider-advice',
      'progress-divider-prints',
      'progress-divider-earned',
      'progress-divider-badges',
    ])
    expect(c.textContent).toContain('Year in review')
    expect(c.textContent).toContain('Nothing leaves it')
  })

  it('says what the badge rail says when no streak is running', () => {
    const snap = (globalThis as never as { __snap: { streak?: number } }).__snap
    snap.streak = 0
    try {
      const c = mount(() => <Progress />)
      expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe(
        'Start a streak'
      )
    } finally {
      delete snap.streak
    }
  })

  it('ends the strip last month while this one is not tracked, so the run it counts is lit', () => {
    // Twelve full months and nothing tracked this month: "12 months in a row" over 12 lit tiles.
    const snap = (globalThis as never as { __snap: Record<string, unknown> }).__snap
    const before = { ...snap }
    const year = Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, -1 - i))
    Object.assign(snap, { tracked: year, streak: 12 })
    try {
      const c = mount(() => <Progress />)
      expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe(
        '12 months in a row'
      )
      const cells = [...c.querySelectorAll('[data-month-cell]')]
      expect(cells).toHaveLength(12)
      expect(c.querySelectorAll('[data-month-cell][data-tracked="true"]')).toHaveLength(12)
      expect(cells.at(-1)!.getAttribute('data-month')).toBe(addMonths(thisMonth, -1))
    } finally {
      for (const key of Object.keys(snap)) delete snap[key]
      Object.assign(snap, before)
    }
  })

  it('ends the strip this month once this month is tracked', () => {
    const c = mount(() => <Progress />)
    const cells = [...c.querySelectorAll('[data-month-cell]')]
    expect(cells.at(-1)!.getAttribute('data-month')).toBe(thisMonth)
  })

  it('builds advice from the snapshot and can dismiss a card', () => {
    const c = mount(() => <Progress />)
    const cards = [...c.querySelectorAll('[data-advice-card]')]
    expect(cards.length).toBeGreaterThan(0)
    expect(c.textContent).toContain('Food')
    ;(cards[0].querySelector('.dismiss, [aria-label^="Dismiss"]') as HTMLButtonElement).click()
    expect(vi.mocked(dismissAdvice)).toHaveBeenCalled()
  })

  it('shows advice money in the base currency', () => {
    localStorage.setItem('localCurrency', 'EUR')
    const c = mount(() => <Progress />)
    const food = [...c.querySelectorAll('[data-advice-card]')].find((li) =>
      li.textContent!.includes('Food is over budget')
    )!
    // Three entries of 60 against Food's budget of 100.
    expect(food.textContent).toContain('€180.00 of €100.00')
  })

  it('shows three cards of advice and keeps the rest behind a button', () => {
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
      const c = mount(() => <Progress />)
      expect(c.querySelectorAll('[data-advice-card]')).toHaveLength(3)
      const toggle = c.querySelector('[data-test-id="advice-toggle"]') as HTMLButtonElement
      expect(toggle.textContent).toBe('Show 1 more')
      toggle.click()
      expect(c.querySelectorAll('[data-advice-card]')).toHaveLength(4)
    } finally {
      snap.transactions = before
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
      const c = mount(() => <Progress />)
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

  it('sends a card link to the page it names', () => {
    const c = mount(() => <Progress />)
    const link = [...c.querySelectorAll('[data-advice-card] button')].find(
      (b) => b.textContent === 'Budgets'
    ) as HTMLButtonElement
    link.click()
    expect(vi.mocked(setPage)).toHaveBeenCalledWith('budgets')
  })

  it('hides streak nudges, write-actionable advice, and dismiss/restore controls on View only', () => {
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
      const c = mount(() => <Progress />)
      expect(c.querySelector('[data-test-id="progress-next-step"]')).toBeNull()
      expect(c.querySelector('[data-test-id="next-step-card"]')).toBeNull()
      expect(c.querySelector('a[href="#import"]')).toBeNull()
      expect(c.querySelector('[data-test-id="progress-streak"]')!.textContent).toBe('No streak yet')
      expect(c.textContent).not.toContain('Start a streak')
      expect(c.textContent).not.toContain('One entry has no category')
      expect(c.textContent).not.toContain('Restore dismissed')
      expect(c.querySelectorAll('[data-dismiss]')).toHaveLength(0)
      // Observational advice like over-budget and the circles ledger still render cleanly.
      expect(c.textContent).toContain('Food is over budget')
      expect(c.querySelector('[data-test-id="circles-ledger"]')).not.toBeNull()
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
    vi.useFakeTimers()
    mount(() => <Progress />)
    expect(scrolled).toEqual(['progress-sec-prints'])
    // Asked again from a toast while there: the page is told again and scrolls back.
    vi.advanceTimersByTime(5000)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(scrolled).toEqual(['progress-sec-prints', 'progress-sec-prints'])
  })

  it('leaves the page where it is on its plain address', () => {
    window.location.hash = '#progress'
    mount(() => <Progress />)
    expect(scrolled).toEqual([])
  })
})

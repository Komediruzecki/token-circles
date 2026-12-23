/** Badges on Progress: the newest ones, the album of all by band, and one badge in its sheet. */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACHIEVEMENTS, BANDS } from '../../../core/achievements/definitions'
import { shareBadge } from '../../../core/achievements/shareCard'
import { addToast } from '../../../core/toastStore'
import Progress from '../../Progress'

const held = vi.hoisted(() => ({
  unlocks: [] as { id: string; earnedOn: string; unlockedAt: string }[],
  streak: 1,
}))
vi.mock('../../../core/achievements/shareCard', async (load) => ({
  ...(await load<object>()),
  shareBadge: vi.fn(),
}))
vi.mock('../../../core/toastStore', () => ({ addToast: vi.fn() }))
vi.mock('../../../core/guidance', async () => {
  const { facts, viewOf } = await import('../../../core/__tests__/guidanceFixtures')
  const view = viewOf(facts())
  return { useGuidance: () => () => view, takeAnswers: vi.fn() }
})
vi.mock('../../../core/achievementsStore', () => ({
  snapshot: () => ({
    transactions: [],
    budgets: [],
    goals: [],
    importLogs: [],
    categories: [],
    bills: [],
    evaluation: { earned: [], streak: 0, trackedMonths: [] },
    today: '2026-12-15',
  }),
  evaluationFailure: () => null,
  unlocks: () => held.unlocks,
  streak: () => held.streak,
  dismissedAdvice: () => [],
  dismissAdvice: vi.fn(),
  restoreAdvice: vi.fn(),
}))

const earned = (id: string, month: string) => ({
  id,
  earnedOn: `${month}-01`,
  unlockedAt: '2026-08-01T00:00:00.000Z',
})

let host: HTMLDivElement
let dispose: (() => void) | undefined
beforeEach(() => {
  history.replaceState(null, '', '#progress')
  // jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn()
  held.unlocks = [
    earned('first-entry', '2024-03'),
    earned('one-month', '2024-03'),
    earned('first-budget', '2026-07'),
  ]
  held.streak = 1
  vi.mocked(addToast).mockClear()
  vi.mocked(shareBadge).mockReset()
})
afterEach(() => {
  dispose?.()
  host?.remove()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})
const mount = () => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <Progress />, host)
  return host
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
/** The page once all of it is drawn, which takes a few tasks. */
const drawn = async () => {
  const c = mount()
  await vi.waitFor(() => {
    expect(q('[data-test-id="badges-all"]', c)).not.toBeNull()
  })
  return c
}
const q = (sel: string, c: ParentNode = document) => c.querySelector<HTMLElement>(sel)!
const ids = (c: ParentNode) =>
  [...c.querySelectorAll<HTMLElement>('[data-badge]')].map((a) => a.dataset.badge)
const focused = (el: HTMLElement) =>
  vi.waitFor(() => {
    expect(document.activeElement).toBe(el)
  })

describe('the badges on the page', () => {
  it('puts the newest month first, and in a month the rarer one', async () => {
    const c = await drawn()
    expect(ids(q('[data-test-id="progress-badges"]', c))).toEqual([
      'first-budget',
      'one-month',
      'first-entry',
    ])
  })

  it('has no row of badges before the first one, and the way to all of them', async () => {
    held.unlocks = []
    const c = await drawn()
    expect(ids(c)).toEqual([])
    expect(q('[data-test-id="badges-all"]', c).textContent).toBe(
      `0 of ${ACHIEVEMENTS.length} earned`
    )
  })
})

describe('the album', () => {
  it('shows every badge once, by band, the earned ones first', async () => {
    mount()
    window.location.hash = '#progress/badges'
    await vi.waitFor(() => {
      expect(q('[data-test-id="badge-album"]')).not.toBeNull()
    })
    const album = q('[data-test-id="badge-album"]')
    expect(q('h2', album).textContent).toBe(`3 of ${ACHIEVEMENTS.length} badges`)
    expect([...album.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(
      Object.values(BANDS).map((band) => band.label)
    )
    expect(ids(album).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort())
    const beginnings = q('section', album)
    const states = [...beginnings.querySelectorAll<HTMLElement>('[data-badge]')].map(
      (a) => a.dataset.on
    )
    expect(states.slice(0, 2)).toEqual(['true', 'true'])
    expect(states.slice(2)).not.toContain('true')
    // A badge out of it takes the sheet over, and Back is at that badge again.
    const first = q('[data-badge="first-entry"]', album)
    first.focus()
    first.click()
    await vi.waitFor(() => {
      expect(q('[data-test-id="badge-view"]')?.dataset.badge).toBe('first-entry')
    })
    await focused(q('[data-test-id="progress-sheet"]'))
    q('[data-test-id="progress-sheet-close"]').click()
    await vi.waitFor(() => {
      expect(q('[data-test-id="badge-album"]')).not.toBeNull()
    })
    await focused(q('[data-test-id="badge-album"] [data-badge="first-entry"]'))
    expect(document.querySelectorAll('[data-test-id="progress-sheet"]')).toHaveLength(1)
  })

  it('opens for an address of no badge there is', () => {
    history.replaceState(null, '', '#progress/badges/no-such-badge')
    mount()
    expect(q('[data-test-id="badge-album"]')).not.toBeNull()
  })
})

describe('a badge in its sheet', () => {
  it('says what it is for and the month it was earned, and shares it', async () => {
    history.replaceState(null, '', '#progress/badges/first-budget')
    mount()
    const badge = ACHIEVEMENTS.find((a) => a.id === 'first-budget')!
    const view = q('[data-test-id="badge-view"]')
    expect(q('h2', view).textContent).toBe(badge.name)
    expect(view.textContent).toContain(badge.rule)
    expect(q('[data-test-id="badge-earned"]', view).textContent).toBe('Earned in July 2026')
    vi.mocked(shareBadge).mockResolvedValue('downloaded')
    q('[data-test-id="badge-share"]', view).click()
    await tick()
    expect(shareBadge).toHaveBeenCalledWith('first-budget')
    expect(addToast).toHaveBeenCalledWith('Share card saved as a PNG.', 'success', {
      channel: 'achievements',
    })
    vi.mocked(shareBadge).mockRejectedValue(new Error('no canvas'))
    q('[data-test-id="badge-share"]', view).click()
    await tick()
    expect(addToast).toHaveBeenLastCalledWith('Could not build the share card.', 'error', {
      channel: 'achievements',
    })
  })

  it('says how many months are left to a streak badge, and offers no share', () => {
    history.replaceState(null, '', '#progress/badges/a-quarter')
    mount()
    const left = () => q('[data-test-id="badge-earned"]').textContent
    expect(left()).toBe('2 more tracked months')
    expect(q('[data-test-id="badge-share"]')).toBeNull()
  })

  it('pages through all of them in the order of the bands', () => {
    history.replaceState(null, '', `#progress/badges/${ACHIEVEMENTS[0].id}`)
    mount()
    const on = q('[data-test-id="sheet-next"]') as HTMLButtonElement
    const seen = [q('[data-test-id="badge-view"]').dataset.badge]
    const entries = history.length
    while (!on.disabled && seen.length < 100) {
      on.click()
      seen.push(q('[data-test-id="badge-view"]').dataset.badge)
    }
    expect(seen).toEqual(
      Object.keys(BANDS).flatMap((band) =>
        ACHIEVEMENTS.filter((a) => a.band === band).map((a) => a.id)
      )
    )
    expect(window.location.hash).toBe(`#progress/badges/${seen.at(-1)}`)
    expect(history.length).toBe(entries)
  })
})

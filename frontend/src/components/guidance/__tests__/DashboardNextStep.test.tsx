/**
 * Getting started's place on Dashboard (design.md 2.1): Getting started while its record is shown
 * and less than a year is on file, Your next step otherwise, and its place held until both are known.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { placeCircle } from '../../../../../shared/guidance/circles'
import { ledgerRows, ledgerStatus } from '../../../../../shared/guidance/ledger'
import { nextStepOf, nextStepOnceHidden } from '../../../../../shared/guidance/nextStep'
import { facts, words } from '../../../core/__tests__/guidanceFixtures'
import { setCurrentProfile } from '../../../core/appStore'
import { keepRoom, usualNextStep } from '../../../core/cardRoom'
import { takeAnswers } from '../../../core/guidance'
import { saveAnswers } from '../../../core/guidanceAnswers'
import {
  setShowTourSelection,
  setTourModalRequest,
  showTourSelection,
  tourModalRequest,
} from '../../../core/spotlightStore'
import DashboardNextStep from '../DashboardNextStep'
import NextStepCard from '../NextStepCard'
import type { GuidanceFacts } from '../../../../../shared/guidance/facts'
import type { OrientationStep } from '../../../../../shared/orientation'
import type { GuidanceView } from '../../../core/guidance'

const record = vi.hoisted(() => ({
  set: null as null | ((r: { hidden: boolean } | null) => void),
  setKnown: null as null | ((known: boolean) => void),
}))

vi.mock('../../../core/gettingStarted', async () => {
  const { createRoot, createSignal } = await import('solid-js')
  return createRoot(() => {
    const [value, setValue] = createSignal<{ hidden: boolean } | null>(null)
    const [known, setKnown] = createSignal(true)
    record.set = (r) => setValue(() => r)
    record.setKnown = setKnown
    return {
      gettingStartedRecord: value,
      gettingStartedKnown: known,
      loadGettingStarted: vi.fn(async () => null),
    }
  })
})
// The card itself has its own tests (GettingStarted.test.tsx); here only where it goes counts.
vi.mock('../../GettingStarted', () => ({
  GettingStartedCard: () => {
    const card = document.createElement('section')
    card.setAttribute('data-test-id', 'getting-started')
    return card
  },
}))
vi.mock('../../../core/achievementsStore', () => ({ refreshAchievements: vi.fn() }))
vi.mock('../../../core/guidance', () => ({ takeAnswers: vi.fn() }))
vi.mock('../../../core/guidanceAnswers', () => ({ saveAnswers: vi.fn() }))

const YEAR_STEP = {
  id: 'import-year',
  title: 'Import the rest of your year',
  reason: '7 of 12 months tracked.',
  link: { hash: '#import', label: 'Import' },
} as const
const SORT_STEP = {
  id: 'sort-uncategorised',
  title: 'Sort the 30 entries without a category',
  reason: 'They are left out of your averages.',
  link: { hash: '#transactions?uncategorised=1', label: 'Transactions' },
} as const

/** The view the store would answer for `f`. */
function viewOf(f: GuidanceFacts, orientation: OrientationStep[] = [YEAR_STEP]): GuidanceView {
  const placement = placeCircle(f, { freeMoney: false })
  const input = { placement, facts: f, orientation: f.firm ? null : orientation, words }
  return {
    nextOnceHidden: nextStepOnceHidden(input),
    profileId: 1,
    snapshot: {} as never,
    inputs: { profileId: 1, answers: {}, withdrawalRatePct: 4, currency: 'EUR', holdings: 0 },
    gate: false,
    language: 'en',
    region: { region: 'EU27', reason: 'fallback', via: null },
    facts: f,
    placement,
    rows: ledgerRows(placement, f, words),
    status: ledgerStatus(placement, f, words),
    next: nextStepOf(input),
    words,
  }
}

const YEAR = facts()
const SEVEN_MONTHS = facts({ firm: false, monthsInYear: 7 })

let host: HTMLDivElement
let dispose: (() => void) | undefined
let setView: (view: GuidanceView | null) => void
beforeEach(() => {
  record.set!(null)
  record.setKnown!(true)
})
afterEach(() => {
  dispose?.()
  host?.remove()
  setCurrentProfile(null)
  setShowTourSelection(false)
  setTourModalRequest(null)
  vi.mocked(saveAnswers).mockReset()
  vi.mocked(takeAnswers).mockReset()
})

async function mount(
  view: GuidanceView | null,
  profile: string | null = null,
  more: { hidden?: () => boolean; failed?: () => boolean } = {}
): Promise<HTMLDivElement> {
  const { createRoot, createSignal } = await import('solid-js')
  const [current, set] = createRoot(() => createSignal<GuidanceView | null>(view))
  setView = (next) => set(() => next)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => <DashboardNextStep view={current} profile={() => profile} {...more} />,
    host
  )
  return host
}

const shows = (c: HTMLElement) => ({
  gettingStarted: c.querySelector('[data-test-id="getting-started"]') !== null,
  nextStep: c.querySelector('[data-test-id="next-step-card"]') !== null,
})

describe("Getting started's place on Dashboard", () => {
  it('holds Getting started while it is shown and less than a year is on file', async () => {
    record.set!({ hidden: false })
    const c = await mount(viewOf(SEVEN_MONTHS))
    expect(shows(c)).toEqual({ gettingStarted: true, nextStep: false })
  })

  it('holds Your next step once a year is on file, with a way to all seven circles', async () => {
    record.set!({ hidden: false })
    const c = await mount(viewOf(YEAR))
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: true })
    const card = c.querySelector('[data-test-id="next-step-card"]')!
    expect(card.querySelector('h3')!.textContent).toBe('Your next step')
    const link = card.querySelector<HTMLAnchorElement>('[data-test-id="next-step-circles"]')!
    expect(link.textContent).toBe('See all seven circles')
    expect(link.getAttribute('href')).toBe('#progress')
    const guideBtn = card.querySelector<HTMLButtonElement>('[data-test-id="next-step-guide"]')!
    expect(guideBtn.textContent).toBe('How circles work')
    guideBtn.click()
    expect(showTourSelection()).toBe(true)
    expect(tourModalRequest()).toEqual({
      tab: 'basics',
      guideId: 'seven-circles',
      openDetail: true,
    })
  })

  it('holds Your next step once Getting started is hidden, or for an account without one', async () => {
    record.set!({ hidden: true })
    const hidden = await mount(viewOf(SEVEN_MONTHS))
    expect(shows(hidden)).toEqual({ gettingStarted: false, nextStep: true })
    expect(hidden.querySelector('[data-test-id="next-step-title"]')!.textContent).toBe(
      'Import the rest of your year'
    )
    dispose?.()
    host.remove()

    record.set!(null)
    const none = await mount(viewOf(SEVEN_MONTHS))
    expect(shows(none)).toEqual({ gettingStarted: false, nextStep: true })
  })

  // Review M14: after Hide, Your next step led with the step the hidden card had just led with.
  it('takes the next different step once Getting started is hidden', async () => {
    const title = (c: HTMLElement) =>
      c.querySelector('[data-test-id="next-step-title"]')?.textContent
    record.set!({ hidden: true })
    const hidden = await mount(viewOf(SEVEN_MONTHS, [YEAR_STEP, SORT_STEP]))
    expect(title(hidden)).toBe('Sort the 30 entries without a category')
    dispose?.()
    host.remove()

    // An account that never had the card was never shown the list: the first step is the step.
    record.set!(null)
    const none = await mount(viewOf(SEVEN_MONTHS, [YEAR_STEP, SORT_STEP]))
    expect(title(none)).toBe('Import the rest of your year')
  })

  it('brings Getting started back when the year lapses: nothing was written', async () => {
    record.set!({ hidden: false })
    const c = await mount(viewOf(YEAR))
    expect(shows(c).nextStep).toBe(true)
    setView(viewOf(SEVEN_MONTHS))
    expect(shows(c)).toEqual({ gettingStarted: true, nextStep: false })
  })

  it('shows nothing until the circles and the record are known', async () => {
    record.set!({ hidden: false })
    const c = await mount(null)
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: false })
    record.setKnown!(false)
    setView(viewOf(YEAR))
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: false })
    record.setKnown!(true)
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: true })
  })
})

describe('the profile Your next step is for', () => {
  // The circles are the active profile's, while the Dashboard around them can add up a household.
  // The Dashboard names the profile then (core/circlesProfile.ts); alone, it names none.
  it('is named under the heading', async () => {
    record.set!({ hidden: true })
    const c = await mount(viewOf(YEAR), 'Holiday house')
    expect(c.querySelector('[data-test-id="next-step-profile"]')!.textContent).toBe(
      'For Holiday house only'
    )
  })

  it('is not named when the Dashboard shows that profile alone', async () => {
    record.set!({ hidden: true })
    const c = await mount(viewOf(YEAR))
    expect(shows(c).nextStep).toBe(true)
    expect(c.querySelector('[data-test-id="next-step-profile"]')).toBeNull()
  })
})

describe('read-only shared profiles in DashboardNextStep and NextStepCard', () => {
  it('hides Getting started and NextStepCard on a View only profile so no Open Import or write prompts render', async () => {
    setCurrentProfile({
      id: 2,
      name: 'Robin Sample',
      created_at: '2026-01-01T00:00:00.000Z',
      visibility: 'household_view',
      is_owner: false,
    })
    // Case 1: less than a year on file with Import CTA (hidden: false and hidden: true).
    record.set!({ hidden: false })
    const c = await mount(viewOf(SEVEN_MONTHS, [YEAR_STEP, SORT_STEP]))
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: false })
    expect(c.querySelector('a[href="#import"]')).toBeNull()
    expect(c.textContent).not.toContain('Import the rest of your year')
    expect(c.textContent).not.toContain('Open Import')
    dispose?.()
    host.remove()

    record.set!({ hidden: true })
    const afterHidden = await mount(viewOf(SEVEN_MONTHS, [YEAR_STEP, SORT_STEP]))
    expect(shows(afterHidden)).toEqual({ gettingStarted: false, nextStep: false })
    expect(afterHidden.textContent).not.toContain('Sort the 30 entries without a category')
    dispose?.()
    host.remove()

    // Case 2: question step (yearly bills) renders no interactive controls and never writes settings.
    const yearlyView = viewOf(facts({ yearlyBills: { count: 1, perYear: 600, perMonth: 50 } }))
    const withQuestion = await mount(yearlyView)
    expect(shows(withQuestion)).toEqual({ gettingStarted: false, nextStep: false })
    expect(withQuestion.querySelectorAll('[data-test-id="next-step-choice"]')).toHaveLength(0)
    expect(saveAnswers).not.toHaveBeenCalled()
    dispose?.()
    host.remove()

    // Case 3: direct NextStepCard render on View only also suppresses owner prompts and Open Import.
    const importView = viewOf(facts({ firm: false, monthsInYear: 0 }), [])
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <NextStepCard step={importView.next} view={importView} />, host)
    expect(host.querySelector('[data-test-id="next-step-card"]')).toBeNull()
    expect(host.querySelector('a[href="#import"]')).toBeNull()
    expect(host.textContent).not.toContain('Import a year of statements')
  })

  it('renders nothing on a Totals only profile', async () => {
    setCurrentProfile({
      id: 3,
      name: 'Kim Sample',
      created_at: '2026-01-01T00:00:00.000Z',
      visibility: 'household_summary',
      is_owner: false,
    })
    record.set!({ hidden: false })
    const c = await mount(viewOf(SEVEN_MONTHS))
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: false })
  })
})

describe('answer sync across Dashboard and Progress cards', () => {
  it('advances sibling NextStepCards immediately on No, rolls back on error, and re-asks if cleared later', async () => {
    const { createRoot, createSignal } = await import('solid-js')
    const hrFacts = (answer?: 'taken' | 'not-taken' | 'not-sure') => {
      const f = facts({ region: 'HR', ...(answer ? { freeMoney: answer } : {}) })
      const placement = placeCircle(f, { freeMoney: true })
      const input = { placement, facts: f, orientation: null, words }
      return {
        profileId: 1,
        snapshot: {} as never,
        inputs: {
          profileId: 1,
          answers: answer ? { freeMoney: { region: 'HR', answer } } : {},
          withdrawalRatePct: 4,
          currency: 'EUR',
          holdings: 0,
        },
        gate: true,
        language: 'en',
        region: { region: 'HR' as const, reason: 'answer' as const, via: null },
        facts: f,
        placement,
        rows: ledgerRows(placement, f, words),
        status: ledgerStatus(placement, f, words),
        next: nextStepOf(input),
        nextOnceHidden: nextStepOnceHidden(input),
        words,
      } satisfies GuidanceView
    }

    const [sharedView, setSharedView] = createRoot(() => createSignal<GuidanceView>(hrFacts()))
    let resolveSave!: (answers: Record<string, unknown>) => void
    vi.mocked(saveAnswers).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve as never
        })
    )
    vi.mocked(takeAnswers).mockImplementation((_profileId, nextAnswers) => {
      const ans = nextAnswers.freeMoney?.answer
      setSharedView(
        hrFacts(ans === 'taken' || ans === 'not-taken' || ans === 'not-sure' ? ans : undefined)
      )
    })

    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <div>
          <div data-test-id="dash-card">
            <NextStepCard step={sharedView().next} view={sharedView()} />
          </div>
          <div data-test-id="prog-card">
            <NextStepCard step={sharedView().next} view={sharedView()} />
          </div>
        </div>
      ),
      host
    )

    // Click "No" on the first card while saveAnswers is still pending.
    const dashRadios = host.querySelectorAll<HTMLInputElement>(
      '[data-test-id="dash-card"] [data-test-id="next-step-choice"] input'
    )
    expect(dashRadios).toHaveLength(3)
    dashRadios[1].click()

    // Even before saveAnswers resolves, BOTH cards advance immediately to the next unmet check.
    for (const cardId of ['dash-card', 'prog-card'] as const) {
      const card = host.querySelector(`[data-test-id="${cardId}"] [data-test-id="next-step-card"]`)!
      expect(card.getAttribute('data-step'), cardId).toBe('solid-cushion')
      expect(card.querySelector('[data-test-id="next-step-title"]')?.textContent, cardId).toBe(
        'Grow your cushion to three months'
      )
      expect(card.querySelectorAll('[data-test-id="next-step-choice"]'), cardId).toHaveLength(0)
      expect(card.querySelector('[data-test-id="next-step-action"]')?.textContent, cardId).toBe(
        'Open Goals'
      )
    }

    // Settle the save, then simulate Settings removing the answer on keep-alive cards.
    resolveSave({ freeMoney: { region: 'HR', answer: 'not-taken' } })
    await Promise.resolve()
    await Promise.resolve()

    setSharedView(hrFacts(undefined))
    const reasked = host.querySelectorAll<HTMLInputElement>(
      '[data-test-id="dash-card"] [data-test-id="next-step-choice"] input'
    )
    expect(reasked).toHaveLength(3)
    expect([...reasked].some((input) => input.checked)).toBe(false)

    // If saving "No" fails, rollback returns to free-money and displays the save problem.
    vi.mocked(saveAnswers).mockRejectedValueOnce(new Error('offline'))
    reasked[1].click()
    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="dash-card"] [data-test-id="next-step-problem"]')
          ?.textContent
      ).toBe("Couldn't save your answer. Try again.")
    })
    expect(
      host
        .querySelector('[data-test-id="dash-card"] [data-test-id="next-step-card"]')
        ?.getAttribute('data-step')
    ).toBe('free-money')
  })

  it('guards save errors against profile switches, clears problem on step change, and passes rollback metadata', async () => {
    const { createRoot, createSignal } = await import('solid-js')
    const yearlyView = (profileId: number): GuidanceView => {
      const f = facts({ yearlyBills: { count: 1, perYear: 600, perMonth: 50 } })
      const base = viewOf(f)
      return { ...base, profileId, inputs: { ...base.inputs, profileId } }
    }

    const [currentView, setCurrentView] = createRoot(() =>
      createSignal<GuidanceView>(yearlyView(1))
    )
    let rejectSave!: (err: Error) => void
    vi.mocked(saveAnswers).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject
        })
    )

    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <NextStepCard step={currentView().next} view={currentView()} />, host)

    const choices = host.querySelectorAll<HTMLInputElement>(
      '[data-test-id="next-step-choice"] input'
    )
    choices[0]!.click()
    // Switch to profile 2 before profile 1's save rejects.
    setCurrentView(yearlyView(2))
    rejectSave(new Error('offline'))
    await Promise.resolve()
    await Promise.resolve()

    expect(host.querySelector('[data-test-id="next-step-problem"]')).toBeNull()
    expect(takeAnswers).toHaveBeenLastCalledWith(
      1,
      {},
      { rollback: { optimistic: { setsAsideYearly: true }, changes: { setsAsideYearly: true } } }
    )

    // On the active profile, a failed save says so, and changing steps clears it.
    vi.mocked(saveAnswers).mockRejectedValueOnce(new Error('offline'))
    const p2Choices = host.querySelectorAll<HTMLInputElement>(
      '[data-test-id="next-step-choice"] input'
    )
    p2Choices[0]!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="next-step-problem"]')).not.toBeNull()
    })

    setCurrentView({ ...viewOf(YEAR), profileId: 2 })
    expect(host.querySelector('[data-test-id="next-step-problem"]')).toBeNull()
  })

  it('asks for the own number, and says what is wrong with an empty one', () => {
    const view = viewOf(facts({ cushionMonths: 7, liquid: 14000, invested: 800000 }))
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <NextStepCard step={view.next} view={view} />, host)
    host.querySelector('[data-test-id="next-step-amount"]')!.closest('form')!.requestSubmit()
    expect(host.querySelector('form [role="alert"]')?.textContent).toBe(
      'Enter what a year would cost, above 0.'
    )
  })
})

describe('Your next step folds and hides on Dashboard (the Overview view settings)', () => {
  async function mountWith(
    view: GuidanceView,
    opts: { collapsed?: boolean; hidden?: boolean } = {}
  ): Promise<{ host: HTMLDivElement; onCollapsedChange: ReturnType<typeof vi.fn> }> {
    const { createRoot, createSignal } = await import('solid-js')
    const [collapsed, setCollapsed] = createRoot(() => createSignal(opts.collapsed ?? false))
    const onCollapsedChange = vi.fn((next: boolean) => setCollapsed(next))
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DashboardNextStep
          view={() => view}
          hidden={() => opts.hidden ?? false}
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
        />
      ),
      host
    )
    return { host, onCollapsedChange }
  }
  const q = (c: HTMLElement, id: string) => c.querySelector(`[data-test-id="${id}"]`)

  it('folds to its heading and step from a button in its head, and opens again', async () => {
    const { host: c, onCollapsedChange } = await mountWith(viewOf(YEAR))
    const toggle = q(c, 'next-step-collapse') as HTMLButtonElement
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(q(c, 'next-step-why')).not.toBeNull()
    toggle.click()
    expect(onCollapsedChange).toHaveBeenLastCalledWith(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    // Folded: the heading and the step's title stay, the rest goes.
    expect(q(c, 'next-step-title')).not.toBeNull()
    for (const id of ['next-step-why', 'next-step-meter', 'next-step-action', 'next-step-circles'])
      expect(q(c, id), id).toBeNull()
    toggle.click()
    expect(onCollapsedChange).toHaveBeenLastCalledWith(false)
    expect(q(c, 'next-step-why')).not.toBeNull()
  })

  it('opens folded when it was left folded', async () => {
    const { host: c } = await mountWith(viewOf(YEAR), { collapsed: true })
    expect(q(c, 'next-step-collapse')?.getAttribute('aria-expanded')).toBe('false')
    expect(q(c, 'next-step-why')).toBeNull()
  })

  it('is gone when hidden in Views, while Getting started keeps its own place', async () => {
    const { host: c } = await mountWith(viewOf(YEAR), { hidden: true })
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: false })
    dispose?.()
    host.remove()
    record.set!({ hidden: false })
    const { host: c2 } = await mountWith(viewOf(SEVEN_MONTHS), { hidden: true })
    expect(shows(c2)).toEqual({ gettingStarted: true, nextStep: false })
  })

  it('has no fold button where nothing keeps the choice, as on Progress', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    const view = viewOf(YEAR)
    dispose = render(() => <NextStepCard step={view.next} view={view} />, host)
    expect(q(host, 'next-step-card')).not.toBeNull()
    expect(q(host, 'next-step-collapse')).toBeNull()
  })
})

describe('its place while neither is known', () => {
  const place = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-test-id="next-step-place"]')
  const NOTHING = { gettingStarted: false, nextStep: false }

  beforeEach(() => {
    localStorage.removeItem('dashboard_next_step_room')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.removeItem('dashboard_next_step_room')
  })

  it('is held at the usual height, and the card takes it', async () => {
    const c = await mount(null)
    expect(place(c)?.style.height).toBe(`${usualNextStep()}px`)
    expect(place(c)?.getAttribute('aria-hidden')).toBe('true')
    expect(shows(c)).toEqual(NOTHING)
    setView(viewOf(YEAR))
    expect(place(c)).toBeNull()
    expect(shows(c)).toEqual({ gettingStarted: false, nextStep: true })
  })

  it("is held while Getting started's record is out, and Getting started takes it", async () => {
    record.setKnown!(false)
    record.set!({ hidden: false })
    const { loadGettingStarted } = await import('../../../core/gettingStarted')
    vi.mocked(loadGettingStarted).mockReturnValueOnce(new Promise(() => undefined))
    const c = await mount(viewOf(SEVEN_MONTHS))
    expect(place(c)).not.toBeNull()
    record.setKnown!(true)
    expect(place(c)).toBeNull()
    expect(shows(c)).toEqual({ gettingStarted: true, nextStep: false })
  })

  it('is as high as the card was last time', async () => {
    keepRoom('next_step', 341)
    const c = await mount(null)
    expect(place(c)?.style.height).toBe('341px')
  })

  it('is not held where no card stood last time', async () => {
    keepRoom('next_step', 0)
    const c = await mount(null)
    expect(place(c)).toBeNull()
  })

  it('is not held on a first visit with Your next step switched off', async () => {
    const c = await mount(null, null, { hidden: () => true })
    expect(place(c)).toBeNull()
  })

  it('goes when the circles could not be worked out', async () => {
    const { createRoot, createSignal } = await import('solid-js')
    const [failed, setFailed] = createRoot(() => createSignal(false))
    const c = await mount(null, null, { failed })
    expect(place(c)).not.toBeNull()
    setFailed(true)
    expect(place(c)).toBeNull()
    expect(shows(c)).toEqual(NOTHING)
  })

  it("goes when Getting started's record could not be read", async () => {
    record.setKnown!(false)
    const c = await mount(viewOf(YEAR))
    await vi.waitFor(() => {
      expect(place(c)).toBeNull()
    })
    expect(shows(c)).toEqual(NOTHING)
  })

  it('keeps the height the card stands at, but not the 0 of a page off screen', async () => {
    let measure: () => void = () => undefined
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          measure = callback
        }
        observe() {}
        disconnect() {}
      }
    )
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(298)
    await mount(viewOf(YEAR))
    measure()
    height.mockReturnValue(0)
    measure()
    dispose?.()
    host.remove()
    height.mockRestore()
    expect(place(await mount(null))?.style.height).toBe('298px')
  })

  it('keeps that no card stood while Your next step is switched off', async () => {
    await mount(viewOf(YEAR), null, { hidden: () => true })
    dispose?.()
    host.remove()
    expect(place(await mount(null))).toBeNull()
  })
})

/**
 * The example month as a visitor uses it: from step to step by button and key, what each screen says,
 * the offer's choices, and its two doors. Then the chip on the Dashboard that opens it. What the ring
 * does under a finger is turn.test.ts's and the browser test's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sentTo, serverSays } from '../../../__tests__/fakeServer'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setLoading, setProfiles } from '../../../core/appStore'
import { DEMO_PROFILE_NAME } from '../../../core/demoMode'
import {
  closeFirstMonth,
  firstMonth,
  keptFirstMonthStep,
  openFirstMonth,
} from '../../../core/firstMonth'
import { LOCAL_ONBOARDING_OWNER } from '../../../core/onboardingFlag'
import { getOnboardingStatus, setOnboardingOwner } from '../../../core/onboardingStore'
import { storedPlanIntent } from '../../../core/planIntent'
import { takePlanInterval } from '../../../core/planInterval'
import { askForSignUp, takeSignUpFirst } from '../../../core/signUpFirst'
import FirstMonth from '../FirstMonth'
import { FIRST_MONTH } from '../firstMonth.messages'
import { CAR_PRICE } from '../month'
import MonthChip from '../MonthChip'
import { SHOP, STATEMENT } from '../statement'
import { OFFER, STEPS } from '../turn'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
const left = vi.hoisted(() => vi.fn())
vi.mock('../../../core/demoMode', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  leaveExamplesForAccount: left,
}))

setTheStage({ now: new Date('2027-01-01T09:00:00Z') })

const CREATE = 'POST /api/profiles'
const EXAMPLE = { id: 1, name: DEMO_PROFILE_NAME.mid, created_at: '2027-01-01 09:00:00' }
const MADE = { id: 7, name: 'Personal Profile', created_at: '2027-01-01 09:00:00' }
const PROFILES = 'GET /api/profiles?counts=0'
const asked = vi.fn(async () => ({ ok: false }))
beforeEach(() => {
  left.mockClear()
  sessionStorage.clear()
  setProfiles([])
  setLoading(false)
  // Every step is there at once.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  asked.mockClear()
  setOnboardingOwner(LOCAL_ONBOARDING_OWNER)
  vi.stubGlobal('fetch', asked)
})

const selected: number[][] = []
const month = async (step = 0) => {
  selected.length = 0
  await draw(() => <FirstMonth selectProfiles={(ids) => selected.push(ids)} />)
  for (let i = 0; i < step; i++) await press('first-month-next')
}
const at = () => byId('first-month').dataset.step
const middle = () => words(byId('first-month-middle')).join(' ')
const key = async (name: string, on: Element = byId('first-month')) => {
  on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  await settle()
}

const scenes: readonly Scene[] = [
  ...STEPS.map(({ id }, step): Scene => [id, {}, () => month(step)]),
  [
    'a bill picked',
    {},
    async () => {
      await month(2)
      await click('[data-test-id="first-month"] li button', 2)
    },
  ],
  [
    'Basic, every line opened',
    {},
    async () => {
      await month(OFFER)
      await press('first-month-basic')
      for (const line of ['mail', 'receipts', 'claude']) await press(`first-month-line-${line}`)
    },
  ],
  [
    'no profile made',
    { [PROFILES]: [EXAMPLE], [CREATE]: 500 },
    async () => {
      await month(OFFER)
      await press('first-month-go')
    },
  ],
]

describe('the steps', () => {
  it('go from the first day to the offer, each on its day', async () => {
    await month()
    const seen = []
    for (const { id } of STEPS) {
      seen.push([at(), byId('first-month-title').textContent, middle()])
      if (id !== 'offer') await press('first-month-next')
    }
    expect(seen).toEqual([
      ['start', 'See where the money goes.', '€2,400 came in Drag the dot'],
      ['statements', 'A file from your bank, sorted.', '€1,571 left of €2,400 Day 4 of 31'],
      ['bills', 'What do I pay every month?', '€934 every month €11,208 a year'],
      ['mail', 'Internet is due tomorrow.', '€1,364 left of €2,400 Day 9 of 31'],
      ['left', "What's left?", '€1,024 left for 13 days about €78 a day'],
      ['car', 'Can I afford this car?', '€304 a month for it 12.7% of your pay'],
      ['kept', 'This is yours.', '€606 kept in January'],
      ['offer', 'Now your own month.', '€606 kept in January'],
    ])
  })

  it('answer to the arrow keys, and on the ring to its ends', async () => {
    await month()
    await key('ArrowLeft')
    expect(at()).toBe('start')
    await key('ArrowRight')
    await key('ArrowRight')
    expect(at()).toBe('bills')
    await key('ArrowLeft')
    expect(at()).toBe('statements')
    const ring = byId('first-month-ring')
    await key('End', ring)
    expect(at()).toBe('kept')
    await key('Home', ring)
    expect(at()).toBe('start')
  })

  it('go one step from where the ring is turning to, when the other way is pressed on the way', async () => {
    const frames = new Map<number, FrameRequestCallback>()
    let last = 0
    await month(2)
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }))
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      frames.set(++last, run)
      return last
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
    await press('first-month-back')
    // A second press the same way on the way there is the same step.
    await press('first-month-back')
    await press('first-month-next')
    for (let now = 0; now < 4000; now += 500) {
      const due = [...frames.values()]
      frames.clear()
      for (const run of due) run(now)
    }
    await settle()
    expect(at()).toBe('bills')
  })

  it('leave the arrows to the slider of the car', async () => {
    await month(5)
    await key('ArrowRight', byId('first-month-car'))
    expect(at()).toBe('car')
  })

  it('say the day and what is left on the ring, and say each step as it comes', async () => {
    await month(1)
    const ring = byId('first-month-ring')
    expect(ring.getAttribute('role')).toBe('slider')
    expect(ring.getAttribute('aria-valuenow')).toBe('4')
    expect(ring.getAttribute('aria-valuetext')).toBe(
      '4 January. €1,571 left of €2,400, Day 4 of 31'
    )
    expect(stage().querySelector('[aria-live="polite"]')!.textContent).toBe(
      '4 January. Statements. A file from your bank, sorted.'
    )
  })

  it('keep the focus where there is something to press', async () => {
    await month()
    expect(document.activeElement).toBe(byId('first-month-title'))
    for (let step = 0; step < OFFER; step++) {
      byId('first-month-next').focus()
      await press('first-month-next')
    }
    expect(document.activeElement).toBe(byId('first-month-title'))
    byId('first-month-back').focus()
    await press('first-month-back')
    expect(document.activeElement).toBe(byId('first-month-next'))
  })

  it('show a bill in the ring while it is picked', async () => {
    await month(2)
    const bill = () => click('[data-test-id="first-month"] li button', 2)
    await bill()
    expect(middle()).toBe('€32 Internet on 10 January')
    await bill()
    expect(middle()).toBe('€934 every month €11,208 a year')
  })

  it('work out the car at the price it is set to', async () => {
    await month(5)
    const answer = () => stage().querySelector('[role="status"]')!.textContent
    expect(answer()).toBe('Yes. The rule of thumb is at most 15 to 20%.')
    await type('[data-test-id="first-month-car"]', '15000')
    expect(middle()).toBe('€385 a month for it 16.0% of your pay')
    expect(answer()).toMatch(/^Just about\./)
    await type('[data-test-id="first-month-car"]', String(CAR_PRICE.most))
    expect(answer()).toMatch(/^Too much\./)
  })
})

describe('the offer', () => {
  const go = () => byId('first-month-go').textContent
  const chosen = () =>
    ['free', 'basic', 'monthly', 'annual'].filter(
      (name) => (byId(`first-month-${name}`) as HTMLInputElement).checked
    )

  it('starts with no account, and a line that opens changes nothing of that', async () => {
    await month(OFFER)
    expect(chosen()).toEqual(['free', 'monthly'])
    expect(go()).toBe('Start with no account')
    await press('first-month-line-mail')
    expect(byId('first-month-line-mail').getAttribute('aria-expanded')).toBe('true')
    expect(stage().textContent).toContain('Internet: €32.00, due tomorrow.')
    expect(chosen()).toEqual(['free', 'monthly'])
  })

  it('names only what is true today: no syncing and no tax reports', () => {
    const said = Object.values(FIRST_MONTH as unknown as Record<string, unknown>)
      .filter((text) => typeof text === 'string')
      .join(' ')
    expect(said).not.toMatch(/sync|cloud|tax report/i)
  })

  it('takes Basic by the month or the year, with the price of the day the law names', async () => {
    await month(OFFER)
    expect(byId('first-month-dated-price').textContent).toBe('Price on 10 September 2026: €3')
    await press('first-month-basic')
    expect(go()).toBe('Get Basic for €3 a month')
    await press('first-month-annual')
    expect(chosen()).toEqual(['basic', 'annual'])
    expect(go()).toBe('Get Basic for €30 a year')
    expect(byId('first-month-dated-price').textContent).toBe('Price on 10 September 2026: €30')
  })

  it("takes Basic with Yearly alone, and a card's own ground", async () => {
    await month(OFFER)
    await press('first-month-annual')
    expect(chosen()).toEqual(['basic', 'annual'])
    byId('first-month-free').closest('section')!.click()
    await settle()
    expect(chosen()).toEqual(['free', 'annual'])
  })

  it('asks no server for anything on the way there', async () => {
    serverSays({})
    await month(OFFER)
    await press('first-month-basic')
    expect(asked).not.toHaveBeenCalled()
    expect(sentTo(PROFILES)).toEqual([])
  })
})

describe('the doors', () => {
  it('open one empty profile of their own, however often they are pressed', async () => {
    await play([['start', { [PROFILES]: [EXAMPLE], [CREATE]: MADE }, () => month(OFFER)]], 'start')
    byId('first-month-go').click()
    byId('first-month-go').click()
    await settle()
    expect(sentTo(CREATE)).toEqual([{ name: 'Personal Profile' }])
    expect(selected).toEqual([[7]])
    expect(left).not.toHaveBeenCalled()
    // It is the decision that setup asks for, so setup stays shut over it.
    expect(getOnboardingStatus(LOCAL_ONBOARDING_OWNER)).not.toBeNull()
  })

  it('open the profile that was made in another tab meanwhile, and no second one', async () => {
    const theirs = { id: 4, name: 'Example Space', created_at: '2027-01-01 09:00:00' }
    await play([['start', { [PROFILES]: [EXAMPLE, theirs] }, () => month(OFFER)]], 'start')
    await press('first-month-go')
    expect(sentTo(CREATE)).toEqual([])
    expect(selected).toEqual([[4]])
  })

  it('say so when the profile was not made, and can be tried again', async () => {
    await play(scenes, 'no profile made')
    expect(selected).toEqual([])
    expect(stage().querySelector('[role="alert"]')!.textContent).toBe(
      "Your own month didn't open. Try again."
    )
    expect((byId('first-month-go') as HTMLButtonElement).disabled).toBe(false)
  })

  it('have a way past them on the first step alone, to the sign-in screen', async () => {
    await month()
    expect(byId('first-month-sign-in').textContent).toBe('Sign in')
    await press('first-month-next')
    expect(byId('first-month-sign-in')).toBeNull()
    await press('first-month-back')
    askForSignUp()
    await press('first-month-sign-in')
    expect(left).toHaveBeenCalledTimes(1)
    // On Sign in, not on Create account, and with no plan waiting behind it.
    expect(takeSignUpFirst()).toBe(false)
    expect(storedPlanIntent()).toBeNull()
    expect(keptFirstMonthStep()).toBeNull()
  })

  it('go on to making an account with the plan and how it is paid', async () => {
    serverSays({})
    await month(OFFER)
    await press('first-month-annual')
    await press('first-month-go')
    expect(storedPlanIntent()).toBe('basic')
    expect(takePlanInterval()).toBe('annual')
    expect(takePlanInterval()).toBeNull()
    expect(takeSignUpFirst()).toBe(true)
    expect(takeSignUpFirst()).toBe(false)
    expect(sentTo(CREATE)).toEqual([])
    expect(left).toHaveBeenCalledTimes(1)
  })
})

describe('opened by itself, on a first visit', () => {
  const byItself = async (step = 0) => {
    await openFirstMonth(true)
    await month(step)
  }
  afterEach(() => {
    closeFirstMonth()
  })
  /** What the browser's Back would come to: an entry of the month's, or the page before. */
  const entries = () => (history.state as { tcHistoryStep?: number } | null)?.tcHistoryStep ?? 0

  it('has no entry for Back on its first step, where the one asked for has', async () => {
    await byItself()
    expect(entries()).toBe(0)
    await press('first-month-next')
    expect(entries()).toBe(1)
  })

  it('waits with the door until the app under it has started', async () => {
    await play(
      [['start', { [PROFILES]: [EXAMPLE], [CREATE]: MADE }, () => byItself(OFFER)]],
      'start'
    )
    setLoading(true)
    await press('first-month-go')
    expect(sentTo(CREATE)).toEqual([])
    expect((byId('first-month-go') as HTMLButtonElement).disabled).toBe(true)
    setLoading(false)
    await settle()
    expect(sentTo(CREATE)).toHaveLength(1)
    expect(selected).toEqual([[7]])
  })

  it('closes when it turns out that somebody has a profile of their own', async () => {
    await byItself()
    setProfiles([EXAMPLE])
    await settle()
    expect(firstMonth()).not.toBeNull()
    setProfiles([EXAMPLE, { id: 4, name: 'Example Space', created_at: '2027-01-01 09:00:00' }])
    await settle()
    expect(firstMonth()).toBeNull()
  })

  it('keeps its step for a page that loads again, and forgets it at either door', async () => {
    serverSays({})
    await byItself(OFFER)
    expect(keptFirstMonthStep()).toBe(OFFER)
    await press('first-month-annual')
    await press('first-month-go')
    expect(keptFirstMonthStep()).toBeNull()
  })
})

describe('the chip on the Dashboard', () => {
  const shown = async (profiles: { id: number; name: string }[], current = profiles[0]!) => {
    setProfiles(profiles as never)
    setCurrentProfile(current as never)
    await draw(() => <MonthChip />)
    return byId('first-month-chip') !== null
  }

  it('opens the month from the example data', async () => {
    expect(await shown([EXAMPLE])).toBe(true)
    await press('first-month-open')
    await vi.waitFor(() => {
      expect(firstMonth()).not.toBeNull()
    })
    closeFirstMonth()
    await settle()
    expect(document.activeElement).toBe(byId('first-month-open'))
  })

  it('is not there for someone with a profile of their own', async () => {
    expect(await shown([EXAMPLE, { id: 2, name: 'Example Space' }])).toBe(false)
  })

  it('is not there on an account', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    expect(await shown([EXAMPLE])).toBe(false)
  })

  it('stays away once it is hidden', async () => {
    await shown([EXAMPLE])
    await press('first-month-hide')
    expect(byId('first-month-chip')).toBeNull()
    expect(await shown([EXAMPLE])).toBe(false)
  })
})

noPlainWordIsLeft(scenes, ['Token Circles', SHOP, ...STATEMENT.map(({ raw }) => raw)])

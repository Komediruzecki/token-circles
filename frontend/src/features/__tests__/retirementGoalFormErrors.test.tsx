/**
 * The Retirement page's goal dialog, on the page that ships (RetirementRedesign), run against the
 * real local-first router on fake-indexeddb.
 *
 * Every refused save said "Failed to save retirement goal" in a toast, whatever was wrong, with
 * nothing in the dialog marked; the browser's own bubbles were the only check, and a goal saved at
 * 0 % was shown, and opened for editing, at 7 %.
 *
 * Now the dialog checks the values with the rules both runtimes run
 * (shared/retirementGoalSchema.ts), marks the field in its own words, and marks a field the
 * runtime refuses the same way. An edit checks only what it changes, so a goal an older version
 * stored under no rules can still be renamed.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { retirementForm } from '../../../../shared/contract/scenarios/retirement'
import { addMonths } from '../../../../shared/retirement'
import { RETIREMENT_GOAL_MESSAGES as M } from '../../../../shared/retirementGoalSchema'
import { DEFAULT_SETTINGS } from '../../../../shared/retirementSettings'
import { asked, saidOf, type } from '../../components/lineForm/testing'
import { apiPut } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { localMonth } from '../../utils/period'
import { retirementGoalBody } from '../retirementGoalForm'

const PLAN = 1
const OLD = 2

type Row = Record<string, any>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../retirementRedesign/RetirementRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('retirement_goals', {
    id: PLAN,
    profile_id: 1,
    name: 'Cash plan',
    target_amount: 300000,
    current_amount: 10000,
    deadline: null,
    notes: '',
    current_age: 40,
    retirement_age: 67,
    monthly_contribution: 400,
    expected_return_rate: 0,
    created_at: '2026-01-02T00:00:00.000Z',
  } as never)
  // Stored under no rules at all: no target, an age of 0, a return of 35 %.
  await db.add('retirement_goals', {
    id: OLD,
    profile_id: 1,
    name: 'Old plan',
    target_amount: 0,
    current_amount: 15000.555,
    deadline: '2050-01-01',
    notes: '',
    current_age: 0,
    retirement_age: 400,
    monthly_contribution: 0,
    expected_return_rate: 35,
    created_at: '2026-01-01T00:00:00.000Z',
  } as never)
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('retirement')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const byTestId = (id: string, within: ParentNode = host) =>
  within.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const dialog = () => byTestId('retirement-modal')
const cards = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="retirement-goal-card"]'))
const card = (name: string) => cards().find((c) => c.textContent?.includes(name))

async function mountPage(): Promise<void> {
  const { default: RetirementRedesign } = await import('../retirementRedesign/RetirementRedesign')
  dispose = render(() => <RetirementRedesign />, host)
  await vi.waitFor(() => {
    expect(cards()).toHaveLength(2)
  })
}

async function openAdd(): Promise<void> {
  pageAdds('retirement')
    .find((a) => a.testId === 'add-retirement-goal-btn')!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

async function openEdit(name: string): Promise<void> {
  const found = card(name)
  if (!found) throw new Error(`no goal "${name}"`)
  byTestId('retirement-goal-edit-btn', found)!.click()
  await vi.waitFor(() => {
    expect(field('Goal name').value).toBe(name)
  })
}

/** The question asked in these words. */
const field = (words: string) => asked(dialog()!, words) as HTMLInputElement

/** Presses the chip that asks one more. */
const also = (words: string) => {
  ;[...dialog()!.querySelectorAll<HTMLElement>('[data-test-id^="line-add-"]')]
    .find((chip) => chip.textContent?.trim() === words)!
    .click()
}

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function goals(): Promise<Row[]> {
  return (await (await getDB()).getAll('retirement_goals')) as Row[]
}
const stored = async (id: number) => (await (await getDB()).get('retirement_goals', id)) as Row

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

function fillNewGoal(): void {
  type(field('Goal name'), 'Retire early')
  type(field('Target amount'), '750000')
  type(field('Saved so far'), '42000,50')
  type(field('Current age'), '38')
  type(field('Retirement age'), '60')
  also('Target date')
  type(field('Target date'), '2050-01-01')
  type(field('Monthly contribution'), '1200')
  type(field('Expected return'), '6,5')
}

describe('adding a retirement goal', () => {
  it('marks every missing field in its own words, focuses the first, and sends nothing', async () => {
    await mountPage()
    await openAdd()
    // The plan knows it from an earlier goal (the age of a new goal, below).
    type(field('Current age'), '')

    submit()
    await settle()

    expect(field('Goal name').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Goal name'))).toBe(M.name)
    expect(saidOf(field('Target amount'))).toBe(M.target)
    expect(saidOf(field('Current age'))).toBe(M.currentAge)
    expect(saidOf(field('Retirement age'))).toBe(M.retirementAge)
    expect(saidOf(field('Expected return'))).toBe(M.returnRate)
    // Blank, these are zero and none.
    expect(field('Saved so far').getAttribute('aria-invalid')).toBeNull()
    expect(field('Monthly contribution').getAttribute('aria-invalid')).toBeNull()
    expect(document.activeElement).toBe(field('Goal name'))
    expect(await goals()).toHaveLength(2)
    expect(failureToasts()).toEqual([])
  })

  it('marks an age and a return outside what the page asks for', async () => {
    await mountPage()
    await openAdd()
    fillNewGoal()
    type(field('Current age'), '17')
    type(field('Expected return'), '25')

    submit()
    await settle()

    expect(saidOf(field('Current age'))).toBe(M.currentAge)
    expect(saidOf(field('Expected return'))).toBe(M.returnRange)
    expect(document.activeElement).toBe(field('Current age'))
    expect(await goals()).toHaveLength(2)
    expect(failureToasts()).toEqual([])
  })

  it('adds the goal, says so, and closes', async () => {
    await mountPage()
    await openAdd()
    fillNewGoal()

    submit()

    await vi.waitFor(async () => {
      expect((await goals()).find((g) => g.name === 'Retire early')).toMatchObject({
        target_amount: 750000,
        current_amount: 42000.5,
        deadline: '2050-01-01',
        current_age: 38,
        retirement_age: 60,
        monthly_contribution: 1200,
        expected_return_rate: 6.5,
      })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    // The page reads the goals again after the write, so the new card shows without a reload.
    await vi.waitFor(() => {
      expect(cards()).toHaveLength(3)
    })
    expect(card('Retire early')).toBeDefined()
    expect(successToasts()).toEqual(['Added "Retire early" to your retirement goals.'])
    expect(failureToasts()).toEqual([])
  })
})

describe('the age of a new goal', () => {
  const bornAgo = async (months: number) => {
    await apiPut('/api/retirement/settings', {
      ...DEFAULT_SETTINGS,
      birthMonth: addMonths(localMonth(), -months),
    })
    await mountPage()
    await vi.waitFor(() => {
      expect(byTestId('retirement-input-birth-year')).not.toBeNull()
      expect((byTestId('retirement-input-birth-year') as HTMLSelectElement).value).not.toBe('')
    })
  }

  it('is the one the plan knows from the birth month, to be changed like any other', async () => {
    await bornAgo(38 * 12 + 11)
    await openAdd()
    expect(field('Current age').value).toBe('38')
    fillNewGoal()
    type(field('Current age'), '52')
    submit()
    await vi.waitFor(async () => {
      expect((await goals()).find((g) => g.name === 'Retire early')).toMatchObject({
        current_age: 52,
      })
    })
  })

  it('is asked for when the plan knows none, or one that no goal takes', async () => {
    await bornAgo(17 * 12 + 11)
    await openAdd()
    expect(field('Current age').value).toBe('')
  })

  it("stays the goal's own when one is changed", async () => {
    await bornAgo(38 * 12)
    await openEdit('Cash plan')
    expect(field('Current age').value).toBe('40')
  })
})

it('waits to be pressed on a phone when a goal is there already', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
  await mountPage()
  await openEdit('Cash plan')
  await new Promise((done) => setTimeout(done, 20))
  expect(document.activeElement).toBe(dialog())
})

describe('a goal on its card', () => {
  it('shows a 0 % return as 0 %, not as a default', async () => {
    await mountPage()
    // The card's last line: the retirement age, the monthly contribution and the return.
    expect(card('Cash plan')!.textContent).toMatch(/Age 67 · .*400.*\/mo · 0%$/)
  })
})

describe('editing a retirement goal', () => {
  it('opens a 0 % goal at 0 %, saves a change, and says so', async () => {
    await mountPage()
    await openEdit('Cash plan')
    expect(field('Expected return').value).toBe('0')
    type(field('Goal name'), 'Cash plan at 62')
    type(field('Retirement age'), '62')

    submit()

    await vi.waitFor(async () => {
      expect(await stored(PLAN)).toMatchObject({
        name: 'Cash plan at 62',
        retirement_age: 62,
        expected_return_rate: 0,
      })
    })
    expect(successToasts()).toEqual(['Saved your changes to "Cash plan at 62".'])
    await vi.waitFor(() => {
      expect(card('Cash plan at 62')!.textContent).toMatch(/Age 62 · /)
    })
    expect(dialog()).toBeNull()
    expect(failureToasts()).toEqual([])
  })

  it('renames a goal stored under no rules, and changes nothing else', async () => {
    await mountPage()
    const before = await stored(OLD)
    await openEdit('Old plan')
    type(field('Goal name'), 'Sea view')

    submit()

    await vi.waitFor(async () => {
      expect(await stored(OLD)).toEqual({ ...before, name: 'Sea view' })
    })
    expect(failureToasts()).toEqual([])
  })

  it('marks what an edit changes and the rules refuse, under the field', async () => {
    await mountPage()
    await openEdit('Old plan')
    type(field('Target amount'), '0,5')
    type(field('Current age'), '120')

    submit()
    await settle()

    expect(saidOf(field('Current age'))).toBe(M.currentAge)
    // The target changed, and is more than zero: only the age is wrong.
    expect(field('Target amount').getAttribute('aria-invalid')).toBeNull()
    expect(document.activeElement).toBe(field('Current age'))
    expect((await stored(OLD)).target_amount).toBe(0)
    expect(failureToasts()).toEqual([])
  })

  it('marks a field the runtime refuses, when another tab changed what the dialog opened on', async () => {
    await mountPage()
    await openEdit('Old plan')
    // Another tab set the age: the dialog still sends back the 0 it opened on, as unchanged.
    const db = await getDB()
    await db.put('retirement_goals', { ...(await stored(OLD)), current_age: 40 } as never)
    type(field('Goal name'), 'Sea view')

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Current age'))).toBe(M.currentAge)
    })
    expect(dialog()).not.toBeNull()
    expect((await stored(OLD)).name).toBe('Old plan')
    expect(failureToasts()).toEqual([])
  })

  it('says in the notice that a goal another tab deleted is not there', async () => {
    await mountPage()
    await openEdit('Cash plan')
    await (await getDB()).delete('retirement_goals', PLAN)
    type(field('Goal name'), 'Cash plan at 62')

    submit()

    await vi.waitFor(() => {
      expect(byTestId('retirement-form-notice')?.textContent).toBe('Retirement goal not found')
    })
    expect(failureToasts()).toEqual([])
  })
})

describe('the body the dialog sends', () => {
  it('is the body the contract scenarios send to both runtimes', () => {
    expect(
      retirementGoalBody({
        name: 'Retire at 60',
        target_amount: '750000',
        current_amount: '42000,50',
        deadline: '2050-01-01',
        monthly_contribution: '1200',
        expected_return_rate: '6.5',
        current_age: '38',
        retirement_age: '60',
      })
    ).toEqual(retirementForm())
  })
})

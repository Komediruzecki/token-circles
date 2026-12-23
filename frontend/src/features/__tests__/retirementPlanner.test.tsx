/**
 * The retirement planner, driven through the real page that ships (RetirementRedesign).
 *
 * The bug this page had was not in the arithmetic: it was that nothing on it was connected to
 * anything. The projection came from server defaults no control could reach, so the chart was a
 * fixed picture of someone else's retirement. A test that computes a projection and compares
 * numbers would not have caught that; these mount the page and type into it.
 *
 * The projection is drawn as an SVG. Each year on it is a focusable column whose accessible name
 * reads the year, the age when there is one, and the amount, so what the chart was asked to draw is
 * read from those names, the way a screen reader hears it. The arithmetic itself is covered in
 * core/__tests__/retirement.test.ts and retirementSettings.test.ts.
 *
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectRetirement } from '../../../../shared/retirement'
import { DEFAULT_SETTINGS, settingsToInput } from '../../../../shared/retirementSettings'
import { openProfile } from '../../core/apiProfileScope'
import { bumpProfileVersion, setPage } from '../../core/appStore'
import {
  __resetDataVersionsForTest,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
} from '../../core/dataVersions'
import type { RetirementSettings } from '../../../../shared/retirementSettings'
import type * as ApiModule from '../../core/api'

let serverSettings: Partial<RetirementSettings> = {}
let serverGoals: Record<string, unknown>[] = []

const SETTINGS = '/api/retirement/settings'
const GOALS = '/api/retirement-goals'

/** The server: the plan as saved, and the goals list. */
async function serverGet(path: string): Promise<unknown> {
  if (path === GOALS) return { goals: serverGoals }
  return {
    settings: { ...DEFAULT_SETTINGS, ...serverSettings },
    filled: [],
    missing: [],
    startMonth: '2026-01',
  }
}

async function serverPut(_path: string, body: RetirementSettings): Promise<unknown> {
  return { settings: body, filled: [] }
}
const apiGet = vi.fn(serverGet)
const apiPut = vi.fn(serverPut)
const showToast = vi.fn()

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiGet: (path: string) => apiGet(path),
    apiPut: (path: string, body: RetirementSettings) => apiPut(path, body),
    showToast: (...args: unknown[]) => showToast(...args),
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  // The last profile opened is kept there for a new tab.
  localStorage.clear()
  __resetDataVersionsForTest()
  serverSettings = {}
  serverGoals = []
  apiGet.mockReset().mockImplementation(serverGet)
  apiPut.mockReset().mockImplementation(serverPut)
  showToast.mockClear()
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

async function mountPlanner() {
  // The page reloads through refetchOnActive, which only fetches while its page is the visible
  // one: that is how a profile switch reaches it. In the app a page mounts only when navigated
  // to; here we have to say so.
  setPage('retirement')
  const { default: RetirementRedesign } = await import('../retirementRedesign/RetirementRedesign')
  dispose = render(() => <RetirementRedesign />, host)
  await flush()
  await flush()
  return host
}

/** How many times the page asked for the plan (the goals list is a separate read). */
const settingsReads = () => apiGet.mock.calls.filter(([path]) => path === SETTINGS).length

function byTestId(root: ParentNode, id: string): HTMLElement | null {
  return root.querySelector(`[data-test-id="${id}"]`)
}

function inputByTestId(root: ParentNode, id: string): HTMLInputElement | null {
  return root.querySelector(`[data-test-id="${id}"]`)
}

function buttonByTestId(root: ParentNode, id: string): HTMLButtonElement | null {
  return root.querySelector(`[data-test-id="${id}"]`)
}

const labelled = (label: string) =>
  [...host.querySelectorAll<HTMLInputElement>('input')].filter(
    (i) => i.getAttribute('aria-label') === label
  )

const removeButtons = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].filter(
    (b) => b.getAttribute('aria-label') === 'Remove lifestyle'
  )

/** Type into a control the way a person does: focus it, set the value, fire input. */
async function type(input: HTMLInputElement, value: string) {
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
}

/** Picks `value` in the menu `id`, as a press on one of its options does. */
async function pick(root: ParentNode, id: string, value: string) {
  const menu = root.querySelector<HTMLSelectElement>(`[data-test-id="${id}"]`)!
  menu.value = value
  menu.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

/** The birth month's two menus, as they read: 'May 1985', or 'Month Year' while blank. */
const birthMenus = (root: ParentNode) =>
  ['month', 'year']
    .map(
      (half) =>
        root.querySelector<HTMLSelectElement>(`[data-test-id="retirement-input-birth-${half}"]`)!
          .selectedOptions[0]!.text
    )
    .join(' ')

async function advanced(root: HTMLElement) {
  buttonByTestId(root, 'retirement-mode-advanced')!.click()
  await flush()
}

async function simple(root: HTMLElement) {
  buttonByTestId(root, 'retirement-mode-simple')!.click()
  await flush()
}

/** The chart's year columns, each named "2030 (Age 36): €123,456". */
const yearColumns = (root: HTMLElement) =>
  [...byTestId(root, 'retirement-chart')!.querySelectorAll<SVGElement>('[aria-label]')].filter(
    (el) => /^\d{4}/.test(el.getAttribute('aria-label') ?? '')
  )

/** The amount each year column says, in order. */
const netWorthSeries = (root: HTMLElement): number[] =>
  yearColumns(root).map((el) => money(el.getAttribute('aria-label')!))

const lastOf = (series: number[]) => series[series.length - 1]!

/** The milestone tags drawn on the chart: "Age 61 · Sample Cosy", or the month when no age. */
const milestoneTags = (root: HTMLElement) =>
  [
    ...byTestId(root, 'retirement-chart')!.querySelectorAll(
      '[data-test-id="retirement-milestone-tag"] text'
    ),
  ].map((t) => t.textContent ?? '')

/** The names on the target lines: "Sample Cosy · €450k", in the lifestyle's colour. */
const targetLabels = (root: HTMLElement) =>
  [
    ...byTestId(root, 'retirement-chart')!.querySelectorAll(
      '[data-test-id="retirement-target-label"]'
    ),
  ].map((t) => t.textContent ?? '')

const lead = (root: HTMLElement) =>
  byTestId(root, 'retirement-results')!.querySelector('p')!.textContent ?? ''

/** The tooltip a focused year column opens: label to value. */
async function tooltipFor(column: SVGElement): Promise<Record<string, string>> {
  column.dispatchEvent(new FocusEvent('focus'))
  await flush()
  const tip = byTestId(host, 'svg-chart-tooltip')!
  const rows: Record<string, string> = {}
  for (const amount of tip.querySelectorAll('[data-test-id="svg-chart-tooltip-amount"]')) {
    rows[amount.previousElementSibling!.textContent!] = amount.textContent!
  }
  return rows
}

/** The first amount in a text, as the page writes money: "€123,456" is 123456, "-€12,000" -12000. */
function money(text: string): number {
  const match = /(-?)€([\d,]+)/.exec(text)
  if (!match) throw new Error(`no amount in "${text}"`)
  return Number(`${match[1]}${match[2]!.replace(/,/g, '')}`)
}

describe('loading', () => {
  it('shows the saved assumptions in the controls', async () => {
    serverSettings = { netWorth: 66931.42, monthlyContribution: 1200, annualReturnPct: 6.5 }
    const root = await mountPlanner()

    expect(inputByTestId(root, 'retirement-input-contribution')!.value).toBe('1200')
    expect(inputByTestId(root, 'retirement-input-return')!.value).toBe('6.5')
    expect(byTestId(root, 'retirement-assumptions')!.textContent).toContain('6.5%')

    await advanced(root)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('66931.42')
  })
})

describe('editing', () => {
  it('redraws the projection as the contribution is moved, before anything is saved', async () => {
    serverSettings = { netWorth: 10000, monthlyContribution: 500, annualReturnPct: 7 }
    const root = await mountPlanner()

    const before = netWorthSeries(root)
    await type(inputByTestId(root, 'retirement-input-contribution')!, '2000')
    const after = netWorthSeries(root)

    expect(lastOf(after)).toBeGreaterThan(lastOf(before))
    expect(apiPut).not.toHaveBeenCalled()
  })

  it('redraws when the opening balance changes', async () => {
    serverSettings = { netWorth: 10000, monthlyContribution: 0, annualReturnPct: 7 }
    const root = await mountPlanner()
    await advanced(root)

    await type(inputByTestId(root, 'retirement-input-networth')!, '100000')
    expect(netWorthSeries(root)[0]).toBe(100000)
  })

  it('redraws when the expected return changes', async () => {
    serverSettings = { netWorth: 100000, monthlyContribution: 0, annualReturnPct: 5 }
    const root = await mountPlanner()

    const slower = netWorthSeries(root)
    await type(inputByTestId(root, 'retirement-input-return')!, '9')
    const faster = netWorthSeries(root)
    expect(lastOf(faster)).toBeGreaterThan(lastOf(slower))
  })

  it('moves the retirement date when the target lifestyle gets cheaper', async () => {
    serverSettings = {
      mode: 'advanced',
      netWorth: 200000,
      monthlyIncome: 4000,
      monthlyExpenses: 2000,
      annualReturnPct: 7,
      birthMonth: '1994-01',
      lifestyles: [{ id: 'a', label: 'Sample Cosy', monthlySpendToday: 3000 }],
    }
    const root = await mountPlanner()

    const expensive = lead(root)
    await type(labelled("Monthly spending in today's money")[0]!, '1200')
    const cheap = lead(root)

    expect(cheap).not.toBe(expensive)
    expect(cheap).toMatch(/Sample Cosy in .+ \(age \d+\)/)
    expect(targetLabels(root)).toEqual(['Sample Cosy · €360k'])
  })

  it('shows each lifestyle with its own target', async () => {
    serverSettings = {
      netWorth: 300000,
      monthlyContribution: 2000,
      annualReturnPct: 7,
      safeWithdrawalRatePct: 4,
      lifestyles: [
        { id: 'zg', label: 'Sample Cosy', monthlySpendToday: 1500 },
        { id: 'zh', label: 'Sample Grand', monthlySpendToday: 4000 },
      ],
    }
    const root = await mountPlanner()

    const assumptions = byTestId(root, 'retirement-assumptions')!.textContent!
    expect(assumptions).toContain('Sample Cosy')
    expect(assumptions).toContain('€450k pot')
    expect(assumptions).toContain('Sample Grand')
    expect(assumptions).toContain('€1.20M pot')
    // The targets are on the chart, each on its own line; the sentence says when they are reached.
    expect(targetLabels(root)).toEqual(['Sample Cosy · €450k', 'Sample Grand · €1.20M'])
    expect(lead(root)).toContain('Sample Cosy in ')
    expect(lead(root)).toContain('Sample Grand in ')
  })

  it('adds and removes a lifestyle', async () => {
    const root = await mountPlanner()
    await advanced(root)
    expect(labelled('Lifestyle name')).toHaveLength(1)

    buttonByTestId(root, 'retirement-add-lifestyle')!.click()
    await flush()
    expect(labelled('Lifestyle name')).toHaveLength(2)

    removeButtons()[1]!.click()
    await flush()
    expect(labelled('Lifestyle name')).toHaveLength(1)
  })

  it('will not let the last lifestyle be removed, leaving nothing to aim at', async () => {
    const root = await mountPlanner()
    await advanced(root)
    expect(removeButtons()).toHaveLength(1)
    expect(removeButtons()[0]!.disabled).toBe(true)
  })
})

describe('modes', () => {
  it('starts in whichever mode was saved', async () => {
    serverSettings = { mode: 'advanced' }
    const root = await mountPlanner()
    expect(byTestId(root, 'retirement-mode-advanced')!.getAttribute('aria-selected')).toBe('true')
    expect(byTestId(root, 'retirement-input-income')).not.toBeNull()
    expect(byTestId(root, 'retirement-input-contribution')).toBeNull()
  })

  it('swaps the single contribution for income and spending', async () => {
    const root = await mountPlanner()
    expect(byTestId(root, 'retirement-input-contribution')).not.toBeNull()
    expect(byTestId(root, 'retirement-input-income')).toBeNull()

    await advanced(root)

    expect(byTestId(root, 'retirement-mode-advanced')!.getAttribute('aria-selected')).toBe('true')
    expect(byTestId(root, 'retirement-input-contribution')).toBeNull()
    expect(byTestId(root, 'retirement-input-income')).not.toBeNull()
    expect(byTestId(root, 'retirement-input-expenses')).not.toBeNull()
  })
})

describe("today's money and future money", () => {
  it("switches the chart between today's money and future money", async () => {
    serverSettings = {
      netWorth: 100000,
      monthlyContribution: 0,
      annualReturnPct: 6,
      annualInflationPct: 3,
    }
    const root = await mountPlanner()

    const toggle = buttonByTestId(root, 'retirement-toggle-nominal')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    const todays = netWorthSeries(root)

    toggle.click()
    await flush()

    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(netWorthSeries(root)[10]).toBeGreaterThan(todays[10]!)
  })
})

describe('the return band', () => {
  it('draws a better and a worse line either side of the plan, and can be hidden', async () => {
    const root = await mountPlanner()
    const toggle = buttonByTestId(root, 'retirement-toggle-band')!
    expect(toggle.getAttribute('aria-pressed')).toBe('true')

    const columns = yearColumns(root)
    const tip = await tooltipFor(columns[columns.length - 1]!)
    expect(money(tip['-3% return']!)).toBeLessThan(money(tip.Projected!))
    expect(money(tip['+3% return']!)).toBeGreaterThan(money(tip.Projected!))

    toggle.click()
    await flush()
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    const hidden = await tooltipFor(yearColumns(root)[columns.length - 1]!)
    expect(Object.keys(hidden)).toEqual(['Projected', 'Paid in'])
  })
})

describe('saving', () => {
  // The button is aria-disabled rather than disabled while there is nothing to save, so the
  // person who just saved keeps focus on it (components/form/SubmitButton.tsx).
  const inactive = (button: HTMLButtonElement) => button.getAttribute('aria-disabled') === 'true'

  it('will not offer to save until something has changed', async () => {
    const root = await mountPlanner()
    const button = buttonByTestId(root, 'retirement-save-settings')!
    expect(button.textContent).toBe('Saved')
    expect(inactive(button)).toBe(true)
    button.click()
    await flush()
    expect(apiPut).not.toHaveBeenCalled()

    await type(inputByTestId(root, 'retirement-input-return')!, '8')
    expect(button.textContent).toBe('Save assumptions')
    expect(inactive(button)).toBe(false)
    expect(byTestId(root, 'retirement-header')!.textContent).toContain('Unsaved changes')
  })

  it('sends what is on screen and confirms', async () => {
    const root = await mountPlanner()
    await advanced(root)

    await type(inputByTestId(root, 'retirement-input-networth')!, '54321')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()

    expect(apiPut).toHaveBeenCalledTimes(1)
    const [path, body] = apiPut.mock.calls[0]!
    expect(path).toBe(SETTINGS)
    expect(body.netWorth).toBe(54321)
    expect(body.mode).toBe('advanced')
    expect(showToast).toHaveBeenCalledWith('Saved your retirement assumptions.', 'success')
    expect(inactive(buttonByTestId(root, 'retirement-save-settings')!)).toBe(true)
    expect(byTestId(root, 'retirement-header')!.textContent).toContain('Saved · just now')
  })

  it('says so beside the button, with no toast, and stays editable when the save fails', async () => {
    apiPut.mockRejectedValueOnce(new Error('offline'))
    // The kit logs a failure that has no words for a person; this one is expected.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const root = await mountPlanner()
    await advanced(root)

    await type(inputByTestId(root, 'retirement-input-networth')!, '54321')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()

    expect(byTestId(root, 'retirement-assumptions-notice')!.textContent).toBe(
      "Couldn't save your retirement plan. Try again."
    )
    expect(showToast).not.toHaveBeenCalled()
    expect(inactive(buttonByTestId(root, 'retirement-save-settings')!)).toBe(false)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('54321')
    logged.mockRestore()
  })

  it('saves an auto-filled contribution rather than rejecting it as invalid', async () => {
    // What the derivation produced from real data: an average of money, which is a division,
    // which is not a round number.
    serverSettings = { monthlyContribution: 7.292500000001382 }
    const root = await mountPlanner()

    // Saving is gated on having changed something, so change something.
    await type(inputByTestId(root, 'retirement-input-return')!, '8')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(apiPut.mock.calls[0]![1].monthlyContribution).toBeCloseTo(7.29, 10)
    expect(byTestId(root, 'retirement-assumptions-notice')!.textContent).toBe('')
  })

  it('sends the contribution it was given back unchanged', async () => {
    serverSettings = { monthlyContribution: 1200 }
    const root = await mountPlanner()
    await type(inputByTestId(root, 'retirement-input-contribution')!, '500')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    // The reported bug: a contribution of exactly the default is a real answer, and has to reach
    // the server as one.
    expect(apiPut.mock.calls[0]![1].monthlyContribution).toBe(500)
  })
})

describe('a read that fails', () => {
  /** Whether the plan and its projection are on screen, with their Save and Reset. */
  const planShown = (root: HTMLElement) =>
    ['retirement-assumptions', 'retirement-results'].map(
      (id) => byTestId(root, id)!.style.display !== 'none'
    )

  /** The plan's next read fails; the goals' reads go on. */
  const failNextPlan = () => {
    let failed = false
    apiGet.mockImplementation(async (path: string) => {
      if (path === SETTINGS && !failed) {
        failed = true
        throw new Error('offline')
      }
      return serverGet(path)
    })
  }

  // The page used to keep the starting figures under the message, with a Save that worked: one
  // change and a press put them over the plan the read had not brought.
  it('shows no plan to save when the stored one could not be read, and offers a retry', async () => {
    failNextPlan()
    const root = await mountPlanner()

    const banner = byTestId(root, 'retirement-settings-error')!
    expect(banner.getAttribute('role')).toBe('alert')
    expect(banner.textContent).toContain("Your retirement assumptions didn't load.")
    expect(planShown(root)).toEqual([false, false])
    expect(buttonByTestId(root, 'retirement-reset-defaults')!.disabled).toBe(true)
    // The goals are a read of their own.
    expect(byTestId(root, 'retirement-goals')).not.toBeNull()

    serverSettings = { netWorth: 4000 }
    ;[...banner.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!.click()
    await flush()
    await flush()
    expect(byTestId(root, 'retirement-settings-error')).toBeNull()
    expect(planShown(root)).toEqual([true, true])
    expect(buttonByTestId(root, 'retirement-reset-defaults')!.disabled).toBe(false)
    expect(netWorthSeries(root)[0]).toBe(4000)
  })

  it('shows none of the last profile’s plan when the opened one’s could not be read', async () => {
    serverSettings = { netWorth: 4000 }
    const root = await mountPlanner()
    expect(planShown(root)).toEqual([true, true])

    failNextPlan()
    openProfile(2, [2])
    bumpProfileVersion()
    await flush()
    await flush()

    expect(byTestId(root, 'retirement-settings-error')).not.toBeNull()
    expect(planShown(root)).toEqual([false, false])
  })

  it('keeps the plan it has when reading it again fails', async () => {
    serverSettings = { netWorth: 4000 }
    const root = await mountPlanner()

    failNextPlan()
    invalidateEntity('retirement')
    await flush()
    await flush()

    expect(byTestId(root, 'retirement-settings-error')).not.toBeNull()
    expect(planShown(root)).toEqual([true, true])
    expect(netWorthSeries(root)[0]).toBe(4000)
  })

  it('says the goals did not load, instead of offering a first goal, and offers a retry', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === GOALS) throw new Error('offline')
      return { settings: DEFAULT_SETTINGS, filled: [], missing: [], startMonth: '2026-01' }
    })
    const root = await mountPlanner()

    const banner = byTestId(root, 'retirement-goals-error')!
    expect(banner.getAttribute('role')).toBe('alert')
    expect(banner.textContent).toContain("Your retirement goals didn't load.")
    expect(byTestId(root, 'retirement-goals')!.textContent).toContain(
      "Retirement goals didn't load"
    )
    expect(root.textContent).not.toContain('Add your first retirement goal')
    // The plan above is unaffected.
    expect(byTestId(root, 'retirement-settings-error')).toBeNull()

    apiGet.mockImplementation(async (path: string) => {
      if (path === GOALS)
        return {
          goals: [
            {
              id: 1,
              profile_id: 1,
              name: 'Sample Bridge Pot',
              target_amount: 100000,
              current_amount: 25000,
            },
          ],
        }
      return { settings: DEFAULT_SETTINGS, filled: [], missing: [], startMonth: '2026-01' }
    })
    ;[...banner.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!.click()
    await flush()
    await flush()
    expect(byTestId(root, 'retirement-goals-error')).toBeNull()
    expect(byTestId(root, 'retirement-goal-name')!.textContent).toBe('Sample Bridge Pot')
    expect(byTestId(root, 'retirement-goal-balance')!.textContent).toContain('(25%)')
  })
})

describe('the chart and the model agree', () => {
  it('plots exactly what the shared model returns for the settings on screen', async () => {
    serverSettings = {
      netWorth: 50000,
      monthlyContribution: 900,
      annualReturnPct: 7,
      annualInflationPct: 2.5,
      birthMonth: '1994-01',
      lifeExpectancyAge: 90,
    }
    const root = await mountPlanner()

    const expected = projectRetirement(
      settingsToInput({ ...DEFAULT_SETTINGS, ...serverSettings } as RetirementSettings, '2026-01')
    )
    const yearlyReal = expected.rows
      .filter((_, i) => i % 12 === 0)
      .map((r) => Math.max(0, Math.round(r.netWorthReal)))

    expect(netWorthSeries(root)).toHaveLength(yearlyReal.length)
    expect(netWorthSeries(root)[0]).toBe(yearlyReal[0])
    expect(netWorthSeries(root)[20]).toBe(yearlyReal[20])
    expect(yearColumns(root)[0]!.getAttribute('aria-label')).toMatch(/^2026 \(Age 32\): /)
    expect(byTestId(root, 'retirement-summary')!.textContent).toContain('Investment growth')
    expect(byTestId(root, 'retirement-summary')!.textContent).toContain(
      `${expected.realAnnualReturnPct.toFixed(2)}%`
    )
  })
})

describe('controls that change the horizon', () => {
  it('lengthens the projection once an age can be counted to', async () => {
    serverSettings = { birthMonth: '1994-01', lifeExpectancyAge: 70 }
    const root = await mountPlanner()
    const short = netWorthSeries(root).length

    await type(inputByTestId(root, 'retirement-input-life')!, '95')
    expect(netWorthSeries(root).length).toBeGreaterThan(short)
    expect(byTestId(root, 'retirement-assumptions')!.textContent).toContain('Age 95')
  })

  it('does not print an infinite or broken figure when the withdrawal rate is cleared', async () => {
    const root = await mountPlanner()
    await advanced(root)
    await type(inputByTestId(root, 'retirement-input-swr')!, '')
    const page = byTestId(root, 'retirement-planner')!.textContent!
    expect(page).not.toContain('Infinity')
    expect(page).not.toContain('NaN')
  })
})

describe('the withdrawal rate says what it pays', () => {
  const runway = (root: HTMLElement) =>
    [...byTestId(root, 'retirement-summary')!.children].find((c) =>
      c.textContent!.startsWith('Runway')
    )!.textContent!

  it('changes the monthly draw as the slider is dragged', async () => {
    serverSettings = { safeWithdrawalRatePct: 4, netWorth: 100000, annualReturnPct: 7 }
    const root = await mountPlanner()
    expect(runway(root)).toContain('at 4.0%')
    const atFour = money(runway(root))

    const slider = inputByTestId(root, 'retirement-slider-swr')!
    slider.value = '5'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(runway(root)).toContain('at 5.0%')
    expect(money(runway(root))).toBeGreaterThan(atFour)
  })

  it('drives the same value from the slider and the number box', async () => {
    const root = await mountPlanner()
    const slider = inputByTestId(root, 'retirement-slider-swr')!
    slider.value = '4.3'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()

    // The box is the advanced mode's, and shows what the slider set, rounded clean.
    await advanced(root)
    const box = inputByTestId(root, 'retirement-input-swr')!
    expect(box.value).toBe('4.3')

    // A figure the slider's tenths cannot land on is still allowed: the box is there for that.
    await type(box, '3.25')
    box.blur()
    await flush()
    await simple(root)
    expect(Number(inputByTestId(root, 'retirement-slider-swr')!.value)).toBeCloseTo(3.25, 1)
    expect(byTestId(root, 'retirement-assumptions')!.textContent).not.toContain('NaN')
  })
})

/**
 * These are the bugs the planner actually shipped with, in the order a user hit them. Each one is
 * a regression test rather than a feature test: the arithmetic was fine, the controls were not
 * usable.
 */
describe('the controls behave like controls', () => {
  it('keeps focus in a list row across a whole number, one keystroke at a time', async () => {
    const root = await mountPlanner()
    await advanced(root)

    const field = labelled("Monthly spending in today's money")[0]!
    field.focus()

    // Typing "4500" is four separate input events, and every one of them rewrites the array
    // behind the row. Keyed by reference, <For> would rebuild the row each time and the caret
    // would land back on the body after the first digit.
    for (const text of ['4', '45', '450', '4500']) {
      await type(labelled("Monthly spending in today's money")[0]!, text)
      expect(document.activeElement).toBe(field)
      expect(labelled("Monthly spending in today's money")[0]).toBe(field)
    }

    expect(field.value).toBe('4500')
  })

  it('keeps focus while editing a lifestyle name', async () => {
    const root = await mountPlanner()
    await advanced(root)
    const field = labelled('Lifestyle name')[0]!
    field.focus()

    for (const text of ['C', 'Co', 'Cos', 'Cosy']) {
      await type(labelled('Lifestyle name')[0]!, text)
      expect(document.activeElement).toBe(field)
    }
    expect(field.value).toBe('Cosy')
  })

  it('lets a number field be emptied instead of snapping back to 0', async () => {
    const root = await mountPlanner()
    await advanced(root)
    const netWorth = inputByTestId(root, 'retirement-input-networth')!
    await type(netWorth, '5000')
    expect(netWorth.value).toBe('5000')

    await type(netWorth, '')
    // The box stays empty while it has focus. Writing "0" back under the caret is what made this
    // field impossible to retype.
    expect(netWorth.value).toBe('')

    netWorth.dispatchEvent(new Event('blur', { bubbles: true }))
    await flush()
    expect(netWorth.value).toBe('0')
  })

  it('lets a decimal be typed without the field rewriting itself', async () => {
    const root = await mountPlanner()
    await advanced(root)
    const swr = inputByTestId(root, 'retirement-input-swr')!

    for (const text of ['3', '3.7', '3.75']) {
      await type(swr, text)
      expect(swr.value).toBe(text)
    }
  })

  it('leaves a half-typed number alone instead of clearing it', async () => {
    const root = await mountPlanner()
    await advanced(root)
    const swr = inputByTestId(root, 'retirement-input-swr')!

    // Mid-way through "3.75" the text reads "3.", which a number input reports as an empty value
    // while still showing the "3." to the user. Writing anything back here is what used to eat
    // the keystroke.
    swr.focus()
    swr.value = ''
    swr.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(swr.value).toBe('')

    await type(swr, '3.75')
    expect(swr.value).toBe('3.75')
  })
})

/**
 * Pages stay mounted since the keep-alive host (#317): they are hidden with CSS, not unmounted, so
 * an onMount loader fires once for the whole session. Switching profile in the sidebar left this
 * page showing the previous profile's plan until the page was reloaded by hand.
 */
describe('a profile switch reloads the plan', () => {
  it('re-asks the server when the active profile changes', async () => {
    serverSettings = { netWorth: 1000 }
    const root = await mountPlanner()
    expect(settingsReads()).toBe(1)
    expect(netWorthSeries(root)[0]).toBe(1000)

    // The other profile's saved plan.
    serverSettings = { netWorth: 250000 }
    bumpProfileVersion()
    await flush()
    await flush()

    expect(settingsReads()).toBe(2)
    expect(netWorthSeries(root)[0]).toBe(250000)
  })

  it('does not refetch while the page is hidden, and catches up on return', async () => {
    serverSettings = { netWorth: 1000 }
    const root = await mountPlanner()
    expect(settingsReads()).toBe(1)

    // Away on another page: a switch there must not fan out a fetch from every mounted page.
    setPage('dashboard')
    await flush()
    serverSettings = { netWorth: 777 }
    bumpProfileVersion()
    await flush()
    expect(settingsReads()).toBe(1)

    setPage('retirement')
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
    expect(netWorthSeries(root)[0]).toBe(777)
  })

  it('leaves unsaved edits alone when nothing changed profile', async () => {
    const root = await mountPlanner()
    await advanced(root)
    await type(inputByTestId(root, 'retirement-input-networth')!, '4242')
    setPage('dashboard')
    await flush()
    setPage('retirement')
    await flush()
    // A plain revisit is not a refetch: that is what keeps navigation instant, and it is also
    // what stops a typed-but-unsaved figure being thrown away.
    expect(settingsReads()).toBe(1)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('4242')
  })
})

/**
 * What the plan fills in (what the accounts hold, what has moved through them, the age a
 * retirement goal already knows) is read from the user's data on every load, so a write to any of
 * it has to reach the page, and so does a resume after time away.
 *
 * It must not cost the user an edit. A resume after a minute away bumps every counter, and a
 * reload would replace typed-but-unsaved assumptions with the server's. Those are kept; saving
 * re-derives on the server anyway. A profile switch still reloads, because the edits belong to the
 * profile that was left.
 */
describe('the plan follows the data it is derived from', () => {
  /**
   * Type a figure and move on. A field owns its text while it has focus, so the displayed value
   * only says what the model holds once the field is left, as it is by any click elsewhere.
   */
  async function editNetWorth(root: HTMLElement, value: string) {
    await advanced(root)
    const input = inputByTestId(root, 'retirement-input-networth')!
    await type(input, value)
    input.blur()
    await flush()
  }

  it.each(['transactions', 'accounts', 'retirement-goals', 'retirement'])(
    're-asks the server once when %s is written elsewhere',
    async (tag) => {
      serverSettings = { netWorth: 1000 }
      const root = await mountPlanner()

      serverSettings = { netWorth: 1500 }
      invalidateEntity(tag)
      await flush()
      await flush()

      expect(settingsReads()).toBe(2)
      expect(netWorthSeries(root)[0]).toBe(1500)
    }
  )

  it('re-asks once for a transaction, which moves the cashflow and the balances together', async () => {
    await mountPlanner()
    invalidateForRequest('/api/transactions', 'POST', true)
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
  })

  it('re-asks once when the app resumes', async () => {
    await mountPlanner()
    invalidateAllEntities()
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
  })

  it('does not refetch while the page is hidden, and catches up once on return', async () => {
    await mountPlanner()
    setPage('dashboard')
    await flush()
    invalidateEntity('transactions')
    invalidateEntity('accounts')
    await flush()
    expect(settingsReads()).toBe(1)

    setPage('retirement')
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
  })

  it('keeps unsaved edits when the data changes under them', async () => {
    const root = await mountPlanner()
    await editNetWorth(root, '4242')

    serverSettings = { netWorth: 1500 }
    invalidateEntity('transactions')
    invalidateEntity('accounts')
    await flush()
    await flush()
    expect(settingsReads()).toBe(1)

    // A resume may have a new monthly income, so the plan is read, and only that is taken from it.
    invalidateAllEntities()
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('4242')
    expect(buttonByTestId(root, 'retirement-save-settings')!.getAttribute('aria-disabled')).toBe(
      null
    )
  })

  describe('and the income Gross to Net puts in it', () => {
    const income = (root: HTMLElement) => inputByTestId(root, 'retirement-input-income')!

    async function editIncome(root: HTMLElement, value: string) {
      await advanced(root)
      await type(income(root), value)
      income(root).blur()
      await flush()
    }

    async function changedElsewhere(settings: Partial<RetirementSettings>, filled = false) {
      apiGet.mockImplementation(async (path: string) => ({
        ...((await serverGet(path)) as object),
        settings: { ...DEFAULT_SETTINGS, ...settings },
        filled: filled ? [{ field: 'monthlyIncome' }] : [],
      }))
      invalidateEntity('retirement')
      await flush()
      await flush()
    }

    it('beside unsaved edits, so saving them does not undo it', async () => {
      const root = await mountPlanner()
      await editNetWorth(root, '4242')
      await changedElsewhere({ monthlyIncome: 1370, netWorth: 1500 })

      expect(income(root).value).toBe('1370')
      expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('4242')
      buttonByTestId(root, 'retirement-save-settings')!.click()
      await flush()
      await flush()
      expect(apiPut.mock.calls[0]![1]).toMatchObject({ netWorth: 4242, monthlyIncome: 1370 })
    })

    it('over one typed here before it, and back out again with its Undo', async () => {
      const root = await mountPlanner()
      await editIncome(root, '3000')
      await changedElsewhere({ monthlyIncome: 1370 })
      expect(income(root).value).toBe('1370')
      await changedElsewhere({ monthlyIncome: 1200 }, true)
      expect(income(root).value).toBe('1200')
    })

    it('but keeps one typed here when nothing was set elsewhere', async () => {
      serverSettings = { monthlyIncome: 1200 }
      const root = await mountPlanner()
      await editIncome(root, '3000')
      // The same plan read again, and one whose income only follows the entries.
      await changedElsewhere({ monthlyIncome: 1200 })
      expect(income(root).value).toBe('3000')
      await changedElsewhere({ monthlyIncome: 1250 }, true)
      expect(income(root).value).toBe('3000')
    })
  })

  it('still reloads on a profile switch while editing', async () => {
    const root = await mountPlanner()
    await editNetWorth(root, '4242')

    // The other profile's plan. The typed figure was for the profile that was left.
    serverSettings = { mode: 'advanced', netWorth: 250000 }
    openProfile(2, [2])
    bumpProfileVersion()
    await flush()
    await flush()

    expect(settingsReads()).toBe(2)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('250000')
  })

  it('keeps unsaved edits through a quick entry, which moves the profile version too', async () => {
    const root = await mountPlanner()
    await editNetWorth(root, '4242')

    bumpProfileVersion()
    await flush()
    await flush()

    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('4242')
  })

  it('drops a late answer about the profile that was left', async () => {
    let answerLeft!: (value: unknown) => void
    apiGet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerLeft = resolve
        })
    )
    const root = await mountPlanner()

    serverSettings = { netWorth: 250000 }
    openProfile(2, [2])
    bumpProfileVersion()
    await flush()
    await flush()
    expect(netWorthSeries(root)[0]).toBe(250000)

    answerLeft({ settings: { ...DEFAULT_SETTINGS, netWorth: 4000 }, filled: [], missing: [] })
    await flush()
    await flush()
    expect(netWorthSeries(root)[0]).toBe(250000)
  })

  it('follows the data again once the edits are saved, without re-asking for its own save', async () => {
    const root = await mountPlanner()
    // The save bumps what apiFetch bumps for it, before the handler sees the answer.
    apiPut.mockImplementationOnce(async (path: string, body: RetirementSettings) => {
      invalidateForRequest(path, 'PUT', true)
      return { settings: body, filled: [] }
    })
    await editNetWorth(root, '4242')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()
    // The save's own answer is applied; asking again would be a second fetch for one write.
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(settingsReads()).toBe(1)

    serverSettings = { mode: 'advanced', netWorth: 1500 }
    invalidateEntity('transactions')
    await flush()
    await flush()
    expect(settingsReads()).toBe(2)
    expect(inputByTestId(root, 'retirement-input-networth')!.value).toBe('1500')
  })
})

/**
 * The chart marks when each lifestyle is reached: a tag on the projection line naming the age (or
 * the month, with no date of birth to count from) and the lifestyle. The tags are drawn for the
 * first two lifestyles, the ones the planner summarises.
 */
describe('the chart marks when each lifestyle is reached', () => {
  const markerToggle = (root: HTMLElement) => buttonByTestId(root, 'retirement-toggle-markers')!

  it('marks each lifestyle that is reached, on by default', async () => {
    serverSettings = {
      netWorth: 50000,
      monthlyContribution: 1500,
      birthMonth: '1994-01',
      lifestyles: [
        { id: 'a', label: 'Sample Lean', monthlySpendToday: 1000 },
        { id: 'b', label: 'Sample Comfortable', monthlySpendToday: 2000 },
      ],
    }
    const root = await mountPlanner()
    expect(markerToggle(root).getAttribute('aria-pressed')).toBe('true')
    const tags = milestoneTags(root)
    expect(tags).toHaveLength(2)
    expect(tags[0]).toMatch(/^Age \d+ · Sample Lean$/)
    expect(tags[1]).toMatch(/^Age \d+ · Sample Comfortable$/)
  })

  it('names the month of the crossing when there is no age to count to', async () => {
    serverSettings = { netWorth: 50000, monthlyContribution: 1500 }
    const root = await mountPlanner()
    const expected = projectRetirement(
      settingsToInput({ ...DEFAULT_SETTINGS, ...serverSettings } as RetirementSettings, '2026-01')
    ).lifestyles[0]!.crossing!
    const [year, month] = expected.month.split('-')
    const monthName = new Date(Number(year), Number(month) - 1, 1).toLocaleString('en', {
      month: 'short',
    })
    const tags = milestoneTags(root)
    expect(tags).toHaveLength(1)
    expect(tags[0]).toContain(monthName)
    expect(tags[0]).toContain(year)
    expect(tags[0]).toMatch(/ · Retirement$/)
  })

  it('marks nothing for a lifestyle the plan never reaches, and says so', async () => {
    serverSettings = {
      netWorth: 0,
      monthlyContribution: 0,
      lifestyles: [{ id: 'a', label: 'Sample Never', monthlySpendToday: 9000 }],
    }
    const root = await mountPlanner()
    expect(milestoneTags(root)).toEqual([])
    expect(targetLabels(root)).toEqual(['Sample Never · €2.70M'])
    expect(lead(root)).toMatch(/^Sample Never stays out of reach through \d{4}\.$/)
  })

  it('clears the markers when the toggle is turned off', async () => {
    serverSettings = { netWorth: 50000, monthlyContribution: 1500 }
    const root = await mountPlanner()
    expect(milestoneTags(root)).toHaveLength(1)

    markerToggle(root).click()
    await flush()
    expect(markerToggle(root).getAttribute('aria-pressed')).toBe('false')
    expect(milestoneTags(root)).toEqual([])
  })

  it('follows an edit to a lifestyle without a reload', async () => {
    serverSettings = {
      mode: 'advanced',
      netWorth: 50000,
      monthlyIncome: 3500,
      monthlyExpenses: 2000,
      birthMonth: '1994-01',
    }
    const root = await mountPlanner()
    const ageOf = () => Number(/^Age (\d+)/.exec(milestoneTags(root)[0]!)![1])
    const before = ageOf()

    await type(labelled("Monthly spending in today's money")[0]!, '4000')
    expect(ageOf()).toBeGreaterThan(before)
    expect(settingsReads()).toBe(1)
  })

  it('stacks two tags that would otherwise print on top of each other', async () => {
    // Two lifestyles a few euros apart are reached within weeks of each other: their tags would
    // land on the same spot.
    serverSettings = {
      netWorth: 50000,
      monthlyContribution: 1500,
      birthMonth: '1994-01',
      lifestyles: [
        { id: 'a', label: 'Sample Lean', monthlySpendToday: 1000 },
        { id: 'b', label: 'Sample Leaner', monthlySpendToday: 1010 },
      ],
    }
    const root = await mountPlanner()
    const tagBoxes = [
      ...byTestId(root, 'retirement-chart')!.querySelectorAll(
        '[data-test-id="retirement-milestone-tag"] rect'
      ),
    ].map((r) => ({
      x: Number(r.getAttribute('x')),
      y: Number(r.getAttribute('y')),
      w: Number(r.getAttribute('width')),
      h: Number(r.getAttribute('height')),
    }))
    expect(tagBoxes).toHaveLength(2)
    const [a, b] = tagBoxes as [(typeof tagBoxes)[0], (typeof tagBoxes)[0]]
    const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    expect(overlap).toBe(false)
  })

  it('keeps a tag inside the plot when its crossing is at the very edge', async () => {
    // Already past the target on day one: the crossing is the first month, on the left edge.
    serverSettings = { netWorth: 2_000_000, monthlyContribution: 0, birthMonth: '1994-01' }
    const root = await mountPlanner()
    const chart = byTestId(root, 'retirement-chart')!
    const gridLine = chart.querySelector('line')!
    const [left, right] = [Number(gridLine.getAttribute('x1')), Number(gridLine.getAttribute('x2'))]

    const tag = [...chart.querySelectorAll('text')].find(
      (t) => t.textContent === 'Age 32 · Retirement'
    )
    expect(tag).toBeDefined()
    const box = tag!.previousElementSibling!
    expect(box.tagName.toLowerCase()).toBe('rect')
    const x = Number(box.getAttribute('x'))
    expect(x).toBeGreaterThanOrEqual(left)
    expect(x + Number(box.getAttribute('width'))).toBeLessThanOrEqual(right)
  })
})

describe('the plan horizon needs a date of birth', () => {
  it('disables the plan horizon, and says why, when there is no date of birth', async () => {
    // No birth month: shared/retirement.ts falls back to a fixed 60-year span and ignores
    // lifeExpectancyAge, so a slider that looked live moved nothing.
    serverSettings = { lifeExpectancyAge: 90 }
    const root = await mountPlanner()
    const slider = inputByTestId(root, 'retirement-input-life')!
    expect(slider.disabled).toBe(true)
    const head = host.querySelector('label[for="ret-sl-life"]')!.parentElement!.textContent
    expect(head).toContain('Add your birth month')
    expect(head).not.toContain('Age 90')

    await advanced(root)
    expect(inputByTestId(root, 'retirement-input-life')!.disabled).toBe(true)
  })

  it('sets the birth month on the page, after which the horizon moves the projection', async () => {
    serverSettings = { lifeExpectancyAge: 90 }
    const root = await mountPlanner()
    expect(birthMenus(root)).toBe('Month Year')

    await pick(root, 'retirement-input-birth-month', '01')
    expect(birthMenus(root)).toBe('January Year')
    expect(inputByTestId(root, 'retirement-input-life')!.disabled).toBe(true)
    await pick(root, 'retirement-input-birth-year', '1994')
    expect(birthMenus(root)).toBe('January 1994')
    const slider = inputByTestId(root, 'retirement-input-life')!
    expect(slider.disabled).toBe(false)
    const before = netWorthSeries(root).length
    await type(slider, '70')
    expect(netWorthSeries(root).length).toBeLessThan(before)

    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(apiPut.mock.calls[0]![1]).toMatchObject({ birthMonth: '1994-01', lifeExpectancyAge: 70 })
  })

  it('clearing the birth month leaves it unset, not an empty text', async () => {
    serverSettings = { birthMonth: '1994-01', lifeExpectancyAge: 80 }
    const root = await mountPlanner()
    expect(birthMenus(root)).toBe('January 1994')

    await pick(root, 'retirement-input-birth-month', '')
    await pick(root, 'retirement-input-birth-year', '')
    expect(inputByTestId(root, 'retirement-input-life')!.disabled).toBe(true)
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()
    expect(apiPut.mock.calls[0]![1]).toMatchObject({ birthMonth: null })
  })

  it('half a birth month is refused at the field, and the half stays picked', async () => {
    serverSettings = { lifeExpectancyAge: 80 }
    const root = await mountPlanner()
    await pick(root, 'retirement-input-birth-year', '1994')
    buttonByTestId(root, 'retirement-save-settings')!.click()
    await flush()
    await flush()
    expect(apiPut).not.toHaveBeenCalled()
    expect(root.textContent).toContain(
      'Choose the month and year you were born, or leave it blank.'
    )
    expect(birthMenus(root)).toBe('Month 1994')
  })
})

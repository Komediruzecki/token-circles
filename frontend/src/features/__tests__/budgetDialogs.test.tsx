/**
 * Setting a category's budget for a month on the Budgets page that ships
 * (budgetsRedesign/BudgetsRedesign.tsx), run against the real local-first router on
 * fake-indexeddb: its Allocate dialog ("Add allocation", the add button's Budgets chip), the
 * monthly limit typed straight into a category's row, and the phone sheet a row opens.
 *
 * Allocate sent no month, so a budget allocated while another month was on screen was set on this
 * month instead, where the page did not show it. The Set Budget dialogs added a budget on every
 * save (POST /api/budgets), so a category set twice had two budgets that month. Each refused save
 * said "Failed to allocate budget" or "Failed to set budget" in a toast, with nothing marked.
 *
 * Now Allocate checks the amount with the rules both runtimes run (shared/budgetSchema.ts) and
 * marks the field in its own words. A limit typed into a row has no dialog to mark, so it says the
 * rule's words in a toast and puts the stored limit back. The rollover switch says why in a toast.
 *
 * The legacy Categories page had a Set Budget dialog of its own. The Categories page that ships
 * (categoriesRedesign/CategoriesRedesign.tsx) sends the person to Budgets instead, with the
 * category's row picked out and its limit ready to type.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUDGET_MESSAGES as M } from '../../../../shared/budgetSchema'
import { getPage, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { pageAdds } from '../../core/pageAddsRegistry'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { defaultPeriod, label as periodLabel, localMonth, monthPeriod } from '../../utils/period'
import { monthName } from '../budgetForm'
import type { JSX } from 'solid-js'

const GROCERIES = 1

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../budgetsRedesign/BudgetsRedesign'),
    import('../categoriesRedesign/CategoriesRedesign'),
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
  await db.add('categories', {
    id: GROCERIES,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'cart',
    parent_id: null,
    tax_deductible: false,
  } as never)
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPeriod(defaultPeriod())
  window.location.hash = ''
  Element.prototype.scrollIntoView = () => {}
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
  host.remove()
  setPeriod(defaultPeriod())
  setOrbitAddFailed(false)
  window.location.hash = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mount(page: 'budgets' | 'categories', Page: () => JSX.Element): Promise<void> {
  setPage(page)
  dispose = render(() => <Page />, host)
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Groceries')
  })
}

async function mountBudgets(): Promise<void> {
  const { default: Budgets } = await import('../budgetsRedesign/BudgetsRedesign')
  await mount('budgets', Budgets)
  await vi.waitFor(() => {
    expect(limitInput()).not.toBeNull()
  })
}

/** January next year: never the month it is now. */
function anotherMonth(): { period: ReturnType<typeof monthPeriod>; start: string } {
  const year = new Date().getFullYear() + 1
  return { period: monthPeriod(year, 0), start: `${year}-01-01` }
}

const byText = (root: ParentNode, text: string): HTMLButtonElement => {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.textContent?.trim() === text
  )
  if (!button) throw new Error(`no button reads ${text}`)
  return button
}

function type(el: HTMLInputElement, value: string): void {
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const allocateDialog = () =>
  host.querySelector<HTMLElement>('[data-test-id="budgets-allocate-modal"]')

/** Presses "Add allocation", the Budgets chip of the add button. */
async function openAllocate(): Promise<HTMLElement> {
  pageAdds('budgets')
    .find((add) => add.id === 'allocation')!
    .run()
  await vi.waitFor(() => {
    expect(allocateDialog()).not.toBeNull()
  })
  return allocateDialog()!
}

async function budgets(): Promise<Row[]> {
  return (await (await getDB()).getAll('budgets')) as Row[]
}

/** This month's first day, as the runtimes write a budget's start. */
function thisMonthStart(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

/** The control under the label that starts with `text`, as a person finds it. */
function field(root: HTMLElement, text: string): HTMLInputElement {
  const label = Array.from(root.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(text)
  )
  if (!label) throw new Error(`no ${text} field`)
  return document.getElementById(label.htmlFor) as HTMLInputElement
}

const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

/** A budget for Groceries this month, as allocating stores one. */
async function budgetThisMonth(amount: number): Promise<number> {
  return (await (
    await getDB()
  ).add('budgets', {
    profile_id: 1,
    category_id: GROCERIES,
    amount,
    period: 'monthly',
    start_date: thisMonthStart(),
    end_date: null,
    rollover_enabled: false,
    rollover_amount: 0,
    created_at: '2026-01-01T00:00:00.000Z',
  } as never)) as number
}

describe('Allocate', () => {
  it('sets the budget of the month on screen', async () => {
    const other = anotherMonth()
    setPeriod(other.period)
    await mountBudgets()
    const dialog = await openAllocate()
    type(field(dialog, 'Monthly limit'), '250')

    byText(dialog, 'Save budget').click()

    await vi.waitFor(async () => {
      expect(await budgets()).toEqual([
        expect.objectContaining({ category_id: GROCERIES, amount: 250, start_date: other.start }),
      ])
    })
  })

  it('opens on the category without a budget, and Escape shuts it with focus back on its opener', async () => {
    // The header's own "Add allocation" stands in when the add button could not load.
    setOrbitAddFailed(true)
    await mountBudgets()
    const opener = host.querySelector<HTMLButtonElement>(
      '[data-test-id="budgets-add-allocation-btn"]'
    )!
    opener.focus()
    opener.click()
    await vi.waitFor(() => {
      expect(allocateDialog()).not.toBeNull()
    })
    expect(field(allocateDialog()!, 'Category').value).toBe(String(GROCERIES))

    allocateDialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    await vi.waitFor(() => {
      expect(allocateDialog()).toBeNull()
    })
    expect(document.activeElement).toBe(opener)
    expect(await budgets()).toEqual([])
  })
})

describe('Allocate, when the amount is wrong', () => {
  it('marks an amount it cannot read, under the amount, focuses it, and sends nothing', async () => {
    await mountBudgets()
    const dialog = await openAllocate()
    type(field(dialog, 'Monthly limit'), 'lots')

    byText(dialog, 'Save budget').click()
    await settle()

    expect(field(dialog, 'Monthly limit').getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(field(dialog, 'Monthly limit'))).toContain(M.amountNumber)
    expect(document.activeElement).toBe(field(dialog, 'Monthly limit'))
    expect(await budgets()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount below zero', async () => {
    await mountBudgets()
    const dialog = await openAllocate()
    type(field(dialog, 'Monthly limit'), '-5')

    byText(dialog, 'Save budget').click()
    await settle()

    expect(describedBy(field(dialog, 'Monthly limit'))).toContain(M.amountNegative)
    expect(await budgets()).toEqual([])
  })

  it('says what it set, for which month, and closes', async () => {
    await mountBudgets()
    const dialog = await openAllocate()
    type(field(dialog, 'Monthly limit'), '250,50')

    byText(dialog, 'Save budget').click()

    await vi.waitFor(() => {
      expect(allocateDialog()).toBeNull()
    })
    expect(await budgets()).toEqual([expect.objectContaining({ amount: 250.5 })])
    expect(successToasts()).toEqual([
      `Set the Groceries budget for ${monthName(localMonth())} to €250.50.`,
    ])
    expect(failureToasts()).toEqual([])
  })

  it('marks a category deleted while the dialog was open, under the category', async () => {
    await mountBudgets()
    const dialog = await openAllocate()
    type(field(dialog, 'Monthly limit'), '250')
    await (await getDB()).delete('categories', GROCERIES)

    byText(dialog, 'Save budget').click()

    await vi.waitFor(() => {
      expect(describedBy(field(dialog, 'Category'))).toBe(M.category)
    })
    expect(allocateDialog()).not.toBeNull()
    expect(await budgets()).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})

/** The monthly limit typed straight into Groceries' row on a wide screen. */
const limitInput = () =>
  host.querySelector<HTMLInputElement>('input[aria-label="Groceries monthly budget limit"]')

/** Types a limit into the row and leaves the field, as a person does to save it. */
async function setLimitInRow(amount: string): Promise<void> {
  await vi.waitFor(() => {
    expect(limitInput()?.disabled).toBe(false)
  })
  const input = limitInput()!
  type(input, amount)
  input.blur()
}

describe("a category's limit typed into its row", () => {
  it("changes the month's budget instead of adding one", async () => {
    await mountBudgets()

    await setLimitInRow('250')
    await vi.waitFor(async () => {
      expect(await budgets()).toEqual([expect.objectContaining({ amount: 250 })])
    })
    await vi.waitFor(() => {
      expect(limitInput()?.value).toBe('250')
    })
    await setLimitInRow('300')

    await vi.waitFor(async () => {
      expect(await budgets()).toEqual([
        expect.objectContaining({
          category_id: GROCERIES,
          amount: 300,
          start_date: thisMonthStart(),
        }),
      ])
    })
  })

  it('sets the budget of the month on screen', async () => {
    const other = anotherMonth()
    setPeriod(other.period)
    await mountBudgets()

    await setLimitInRow('250')

    await vi.waitFor(async () => {
      expect(await budgets()).toEqual([
        expect.objectContaining({ category_id: GROCERIES, amount: 250, start_date: other.start }),
      ])
    })
    expect(successToasts()).toEqual([
      `Set Groceries budget for ${periodLabel(other.period)} to €250.00.`,
    ])
  })

  it('says an amount it cannot read, puts the stored limit back, and sends nothing', async () => {
    await budgetThisMonth(250)
    await mountBudgets()
    await vi.waitFor(() => {
      expect(limitInput()?.value).toBe('250')
    })

    await setLimitInRow('abc')

    await vi.waitFor(() => {
      expect(failureToasts()).toEqual(['Enter a valid amount.'])
    })
    expect(limitInput()!.value).toBe('250')
    expect(await budgets()).toEqual([expect.objectContaining({ amount: 250 })])
  })

  it("says an amount below zero in the rules' words, and sends nothing", async () => {
    await budgetThisMonth(250)
    await mountBudgets()

    await setLimitInRow('-1')

    await vi.waitFor(() => {
      expect(failureToasts()).toEqual([M.amountNegative])
    })
    expect(limitInput()!.value).toBe('250')
    expect(await budgets()).toEqual([expect.objectContaining({ amount: 250 })])
  })
})

describe('the phone sheet a row opens', () => {
  const sheet = () => host.querySelector<HTMLElement>('[data-test-id="budgets-limit-sheet"]')
  const openSheet = async () => {
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit Groceries limit and rollover"]')!
      .click()
    await vi.waitFor(() => {
      expect(sheet()).not.toBeNull()
    })
    return sheet()!
  }
  const sheetAmount = () =>
    sheet()!.querySelector<HTMLInputElement>('input[aria-label="Groceries monthly limit"]')!

  it("opens on the month's budget, saves a new one in its place, and says so", async () => {
    await budgetThisMonth(250)
    await mountBudgets()
    await openSheet()
    expect(sheetAmount().value).toBe('250')

    type(sheetAmount(), '320')
    byText(sheet()!, 'Save limit').click()

    await vi.waitFor(() => {
      expect(sheet()).toBeNull()
    })
    expect(await budgets()).toEqual([
      expect.objectContaining({ amount: 320, start_date: thisMonthStart() }),
    ])
    expect(successToasts()).toEqual([
      `Set Groceries budget for ${periodLabel(defaultPeriod())} to €320.00.`,
    ])
    expect(failureToasts()).toEqual([])
  })

  it('stays open on an amount it cannot read, and sends nothing', async () => {
    await budgetThisMonth(250)
    await mountBudgets()
    await openSheet()

    type(sheetAmount(), 'abc')
    byText(sheet()!, 'Save limit').click()

    await vi.waitFor(() => {
      expect(failureToasts()).toEqual(['Enter a valid amount.'])
    })
    expect(sheet()).not.toBeNull()
    expect(await budgets()).toEqual([expect.objectContaining({ amount: 250 })])
  })

  it('shuts on Escape without saving', async () => {
    await budgetThisMonth(250)
    await mountBudgets()
    await openSheet()
    type(sheetAmount(), '999')

    sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    await vi.waitFor(() => {
      expect(sheet()).toBeNull()
    })
    expect(await budgets()).toEqual([expect.objectContaining({ amount: 250 })])
  })
})

// The app stored budgets like this: local-first's backfill summed 0.1, 0.2 and 0.3 to
// 0.6000000000000001, and older rows and MCP clients can carry the same. The dialogs opened on
// that text, and the cents rule refused it, so a budget nobody touched could not be saved.
describe('a budget stored with a float error', () => {
  const NOISY = 0.1 + 0.2 + 0.3

  it('opens Allocate on the amount to the cent, and saved untouched it writes nothing', async () => {
    await budgetThisMonth(NOISY)
    await mountBudgets()
    const dialog = await openAllocate()
    expect(field(dialog, 'Monthly limit').value).toBe('0.6')

    byText(dialog, 'Save budget').click()

    await vi.waitFor(() => {
      expect(allocateDialog()).toBeNull()
    })
    // An edit changes what the person changed: the budget stays as it was stored.
    expect(await budgets()).toEqual([expect.objectContaining({ amount: NOISY })])
    expect(successToasts()).toEqual([
      `Set the Groceries budget for ${monthName(localMonth())} to €0.60.`,
    ])
    expect(failureToasts()).toEqual([])
  })

  it('shows the amount to the cent in the row and in the phone sheet', async () => {
    await budgetThisMonth(NOISY)
    await mountBudgets()
    const rowValue = limitInput()!.value
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit Groceries limit and rollover"]')!
      .click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="budgets-limit-sheet"]')).not.toBeNull()
    })
    expect(
      host.querySelector<HTMLInputElement>('input[aria-label="Groceries monthly limit"]')!.value
    ).toBe('0.6')
    expect(rowValue).toBe('0.6')
  })

  it('saves the phone sheet left as it opened without refusing it', async () => {
    await budgetThisMonth(NOISY)
    await mountBudgets()
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit Groceries limit and rollover"]')!
      .click()
    const sheet = () => host.querySelector<HTMLElement>('[data-test-id="budgets-limit-sheet"]')
    await vi.waitFor(() => {
      expect(sheet()).not.toBeNull()
    })

    byText(sheet()!, 'Save limit').click()

    await vi.waitFor(() => {
      expect(sheet()).toBeNull()
    })
    expect(await budgets()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })
})

describe('the rollover switch', () => {
  it("says why it could not change, in the runtime's words", async () => {
    const id = await budgetThisMonth(250)
    await mountBudgets()
    let toggle: HTMLButtonElement | null = null
    await vi.waitFor(() => {
      toggle = host.querySelector<HTMLButtonElement>(
        '[data-test-id="budgets-allocation-row"] button[aria-pressed]'
      )
      expect(toggle?.disabled).toBe(false)
    })
    // Deleted in another tab.
    await (await getDB()).delete('budgets', id)

    toggle!.click()

    await vi.waitFor(() => {
      expect(failureToasts()).toEqual(['Budget not found'])
    })
  })

  it('turns rollover on for the budget, and says so', async () => {
    const id = await budgetThisMonth(250)
    await mountBudgets()
    let toggle: HTMLButtonElement | null = null
    await vi.waitFor(() => {
      toggle = host.querySelector<HTMLButtonElement>(
        '[data-test-id="budgets-allocation-row"] button[aria-pressed]'
      )
      expect(toggle?.disabled).toBe(false)
    })
    expect(toggle!.getAttribute('aria-pressed')).toBe('false')

    toggle!.click()

    await vi.waitFor(async () => {
      expect(((await (await getDB()).get('budgets', id)) as Row).rollover_enabled).toBeTruthy()
    })
    expect(successToasts()).toEqual(['Groceries rollover turned on.'])
  })
})

describe('Set budget on a Categories page row', () => {
  it('takes the person to Budgets, to the category they pressed it for', async () => {
    const { default: Categories } = await import('../categoriesRedesign/CategoriesRedesign')
    await mount('categories', Categories)
    let setBudget: HTMLButtonElement | null = null
    await vi.waitFor(() => {
      setBudget = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Set budget for Groceries"]'
      )
      expect(setBudget).not.toBeNull()
    })

    setBudget!.click()

    expect(window.location.hash).toBe(`#budgets?focusCategory=${GROCERIES}`)
    expect(getPage()).toBe('budgets')
  })

  it("opens Budgets on that category's row, its limit ready to type", async () => {
    window.location.hash = `#budgets?focusCategory=${GROCERIES}`
    await mountBudgets()

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(limitInput())
    })
    expect(
      host
        .querySelector(`[data-test-id="budgets-allocation-row"][data-category-id="${GROCERIES}"]`)
        ?.getAttribute('data-focused')
    ).toBe('true')
  })
})

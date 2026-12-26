/**
 * With two profiles selected, the Goals, Categories and Budgets pages list both profiles' rows, and
 * a change to a row goes to the profile that owns it. A change to another profile's goal, category
 * or budget used to answer 404 (or be refused at the category): the app sent it as the active
 * profile.
 *
 * Both profiles hold a "Sample Groceries" category with a 200.00 budget this month and a "Sample
 * Rainy Day" goal, so each row says whose it is, and a change to one never touches the other. Run
 * against the real local-first router on fake-indexeddb: the requests are the ones the pages send,
 * and the stores are read back to prove where they landed. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS } from '../../../../shared/householdAccess'
import { asked, choicesOf } from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { defaultPeriod, localMonth } from '../../utils/period'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const ROBIN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const SAM = { id: 2, name: 'Sam Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** Each profile's category, goal and this month's budget. */
const OWN: Record<number, { category: number; goal: number; budget: number }> = {
  1: { category: 31, goal: 61, budget: 71 },
  2: { category: 32, goal: 62, budget: 72 },
}
const ROBINS = OWN[1]!
const SAMS = OWN[2]!

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../goalsRedesign/GoalsRedesign')
  await import('../categoriesRedesign/CategoriesRedesign')
  await import('../budgetsRedesign/BudgetsRedesign')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1,2]')
  localStorage.setItem('localCurrency', 'EUR')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ROBIN)
  await db.add('profiles', SAM)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const profile of [ROBIN.id, SAM.id]) {
    const own = OWN[profile]!
    await db.add('categories', {
      id: own.category,
      profile_id: profile,
      name: 'Sample Groceries',
      type: 'expense',
      color: '#f97316',
      icon: 'tag',
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await db.add('goals', {
      id: own.goal,
      profile_id: profile,
      name: 'Sample Rainy Day',
      target_amount: 1500,
      current_amount: 0,
      monthly_contribution: 100,
      deadline: null,
      category_id: null,
      tracking_start_date: null,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await db.add('budgets', {
      id: own.budget,
      profile_id: profile,
      category_id: own.category,
      amount: 200,
      period: 'monthly',
      start_date: `${localMonth()}-01`,
      end_date: null,
      rollover_enabled: false,
      rollover_amount: 0,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
  }
  setProfiles([ROBIN, SAM] as unknown as Profile[])
  setCurrentProfile(ROBIN as unknown as Profile)
  for (const toast of toasts()) removeToast(toast.id)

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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  setPeriod(defaultPeriod())
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

/** A profile shared with Robin at `level`, as the Worker's profile list says it. */
function sharedSam(level: 'household_view' | 'household_summary') {
  return { ...SAM, visibility: level, is_owner: 0, household_id: 9 }
}

const READ_ONLY_LEVELS = [
  ['View only', 'household_view'],
  ['Totals only', 'household_summary'],
] as const

async function stored(store: 'goals' | 'categories' | 'budgets', id: number) {
  return (await getDB()).get(store, id) as Promise<Record<string, unknown> | undefined>
}

/** The row of a list whose owner badge names `profile`. */
function rowOf(rows: readonly HTMLElement[], profile: number): HTMLElement | undefined {
  return rows.find(
    (r) =>
      r.querySelector<HTMLElement>('[data-test-id="row-owner"]')?.dataset.profileId ===
      String(profile)
  )
}

/** The name a badge shows, without its initials disc. */
const badgeName = (badge: Element | null | undefined) =>
  badge?.lastElementChild?.textContent?.trim()
const ownerName = (row: HTMLElement | undefined) =>
  badgeName(row?.querySelector('[data-test-id="row-owner"]'))

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

async function confirmDelete(): Promise<void> {
  await vi.waitFor(() => {
    expect(confirmRequests()).toHaveLength(1)
  })
  resolveConfirm(confirmRequests()[0]!.id, true)
}

const toastTexts = () => toasts().map((t) => t.message)

// ── Goals ───────────────────────────────────────────────────────────────────────────────────────

const goalCards = () => [...host.querySelectorAll<HTMLElement>('[data-test-id="goal-card"]')]
const goalModal = () => document.querySelector<HTMLElement>('[data-test-id="goals-modal"]')

async function mountGoals(): Promise<void> {
  setPage('goals')
  history.replaceState(null, '', '#goals')
  const { default: Goals } = await import('../goalsRedesign/GoalsRedesign')
  dispose = render(() => <Goals />, host)
  await vi.waitFor(
    () => {
      expect(goalCards()).toHaveLength(2)
    },
    { timeout: 10_000 }
  )
}

async function openGoalEditor(profile: number): Promise<void> {
  rowOf(goalCards(), profile)!
    .querySelector<HTMLButtonElement>('[data-test-id="goal-edit-btn"]')!
    .click()
  await vi.waitFor(() => {
    expect(goalModal()).not.toBeNull()
  })
}

async function renameGoal(name: string): Promise<void> {
  type(goalModal()!.querySelector<HTMLInputElement>('[data-test-id="goals-form-name"]')!, name)
  goalModal()!.querySelector<HTMLButtonElement>('[data-test-id="goals-modal-submit"]')!.click()
}

describe('two profiles selected: the Goals page', () => {
  it("says whose each goal is, and an edit to Sam's goes to Sam's profile only", async () => {
    await mountGoals()
    expect(ownerName(rowOf(goalCards(), ROBIN.id))).toBe('Robin Sample')
    expect(ownerName(rowOf(goalCards(), SAM.id))).toBe('Sam Sample')

    await openGoalEditor(SAM.id)
    expect(badgeName(goalModal()?.querySelector('[data-test-id="goals-modal-owner"]'))).toBe(
      'Sam Sample'
    )
    // Sam's categories, the only ones Sam's goal can link to.
    goalModal()!.querySelector<HTMLElement>('[data-test-id="line-add-category_id"]')!.click()
    const offered = choicesOf(asked(goalModal()!, 'Linked category'))
    expect(offered.map((choice) => choice.value).filter((v) => v !== '')).toEqual([
      String(SAMS.category),
    ])

    await renameGoal('Sample Roof Fund')
    await vi.waitFor(
      () => {
        expect(goalModal()).toBeNull()
        expect(rowOf(goalCards(), SAM.id)?.textContent).toContain('Sample Roof Fund')
      },
      { timeout: 10_000 }
    )
    expect(await stored('goals', SAMS.goal)).toMatchObject({
      profile_id: SAM.id,
      name: 'Sample Roof Fund',
    })
    expect(await stored('goals', ROBINS.goal)).toMatchObject({ name: 'Sample Rainy Day' })
  })

  it("adds funds to Sam's goal and deletes it, and keeps Robin's of the same name", async () => {
    await mountGoals()
    rowOf(goalCards(), SAM.id)!
      .querySelector<HTMLButtonElement>('[data-test-id="goal-contribute-btn"]')!
      .click()
    const form = await vi.waitFor(() => {
      const found = host.querySelector<HTMLFormElement>('[data-test-id="goal-contribute-form"]')
      expect(found).not.toBeNull()
      return found!
    })
    type(form.querySelector<HTMLInputElement>('[data-test-id="goal-contribute-amount"]')!, '40.50')
    form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
    await vi.waitFor(async () => {
      expect((await stored('goals', SAMS.goal))?.current_amount).toBe(40.5)
    })
    expect(await stored('goals', ROBINS.goal)).toMatchObject({ current_amount: 0 })

    rowOf(goalCards(), SAM.id)!
      .querySelector<HTMLButtonElement>('[data-test-id="goal-delete-btn"]')!
      .click()
    await confirmDelete()
    await vi.waitFor(() => {
      expect(goalCards()).toHaveLength(1)
    })
    expect(await stored('goals', SAMS.goal)).toBeUndefined()
    expect(await stored('goals', ROBINS.goal)).toMatchObject({
      profile_id: ROBIN.id,
      name: 'Sample Rainy Day',
    })
    expect(toastTexts().some((m) => m.includes('already deleted'))).toBe(false)
  })

  it("says why a save was refused when Sam's profile was deleted meanwhile, and changes nothing", async () => {
    await mountGoals()
    await openGoalEditor(SAM.id)
    // Deleted from another tab while the editor is open.
    await (await getDB()).delete('profiles', SAM.id)

    await renameGoal('Sample Roof Fund')
    await vi.waitFor(() => {
      expect(goalModal()?.textContent).toContain(HOUSEHOLD_ACCESS.profileGone)
    })
    expect(await stored('goals', SAMS.goal)).toMatchObject({ name: 'Sample Rainy Day' })
    expect(await stored('goals', ROBINS.goal)).toMatchObject({ name: 'Sample Rainy Day' })
  })

  it.each(READ_ONLY_LEVELS)(
    '%s: no Edit, Delete or Add funds on its card, while their own goal keeps them',
    async (_, level) => {
      setProfiles([ROBIN, sharedSam(level)] as unknown as Profile[])
      await mountGoals()
      const theirs = rowOf(goalCards(), SAM.id)!
      const mine = rowOf(goalCards(), ROBIN.id)!
      for (const id of ['goal-edit-btn', 'goal-delete-btn', 'goal-contribute-btn']) {
        expect(theirs.querySelector(`[data-test-id="${id}"]`), id).toBeNull()
        expect(mine.querySelector(`[data-test-id="${id}"]`), id).not.toBeNull()
      }
    }
  )
})

// ── Categories ──────────────────────────────────────────────────────────────────────────────────

const categoryRows = () => [...host.querySelectorAll<HTMLElement>('[data-test-id="category-card"]')]
const categoryModal = () =>
  document.querySelector<HTMLElement>('[data-test-id="category-modal-overlay"]')

async function mountCategories(): Promise<void> {
  setPage('categories')
  history.replaceState(null, '', '#categories')
  const { default: Categories } = await import('../categoriesRedesign/CategoriesRedesign')
  dispose = render(() => <Categories />, host)
  await vi.waitFor(
    () => {
      expect(categoryRows()).toHaveLength(2)
    },
    { timeout: 10_000 }
  )
}

async function openCategoryEditor(profile: number): Promise<void> {
  rowOf(categoryRows(), profile)!
    .querySelector<HTMLButtonElement>('[data-test-id="edit-category-btn"]')!
    .click()
  await vi.waitFor(() => {
    expect(categoryModal()).not.toBeNull()
  })
}

async function renameCategory(name: string): Promise<void> {
  type(asked(categoryModal()!, 'Name') as HTMLInputElement, name)
  categoryModal()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

describe('two profiles selected: the Categories page', () => {
  it("says whose each category is, and an edit to Sam's goes to Sam's profile only", async () => {
    await mountCategories()
    expect(ownerName(rowOf(categoryRows(), ROBIN.id))).toBe('Robin Sample')
    expect(ownerName(rowOf(categoryRows(), SAM.id))).toBe('Sam Sample')

    await openCategoryEditor(SAM.id)
    expect(badgeName(categoryModal()?.querySelector('[data-test-id="category-modal-owner"]'))).toBe(
      'Sam Sample'
    )
    await renameCategory('Sample Market')
    await vi.waitFor(
      () => {
        expect(categoryModal()).toBeNull()
        expect(rowOf(categoryRows(), SAM.id)?.textContent).toContain('Sample Market')
      },
      { timeout: 10_000 }
    )
    expect(await stored('categories', SAMS.category)).toMatchObject({
      profile_id: SAM.id,
      name: 'Sample Market',
    })
    expect(await stored('categories', ROBINS.category)).toMatchObject({ name: 'Sample Groceries' })
  })

  it("deletes Sam's category from its editor, and keeps Robin's of the same name", async () => {
    await mountCategories()
    await openCategoryEditor(SAM.id)
    for (const id of ['category-more', 'delete-category-btn'])
      categoryModal()!.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)!.click()
    await confirmDelete()
    await vi.waitFor(() => {
      expect(categoryRows()).toHaveLength(1)
    })
    expect(await stored('categories', SAMS.category)).toBeUndefined()
    // Its budget went with it; Robin's category and budget stay.
    expect(await stored('budgets', SAMS.budget)).toBeUndefined()
    expect(await stored('categories', ROBINS.category)).toMatchObject({
      profile_id: ROBIN.id,
      name: 'Sample Groceries',
    })
    expect(await stored('budgets', ROBINS.budget)).toMatchObject({ amount: 200 })
    expect(toastTexts().some((m) => m.includes('already deleted'))).toBe(false)
  })

  it("says why a save was refused when Sam's profile was deleted meanwhile, and changes nothing", async () => {
    await mountCategories()
    await openCategoryEditor(SAM.id)
    await (await getDB()).delete('profiles', SAM.id)

    await renameCategory('Sample Market')
    await vi.waitFor(() => {
      expect(categoryModal()?.textContent).toContain(HOUSEHOLD_ACCESS.profileGone)
    })
    expect(await stored('categories', SAMS.category)).toMatchObject({ name: 'Sample Groceries' })
    expect(await stored('categories', ROBINS.category)).toMatchObject({ name: 'Sample Groceries' })
  })

  it.each(READ_ONLY_LEVELS)(
    '%s: no Edit or Set budget on its row, while their own category keeps them',
    async (_, level) => {
      setProfiles([ROBIN, sharedSam(level)] as unknown as Profile[])
      await mountCategories()
      expect(
        rowOf(categoryRows(), SAM.id)!.querySelector('[data-test-id="edit-category-btn"]')
      ).toBeNull()
      expect(
        rowOf(categoryRows(), ROBIN.id)!.querySelector('[data-test-id="edit-category-btn"]')
      ).not.toBeNull()
    }
  )
})

// ── Budgets ─────────────────────────────────────────────────────────────────────────────────────

const budgetRows = () => [
  ...host.querySelectorAll<HTMLElement>('[data-test-id="budgets-allocation-row"]'),
]
const limitInput = (row: HTMLElement) =>
  row.querySelector<HTMLInputElement>('[data-test-id="budgets-allocation-amount"] input')!
const rolloverButton = (row: HTMLElement) =>
  row.querySelector<HTMLButtonElement>('button[aria-pressed]')!

async function mountBudgets(): Promise<void> {
  setPage('budgets')
  history.replaceState(null, '', '#budgets')
  const { default: Budgets } = await import('../budgetsRedesign/BudgetsRedesign')
  dispose = render(() => <Budgets />, host)
  await vi.waitFor(
    () => {
      expect(budgetRows()).toHaveLength(2)
    },
    { timeout: 10_000 }
  )
}

async function setLimit(row: HTMLElement, value: string): Promise<void> {
  const input = limitInput(row)
  type(input, value)
  input.dispatchEvent(new FocusEvent('blur'))
}

describe('two profiles selected: the Budgets page', () => {
  it("says whose each category is, and a limit or rollover for Sam's goes to Sam's profile only", async () => {
    await mountBudgets()
    expect(ownerName(rowOf(budgetRows(), ROBIN.id))).toBe('Robin Sample')
    expect(ownerName(rowOf(budgetRows(), SAM.id))).toBe('Sam Sample')

    await setLimit(rowOf(budgetRows(), SAM.id)!, '235.50')
    await vi.waitFor(async () => {
      expect((await stored('budgets', SAMS.budget))?.amount).toBe(235.5)
    })
    expect(await stored('budgets', ROBINS.budget)).toMatchObject({ amount: 200 })
    expect(toastTexts().some((m) => m.includes('235.50'))).toBe(true)

    await vi.waitFor(() => {
      expect(rolloverButton(rowOf(budgetRows(), SAM.id)!).disabled).toBe(false)
    })
    rolloverButton(rowOf(budgetRows(), SAM.id)!).click()
    await vi.waitFor(async () => {
      expect((await stored('budgets', SAMS.budget))?.rollover_enabled).toBe(true)
    })
    expect(await stored('budgets', ROBINS.budget)).toMatchObject({ rollover_enabled: false })
    // Still one budget each: the allocation changed Sam's, it added none.
    const all = await (await getDB()).getAll('budgets')
    expect(all.map((b) => [b.id, b.profile_id]).sort()).toEqual([
      [ROBINS.budget, ROBIN.id],
      [SAMS.budget, SAM.id],
    ])
  })

  it("says why a limit was refused when Sam's profile was deleted meanwhile, and changes nothing", async () => {
    await mountBudgets()
    await (await getDB()).delete('profiles', SAM.id)
    await setLimit(rowOf(budgetRows(), SAM.id)!, '235.50')
    await vi.waitFor(() => {
      expect(toastTexts()).toContain(HOUSEHOLD_ACCESS.profileGone)
    })
    expect(await stored('budgets', SAMS.budget)).toMatchObject({ amount: 200 })
    expect(await stored('budgets', ROBINS.budget)).toMatchObject({ amount: 200 })
    expect(await (await getDB()).getAll('budgets')).toHaveLength(2)
  })

  it.each(READ_ONLY_LEVELS)(
    "%s: its limit and rollover are locked, while their own category's stay open",
    async (_, level) => {
      setProfiles([ROBIN, sharedSam(level)] as unknown as Profile[])
      await mountBudgets()
      await settle()
      const theirs = rowOf(budgetRows(), SAM.id)!
      const mine = rowOf(budgetRows(), ROBIN.id)!
      expect(limitInput(theirs).disabled).toBe(true)
      expect(rolloverButton(theirs).disabled).toBe(true)
      expect(limitInput(mine).disabled).toBe(false)
      expect(rolloverButton(mine).disabled).toBe(false)
    }
  )
})

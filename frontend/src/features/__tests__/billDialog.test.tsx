/**
 * The Bills & Subscriptions page's bill dialog, run against the real local-first router on
 * fake-indexeddb.
 *
 * Every refused save said "Failed to save bill" in a toast, with nothing in the dialog marked. And
 * no bill the dialog saved ever had a category: the options carried each category's name, which
 * the save read as a number, so it sent none. An edit opened on "No category" whatever the bill
 * had, because it read a `category` field neither runtime sends.
 *
 * Now the dialog checks the values with the rules both runtimes run (shared/billSchema.ts) and
 * marks the field in its own words, a field the runtime refuses is marked the same way, and the
 * category goes by its id. An edit checks only what it changes, so a bill saved under older rules
 * can still be edited.
 *
 * The page is the redesigned one (features/billsRedesign/BillsRedesign.tsx). Its bills are rows; an
 * edit opens from a row's detail drawer, and so does a delete.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BILL_MESSAGES as M } from '../../../../shared/billSchema'
import {
  answer,
  answerTo,
  asked,
  give,
  openedOf,
  saidOf,
  type,
} from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import BillsRedesign from '../billsRedesign/BillsRedesign'

const RENT = 1
const UTILITIES = 11
const HOUSING = 12

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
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
  for (const [id, name] of [
    [UTILITIES, 'Sample Utilities'],
    [HOUSING, 'Sample Housing'],
  ] as const) {
    await db.add('categories', {
      id,
      profile_id: 1,
      name,
      type: 'expense',
      color: '#F97316',
    } as never)
  }
  await db.add('bills', bill({ id: RENT, name: 'Sample Rent', amount: 900, category_id: HOUSING }))
  for (const toast of toasts()) removeToast(toast.id)
  for (const request of confirmRequests()) resolveConfirm(request.id, false)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('bills')
  history.replaceState(null, '', '#bills')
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

/** A bill as local-first stores one. */
function bill(fields: Row): never {
  return {
    profile_id: 1,
    due_date: '2026-11-01',
    day_of_month: null,
    frequency: 'monthly',
    category_id: null,
    account_id: null,
    notes: '',
    type: 'bill',
    autopay: 0,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  } as never
}

const rowNames = () =>
  Array.from(host.querySelectorAll('[data-test-id="recurring-row-name"]')).map((b) =>
    b.textContent?.trim()
  )

async function mountPage(): Promise<void> {
  dispose = render(() => <BillsRedesign />, host)
  await vi.waitFor(() => {
    expect(rowNames().length).toBeGreaterThan(0)
  })
}

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="bill-modal"]')
const drawer = () => host.querySelector<HTMLElement>('[data-test-id="recurring-detail-drawer"]')

async function openAdd(kind: 'bill' | 'subscription' = 'bill'): Promise<void> {
  const testId = kind === 'subscription' ? 'add-subscription-btn' : 'add-bill-btn'
  pageAdds('bills')
    .find((a) => a.testId === testId)!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

/** Open the bill's details from its row, as a person does. */
async function openDrawer(name: string): Promise<void> {
  const open = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[data-test-id="recurring-row-name"]')
  ).find((b) => b.textContent?.trim() === name)
  if (!open) throw new Error(`no bill "${name}"`)
  open.click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
}

async function openEdit(name: string): Promise<void> {
  await openDrawer(name)
  drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-edit-btn"]')!.click()
  await vi.waitFor(() => {
    expect(field('Name').value).toBe(name)
  })
}

const field = (label: string) => asked(dialog()!, label) as HTMLInputElement

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function bills(): Promise<Row[]> {
  return (await (await getDB()).getAll('bills')) as Row[]
}

const rent = async () => (await (await getDB()).get('bills', RENT)) as Row

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('adding a bill', () => {
  it('marks a blank name, a missing amount and a missing date, focuses the name, and sends nothing', async () => {
    await mountPage()
    await openAdd()

    submit()
    await settle()

    expect(field('Name').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Name'))).toBe(M.name)
    expect(saidOf(field('Amount'))).toBe(M.amount)
    expect(saidOf(field('Due date'))).toBe(M.dueDate)
    expect(document.activeElement).toBe(field('Name'))
    expect(await bills()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('marks an amount of zero, and one it cannot read', async () => {
    await mountPage()
    await openAdd()
    type(field('Name'), 'Sample Water')
    type(field('Due date'), '2026-11-15')
    type(field('Amount'), '0')

    submit()
    await settle()

    expect(saidOf(field('Amount'))).toBe(M.amountPositive)
    expect(document.activeElement).toBe(field('Amount'))

    type(field('Amount'), 'twelve')
    expect(saidOf(field('Amount'))).toBe(M.amountNumber)
    expect(await bills()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('saves the category it was given', async () => {
    await mountPage()
    await openAdd()
    type(field('Name'), 'Sample Power')
    type(field('Amount'), '60')
    type(field('Due date'), '2026-11-20')
    answer(dialog()!, 'Category', String(UTILITIES))

    submit()

    await vi.waitFor(async () => {
      expect((await bills()).find((b) => b.name === 'Sample Power')).toMatchObject({
        category_id: UTILITIES,
      })
    })
  })

  it('adds a bill with a comma for the cents, says so, closes, and lists it', async () => {
    await mountPage()
    await openAdd()
    type(field('Name'), 'Sample Water')
    type(field('Amount'), '42,50')
    type(field('Due date'), '2026-11-15')

    submit()

    await vi.waitFor(async () => {
      expect((await bills()).find((b) => b.name === 'Sample Water')).toMatchObject({
        amount: 42.5,
        due_date: '2026-11-15',
        frequency: 'monthly',
        type: 'bill',
        category_id: null,
      })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "Sample Water" to your bills.'])
    expect(failureToasts()).toEqual([])
    // The page follows its own write: the new bill is on the list without a reload.
    await vi.waitFor(() => {
      expect(rowNames()).toContain('Sample Water')
    })
  })

  // A bill keeps the day of its date alone: one a month due on 28 February is due on every 28th.
  it('offers the last day of a short month for one that is not due every month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 1, 10, 12))
    try {
      await mountPage()
      await openAdd()
      const offered = () =>
        Array.from(
          openedOf(field('Due date')).closest('[data-line]')!.querySelectorAll('button'),
          (b) => b.textContent
        ).includes('Last day')
      expect(offered()).toBe(false)
      give(field('Repeats'), 'yearly')
      expect(offered()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("opens empty after an edit, without the edited bill's frequency or autopay", async () => {
    const db = await getDB()
    await db.put('bills', { ...(await rent()), frequency: 'yearly', autopay: 1 })
    await mountPage()
    await openEdit('Sample Rent')
    Array.from(dialog()!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === 'Cancel')!
      .click()
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })

    await openAdd()

    expect(field('Name').value).toBe('')
    expect(answerTo(dialog()!, 'Repeats')).toBe('monthly')
    expect(dialog()!.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false')
  })

  it('adds a subscription from the Subscriptions tab, and says so', async () => {
    await mountPage()
    host.querySelector<HTMLButtonElement>('[data-test-id="bills-tab-subscriptions"]')!.click()
    await openAdd('subscription')
    expect(answerTo(dialog()!, 'Type')).toBe('subscription')
    type(field('Name'), 'Sample Music')
    type(field('Amount'), '9.99')
    type(field('Due date'), '2026-11-03')

    submit()

    await vi.waitFor(async () => {
      expect((await bills()).find((b) => b.name === 'Sample Music')).toMatchObject({
        type: 'subscription',
      })
    })
    expect(successToasts()).toEqual(['Added "Sample Music" to your subscriptions.'])
  })

  it('marks a category deleted while the dialog was open, under the category', async () => {
    await mountPage()
    await openAdd()
    type(field('Name'), 'Sample Power')
    type(field('Amount'), '60')
    type(field('Due date'), '2026-11-20')
    answer(dialog()!, 'Category', String(UTILITIES))
    // Deleted in another tab: this page still offers it.
    await (await getDB()).delete('categories', UTILITIES)

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Category'))).toBe(M.category)
    })
    expect(dialog()).not.toBeNull()
    expect(await bills()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('shuts on Escape without saving, and gives focus back', async () => {
    await mountPage()
    const opener = host.querySelector<HTMLButtonElement>('[data-test-id="recurring-row-name"]')!
    opener.focus()
    await openAdd()
    type(field('Name'), 'Sample Water')
    expect(document.activeElement).not.toBe(opener)

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )

    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(document.activeElement).toBe(opener)
    expect(await bills()).toHaveLength(1)
  })
})

describe('editing a bill', () => {
  it("opens on the bill's own category, and keeps it when the amount changes", async () => {
    await mountPage()
    await openEdit('Sample Rent')
    expect(answerTo(dialog()!, 'Category')).toBe(String(HOUSING))
    type(field('Amount'), '950')

    submit()

    await vi.waitFor(async () => {
      expect(await rent()).toMatchObject({ amount: 950, category_id: HOUSING })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Saved your changes to "Sample Rent".'])
  })

  it('keeps a category that is not on the list, an income one set elsewhere', async () => {
    const db = await getDB()
    await db.add('categories', {
      id: 13,
      profile_id: 1,
      name: 'Sample Side Income',
      type: 'income',
      color: '#22C55E',
    } as never)
    await db.put('bills', { ...(await rent()), category_id: 13 })
    await mountPage()
    await openEdit('Sample Rent')
    expect(answerTo(dialog()!, 'Category')).toBe('13')
    type(field('Amount'), '950')

    submit()

    await vi.waitFor(async () => {
      expect(await rent()).toMatchObject({ amount: 950, category_id: 13 })
    })
  })

  it("names a category it cannot find This bill's category", async () => {
    await (await getDB()).put('bills', { ...(await rent()), category_id: 99 })
    await mountPage()
    await openEdit('Sample Rent')

    expect(answerTo(dialog()!, 'Category')).toBe('99')
    expect(field('Category').textContent).toContain("This bill's category")
  })

  it('takes the category off when None is chosen', async () => {
    await mountPage()
    await openEdit('Sample Rent')
    answer(dialog()!, 'Category', '')

    submit()

    await vi.waitFor(async () => {
      expect((await rent()).category_id).toBeNull()
    })
  })

  it('marks an amount the edit blanks, and saves nothing', async () => {
    await mountPage()
    await openEdit('Sample Rent')
    type(field('Amount'), '')

    submit()
    await settle()

    expect(saidOf(field('Amount'))).toBe(M.amount)
    expect((await rent()).amount).toBe(900)
    expect(failureToasts()).toEqual([])
  })

  it('saves a bill kept under older rules, checking only what changed', async () => {
    const db = await getDB()
    await db.put('bills', { ...(await rent()), amount: 0, frequency: 'daily' })
    await mountPage()
    await openEdit('Sample Rent')
    type(field('Name'), 'Sample Flat Rent')

    submit()

    await vi.waitFor(async () => {
      expect(await rent()).toMatchObject({
        name: 'Sample Flat Rent',
        amount: 0,
        frequency: 'daily',
      })
    })
    expect(failureToasts()).toEqual([])
  })
})

describe('a category made from the bill form', () => {
  const NEW = 'bill-form-category-new'
  const part = (id: string) => dialog()!.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
  const nameOfNew = () => part(`${NEW}-name`)
  const names = async () =>
    ((await (await getDB()).getAll('categories')) as { name: string }[]).map((c) => c.name).sort()
  const ours = ['Sample Housing', 'Sample Utilities']

  /** Opens the bill form, its categories, and the name of a new one. */
  async function openNew(): Promise<void> {
    await mountPage()
    await openAdd()
    await vi.waitFor(() => {
      if (field('Category').getAttribute('aria-expanded') !== 'true') field('Category').click()
      expect(dialog()!.querySelectorAll('[role="option"]').length).toBeGreaterThan(1)
    })
    part(NEW)!.click()
    expect(document.activeElement).toBe(nameOfNew())
  }

  it('is made of its name alone, and the bill has it', async () => {
    await openNew()
    type(nameOfNew()!, 'Sample Garden')
    part(`${NEW}-save`)!.click()

    await vi.waitFor(async () => {
      expect(await names()).toEqual(['Sample Garden', ...ours])
    })
    const made = ((await (await getDB()).getAll('categories')) as Row[]).find(
      (c) => c.name === 'Sample Garden'
    )!
    expect(made).toMatchObject({ type: 'expense', icon: 'tag', profile_id: 1 })
    await vi.waitFor(() => {
      expect(answerTo(dialog()!, 'Category')).toBe(String(made.id))
    })
    expect(field('Category').textContent).toContain('Sample Garden')
  })

  it('says under its field what is wrong with the name, and stops saying it as one types', async () => {
    await openNew()
    part(`${NEW}-save`)!.click()
    await vi.waitFor(() => {
      expect(saidOf(nameOfNew()!)).toBe('Give the category a name.')
    })
    expect(nameOfNew()!.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(nameOfNew())

    type(nameOfNew()!, ' sample housing ')
    expect(nameOfNew()!.getAttribute('aria-invalid')).toBeNull()
    part(`${NEW}-save`)!.click()
    await vi.waitFor(() => {
      expect(saidOf(nameOfNew()!)).toBe(
        'You already have a category called "Sample Housing". Choose another name.'
      )
    })
    expect(await names()).toEqual(ours)
    expect(failureToasts()).toEqual([])
  })

  it('goes back to the choices on Escape, with the dialog still open', async () => {
    await openNew()
    nameOfNew()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(nameOfNew()).toBeNull()
    expect(document.activeElement).toBe(part(NEW))
    expect(dialog()).not.toBeNull()
  })
})

describe('deleting a bill', () => {
  // Deleted in another tab or on another device first, the bill answers 404. Gone is what was
  // asked, so the page says so and drops the row. It said "Failed to delete bill" and kept the
  // bill until a reload.
  it('drops a bill another tab deleted, without an error', async () => {
    await mountPage()
    await openDrawer('Sample Rent')
    await (await getDB()).delete('bills', RENT)

    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="recurring-drawer-more"]')!.click()
    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-delete-btn"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0]!.id, true)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bills-empty"]')).not.toBeNull()
    })
    expect(drawer()).toBeNull()
    expect(failureToasts()).toEqual([])
    expect(toasts().map((t) => [t.type, t.message])).toEqual([
      ['info', 'That bill was already deleted.'],
    ])
  })

  it('deletes a bill after the confirmation, and keeps it when the confirmation is refused', async () => {
    await mountPage()
    await openDrawer('Sample Rent')
    const deleteButton = () => {
      drawer()!.querySelector<HTMLButtonElement>('[data-test-id="recurring-drawer-more"]')!.click()
      return drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-delete-btn"]')!
    }

    deleteButton().click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    expect(confirmRequests()[0]!.danger).toBe(true)
    resolveConfirm(confirmRequests()[0]!.id, false)
    await settle()
    expect(await bills()).toHaveLength(1)
    expect(drawer()).not.toBeNull()

    deleteButton().click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0]!.id, true)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bills-empty"]')).not.toBeNull()
    })
    expect(await bills()).toEqual([])
    expect(drawer()).toBeNull()
    expect(failureToasts()).toEqual([])
  })
})

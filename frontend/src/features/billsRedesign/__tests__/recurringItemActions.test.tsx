/**
 * What a subscription or bill on the Bills & Subscriptions page offers, run against the real
 * local-first router on fake-indexeddb:
 *
 * - One not yet paid this period offers "Mark paid"; once paid it offers none, and says Paid. The
 *   old card kept the button after paying, and a second press could only answer 409 into an error
 *   toast. The page marks it paid the moment it is pressed, so there is no second press.
 * - Its other actions (Pause or Resume, Edit, Delete) sit in its detail drawer, which Escape shuts.
 * - A pause or a resume shows at once: a paused item leaves the active list for the Paused one.
 *
 * Ported from the legacy subscription card's tests (components/__tests__/subscriptionCard.test.tsx).
 * The card and its overflow menu are gone; the shipped page has rows and a detail drawer.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfirmDialog from '../../../components/ConfirmDialog'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { localToday } from '../../../utils/period'
import BillsRedesign from '../BillsRedesign'

type Row = Record<string, unknown>

const STREAM = 21
const PAPER = 22

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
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
  for (const toast of toasts()) removeToast(toast.id)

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
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A monthly subscription as local-first stores one. */
function subscription(fields: Row): never {
  return {
    profile_id: 1,
    amount: 12,
    due_date: '2026-09-10',
    day_of_month: null,
    frequency: 'monthly',
    category_id: null,
    account_id: null,
    notes: '',
    type: 'subscription',
    autopay: 0,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  } as never
}

async function seed(...rows: Row[]): Promise<void> {
  const db = await getDB()
  for (const row of rows) await db.add('bills', subscription(row))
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

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

function row(name: string): HTMLElement | undefined {
  return Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="recurring-row"]')).find(
    (r) => r.querySelector('[data-test-id="recurring-row-name"]')?.textContent?.trim() === name
  )
}

const markPaid = (id: number) =>
  host.querySelector<HTMLButtonElement>(`[data-test-id="row-mark-paid-${id}"]`)

/**
 * Answers Mark paid's sheet once it has read the bill's charges: "Paid outside the app", which in
 * a profile that doesn't import adds the expense too, as "Also add it to my transactions" starts
 * ticked there.
 */
async function payOutside(): Promise<void> {
  let button: HTMLButtonElement | null = null
  await vi.waitFor(() => {
    button = host.querySelector<HTMLButtonElement>('[data-test-id="mark-paid-outside"]')
    expect(button).not.toBeNull()
  })
  button!.click()
}

const drawer = () => host.querySelector<HTMLElement>('[data-test-id="recurring-detail-drawer"]')

async function openDrawer(name: string): Promise<void> {
  row(name)!.querySelector<HTMLButtonElement>('[data-test-id="recurring-row-name"]')!.click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
}

/** The drawer's buttons by their visible text. */
const drawerButtons = () =>
  Array.from(drawer()!.querySelectorAll<HTMLButtonElement>('button')).map((b) =>
    squash(b.textContent)
  )

/** The three dots beside the cross: Pause and Delete are in their menu. */
const openMore = () => {
  drawer()!.querySelector<HTMLButtonElement>('[data-test-id="recurring-drawer-more"]')!.click()
}

const drawerButton = (text: string) =>
  Array.from(drawer()!.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => squash(b.textContent) === text
  )

const stored = async (id: number) => (await (await getDB()).get('bills', id)) as Row

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('mark paid', () => {
  it('offers the action for an unpaid subscription, marks it paid, and offers it no more', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' })
    await mountPage()
    expect(markPaid(STREAM)).not.toBeNull()

    markPaid(STREAM)!.click()
    await payOutside()

    // Paid at once: the button that could be pressed twice is gone before the answer lands.
    expect(markPaid(STREAM)).toBeNull()
    await vi.waitFor(async () => {
      expect((await stored(STREAM)).last_paid_date).toBe(localToday())
    })
    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Marked "Sample Stream" paid.'])
    })
    expect(markPaid(STREAM)).toBeNull()
    expect(squash(row('Sample Stream')!.textContent)).toContain('Paid')
    expect(failureToasts()).toEqual([])
  })

  // A paid row said "Paid" under its amount and again beside it, down the whole list, and the
  // calendar's day said it beside the category too.
  it('says Paid once in the row and once in the calendar', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' })
    await mountPage()
    markPaid(STREAM)!.click()
    await payOutside()
    await vi.waitFor(async () => {
      expect((await stored(STREAM)).last_paid_date).toBe(localToday())
    })
    const paidIn = (el: Element | null | undefined) =>
      squash(el?.textContent).match(/Paid/g)?.length
    await vi.waitFor(() => {
      expect(paidIn(row('Sample Stream'))).toBe(1)
    })

    host.querySelector<HTMLButtonElement>('[data-test-id="bills-tab-calendar"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cal-day-10"]')).not.toBeNull()
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="cal-day-10"]')!.click()
    await vi.waitFor(() => {
      expect(paidIn(host.querySelector(`[data-test-id="day-drawer-item-${STREAM}"]`))).toBe(1)
    })
  })

  it("undoes from the toast: the paid date, the expense and the account's balance come back", async () => {
    const db = await getDB()
    const account = (await db.add('accounts', {
      profile_id: 1,
      name: 'Sample Giro',
      type: 'giro',
      currency: 'EUR',
      balance: 200,
    } as never)) as number
    await seed({ id: STREAM, name: 'Sample Stream', account_id: account })
    await mountPage()

    markPaid(STREAM)!.click()
    await payOutside()
    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Marked "Sample Stream" paid.'])
    })
    expect(await db.getAll('transactions')).toHaveLength(1)
    expect(((await db.get('accounts', account)) as { balance: number }).balance).toBe(188)
    const toast = toasts().find((t) => t.message === 'Marked "Sample Stream" paid.')!
    expect(toast.action?.label).toBe('Undo')

    toast.action!.onClick()

    await vi.waitFor(async () => {
      expect((await stored(STREAM)).last_paid_date).toBeNull()
    })
    expect(await db.getAll('transactions')).toEqual([])
    expect(((await db.get('accounts', account)) as { balance: number }).balance).toBe(200)
    await vi.waitFor(() => {
      expect(successToasts()).toContain('"Sample Stream" is unpaid again.')
      // The list follows the undo: the item is unpaid and payable again.
      expect(markPaid(STREAM)).not.toBeNull()
    })

    // The same toast's Undo tapped again changes nothing and says why.
    toast.action!.onClick()
    await vi.waitFor(() => {
      expect(toasts().map((t) => t.message)).toContain('That payment was already undone.')
    })
    expect(failureToasts()).toEqual([])
  })

  // Its payee words ("example lettings") name the charge, as they do where charges link on their own.
  it("has the charge the bill's payee words find chosen, and links it with no new expense", async () => {
    const db = await getDB()
    const expense = (description: string, amount: number) =>
      db.add('transactions', {
        profile_id: 1,
        type: 'expense',
        description,
        beneficiary: '',
        payor: '',
        amount,
        amount_local: amount,
        currency: 'EUR',
        date: localToday(),
      } as never) as Promise<number>
    await expense('CORNER GROCER', 20)
    const rent = await expense('EXAMPLE LETTINGS 22', 700)
    await seed({
      id: STREAM,
      name: 'Sample Rent',
      amount: 600,
      due_date: localToday(),
      payee_pattern: 'example lettings',
    })
    await mountPage()

    markPaid(STREAM)!.click()
    const offered = () => [
      ...host.querySelectorAll<HTMLElement>('[data-test-id="mark-paid-charge"]'),
    ]
    await vi.waitFor(() => {
      expect(offered()).toHaveLength(1)
    })
    expect(offered()[0]!.textContent).toContain('EXAMPLE LETTINGS')
    expect(offered()[0]!.querySelector('input')!.checked).toBe(true)
    host.querySelector<HTMLButtonElement>('[data-test-id="mark-paid-link"]')!.click()

    await vi.waitFor(() => {
      expect(successToasts()).toEqual(['Marked "Sample Rent" paid.'])
    })
    expect(await db.getAll('transactions')).toHaveLength(2)
    expect(await db.getAll('bill_payments')).toMatchObject([
      { bill_id: STREAM, transaction_id: rent, kind: 'confirmed' },
    ])
  })

  it('undoes later from the editor: Mark unpaid on the latest payment', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' })
    await mountPage()
    markPaid(STREAM)!.click()
    await payOutside()
    await vi.waitFor(async () => {
      expect((await stored(STREAM)).last_paid_date).toBe(localToday())
    })

    await openDrawer('Sample Stream')
    drawerButton('Edit')!.click()
    const payment = () =>
      document.querySelector<HTMLElement>('[data-test-id="bill-editor-payment"]')
    await vi.waitFor(() => {
      expect(payment()).not.toBeNull()
    })
    expect(squash(payment()!.textContent)).toContain('Paid')
    const unpaid = payment()!.querySelector<HTMLButtonElement>(
      '[data-test-id="bill-editor-mark-unpaid"]'
    )!
    expect(unpaid.tagName).toBe('BUTTON')
    expect(unpaid.type).toBe('button')

    unpaid.click()

    await vi.waitFor(async () => {
      expect((await stored(STREAM)).last_paid_date).toBeNull()
    })
    expect(await (await getDB()).getAll('transactions')).toEqual([])
    // Nothing left to undo, so the editor offers it no more.
    await vi.waitFor(() => {
      expect(payment()).toBeNull()
    })
  })

  it('offers NO mark-paid action once paid this period, in the row or the drawer, and says Paid', async () => {
    await seed({ id: STREAM, name: 'Sample Stream', last_paid_date: localToday() })
    await mountPage()

    expect(markPaid(STREAM), 'a paid item must not offer the action that can only 409').toBeNull()
    expect(squash(row('Sample Stream')!.textContent)).toContain('Paid')

    await openDrawer('Sample Stream')
    expect(drawer()!.querySelector('[data-test-id="drawer-mark-paid-btn"]')).toBeNull()
  })

  it('says so and shows the list as it is, when the item was deleted elsewhere', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' }, { id: PAPER, name: 'Sample Paper' })
    await mountPage()
    await (await getDB()).delete('bills', STREAM)

    markPaid(STREAM)!.click()

    await vi.waitFor(() => {
      expect(toasts()).toHaveLength(1)
    })
    // Not marked paid, and not left on the list as if it were.
    expect(successToasts()).toEqual([])
    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Paper'])
    })
  })
})

describe('the detail drawer', () => {
  it('holds Mark paid, Edit, Pause and Delete for an active subscription', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' })
    await mountPage()
    expect(drawer(), 'closed until opened').toBeNull()

    await openDrawer('Sample Stream')

    // One filled button and one beside it, and the rest a press away.
    expect(drawerButtons().filter(Boolean)).toEqual(['Mark paid', 'Edit'])
    openMore()
    expect(
      Array.from(drawer()!.querySelectorAll('[role="menuitem"]')).map((b) => squash(b.textContent))
    ).toEqual(['Pause', 'Delete'])
    openMore()

    drawerButton('Edit')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bill-modal"]')).not.toBeNull()
    })
    expect(drawer(), 'Edit shuts the drawer for the dialog').toBeNull()
  })

  it('pauses a subscription: it leaves the active list for the Paused one, which offers Resume', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' }, { id: PAPER, name: 'Sample Paper' })
    await mountPage()
    await openDrawer('Sample Stream')

    openMore()
    drawerButton('Pause')!.click()

    await vi.waitFor(async () => {
      expect((await stored(STREAM)).is_active).toBe(0)
    })
    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Paper'])
    })
    expect(successToasts()).toEqual(['Paused "Sample Stream".'])
    // The drawer stays on the item, which now offers Resume and nothing to pay.
    expect(drawerButtons()).toContain('Resume')
    expect(drawerButtons()).not.toContain('Pause')
    expect(drawer()!.querySelector('[data-test-id="drawer-mark-paid-btn"]')).toBeNull()
  })

  it('resumes a paused subscription from the Paused list', async () => {
    await seed(
      { id: STREAM, name: 'Sample Stream', is_active: 0 },
      { id: PAPER, name: 'Sample Paper' }
    )
    await mountPage()
    expect(rowNames()).toEqual(['Sample Paper'])

    host.querySelector<HTMLButtonElement>('[data-test-id="list-filter-paused"]')!.click()
    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Stream'])
    })
    expect(markPaid(STREAM)).toBeNull()
    await openDrawer('Sample Stream')
    expect(drawerButtons()).not.toContain('Pause')

    drawerButton('Resume')!.click()

    await vi.waitFor(async () => {
      expect((await stored(STREAM)).is_active).toBe(1)
    })
    expect(successToasts()).toEqual(['Resumed "Sample Stream".'])
    host.querySelector<HTMLButtonElement>('[data-test-id="list-filter-all"]')!.click()
    await vi.waitFor(() => {
      expect(rowNames().sort()).toEqual(['Sample Paper', 'Sample Stream'])
    })
  })

  it('says a category once that is only the kind, and no price twice', async () => {
    await seed(
      { id: STREAM, name: 'Sample Stream', amount: 10, frequency: 'monthly' },
      { id: PAPER, name: 'Sample Paper', amount: 120, frequency: 'yearly' }
    )
    await mountPage()
    const facts = () =>
      Array.from(drawer()!.querySelectorAll('dl > div')).map((line) =>
        Array.from(line.children).map((cell) => squash(cell.textContent))
      )
    await openDrawer('Sample Stream')
    expect(facts().map(([name]) => name)).toEqual(['A year', 'Autopay'])
    expect(facts()[0]![1]).toContain('120.00')
    escape()
    await vi.waitFor(() => {
      expect(drawer()).toBeNull()
    })
    await openDrawer('Sample Paper')
    expect(facts().map(([name]) => name)).toEqual(['A month', 'Autopay'])
    expect(facts()[0]![1]).toContain('10.00')
  })

  it('shuts on Escape and on a press outside, and gives focus back to the row', async () => {
    await seed({ id: STREAM, name: 'Sample Stream' })
    await mountPage()
    const opener = row('Sample Stream')!.querySelector<HTMLButtonElement>(
      '[data-test-id="recurring-row-name"]'
    )!
    opener.focus()
    await openDrawer('Sample Stream')
    expect(document.activeElement).not.toBe(opener)

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    await vi.waitFor(() => {
      expect(drawer()).toBeNull()
    })
    expect(document.activeElement).toBe(opener)

    await openDrawer('Sample Stream')
    drawer()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(drawer()).toBeNull()
    })
  })
})

/** Keyboard users press what holds focus: a click alone moves none in jsdom. */
const press = (button: HTMLElement) => {
  button.focus()
  button.click()
}
const escape = () =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  )
const focusedName = () =>
  document.activeElement?.matches('[data-test-id="recurring-row-name"]')
    ? document.activeElement.textContent?.trim()
    : `not on a name: ${document.activeElement?.tagName}`

describe('focus stays with its bill', () => {
  beforeEach(() =>
    seed(
      { id: STREAM, name: 'Sample Stream', due_date: localToday() },
      { id: PAPER, name: 'Sample Paper', due_date: localToday() }
    )
  )

  it("goes to the bill's name when Mark paid leaves its row, and the row moves down", async () => {
    await mountPage()
    expect(rowNames()[0]).toBe('Sample Paper')
    const paper = row('Sample Paper')
    press(markPaid(PAPER)!)
    await payOutside()
    await vi.waitFor(async () => {
      expect((await stored(PAPER)).is_active).toBe(1)
      expect(markPaid(PAPER)).toBeNull()
      expect(rowNames()).toEqual(['Sample Stream', 'Sample Paper'])
    })
    await vi.waitFor(() => {
      expect(focusedName()).toBe('Sample Paper')
    })
    // The list was read again since: the row is the one it was.
    expect(row('Sample Paper')).toBe(paper)
  })

  it('goes back to the row when the drawer shuts after its bill was paid', async () => {
    await mountPage()
    press(row('Sample Paper')!.querySelector<HTMLElement>('[data-test-id="recurring-row-name"]')!)
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    press(drawerButton('Mark paid')!)
    await payOutside()
    await vi.waitFor(() => {
      expect(drawerButton('Mark paid')).toBeUndefined()
      expect(rowNames()).toEqual(['Sample Stream', 'Sample Paper'])
    })
    escape()
    await vi.waitFor(() => {
      expect(drawer()).toBeNull()
      expect(focusedName()).toBe('Sample Paper')
    })
  })

  it('goes to the tab when the bill has left the list', async () => {
    await mountPage()
    press(row('Sample Paper')!.querySelector<HTMLElement>('[data-test-id="recurring-row-name"]')!)
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    openMore()
    press(drawerButton('Pause')!)
    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Stream'])
      expect(drawerButton('Resume')).toBeDefined()
    })
    escape()
    await vi.waitFor(() => {
      expect(drawer()).toBeNull()
      expect(document.activeElement?.getAttribute('role')).toBe('tab')
    })
  })

  it('goes to the tab when the bill was deleted', async () => {
    dispose = render(
      () => (
        <>
          <BillsRedesign />
          <ConfirmDialog />
        </>
      ),
      host
    )
    await vi.waitFor(() => {
      expect(rowNames()).toHaveLength(2)
    })
    press(row('Sample Paper')!.querySelector<HTMLElement>('[data-test-id="recurring-row-name"]')!)
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    openMore()
    press(drawerButton('Delete')!)
    press(
      await vi.waitFor(() => {
        const sure = host.querySelector<HTMLElement>('[role="alertdialog"] button:last-child')
        expect(sure).not.toBeNull()
        return sure!
      })
    )
    await vi.waitFor(() => {
      expect(rowNames()).toEqual(['Sample Stream'])
      expect(document.activeElement?.getAttribute('role')).toBe('tab')
    })
  })

  it('leaves whoever went on where they are', async () => {
    await mountPage()
    press(row('Sample Paper')!.querySelector<HTMLElement>('[data-test-id="recurring-row-name"]')!)
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    escape()
    await vi.waitFor(() => {
      expect(focusedName()).toBe('Sample Paper')
    })
    const elsewhere = host.querySelector<HTMLElement>('[data-test-id="list-filter-all"]')!
    elsewhere.focus()
    elsewhere.blur()
    const db = await getDB()
    await db.put('bills', { ...(await stored(STREAM)), amount: 14 } as never)
    invalidateEntity('bills')
    await vi.waitFor(() => {
      expect(squash(row('Sample Stream')?.textContent)).toContain('14.00')
    })
    expect(document.activeElement).toBe(document.body)
  })
})

describe('when it is due', () => {
  it('says when it falls due next, not when it first did', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 8, 12))
    await seed({ id: STREAM, name: 'Sample Stream', due_date: '2026-08-20' })
    await mountPage()

    const text = squash(row('Sample Stream')!.textContent)
    expect(text).toContain('20 Oct')
    expect(text).toContain('Due in 12d')
    expect(text).not.toContain('overdue')
  })

  it('counts an unpaid one whose day has passed as overdue', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 23, 12))
    await seed({ id: STREAM, name: 'Sample Stream', due_date: '2026-08-20' })
    await mountPage()

    expect(squash(row('Sample Stream')!.textContent)).toContain('3d overdue')
  })
})

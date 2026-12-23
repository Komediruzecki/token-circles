/**
 * QueuedRows: the quick entries waiting on this device (core/entryQueue.ts), at the top of the
 * Transactions list, drawn as its rows, newest first. Only what the list would show (its filters,
 * its search, its profiles), the refused reason in the row, a press opens Review, and once sent
 * the row stays until the list has read the real one. Nothing in local-first.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setProfiles } from '../../../core/appStore'
import * as queue from '../../../core/entryQueue'
import { keepQuickList } from '../../../core/entryQueueWrites'
import QueuedRows, { HEADING_OFFLINE, HEADING_ONLINE, HEADING_REFUSED } from '../QueuedRows'
import type * as StorageFactory from '../../../core/storage/storageFactory'
import type { BaseQuery } from '../transactionPager'

const net = vi.hoisted(() => ({
  connection: 'offline' as 'online' | 'offline' | 'unreachable',
  mode: 'self-hosted' as 'self-hosted' | 'serverless',
}))

vi.mock('../../../core/connectivity', () => ({
  connection: () => net.connection,
  whenReachable: () => new Promise(() => {}),
  noteNoAnswer: () => undefined,
  noteAnswer: () => undefined,
}))
vi.mock('../../../core/storage/storageFactory', async (actual) => ({
  ...(await actual<typeof StorageFactory>()),
  getStorageMode: () => net.mode,
}))

const ACCOUNT = 'account-12'

const CATEGORIES = [
  { id: 7, profile_id: 1, name: 'Groceries', icon: '' },
  { id: 8, profile_id: 2, name: 'Garden', icon: '' },
]
const ACCOUNTS = [
  { id: 3, profile_id: 1, name: 'Pocket cash' },
  { id: 4, profile_id: 2, name: 'Shared card' },
]

function waiting(
  key: string,
  description: string,
  madeAt: number,
  extra: { refused?: string; profileId?: number; amount?: number; type?: string } = {}
) {
  const profileId = extra.profileId ?? 1
  const amount = extra.amount ?? 4.5
  return {
    key,
    profileId,
    madeAt,
    body: {
      description,
      amount,
      date: '2026-12-18',
      beneficiary: '',
      payor: '',
      category_id: profileId === 1 ? 7 : 8,
      currency: 'EUR',
      amount_local: amount,
      exchange_rate: 1,
      type: extra.type ?? 'expense',
      notes: '',
      account_id: profileId === 1 ? 3 : 4,
    },
    ...(extra.refused === undefined ? {} : { refused: extra.refused }),
  }
}

function hold(...entries: Array<ReturnType<typeof waiting>>) {
  for (const entry of entries) {
    localStorage.setItem(queue.entryItem(ACCOUNT, entry.key), JSON.stringify(entry))
  }
  queue.setEntryQueueOwner(ACCOUNT)
}

const BASE: BaseQuery = { sort: 'date', order: 'desc', base: 'EUR' }

let host: HTMLDivElement
let dispose: (() => void) | undefined

interface Setup {
  query?: BaseQuery
  profileIds?: number[]
  categories?: typeof CATEGORIES
  accounts?: typeof ACCOUNTS
  mobile?: boolean
}

/** The page's list, as the test sets it, and the reads the component waits on. */
const [listRows, setListRows] = createSignal<Array<{ id: number }>>([])
let settle: () => void = () => undefined
const listSettled = vi.fn(
  () =>
    new Promise<void>((done) => {
      settle = done
    })
)

function show(setup: Setup = {}) {
  dispose = render(
    () => (
      <QueuedRows
        query={setup.query ?? BASE}
        activeProfileId={1}
        profileIds={setup.profileIds ?? [1]}
        categories={setup.categories ?? CATEGORIES}
        accounts={setup.accounts ?? ACCOUNTS}
        mobile={setup.mobile ?? true}
        listRows={listRows()}
        listSettled={listSettled}
      />
    ),
    host
  )
}

const rows = () => [...host.querySelectorAll<HTMLButtonElement>('[data-test-id="queued-row"]')]
const heading = () => host.querySelector('h2')?.textContent ?? null

beforeEach(() => {
  localStorage.clear()
  net.connection = 'offline'
  net.mode = 'self-hosted'
  setProfiles([
    { id: 1, name: 'Personal', is_owner: true },
    { id: 2, name: 'Household', is_owner: true },
  ] as never)
  setListRows([])
  listSettled.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  queue.__resetEntryQueueForTest()
  localStorage.clear()
})

describe('QueuedRows', () => {
  it('shows each entry newest first, with its name, category, account, date and amount', () => {
    hold(waiting('k-1', 'Coffee', 1), waiting('k-2', 'Bakery', 2, { amount: 12.3 }))
    show()

    expect(heading()).toBe(HEADING_OFFLINE)
    expect(rows().map((row) => row.textContent)).toEqual([
      expect.stringContaining('Bakery'),
      expect.stringContaining('Coffee'),
    ])
    const bakery = rows()[0]!.textContent ?? ''
    expect(bakery).toContain('Groceries · Pocket cash · 18 Dec')
    expect(bakery).toContain('-€12.30')
    expect(rows()[0]!.getAttribute('aria-label')).toBe('Bakery, €12.30, waiting for a connection')
    expect(rows()[0]!.querySelector('[data-test-id="queued-row-state"] svg')).not.toBeNull()
  })

  it('draws the same parts in the ledger columns on a desktop', () => {
    hold(waiting('k-1', 'Coffee', 1))
    show({ mobile: false })
    const cells = [...rows()[0]!.children].map((cell) => cell.textContent)
    expect(cells).toEqual(['', '18 Dec', 'Coffee', 'Groceries', 'Pocket cash', '-€4.50'])
  })

  it('says it is waiting to be sent once there is a connection', () => {
    net.connection = 'online'
    hold(waiting('k-1', 'Coffee', 1))
    show()
    expect(heading()).toBe(HEADING_ONLINE)
    expect(rows()[0]!.getAttribute('aria-label')).toBe('Coffee, €4.50, waiting to be sent')
  })

  it('hides what the list’s filters would hide, and the heading with the last one', () => {
    hold(waiting('k-1', 'Coffee', 1), waiting('k-2', 'Salary', 2, { type: 'income' }))
    show({ query: { ...BASE, type: 'expense' } })
    expect(rows().map((row) => row.getAttribute('aria-label')?.split(',')[0])).toEqual(['Coffee'])
    dispose?.()

    show({ query: { ...BASE, from: '2026-12-19' } })
    expect(rows()).toHaveLength(0)
    expect(heading()).toBeNull()
    dispose?.()

    show({ query: { ...BASE, accountIds: [99] } })
    expect(heading()).toBeNull()
  })

  it('hides what the search would hide, and finds an entry by its category’s name', () => {
    hold(waiting('k-1', 'Coffee', 1))
    show({ query: { ...BASE, q: 'tea' } })
    expect(rows()).toHaveLength(0)
    dispose?.()

    show({ query: { ...BASE, q: 'GROCER' } })
    expect(rows()).toHaveLength(1)
  })

  it('shows only the profiles on screen, each entry with its own profile’s names', () => {
    hold(waiting('k-1', 'Coffee', 1), waiting('k-2', 'Seeds', 2, { profileId: 2 }))
    show()
    expect(rows()).toHaveLength(1)
    dispose?.()

    show({ profileIds: [1, 2] })
    expect(rows()).toHaveLength(2)
    expect(rows()[0]!.textContent).toContain('Garden · Shared card')
  })

  it('takes the names kept on the device when the page’s lists did not load, else leaves them out', () => {
    hold(waiting('k-1', 'Coffee', 1))
    show({ categories: [], accounts: [] })
    expect(rows()[0]!.textContent).toContain('Coffee18 Dec')
    expect(rows()[0]!.textContent).not.toContain('Uncategorized')
    dispose?.()

    keepQuickList(ACCOUNT, 1, 'categories', [{ id: 7, profile_id: 1, name: 'Groceries' }])
    keepQuickList(ACCOUNT, 1, 'accounts', [{ id: 3, profile_id: 1, name: 'Pocket cash' }])
    show({ categories: [], accounts: [] })
    expect(rows()[0]!.textContent).toContain('Groceries · Pocket cash · 18 Dec')
  })

  it('says why one was refused, in its second line', () => {
    hold(waiting('k-1', 'Coffee', 1, { refused: 'Choose one of your accounts from the list.' }))
    show()
    const refused = rows()[0]!.querySelector('[data-test-id="queued-row-refused"]')
    expect(refused?.textContent).toBe('Not saved: Choose one of your accounts from the list.')
    expect(rows()[0]!.getAttribute('aria-label')).toBe(
      'Coffee, €4.50, not saved: Choose one of your accounts from the list.'
    )
  })

  it('says they are not saved when every one of them was refused', () => {
    const reason = 'Choose one of your accounts from the list.'
    hold(waiting('k-1', 'Coffee', 1, { refused: reason }))
    show()
    expect(heading()).toBe(HEADING_REFUSED)

    localStorage.setItem(
      queue.entryItem(ACCOUNT, 'k-2'),
      JSON.stringify(waiting('k-2', 'Bakery', 2))
    )
    queue.refreshWaitingEntries()
    expect(heading()).toBe(HEADING_OFFLINE)
  })

  it('keeps a row, and the focus on it, while the list and the others change', () => {
    hold(waiting('k-1', 'Coffee', 1), waiting('k-2', 'Bakery', 2))
    show()
    const coffee = rows()[1]!
    coffee.focus()

    setListRows([{ id: 40 }])
    localStorage.removeItem(queue.entryItem(ACCOUNT, 'k-2'))
    queue.refreshWaitingEntries()
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toBe(coffee)
    expect(document.activeElement).toBe(coffee)

    // Refused since: the same row says so.
    localStorage.setItem(
      queue.entryItem(ACCOUNT, 'k-1'),
      JSON.stringify(waiting('k-1', 'Coffee', 1, { refused: 'Pick a date.' }))
    )
    queue.refreshWaitingEntries()
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toBe(coffee)
    expect(coffee.textContent).toContain('Not saved: Pick a date.')
    expect(document.activeElement).toBe(coffee)
  })

  it('opens the waiting entries’ Review on a press anywhere on the row', () => {
    hold(waiting('k-1', 'Coffee', 1))
    show()
    expect(queue.waitingEntriesOpen()).toBe(false)
    rows()[0]!.querySelector('span')!.click()
    expect(queue.waitingEntriesOpen()).toBe(true)
  })

  it('once sent, stays until the list holds its row, and is never in both', () => {
    const entry = waiting('k-1', 'Coffee', 1)
    hold(entry)
    show()
    expect(rows()).toHaveLength(1)

    // The sender notes it, then takes it out of the waiting list (core/entrySender.ts).
    queue.noteLanded(entry as never, 41)
    localStorage.removeItem(queue.entryItem(ACCOUNT, 'k-1'))
    queue.refreshWaitingEntries()
    expect(queue.waitingEntries()).toHaveLength(0)
    expect(rows()).toHaveLength(1)

    // The list's read brings row 41: the waiting row goes in the same moment.
    setListRows([{ id: 40 }, { id: 41 }])
    expect(rows()).toHaveLength(0)
  })

  it('once sent, goes when the list has read again without its row', async () => {
    const entry = waiting('k-1', 'Coffee', 1)
    hold(entry)
    show()
    queue.noteLanded(entry as never, 41)
    localStorage.removeItem(queue.entryItem(ACCOUNT, 'k-1'))
    queue.refreshWaitingEntries()
    expect(rows()).toHaveLength(1)
    expect(listSettled).toHaveBeenCalled()

    settle()
    await vi.waitFor(() => {
      expect(rows()).toHaveLength(0)
    })
    expect(queue.landedEntries()).toEqual([])
  })

  it('goes at once when dropped', () => {
    hold(waiting('k-1', 'Coffee', 1))
    show()
    localStorage.removeItem(queue.entryItem(ACCOUNT, 'k-1'))
    queue.refreshWaitingEntries()
    expect(rows()).toHaveLength(0)
  })

  it('renders nothing in local-first', () => {
    net.mode = 'serverless'
    hold(waiting('k-1', 'Coffee', 1))
    show()
    expect(host.innerHTML).toBe('')
  })
})

describe('QueuedRows across a resize', () => {
  it('draws the other layout’s rows once the page crosses 768 px', () => {
    hold(waiting('k-1', 'Coffee', 1))
    const [mobile, setMobile] = createSignal(true)
    dispose = render(
      () => (
        <QueuedRows
          query={BASE}
          activeProfileId={1}
          profileIds={[1]}
          categories={CATEGORIES}
          accounts={ACCOUNTS}
          mobile={mobile()}
          listRows={[]}
          listSettled={listSettled}
        />
      ),
      host
    )
    expect(rows()[0]!.textContent).toContain('Groceries · Pocket cash · 18 Dec')
    setMobile(false)
    expect([...rows()[0]!.children].map((cell) => cell.textContent)).toEqual([
      '',
      '18 Dec',
      'Coffee',
      'Groceries',
      'Pocket cash',
      '-€4.50',
    ])
  })
})

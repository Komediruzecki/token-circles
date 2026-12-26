/**
 * Rows waiting at a balance check, asked as one question (WaitingRows.tsx): "What does your bank
 * show now?" with the two figures as a radio group, Another amount, a twin's Same payment and
 * Another payment, and each case where nothing is asked. Through the real local-first router, on
 * a fixed clock far from UTC (the 31st, late). Invented accounts, payees, dates and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiPost } from '../../core/api'
import { listWaiting, waitingBlocks } from '../../core/checkedPeriod'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB, REVIEWS_STORE } from '../../core/storage/idb'
import { WaitingRows } from '../WaitingRows'
import type { toast as Toast } from '../../core/api'

const toastSpy = vi.fn<typeof Toast>()
vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  toast: (...args: Parameters<typeof Toast>) => {
    toastSpy(...args)
  },
}))

type Row = Record<string, any>

let host: HTMLElement
let dispose: (() => void) | null = null
let account = 0

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

async function setUp(options: { source?: string; type?: string } = {}) {
  const db = await getDB()
  account = (await db.add('accounts', {
    name: 'Example everyday',
    type: options.type ?? 'giro',
    balance: 1000,
    starting_balance: 1000,
    starting_date: '2026-07-23',
    currency: 'EUR',
    drift_check: 1,
    drift_tolerance: null,
    profile_id: 1,
  })) as number
  const anchor = (fields: Record<string, unknown>) => ({
    account_id: account,
    profile_id: 1,
    currency: 'EUR',
    holds: null,
    note: '',
    accepted_at: null,
    created_at: '2026-09-22T08:00:00.000Z',
    updated_at: '2026-09-22T08:00:00.000Z',
    ...fields,
  })
  await db.add(
    'account_anchors',
    anchor({ as_of_date: '2026-07-23', balance: 1000, source: 'migrated', drift_at_save: null })
  )
  await db.add(
    'account_anchors',
    anchor({
      as_of_date: '2026-10-12',
      balance: 1000,
      source: options.source ?? 'you',
      drift_at_save: 0,
      rows_at_save: 0,
      rows_from: '2026-07-23',
    })
  )
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(2026, 9, 22, 23, 30), toFake: ['Date'] })
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  toastSpy.mockClear()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
  vi.useRealTimers()
})

const ROWS = [
  ['2026-10-07', 'Market', '-12.40', 'Food', 'Example everyday', 'expense'],
  ['2026-10-09', 'Bakery', '-31.50', 'Food', 'Example everyday', 'expense'],
]

async function importRows(rows: string[][], fields: Record<string, unknown> = {}) {
  await apiPost('/api/import/execute', {
    rows,
    mapping: {
      date: 0,
      description: 1,
      amount: 2,
      category: 3,
      means_of_payment: 4,
      type: 5,
      currency: 6,
    },
    categoryTypes: { Food: 'expense', 'Example everyday': 'account' },
    defaultCurrency: 'EUR',
    ...fields,
  })
}

/** The account's block as the screens show it, read again after each action. */
async function show(): Promise<HTMLElement> {
  const { createSignal } = await import('solid-js')
  const [list, setList] = createSignal(await listWaiting())
  const acted = async () => setList(await listWaiting())
  dispose = render(() => {
    const block = () => waitingBlocks(list()).find((b) => b.account_id === account)
    return (
      <section data-waiting-host>
        <h3>Waiting at a balance check</h3>
        {block() ? (
          <WaitingRows
            lines={block()!.lines}
            items={block()!.items}
            account={block()!.account}
            all={{ account_id: account }}
            onActed={() => void acted()}
            testId="block"
          />
        ) : null}
      </section>
    )
  }, host)
  return host
}

const q = (root: ParentNode, id: string) =>
  root.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)
const figures = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLButtonElement>('[role="radio"]')].map((r) => [
    r.textContent,
    r.getAttribute('aria-checked'),
  ])
const lines = (root: ParentNode) =>
  [...root.querySelectorAll('[data-test-id="waiting-check-lines"] li')].map((li) => [
    li.textContent,
    li.getAttribute('aria-hidden'),
  ])

async function anchorBalance(): Promise<number> {
  const db = await getDB()
  const all = (await db.getAll('account_anchors')) as Row[]
  return all.find((a) => a.as_of_date === '2026-10-12')!.balance
}

describe('the question', () => {
  it('offers the two figures with nothing picked, and moves between them by keyboard', async () => {
    await setUp()
    await importRows(ROWS)
    const root = await show()
    expect(root.textContent).toContain('What does your bank show now?')
    // Lower first; nothing picked; the line keeps its place, hidden.
    expect(figures(root)).toEqual([
      ['€956.10', 'false'],
      ['€1,000.00', 'false'],
      ['Another amount', 'false'],
    ])
    expect(lines(root)).toEqual([['12 Oct check €1,000.00 → €956.10', 'true']])
    expect(q(root, 'waiting-import-answer')!.disabled).toBe(true)
    expect(q(root, 'waiting-import-answer')!.textContent).toBe('Import 2 rows')
    expect(q(root, 'waiting-row-import')).toBeNull()

    const group = root.querySelector('[role="radiogroup"]')!
    const radios = [...root.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1])
    radios[0]!.focus()
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(figures(root)[0]).toEqual(['€956.10', 'true'])
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(figures(root)[1]).toEqual(['€1,000.00', 'true'])
    expect(document.activeElement).toBe(radios[1])
    expect(lines(root)).toEqual([['12 Oct check stays €1,000.00', null]])
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(lines(root)).toEqual([['12 Oct check €1,000.00 → €956.10', null]])
    expect(q(root, 'waiting-import-answer')!.disabled).toBe(false)
  })

  it('imports the rows with the check moved, and says the balance it has now', async () => {
    await setUp()
    await importRows(ROWS)
    const root = await show()
    q(root, 'waiting-figure-move')!.click()
    q(root, 'waiting-import-answer')!.click()
    await vi.waitFor(() => {
      expect(root.querySelector('[data-test-id="block"]')).toBeNull()
    })
    expect(await anchorBalance()).toBeCloseTo(956.1, 2)
    const db = await getDB()
    expect(((await db.get('accounts', account)) as Row).balance).toBeCloseTo(956.1, 2)
    expect(toastSpy).toHaveBeenCalledWith(
      '2 rows imported. Example everyday is €956.10 now.',
      'success'
    )
    // The block emptied: focus is on the section's heading, not lost.
    expect(document.activeElement?.textContent).toBe('Waiting at a balance check')
  })

  it('follows the rows: a skipped row changes both figures at once', async () => {
    await setUp()
    await importRows(ROWS)
    const root = await show()
    q(root.querySelectorAll('[data-test-id="waiting-row"]')[1]!, 'waiting-row-skip')!.click()
    await vi.waitFor(() => {
      expect(figures(root)[0]).toEqual(['€987.60', 'false'])
    })
    expect(q(root, 'waiting-import-answer')!.textContent).toBe('Import 1 row')
  })

  it('takes the nearer figure for another amount, and saves it as today’s balance', async () => {
    await setUp()
    await importRows(ROWS)
    const root = await show()
    q(root, 'waiting-figure-other')!.click()
    const input = root.querySelector<HTMLInputElement>('[data-test-id="waiting-other-amount"]')!
    expect(root.querySelector(`label[for="${input.id}"]`)?.textContent).toBe(
      "Your bank's balance now"
    )
    input.value = '950'
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(lines(root)).toEqual([['12 Oct check €1,000.00 → €956.10', null]])
    q(root, 'waiting-import-answer')!.click()
    await vi.waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith("Today's balance saved. Difference -€6.10.", 'success')
    })
    expect(await anchorBalance()).toBeCloseTo(956.1, 2)
    const db = await getDB()
    const today = ((await db.getAll('account_anchors')) as Row[]).find(
      (a) => a.as_of_date === '2026-10-22'
    )
    expect(today).toMatchObject({ balance: 950, source: 'you' })
  })

  // A phone's keys for numbers have no minus, and what a card owes is a balance below zero.
  it('takes what a card owes, with a button for the minus, and saves it below zero', async () => {
    await setUp({ type: 'credit' })
    await importRows(ROWS)
    const root = await show()
    q(root, 'waiting-figure-other')!.click()
    const input = root.querySelector<HTMLInputElement>('[data-test-id="waiting-other-amount"]')!
    const said = () =>
      (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    // The currency it counts in stands in the field, and is said with it.
    expect(input.parentElement!.querySelector('[data-sign]')?.textContent).toBe('€')
    expect(said()).toBe('€')

    const type = (text: string) => {
      input.value = text
      input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }
    // Pressed first: the minus waits for its digits, and nothing is wrong yet.
    const owed = q(root, 'waiting-other-below')!
    expect(owed.textContent).toBe('Owed')
    owed.click()
    expect(input.value).toBe('-')
    expect(document.activeElement).toBe(input)
    expect(root.querySelector('[role="alert"]')).toBeNull()
    type('-x')
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Enter the balance')

    type('535.90')
    expect(said()).toContain('That is money the bank owes you. If you owe it, press "Owed".')
    owed.click()
    expect(input.value).toBe('-535.90')
    expect(said()).toBe('€')

    q(root, 'waiting-import-answer')!.click()
    await vi.waitFor(async () => {
      const anchors = (await (await getDB()).getAll('account_anchors')) as Row[]
      expect(anchors.find((a) => a.as_of_date === '2026-10-22')).toMatchObject({
        balance: -535.9,
        source: 'you',
      })
    })
  })

  it("says the currency the profile counts in, not the euro's sign for everyone", async () => {
    const { showCurrency } = await import('../../core/shownCurrency')
    showCurrency('GBP')
    try {
      await setUp()
      await importRows(ROWS)
      const root = await show()
      q(root, 'waiting-figure-other')!.click()
      expect(root.querySelector('[data-sign]')?.textContent).toBe('£')
    } finally {
      showCurrency('EUR')
    }
  })

  it('asks a cash account how much is in it', async () => {
    await setUp({ type: 'cash' })
    await importRows(ROWS)
    const root = await show()
    expect(root.textContent).toContain('How much is in it now?')
  })
})

describe('no question where it could not be true or helps nobody', () => {
  it("keeps Import anyway at a statement's check, under the soft lock", async () => {
    await setUp({ source: 'statement' })
    await importRows(ROWS)
    const root = await show()
    expect(root.querySelector('[role="radiogroup"]')).toBeNull()
    expect(root.querySelectorAll('[data-test-id="waiting-row-import"]')).toHaveLength(2)
    expect(q(root, 'waiting-import-all')).not.toBeNull()
    expect(q(root, 'waiting-import-answer')).toBeNull()
  })

  it('keeps its own buttons for an amount in another currency with no local value', async () => {
    await setUp()
    await importRows([
      ...ROWS,
      ['2026-10-10', 'Bookshop', '-20.00', 'Food', 'Example everyday', 'expense', 'USD'],
    ])
    const root = await show()
    const rows = [...root.querySelectorAll('[data-test-id="waiting-row"]')]
    expect(rows.map((row) => !!q(row, 'waiting-row-import'))).toEqual([false, false, true])
    expect(figures(root)[0]).toEqual(['€956.10', 'false'])
  })

  it('just imports rows that cancel out', async () => {
    await setUp()
    await importRows([
      ['2026-10-07', 'Market', '-10.00', 'Food', 'Example everyday', 'expense'],
      ['2026-10-08', 'Market refund', '10.00', 'Food', 'Example everyday', 'income'],
    ])
    const root = await show()
    expect(root.querySelector('[role="radiogroup"]')).toBeNull()
    const button = q(root, 'waiting-import-answer')!
    expect(button.textContent).toBe('Import 2 rows')
    button.click()
    await vi.waitFor(() => {
      expect(root.querySelector('[data-test-id="block"]')).toBeNull()
    })
    expect(await anchorBalance()).toBeCloseTo(1000, 2)
  })
})

describe('a row that may be in the app already', () => {
  async function withTwin() {
    await setUp()
    const db = await getDB()
    // Typed by hand the day before the bank booked it.
    await db.add('transactions', {
      description: 'Bakery',
      amount: 31.5,
      currency: 'EUR',
      date: '2026-10-08',
      type: 'expense',
      account_id: account,
      transfer_account_id: null,
      profile_id: 1,
      exchange_rate: 1,
    })
    await importRows(ROWS)
  }

  it('shows it, leaves it out of the sum, and Another payment brings it in', async () => {
    await withTwin()
    const root = await show()
    const twin = root.querySelector('[data-test-id="waiting-twin"]')!
    expect(twin.textContent).toContain('Already in: Bakery, 8 Oct')
    expect(figures(root)[0]).toEqual(['€987.60', 'false'])
    expect(q(root, 'waiting-import-answer')!.textContent).toBe('Import 1 row')
    q(twin, 'waiting-twin-another')!.click()
    expect(root.querySelector('[data-test-id="waiting-twin"]')).toBeNull()
    expect(figures(root)[0]).toEqual(['€956.10', 'false'])
    expect(q(root, 'waiting-import-answer')!.textContent).toBe('Import 2 rows')
  })

  it('Same payment skips the row', async () => {
    await withTwin()
    const root = await show()
    q(root.querySelector('[data-test-id="waiting-twin"]')!, 'waiting-twin-same')!.click()
    await vi.waitFor(() => {
      expect(root.querySelectorAll('[data-test-id="waiting-row"]')).toHaveLength(1)
    })
    const db = await getDB()
    const left = ((await db.getAll(REVIEWS_STORE)) as Row[]).filter(
      (r) => r.kind === 'checked_period'
    )
    expect(left.map((r) => r.proposed_description)).toEqual(['Market'])
  })
})

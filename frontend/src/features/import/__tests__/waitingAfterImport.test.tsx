/**
 * Rows an import left out because they are dated inside a checked period (L4a): the after-import
 * card says how many wait at which check, and each row's Skip and Import anyway decide it through
 * the real local-first router. Import anyway asks first, in the soft lock's words. Invented names,
 * dates and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiPost } from '../../../core/api'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB, REVIEWS_STORE, SOURCES_STORE } from '../../../core/storage/idb'
import { ImportAfter } from '../ImportAfter'
import { IMPORT_AFTER } from '../importAfter.messages'
import { waitingOf } from '../importFlow'
import type { CheckedPeriodList } from '../../../../../shared/checkedPeriod'
import type { listWaiting as ListWaiting } from '../../../core/checkedPeriod'
import type { showConfirm as ShowConfirm } from '../../../core/confirmStore'

const listFails = { now: false }
vi.mock('../../../core/checkedPeriod', async (importOriginal) => {
  const real = await importOriginal<{ listWaiting: typeof ListWaiting }>()
  return {
    ...real,
    listWaiting: (...args: Parameters<typeof ListWaiting>) =>
      listFails.now ? Promise.reject(new Error('offline')) : real.listWaiting(...args),
  }
})

const confirmSpy = vi.fn<typeof ShowConfirm>(() => Promise.resolve(true))
vi.mock('../../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<{ showConfirm: typeof ShowConfirm }>()),
  showConfirm: (...args: Parameters<typeof ShowConfirm>) => confirmSpy(...args),
}))

let host: HTMLElement
let dispose: (() => void) | null = null
let checkSource = 'statement'

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  checkSource = 'statement'
  listFails.now = false
  confirmSpy.mockClear()
  confirmSpy.mockImplementation(() => Promise.resolve(true))
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  const account = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 1000,
    starting_balance: 1000,
    starting_date: '2026-10-01',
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
    created_at: '2026-12-01T08:00:00.000Z',
    updated_at: '2026-12-01T08:00:00.000Z',
    ...fields,
  })
  await db.add(
    'account_anchors',
    anchor({ as_of_date: '2026-10-01', balance: 1000, source: 'migrated', drift_at_save: null })
  )
  // A statement's check the rows matched when it was saved: it counts, and as the bank's own
  // figure it had the rows, so nothing asks what the bank shows (waitingQuestion.test.tsx).
  await db.add(
    'account_anchors',
    anchor({ as_of_date: '2026-11-30', balance: 1000, source: checkSource, drift_at_save: 0 })
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
})

/** Two rows inside the 30 Nov check and one after it, imported as the Import page sends them. */
async function importFile(): Promise<CheckedPeriodList> {
  const answer = await apiPost<Record<string, unknown>>('/api/import/execute', {
    rows: [
      ['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense'],
      ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
      ['2026-12-03', 'Cafe', '-4.75', 'Food', 'Everyday', 'expense'],
    ],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense', Everyday: 'account' },
    defaultCurrency: 'EUR',
    importId: 'import-into-november',
  })
  expect(answer.imported).toBe(1)
  return waitingOf(answer.waiting_at_checks)!
}

function show(waiting: CheckedPeriodList): HTMLElement {
  dispose = render(
    () => (
      <ImportAfter
        after={{
          text: 'Imported 1 transaction (2 waiting at a balance check)',
          imported: 1,
          scan: false,
          sheet: null,
          importId: 'import-into-november',
          leftOut: 0,
          waiting,
        }}
        touched={[]}
        onScan={() => {}}
        onDismiss={() => {}}
      />
    ),
    host
  )
  return host.querySelector('[data-test-id="import-after-waiting"]')!
}

const rowsOf = (card: HTMLElement) =>
  [...card.querySelectorAll('[data-test-id="waiting-row"]')].map(
    (row) => row.querySelector('span')?.textContent
  )

const click = (root: Element, selector: string) => {
  ;(root.querySelector(selector) as HTMLButtonElement).click()
}

describe('rows an import left waiting at a balance check', () => {
  it('says where they wait, and Skip and Import anyway decide them one by one', async () => {
    const card = show(await importFile())
    expect(card.textContent).toContain('Waiting at a balance check')
    expect(card.textContent).toContain('2 rows wait at your 30 Nov 2026 check on Everyday.')
    // Why they wait is the heading's info, not a line in the card.
    expect(card.textContent).not.toContain(IMPORT_AFTER.waitingInfo)
    click(card, '[data-test-id="import-after-waiting-info"]')
    expect(
      document.querySelector('[data-test-id="import-after-waiting-info-panel"]')?.textContent
    ).toBe(IMPORT_AFTER.waitingInfo)
    expect(rowsOf(card)).toEqual(['Market', 'Bakery'])
    expect(card.querySelector('[data-test-id="waiting-import-all"]')).not.toBeNull()

    // Skip the bakery: it leaves the card, and its source is a deleted row's now.
    const rows = card.querySelectorAll('[data-test-id="waiting-row"]')
    click(rows[1], '[data-test-id="waiting-row-skip"]')
    await vi.waitFor(() => {
      expect(rowsOf(card)).toEqual(['Market'])
    })
    expect(card.textContent).toContain('1 row waits at your 30 Nov 2026 check on Everyday.')
    expect(card.querySelector('[data-test-id="waiting-import-all"]')).toBeNull()
    const db = await getDB()
    const sources = (await db.getAll(SOURCES_STORE)) as Array<Record<string, unknown>>
    expect(sources.find((s) => s.raw_description === 'Bakery')?.status).toBe('deleted')

    // Import the market anyway: the soft lock asks first, in its words, then it is in.
    click(card, '[data-test-id="waiting-row-import"]')
    await vi.waitFor(() => {
      expect(card.textContent).toContain('Nothing from this import waits at a check now.')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(confirmSpy.mock.calls[0][0]).toBe(
      'This changes your 30 Nov 2026 check by 10.25. Change it anyway?'
    )
    const rowsIn = (await db.getAll('transactions')) as Array<{ description: string }>
    expect(rowsIn.map((t) => t.description).sort()).toEqual(['Cafe', 'Market'])
    expect(
      ((await db.getAll(REVIEWS_STORE)) as Array<{ kind: string }>).filter(
        (r) => r.kind === 'checked_period'
      )
    ).toEqual([])
  })

  it('keeps a row waiting when the person keeps their check', async () => {
    confirmSpy.mockImplementation(() => Promise.resolve(false))
    const card = show(await importFile())
    click(card, '[data-test-id="waiting-row-import"]')
    await vi.waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(
        (card.querySelector('[data-test-id="waiting-row-import"]') as HTMLButtonElement).disabled
      ).toBe(false)
    })
    expect(rowsOf(card)).toEqual(['Market', 'Bakery'])
    const db = await getDB()
    const rowsIn = (await db.getAll('transactions')) as Array<{ description: string }>
    expect(rowsIn.map((t) => t.description)).toEqual(['Cafe'])
  })

  it('imports all its rows anyway with one answer', async () => {
    const card = show(await importFile())
    click(card, '[data-test-id="waiting-import-all"]')
    await vi.waitFor(() => {
      expect(card.textContent).toContain('Nothing from this import waits at a check now.')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    const db = await getDB()
    const rowsIn = (await db.getAll('transactions')) as Array<{ description: string }>
    expect(rowsIn.map((t) => t.description).sort()).toEqual(['Bakery', 'Cafe', 'Market'])
  })

  /** The 30 Nov check the person's own, with a market of 10.25 typed by hand counted in it. */
  async function ownCheckWithTypedMarket() {
    const db = await getDB()
    const [account] = (await db.getAll('accounts')) as Array<Record<string, unknown>>
    await db.add('transactions', {
      profile_id: 1,
      type: 'expense',
      description: 'Market',
      amount: 10.25,
      amount_local: 10.25,
      currency: 'EUR',
      date: '2026-11-09',
      account_id: account!.id,
      transfer_account_id: null,
    })
    const anchors = (await db.getAll('account_anchors')) as Array<Record<string, unknown>>
    const check = anchors.find((a) => a.as_of_date === '2026-11-30')!
    await db.put('account_anchors', { ...check, source: 'you', balance: 989.75 })
    await db.put('accounts', { ...account, balance: 989.75 })
  }

  const figuresOf = (card: HTMLElement) =>
    ['keep', 'move'].map(
      (key) => card.querySelector(`[data-test-id="waiting-figure-${key}"]`)?.textContent
    )

  it('starts the next figures from the balance after the rows that went in', async () => {
    await ownCheckWithTypedMarket()
    const card = show(await importFile())
    // The market may be the typed one, so only the bakery is asked about: 989.75 less the cafe.
    expect(card.textContent).toContain('Already in: Market')
    expect(figuresOf(card)).toEqual(['€985.00', '€982.50'])
    click(card, '[data-test-id="waiting-figure-move"]')
    click(card, '[data-test-id="waiting-import-answer"]')
    await vi.waitFor(() => {
      expect(rowsOf(card)).toEqual(['Market'])
      expect(
        (card.querySelector('[data-test-id="waiting-twin-another"]') as HTMLButtonElement).disabled
      ).toBe(false)
    })
    click(card, '[data-test-id="waiting-twin-another"]')
    expect(figuresOf(card)).toEqual(['€982.50', '€972.25'])
    click(card, '[data-test-id="waiting-figure-move"]')
    expect(card.querySelector('[data-test-id="waiting-check-lines"]')?.textContent).toMatch(
      /€987\.25 → €977\.00$/
    )
  })

  it('shows no figure from before the rows went in when the list cannot be read again', async () => {
    await ownCheckWithTypedMarket()
    const card = show(await importFile())
    listFails.now = true
    click(card, '[data-test-id="waiting-figure-move"]')
    click(card, '[data-test-id="waiting-import-answer"]')
    await vi.waitFor(() => {
      expect(rowsOf(card)).toEqual(['Market'])
      expect(
        (card.querySelector('[data-test-id="waiting-twin-another"]') as HTMLButtonElement).disabled
      ).toBe(false)
    })
    click(card, '[data-test-id="waiting-twin-another"]')
    expect(card.querySelector('[data-test-id="waiting-question"]')).toBeNull()
    expect(card.querySelector('[data-test-id="waiting-row-import"]')).not.toBeNull()
  })

  it('asks what the bank shows at the person’s own check, and imports with the answer', async () => {
    dispose?.()
    const db = await getDB()
    const anchors = (await db.getAll('account_anchors')) as Array<Record<string, unknown>>
    const check = anchors.find((a) => a.as_of_date === '2026-11-30')!
    await db.put('account_anchors', { ...check, source: 'you' })
    const card = show(await importFile())
    expect(card.querySelector('[data-test-id="waiting-row-import"]')).toBeNull()
    expect(card.textContent).toContain('What does your bank show now?')
    click(card, '[data-test-id="waiting-figure-move"]')
    click(card, '[data-test-id="waiting-import-answer"]')
    await vi.waitFor(() => {
      expect(card.textContent).toContain('Nothing from this import waits at a check now.')
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    const moved = ((await db.getAll('account_anchors')) as Array<Record<string, unknown>>).find(
      (a) => a.as_of_date === '2026-11-30'
    )
    expect(moved?.balance).toBe(987.25)
    expect(document.activeElement?.getAttribute('data-test-id')).toBe('import-after-waiting-done')
  })
})

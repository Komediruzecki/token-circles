/**
 * The full Transactions form saves an entry once, and never says a part saved when it did not.
 *
 * Review of #894 (A1, A2): the form sent its create with no client_key. When its answer never came,
 * the person was told to try again, and Save again stored a second row: nothing could tell the two
 * sends apart. Now the form sends a key with every create and keeps it across its retries until it
 * closes, and the Worker answers a key it holds with the row it stored (migration 0059, modelled
 * here). And a receipt that did not upload only went to the console while the toast said the
 * transaction was saved: now the toast says the receipt did not upload and what to do. The
 * reconciled mark is sent as a state, not a flip, and its failure is said too.
 *
 * The real typed client and apiFetch run against an invented Worker. Every value is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { removeToast, toasts } from '../../core/toastStore'
import { urlOf } from './dashboardFixtures'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** What the invented Worker stored, by key, as migration 0059 keeps one row per key. */
let stored: Array<Record<string, unknown>> = []
/** The bodies of every create, in the order they arrived. */
let creates: Array<Record<string, unknown>> = []
/** Whether the next create's answer is lost on the way back (the row is stored all the same). */
let loseNextAnswer = false
let receiptFails = false
let reconcileFails = false
let reconcileBodies: unknown[] = []

function rowFor(body: Record<string, unknown>, id: number): Record<string, unknown> {
  return {
    beneficiary: '',
    payor: '',
    amount_local: null,
    exchange_rate: 1,
    notes: '',
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T10:00:00Z',
    profile_id: 1,
    reconciled: 0,
    ...body,
    id,
  }
}

async function worker(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = urlOf(input)
  const method = (init?.method ?? 'GET').toUpperCase()
  if (url.pathname === '/api/transactions' && method === 'POST') {
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    creates.push(body)
    const key = body.client_key
    const held = key ? stored.find((row) => row.client_key === key) : undefined
    const row = held ?? rowFor(body, 100 + stored.length + 1)
    if (!held) stored.push(row)
    if (loseNextAnswer) {
      loseNextAnswer = false
      return new Promise<Response>(() => {})
    }
    return json(row, held ? 200 : 201)
  }
  if (url.pathname === '/api/receipts/upload') {
    return receiptFails ? json({ error: 'Storage unavailable' }, 503) : json({ id: 9 }, 201)
  }
  if (/^\/api\/transactions\/\d+\/reconcile$/.test(url.pathname)) {
    reconcileBodies.push(init?.body ? (JSON.parse(init.body as string) as unknown) : null)
    return reconcileFails ? json({ error: 'Busy' }, 503) : json({ reconciled: 1 })
  }
  if (url.pathname === '/api/categories') {
    return json([
      {
        id: 11,
        name: 'Groceries',
        type: 'expense',
        color: '#22c55e',
        icon: '',
        parent_id: null,
        tax_deductible: 0,
        created_at: '2026-01-01T00:00:00Z',
        profile_id: 1,
      },
    ])
  }
  if (url.pathname === '/api/accounts') {
    return json([
      { id: 31, name: 'Main', type: 'giro', profile_id: 1, currency: 'EUR', balance: 0 },
    ])
  }
  return json([])
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush()
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../transactionsRedesign/TransactionsRedesign')
}, 120_000)

beforeEach(async () => {
  stored = []
  creates = []
  loseNextAnswer = false
  receiptFails = false
  reconcileFails = false
  reconcileBodies = []
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  setProfiles([{ id: 1, name: 'Sample' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample' } as never)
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
  vi.stubGlobal('fetch', vi.fn(worker))
  const fetchModule = await import('../../core/apiFetch')
  fetchModule.__setRequestDeadlinesForTest(80)
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  ;(await import('../../core/apiFetch')).__setRequestDeadlinesForTest(null)
  vi.unstubAllGlobals()
  localStorage.clear()
  setOrbitAddFailed(false)
  for (const t of toasts()) removeToast(t.id)
})

async function mountPage() {
  setOrbitAddFailed(true)
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await settle()
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

function typeInto(testId: string, text: string) {
  const field = byTestId(testId) as HTMLInputElement
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

function choose(testId: string, value: string) {
  const field = byTestId(testId) as HTMLSelectElement
  field.value = value
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

async function openAndFill(description: string) {
  byTestId('add-transaction-btn')!.click()
  await settle()
  typeInto('tx-description', description)
  typeInto('tx-amount', '12.50')
  choose('tx-category', '11')
  await settle()
}

async function save() {
  byTestId('tx-save-btn')!.click()
  await vi.waitFor(() => {
    expect(byTestId('tx-save-btn')?.getAttribute('aria-disabled')).not.toBe('true')
  })
  await settle()
}

const formIsOpen = () => byTestId('tx-modal') !== null
const messages = () => toasts().map((t) => t.message)

describe('a create whose answer never came', () => {
  it('lands once when the person saves again: the second send carries the same key', async () => {
    await mountPage()
    await openAndFill('Sample corner shop')

    loseNextAnswer = true
    await save()
    // The first send is stored, its answer lost: the form says it may have gone through.
    expect(formIsOpen()).toBe(true)
    expect(host.textContent).toContain("Token Circles hasn't confirmed this change.")

    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates).toHaveLength(2)
    expect(creates[0]?.client_key).toEqual(expect.any(String))
    expect(creates[1]?.client_key).toBe(creates[0]?.client_key)
    expect(stored).toHaveLength(1)
  })

  it('gets a new key the next time the form opens', async () => {
    await mountPage()
    await openAndFill('Sample bakery')
    await save()
    await openAndFill('Sample market')
    await save()
    expect(creates).toHaveLength(2)
    expect(creates[1]?.client_key).not.toBe(creates[0]?.client_key)
    expect(stored).toHaveLength(2)
  })
})

describe('a create that saved while its receipt did not', () => {
  it('says the receipt did not upload and what to do, and not that all of it saved', async () => {
    receiptFails = true
    await mountPage()
    await openAndFill('Sample pharmacy')
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array(8)], 'sample-receipt.jpg', { type: 'image/jpeg' })],
    })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(messages()).toContain(
        "Transaction saved, but its receipt didn't upload. Open the transaction and add the receipt again."
      )
    })
    expect(messages().some((m) => m.startsWith('Transaction added') || m === 'Saved')).toBe(false)
  })
})

describe('the reconciled mark', () => {
  it('is sent as the state asked for, and its failure is said', async () => {
    reconcileFails = true
    await mountPage()
    await openAndFill('Sample garage')
    byTestId('tx-reconciled-switch')!.click()
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(reconcileBodies).toEqual([{ reconciled: true }])
    })
    await vi.waitFor(() => {
      expect(messages()).toContain(
        "Transaction saved, but its reconciled mark didn't save. Open the transaction and try again."
      )
    })
  })
})

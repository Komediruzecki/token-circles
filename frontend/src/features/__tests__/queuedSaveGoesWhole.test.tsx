/**
 * A Save queued behind an earlier edit of its row goes whole (review of #895, finding 1).
 *
 * The Transactions form sends a Save as steps: the row's PUT, then the reconciled mark, the tags
 * and the receipt. An edit's cap used to count its wait in its row's lane, so a Save queued behind
 * an edit the connection held ended at its PUT with "It goes as soon as that one does": the PUT
 * went later, and the rest of that Save never did. Now an edit's cap starts when it is sent. The
 * Save's button says "Waiting for your earlier change…" while its PUT waits, and once the PUT is
 * answered the Save goes on to its other steps, in order.
 *
 * The harness is the review probe's (transactionFormSavesOnce.test.tsx's), with a tag list and a
 * record of the order the changes went in. Every value is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bodyFingerprint } from '../../../../shared/bodyFingerprint'
import { choicesOf, give } from '../../components/lineForm/testing'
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
/** Whether the next create's answer is lost on the way back (the row is stored all the same). */
let loseNextAnswer = false
let receiptFails = false
let reconcileFails = false
let reconcileBodies: unknown[] = []
/** How many create answers arrive saved with a body that breaks. */
let breakBodies = 0
/** The edits the form sent, by row id. */
let updates: Array<{ id: number; body: Record<string, unknown> }> = []
/** The first edit is held by the connection until the probe lets it land. */
let holdFirstPut = false
let releaseFirstPut: () => void = () => {}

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

/** Every change the form sent, in the order it went: `${method} ${path}`. */
let sentInOrder: string[] = []
let tagBodies: unknown[] = []

async function worker(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = urlOf(input)
  const method = (init?.method ?? 'GET').toUpperCase()
  // Changes only: reads, and the connectivity check's HEAD, change nothing.
  if (method !== 'GET' && method !== 'HEAD') sentInOrder.push(`${method} ${url.pathname}`)
  if (url.pathname === '/api/tags' && method === 'GET') {
    return json([{ id: 41, name: 'Sample trip', color: '#0ea5e9', profile_id: 1 }])
  }
  if (/^\/api\/transactions\/\d+\/tags$/.test(url.pathname) && method === 'PUT') {
    tagBodies.push(JSON.parse(init?.body as string) as unknown)
    return json({ ok: true })
  }
  if (/^\/api\/transactions\/\d+\/tags$/.test(url.pathname)) return json([])
  if (url.pathname === '/api/transactions' && method === 'POST') {
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    const key = body.client_key
    const held = key ? stored.find((row) => row.client_key === key) : undefined
    // A key is bound to the body it was first sent with (migration 0061).
    if (held && held.fingerprint !== bodyFingerprint(body)) {
      return json(
        { error: 'This entry is in your account already.', code: 'client_key_reused', id: held.id },
        422
      )
    }
    const row = held ?? {
      ...rowFor(body, 100 + stored.length + 1),
      fingerprint: bodyFingerprint(body),
    }
    if (!held) stored.push(row)
    if (loseNextAnswer) {
      loseNextAnswer = false
      return new Promise<Response>(() => {})
    }
    if (breakBodies > 0) {
      breakBodies -= 1
      return new Response('{"id": ', {
        status: held ? 200 : 201,
        headers: { 'content-type': 'application/json' },
      })
    }
    return json(row, held ? 200 : 201)
  }
  if (url.pathname === '/api/transactions' && method === 'GET') return json(stored)
  const edit = /^\/api\/transactions\/(\d+)$/.exec(url.pathname)
  if (edit && method === 'PUT') {
    const id = Number(edit[1])
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    updates.push({ id, body })
    if (holdFirstPut) {
      holdFirstPut = false
      return new Promise<Response>((resolve) => {
        releaseFirstPut = () => {
          const row = stored.find((r) => r.id === id)
          if (row) Object.assign(row, body)
          resolve(json({ ...row }))
        }
      })
    }
    const row = stored.find((r) => r.id === id)
    if (row) Object.assign(row, body)
    return json({ ...row })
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
  loseNextAnswer = false
  receiptFails = false
  reconcileFails = false
  reconcileBodies = []
  breakBodies = 0
  updates = []
  sentInOrder = []
  tagBodies = []
  holdFirstPut = false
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

async function save() {
  byTestId('tx-save-btn')!.click()
  await vi.waitFor(() => {
    expect(byTestId('tx-save-btn')?.getAttribute('aria-disabled')).not.toBe('true')
  })
  await settle()
}

describe('a Save queued behind an edit the connection holds', () => {
  it('sends its PUT, reconciled mark, tags and receipt, in order, once the earlier edit settles', async () => {
    stored = [
      {
        ...rowFor(
          {
            description: 'Sample corner shop',
            amount: 12.5,
            type: 'expense',
            category_id: 11,
            account_id: 31,
            currency: 'EUR',
            date: '2026-12-18',
          },
          101
        ),
      },
    ]
    holdFirstPut = true
    await mountPage()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="transactions-row"]').length).toBeGreaterThan(0)
    })
    host
      .querySelector<HTMLButtonElement>(
        '[data-test-id="transactions-row"] [data-test-id="transactions-cell-description"] button'
      )!
      .click()
    await vi.waitFor(() => {
      expect((byTestId('tx-description') as HTMLInputElement).value).toBe('Sample corner shop')
    })

    // Save 1: a new description. The connection holds its PUT: unconfirmed at its cap.
    typeInto('tx-description', 'Sample corner shop, edited')
    await settle()
    await save()
    expect(host.textContent).toContain("Token Circles hasn't confirmed this change.")

    // Save 2, form still open: the reconciled mark, a tag and a receipt.
    byTestId('tx-reconciled-switch')!.click()
    byTestId('line-add-tags')!.click()
    await vi.waitFor(() => {
      expect(choicesOf(byTestId('tx-tags')!)).toEqual([{ value: '41', label: 'Sample trip' }])
    })
    give(byTestId('tx-tags')!, '41')
    byTestId('line-add-receipt')!.click()
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array(8)], 'sample-receipt.jpg', { type: 'image/jpeg' })],
    })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    byTestId('tx-save-btn')!.click()

    // Its PUT waits behind the held one, with no cap of its own yet: the button says so for as
    // long as it waits, and nothing of Save 2 has gone.
    await vi.waitFor(() => {
      expect(byTestId('tx-save-btn')?.textContent).toBe('Waiting for your earlier change…')
    })
    await new Promise((done) => setTimeout(done, 500))
    expect(byTestId('tx-save-btn')?.textContent).toBe('Waiting for your earlier change…')
    expect(updates).toHaveLength(1)
    expect(reconcileBodies).toEqual([])
    expect(host.textContent).not.toContain('It goes as soon as that one does.')

    // The held edit lands: Save 2 goes, every step of it, in order.
    releaseFirstPut()
    await vi.waitFor(() => {
      expect(sentInOrder).toContain('POST /api/receipts/upload')
    })
    expect(sentInOrder).toEqual([
      'PUT /api/transactions/101',
      'PUT /api/transactions/101',
      'PATCH /api/transactions/101/reconcile',
      'PUT /api/transactions/101/tags',
      'POST /api/receipts/upload',
    ])
    expect(updates[1]?.body.description).toBe('Sample corner shop, edited')
    expect(reconcileBodies).toEqual([{ reconciled: true }])
    expect(tagBodies).toEqual([{ tagIds: [41] }])
  }, 60_000)
})

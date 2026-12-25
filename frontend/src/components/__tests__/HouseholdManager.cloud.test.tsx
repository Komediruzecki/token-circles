import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeToast, toasts } from '../../core/toastStore'
import HouseholdManager from '../HouseholdManager'
import { choicesOf, shownOf } from '../lineForm/testing'

// The transfer dialog in a signed-in (cloud) session. The stub below answers GET /api/accounts the
// way worker/src/routes/accounts.ts does: for the profile named in X-Profile-Id only. That route
// never reads X-Profile-Ids, unlike the local-first handler, which is why the local-first test in
// HouseholdManager.test.tsx cannot see this.

const ACCOUNTS = [
  { id: 10, profile_id: 1, name: 'Everyday', type: 'giro', balance: 1000, currency: 'EUR' },
  { id: 20, profile_id: 2, name: 'Shared bills', type: 'giro', balance: 200, currency: 'EUR' },
]

let host: HTMLDivElement
let dispose: (() => void) | undefined
let posted: Record<string, unknown> | null

function header(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name)
}

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  posted = null
  for (const t of toasts()) removeToast(t.id)

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(raw, 'http://localhost')
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.pathname === '/api/accounts' && method === 'GET') {
        const pid = Number(header(init, 'X-Profile-Id'))
        return respond(ACCOUNTS.filter((a) => a.profile_id === pid))
      }
      if (url.pathname === '/api/transfers/cross-profile' && method === 'POST') {
        posted = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
          string,
          unknown
        >
        return respond({ transfer_group_id: 'g-1' }, 201)
      }
      if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
      if (url.pathname === '/api/households') return respond([])
      return respond({ error: 'not stubbed' }, 404)
    })
  )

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

describe('HouseholdManager transfer dialog in a cloud session', () => {
  it('offers the accounts of both profiles and records the transfer between them', async () => {
    const profiles = [
      { id: 1, name: 'Mine', is_owner: 1 },
      { id: 2, name: 'Ours', is_owner: 0, visibility: 'household_shared' },
    ]
    dispose = render(() => <HouseholdManager profiles={profiles} />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="open-cross-transfer-btn"]')).toBeTruthy()
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="open-cross-transfer-btn"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cross-transfer-modal"]')).toBeTruthy()
    })

    const offered = (id: string) => choicesOf(byTestId(id)).map((choice) => choice.value)
    expect(offered('cross-transfer-from')).toEqual(['10', '20'])
    expect(offered('cross-transfer-to')).toEqual(['20'])
    expect(shownOf(byTestId('cross-transfer-from'))).toBe('Everyday Mine')
    expect(shownOf(byTestId('cross-transfer-to'))).toBe('Shared bills Ours')

    const amount = host.querySelector<HTMLInputElement>('[data-test-id="cross-transfer-amount"]')!
    amount.value = '40'
    amount.dispatchEvent(new Event('input', { bubbles: true }))
    const submit = host.querySelector<HTMLButtonElement>('[data-test-id="cross-transfer-submit"]')!
    expect(submit.disabled).toBe(false)
    submit.click()

    await vi.waitFor(() => {
      expect(posted).toMatchObject({
        from_profile_id: 1,
        from_account_id: 10,
        to_profile_id: 2,
        to_account_id: 20,
        amount: 40,
      })
    })
  })
})

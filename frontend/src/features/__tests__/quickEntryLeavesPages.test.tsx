/**
 * An entry saved from the floating + leaves the page behind it as it is: the amounts typed, the
 * person open, the period picked, the net worth on screen.
 *
 * App says it with profileVersion (App.tsx `quickEntrySaved`), the signal of a profile switch. Pages
 * took every such notice for a switch: Emergency Fund put its typed amounts back, Who owes whom
 * closed the open person, Counterparties went back to 90 days, and Accounts showed the money alone
 * as the net worth until its parts were in. A switch makes the pages anew instead
 * (core/openPages.ts). Car Costs: carCostsPage.test.tsx.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import type { Component } from 'solid-js'
import type { PageName } from '../../types/models'

const net = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  /** Reads of these paths wait, as on a slow connection. */
  held: new Set<string>(),
  asked: [] as string[],
}))

vi.mock('../../core/apiFetch', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiFetch: vi.fn((url: string, init: RequestInit = {}) => {
    const path = url.split('?')[0]
    if ((init.method ?? 'GET') === 'GET') net.asked.push(path)
    if (net.held.has(path)) return new Promise<Response>(() => {})
    const body = path in net.answers ? net.answers[path] : []
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  net.answers = {}
  net.held.clear()
  net.asked.length = 0
  const me = { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00Z' }
  setProfiles([me] as never)
  setCurrentProfile(me as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  window.location.hash = ''
  setPage('dashboard')
})

const at = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const shown = async (id: string): Promise<HTMLElement> => {
  await vi.waitFor(
    () => {
      expect(at(id), id).not.toBeNull()
    },
    { timeout: 8_000 }
  )
  return at(id)!
}

async function open(page: PageName, load: Promise<{ default: Component }>): Promise<void> {
  setPage(page)
  const { default: Page } = await load
  dispose = render(() => <Page />, host)
}

/** An entry saved from the +, and the page's reads after it. */
async function saveAnEntry(path: string): Promise<void> {
  net.asked.length = 0
  bumpProfileVersion()
  await vi.waitFor(() => {
    expect(net.asked).toContain(path)
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
}

function type(control: HTMLElement, text: string): void {
  const input = control as HTMLInputElement
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('an entry saved from the +', () => {
  it('leaves the amounts typed on Emergency Fund', async () => {
    net.answers['/api/calculator/emergency-fund'] = {
      avgMonthlyExpenses: 2000,
      totalEmergencyFund: 6000,
      monthsWithData: 6,
    }
    await open('emergency', import('../calculatorsRedesign/EmergencyFundRedesign'))
    await vi.waitFor(() => {
      expect(at('emergency-kpi-cash')?.textContent).toContain('6,000')
    })
    type(at('emergency-cash-input')!, '9000')
    expect(at('emergency-kpi-cash')?.textContent).toContain('9,000')

    await saveAnEntry('/api/calculator/emergency-fund')
    expect(at('emergency-kpi-cash')?.textContent).toContain('9,000')
  }, 20_000)

  it('leaves a person open on Who owes whom', async () => {
    const ana = {
      id: 4,
      profile_id: 1,
      name: 'Ana Example',
      note: '',
      linked_profile_id: null,
      linked_profile_name: null,
      balances: [{ currency: 'EUR', open: 50, open_local: 50 }],
      is_open: true,
      last_date: '2026-05-03',
      row_count: 1,
      flag_count: 0,
      created_at: '2026-05-01',
      updated_at: '2026-05-03',
    }
    net.answers['/api/people'] = {
      people: [ana],
      household_members: [],
      unnamed: { count: 0, balances: [], last_date: null },
    }
    net.answers['/api/people/4/rows'] = { person: ana, rows: [], flags: [] }
    await open('people', import('../people/PeoplePage'))
    const toggle = await shown('person-row-toggle')
    toggle.click()
    await vi.waitFor(() => {
      expect(at('person-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
    })

    await saveAnEntry('/api/people')
    expect(at('person-row-toggle')?.getAttribute('aria-expanded')).toBe('true')
  }, 20_000)

  it('leaves the period picked on Counterparties', async () => {
    const today = new Date().toISOString().slice(0, 10)
    net.answers['/api/transactions'] = [
      {
        id: 1,
        description: 'Train tickets',
        amount: 40,
        date: today,
        beneficiary: 'Example Rail',
        payor: '',
        category_id: null,
        currency: 'EUR',
        type: 'expense',
        profile_id: 1,
      },
    ]
    net.answers['/api/settings'] = {}
    await open('counterparties', import('../counterpartiesRedesign/CounterpartiesRedesign'))
    const period = (await shown('cp-period-select')) as HTMLSelectElement
    const select = period.matches('select') ? period : period.querySelector('select')!
    select.value = 'all'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => {
      expect(select.value).toBe('all')
    })

    await saveAnEntry('/api/transactions')
    expect(select.isConnected).toBe(true)
    expect(select.value).toBe('all')
  }, 20_000)

  it('leaves the net worth on Accounts, with its property and loans, while the parts are read', async () => {
    net.answers['/api/accounts'] = [
      { id: 1, name: 'Example checking', type: 'giro', currency: 'EUR', balance: 1000 },
      { id: 2, name: 'Example home', type: 'property', currency: 'EUR', balance: 90000 },
    ].map((row) => ({ ...row, starting_balance: 0, profile_id: 1 }))
    net.answers['/api/balance-checks'] = { checks: [] }
    net.answers['/api/dashboard/net-worth'] = {
      totalNetWorth: 91000,
      property: 90000,
      loanLines: [],
      timeline: [],
    }
    await open('accounts', import('../accountsRedesign/AccountsRedesign'))
    await vi.waitFor(
      () => {
        expect(at('summary-net-worth')?.textContent).toContain('91,000')
      },
      { timeout: 8_000 }
    )

    net.held.add('/api/dashboard/net-worth')
    await saveAnEntry('/api/dashboard/net-worth')
    expect(at('summary-net-worth')?.textContent).toContain('91,000')
    expect(at('summary-property')?.textContent).toContain('90,000')
  }, 20_000)
})

/**
 * Transactions when its first read fails, with the redesign gate open: the page says the
 * transactions did not load and offers to try again. It must not say "No transactions yet", which
 * would tell someone with a full ledger that it is empty.
 *
 * Rendered against the local-first router on fake-indexeddb, with one empty profile; the first
 * read is made to fail.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'

const gate = vi.hoisted(() => ({ open: true }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

const FAILED = 'Transactions did not load. Check your connection and try again.'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here, not in the first test: the page and the router are heavy imports.
  await Promise.all([import('../Transactions'), import('../../core/storage/localApiRouter')])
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
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
/** What the page says, a block at a time. */
const text = () =>
  Array.from(host.querySelectorAll('p, h1, h2, h3, button'))
    .map((el) => el.textContent?.trim())
    .join(' ')

async function mountWithFirstReadFailing() {
  const read = vi.spyOn(api, 'getTransactions').mockRejectedValueOnce(new Error('offline'))
  setPage('transactions')
  const { default: Transactions } = await import('../Transactions')
  dispose = render(() => <Transactions />, host)
  await vi.waitFor(() => {
    expect(byTestId('transactions-header')).not.toBeNull()
    expect(read).toHaveBeenCalled()
  })
  return read
}

describe('Transactions when its first read fails', () => {
  beforeEach(() => {
    gate.open = true
  })

  it('says the transactions did not load, never that there are none', async () => {
    await mountWithFirstReadFailing()
    await vi.waitFor(() => {
      expect(byTestId('transactions-load-failed')).not.toBeNull()
    })
    expect(text()).toContain(FAILED)
    expect(text()).not.toContain('No transactions yet')
    expect(byTestId('transactions-empty')).toBeNull()
    const retry = byTestId('transactions-load-failed')!.querySelector('button')
    expect(retry?.textContent?.trim()).toBe('Try again')
  })

  it('reads again on "Try again", and then shows what there is', async () => {
    const read = await mountWithFirstReadFailing()
    await vi.waitFor(() => {
      expect(byTestId('transactions-load-failed')).not.toBeNull()
    })
    const calls = read.mock.calls.length
    const retry = byTestId('transactions-load-failed')!.querySelector('button')!
    retry.focus()
    retry.click()
    // The button goes as the read starts; focus goes to the page's heading, not to the page.
    expect(document.activeElement).toBe(byTestId('transactions-header'))
    await vi.waitFor(() => {
      expect(read.mock.calls.length).toBeGreaterThan(calls)
      // The profile is empty, and now the page knows it.
      expect(byTestId('transactions-empty')).not.toBeNull()
    })
    expect(byTestId('transactions-load-failed')).toBeNull()
    expect(text()).not.toContain(FAILED)
  })

  it('stays as it was with the gate closed', async () => {
    gate.open = false
    await mountWithFirstReadFailing()
    await vi.waitFor(() => {
      expect(byTestId('transactions-header')).not.toBeNull()
    })
    expect(byTestId('transactions-load-failed')).toBeNull()
    expect(text()).not.toContain(FAILED)
    // The heading is as it was too: nothing makes it focusable.
    expect(byTestId('transactions-header')!.hasAttribute('tabindex')).toBe(false)
  })
})

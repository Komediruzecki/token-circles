/**
 * Settings > General > Appearance, "Single-key shortcuts": drawn with the redesign gate open only,
 * on by default, and it turns N, T and "?" off on this device (core/singleKeySwitch.ts). Rendered against
 * the local-first router on fake-indexeddb.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setSettingsTab } from '../../core/settingsStore'
import { resetSingleKeySwitch, singleKeyShortcuts } from '../../core/singleKeySwitch'
import { getDB } from '../../core/storage/idb'

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Settings'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  resetSingleKeySwitch()
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  resetSingleKeySwitch()
})

async function openGeneral(): Promise<void> {
  setPage('settings')
  setSettingsTab('general')
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('#setting-sticky-period')).not.toBeNull()
  })
}

const theSwitch = () => host.querySelector<HTMLButtonElement>('#setting-single-keys')

describe('with the redesign gate closed', () => {
  beforeEach(() => {
    gate.open = false
  })

  it('draws no switch', async () => {
    await openGeneral()
    expect(theSwitch()).toBeNull()
    expect(host.textContent).not.toContain('Single-key shortcuts')
  })
})

describe('with the redesign gate open', () => {
  beforeEach(() => {
    gate.open = true
  })

  it('draws the switch in Appearance, on, with what the keys do', async () => {
    await openGeneral()
    const toggle = theSwitch()!
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-label')).toBe('Single-key shortcuts')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(toggle.closest('[data-tour="settings-theme"]')).not.toBeNull()
    expect(toggle.parentElement!.textContent).toContain(
      'N presses the add button, T adds a transaction and ? lists the shortcuts.'
    )
  })

  it('turns the single-key shortcuts off, and back on, for this device', async () => {
    await openGeneral()
    theSwitch()!.click()
    expect(singleKeyShortcuts()).toBe(false)
    expect(localStorage.getItem('finance-single-key-shortcuts')).toBe('false')
    expect(theSwitch()!.getAttribute('aria-checked')).toBe('false')
    theSwitch()!.click()
    expect(singleKeyShortcuts()).toBe(true)
    expect(localStorage.getItem('finance-single-key-shortcuts')).toBe('true')
  })
})

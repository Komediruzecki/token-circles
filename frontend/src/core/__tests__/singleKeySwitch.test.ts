/**
 * The single-key shortcuts' switch, kept per device: on by default, remembered across loads, never
 * broken by storage that refuses, and following a change made in another tab of the device.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'finance-single-key-shortcuts'

/** A fresh module each time, as a new page load has. */
async function load() {
  vi.resetModules()
  return import('../singleKeySwitch')
}

const realStorage = globalThis.localStorage

function useStorage(impl: Partial<Storage>) {
  Object.defineProperty(globalThis, 'localStorage', {
    value: impl as Storage,
    configurable: true,
    writable: true,
  })
}

beforeEach(() => {
  useStorage(realStorage)
  localStorage.clear()
})

afterEach(() => {
  useStorage(realStorage)
  vi.restoreAllMocks()
})

describe('the single-key shortcuts switch', () => {
  it('is on when nothing has been stored', async () => {
    expect((await load()).singleKeyShortcuts()).toBe(true)
  })

  it('remembers being turned off, and back on', async () => {
    const { setSingleKeyShortcuts, singleKeyShortcuts } = await load()
    setSingleKeyShortcuts(false)
    expect(singleKeyShortcuts()).toBe(false)
    expect(localStorage.getItem(KEY)).toBe('false')
    expect((await load()).singleKeyShortcuts()).toBe(false)

    const again = await load()
    again.setSingleKeyShortcuts(true)
    expect(localStorage.getItem(KEY)).toBe('true')
    expect((await load()).singleKeyShortcuts()).toBe(true)
  })

  it('stays on when storage holds something it did not write, or throws', async () => {
    localStorage.setItem(KEY, 'off')
    expect((await load()).singleKeyShortcuts()).toBe(true)
    useStorage({
      getItem: () => {
        throw new Error('The operation is insecure.')
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    })
    expect((await load()).singleKeyShortcuts()).toBe(true)
  })

  it('still turns off for this session when storage refuses to keep it', async () => {
    useStorage({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => undefined,
    })
    const { setSingleKeyShortcuts, singleKeyShortcuts } = await load()
    expect(() => {
      setSingleKeyShortcuts(false)
    }).not.toThrow()
    expect(singleKeyShortcuts()).toBe(false)
  })

  it('follows the switch flipped in another tab of this device', async () => {
    const { singleKeyShortcuts } = await load()
    expect(singleKeyShortcuts()).toBe(true)
    const otherTab = (value: string | null, key: string | null = KEY) => {
      if (value === null) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, value)
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
    }
    otherTab('false')
    expect(singleKeyShortcuts()).toBe(false)
    otherTab('true')
    expect(singleKeyShortcuts()).toBe(true)
    otherTab('false')
    // The other tab cleared this site's storage: back to the default.
    otherTab(null, null)
    expect(singleKeyShortcuts()).toBe(true)
  })

  it('reads storage again only for its own key', async () => {
    const { setSingleKeyShortcuts, singleKeyShortcuts } = await load()
    setSingleKeyShortcuts(false)
    // Storage says on now, but the event names another key: the switch keeps what it had.
    localStorage.setItem(KEY, 'true')
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'finance-sticky-period-bar', newValue: 'true' })
    )
    expect(singleKeyShortcuts()).toBe(false)
  })

  it('resets to on', async () => {
    const { resetSingleKeySwitch, setSingleKeyShortcuts, singleKeyShortcuts } = await load()
    setSingleKeyShortcuts(false)
    resetSingleKeySwitch()
    expect(singleKeyShortcuts()).toBe(true)
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})

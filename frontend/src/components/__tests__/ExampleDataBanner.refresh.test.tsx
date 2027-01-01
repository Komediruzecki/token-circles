/**
 * "Refresh example data" in the example data strip (example profiles, seed version). It shows only
 * when the example data is older than the seed this build makes, replaces the example profiles,
 * and asks first when the person changed them, naming what goes.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile } from '../../core/appStore'
import type { Profile } from '../../types/models'

const storage = vi.hoisted(() => ({
  exampleDataStale: vi.fn(async () => false),
  exampleEdits: vi.fn(async (): Promise<string[]> => []),
  refreshExampleProfiles: vi.fn(async () => undefined),
}))
const confirm = vi.hoisted(() => ({ showConfirm: vi.fn(async () => true) }))
vi.mock('../../core/storage/idb', () => storage)
vi.mock('../../core/confirmStore', () => confirm)

const { ExampleDataBanner } = await import('../ExampleDataBanner')

let host: HTMLDivElement
let dispose: (() => void) | undefined
const reload = vi.fn()

const profile = (name: string): Profile => ({ id: 1, name, created_at: '2026-01-01T00:00:00.000Z' })

function mount(variant: 'bar' | 'strip') {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <ExampleDataBanner
        selectProfiles={() => {}}
        serverMode={false}
        onCreateAccount={() => undefined}
        variant={variant}
      />
    ),
    host
  )
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const refreshButton = () =>
  host.querySelector<HTMLButtonElement>('[data-test-id="example-data-refresh"]')

beforeEach(() => {
  vi.stubGlobal('location', { href: window.location.href, hash: '', reload })
  setCurrentProfile(profile('Example Mid Income'))
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  storage.exampleDataStale.mockResolvedValue(false)
  storage.exampleEdits.mockResolvedValue([])
  confirm.showConfirm.mockResolvedValue(true)
})

describe('Refresh example data', () => {
  it('is not offered while the example data is the latest', async () => {
    mount('bar')
    await flush()
    expect(refreshButton()).toBeNull()
    expect(host.textContent).not.toContain('Newer example data is ready.')
  })

  it('is offered beside Create account in the bar when the data is older', async () => {
    storage.exampleDataStale.mockResolvedValue(true)
    mount('bar')
    await flush()
    expect(refreshButton()?.textContent).toBe('Refresh example data')
    expect(host.textContent).toContain('Newer example data is ready.')
  })

  it('marks the strip button and offers it in the panel on a phone', async () => {
    storage.exampleDataStale.mockResolvedValue(true)
    mount('strip')
    await flush()
    const toggle = host.querySelector<HTMLButtonElement>('[data-test-id="example-data-toggle"]')!
    expect(toggle.getAttribute('aria-label')).toBe('Example data, newer data ready')
    toggle.click()
    expect(refreshButton()?.textContent).toBe('Refresh example data')
  })

  it('refreshes at once when the examples were not changed', async () => {
    storage.exampleDataStale.mockResolvedValue(true)
    mount('bar')
    await flush()
    refreshButton()!.click()
    await flush()
    expect(confirm.showConfirm).not.toHaveBeenCalled()
    expect(storage.refreshExampleProfiles).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('asks first, naming what goes, when the examples were changed', async () => {
    storage.exampleDataStale.mockResolvedValue(true)
    storage.exampleEdits.mockResolvedValue(['3 transactions', '1 bill'])
    confirm.showConfirm.mockResolvedValue(false)
    mount('bar')
    await flush()
    refreshButton()!.click()
    await flush()
    const [message, options] = confirm.showConfirm.mock.calls[0] as unknown as [
      string[],
      { title: string; confirmText: string },
    ]
    expect(options.title).toBe('Refresh the example data?')
    expect(options.confirmText).toBe('Refresh')
    expect(message[0]).toContain('Your changes to them go too: 3 transactions and 1 bill.')
    expect(message[1]).toBe('Your own profiles stay as they are.')
    // Kept: nothing replaced, and the button works again.
    expect(storage.refreshExampleProfiles).not.toHaveBeenCalled()
    expect(refreshButton()?.disabled).toBe(false)
  })
})

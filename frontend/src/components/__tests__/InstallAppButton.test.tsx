/**
 * InstallAppButton — three browsers, three different right answers.
 *
 * The one that matters is silence: a browser that never fires `beforeinstallprompt` and is not
 * iOS gets nothing at all. A dead "Install" button teaches the user the feature is broken rather
 * than unavailable, and it would show on every desktop Firefox and every already-installed window.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let host: HTMLDivElement
let dispose: (() => void) | undefined
const toasts: { message: string; type: string }[] = []

let installable = false
let ios = false
let android = false
let outcome: 'accepted' | 'dismissed' | 'unavailable' = 'accepted'
let prompts = 0

async function mount(props: { onBackup?: () => void } = {}) {
  vi.resetModules()
  vi.doMock('@pwa-kit', () => ({
    canInstall: () => installable,
    needsIosInstallHint: () => ios,
    needsAndroidInstallHint: () => android,
    promptInstall: () => {
      prompts += 1
      return Promise.resolve(outcome)
    },
  }))
  vi.doMock('../../core/api', () => ({
    toast: (message: string, type = 'info') => toasts.push({ message, type }),
  }))
  const { InstallAppButton } = await import('../InstallAppButton')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <InstallAppButton {...props} />, host)
}

const block = () => host.querySelector('[data-testid="install-app"]')
const button = () => host.querySelector<HTMLButtonElement>('[data-testid="install-app-button"]')
const iosHint = () => host.querySelector('[data-testid="install-app-ios-hint"]')
const androidHint = () => host.querySelector('[data-testid="install-app-android-hint"]')
const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  toasts.length = 0
  prompts = 0
  installable = false
  ios = false
  android = false
  outcome = 'accepted'
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.doUnmock('@pwa-kit')
  vi.doUnmock('../../core/api')
  vi.resetModules()
})

describe('when the browser can install', () => {
  beforeEach(() => {
    installable = true
  })

  it('offers the button', async () => {
    await mount()

    expect(button()).not.toBeNull()
    expect(iosHint()).toBeNull()
  })

  it('opens the sheet once, however many times it is clicked', async () => {
    let release!: (v: 'accepted') => void
    vi.resetModules()
    vi.doMock('@pwa-kit', () => ({
      canInstall: () => true,
      needsIosInstallHint: () => false,
      needsAndroidInstallHint: () => false,
      promptInstall: () => {
        prompts += 1
        return new Promise((r) => (release = r as (v: 'accepted') => void))
      },
    }))
    vi.doMock('../../core/api', () => ({ toast: () => {} }))
    const { InstallAppButton } = await import('../InstallAppButton')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <InstallAppButton />, host)

    button()!.click()
    await flush()
    button()!.click()
    button()!.click()
    release('accepted')
    await flush()

    expect(prompts).toBe(1)
  })

  it('says so when the browser refuses to open the sheet at all', async () => {
    outcome = 'unavailable'
    await mount()

    button()!.click()
    await flush()

    expect(toasts).toEqual([
      { message: 'Your browser did not offer the install sheet', type: 'error' },
    ])
  })

  it('stays quiet when the user simply closes the sheet', async () => {
    outcome = 'dismissed'
    await mount()

    button()!.click()
    await flush()

    // Nothing went wrong — the user opened a sheet and closed it.
    expect(toasts).toEqual([])
  })
})

describe('on iOS, where there is no install API', () => {
  it('explains the Share menu instead of offering a button that cannot work', async () => {
    ios = true
    await mount()

    expect(button()).toBeNull()
    expect(iosHint()?.textContent).toContain('Add to Home Screen')
  })
})

describe('on iOS in local-first, where the Home Screen app starts with storage of its own', () => {
  const steps = () => host.querySelector('[data-testid="install-app-ios-steps"]')

  it('takes a backup along: back up, add to the Home Screen, restore there', async () => {
    ios = true
    const onBackup = vi.fn()
    await mount({ onBackup })

    expect(iosHint()).toBeNull()
    const items = [...(steps()?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '')
    expect(items).toHaveLength(3)
    expect(items[0]).toContain('Back up')
    expect(items[1]).toContain('Add to Home Screen')
    expect(items[2]).toContain('restore the backup')
    host.querySelector<HTMLButtonElement>('[data-testid="install-app-ios-backup"]')!.click()
    expect(onBackup).toHaveBeenCalledTimes(1)
  })

  it('signed in, the one line stays: the data is on the server', async () => {
    ios = true
    await mount()

    expect(steps()).toBeNull()
    expect(iosHint()).not.toBeNull()
  })

  it('anywhere but iOS, no steps', async () => {
    await mount({ onBackup: () => {} })

    expect(steps()).toBeNull()
    expect(block()).toBeNull()
  })
})

describe('on Android without a captured prompt', () => {
  it('explains the browser menu instead of rendering nothing', async () => {
    android = true
    await mount()

    expect(button()).toBeNull()
    expect(iosHint()).toBeNull()
    expect(androidHint()?.textContent).toContain('Add to Home screen')
  })

  it('prefers the real button the moment the prompt is available', async () => {
    android = true
    installable = true
    await mount()

    expect(button()).not.toBeNull()
    expect(androidHint()).toBeNull()
  })
})

describe('everywhere else', () => {
  it('renders nothing at all', async () => {
    await mount()

    expect(block()).toBeNull()
  })
})

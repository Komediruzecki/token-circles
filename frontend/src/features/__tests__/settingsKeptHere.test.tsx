/**
 * Settings, Data, in local-first: "Kept in this browser" and "Last backup" (settings/KeptHere.tsx).
 *
 * The state is the browser's answer of now, and the button asks it. The date is written by the full
 * backup from the file's own date, and a restore sets it to the date of the file it restored. One
 * kind's export (a CSV) is not a backup and leaves it alone. A signed-in account sees neither row.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptConfirm, confirmRequests } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { KEEP_ASKED_KEY } from '../../core/keptInBrowser'
import { forgetLastBackup, LAST_BACKUP_KEY } from '../../core/lastBackup'
import { setSettingsTab } from '../../core/settingsStore'
import { getDB } from '../../core/storage/idb'
import { getStorageAdapter, resetAdapter } from '../../core/storage/storageFactory'
import { removeToast, toasts } from '../../core/toastStore'

/** The page goes when it reloads: jsdom's cannot, and the question would hold it for ten seconds. */
vi.mock('../../core/reloadPage', () => ({ reloadPage: vi.fn(async () => undefined) }))

let host: HTMLDivElement
let dispose: (() => void) | undefined
let kept = false
let grants = true
let asks = 0

beforeAll(async () => {
  await Promise.all([import('../Settings'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  forgetLastBackup()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  resetAdapter()
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Our flat', created_at: '2026-01-01T00:00:00.000Z' })
  for (const toast of toasts()) removeToast(toast.id)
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
  kept = false
  grants = true
  asks = 0
  Object.defineProperty(window.navigator, 'storage', {
    configurable: true,
    value: {
      persisted: async () => kept,
      persist: async () => {
        asks += 1
        kept = grants
        return kept
      },
    },
  })
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  resetAdapter()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window.navigator, 'storage')
})

async function openData() {
  setSettingsTab('data')
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  return vi.waitFor(() => {
    const rows = host.querySelector('[data-test-id="settings-kept-here"]')
    expect(rows).not.toBeNull()
    return rows!
  })
}

const text = (id: string) =>
  (host.querySelector(`[data-test-id="${id}"]`)?.textContent ?? '').replace(/\u00a0/g, ' ')
const button = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)

describe('Kept in this browser', () => {
  it('may clear, with a button; pressed and granted, protected and no button', async () => {
    await openData()
    await vi.waitFor(() => {
      expect(text('settings-kept-state')).toBe('The browser may clear it')
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="settings-kept-ask"]')!.click()
    await vi.waitFor(() => {
      expect(text('settings-kept-state')).toBe('Protected')
    })
    expect(host.querySelector('[data-test-id="settings-kept-ask"]')).toBeNull()
  })

  it('pressed and refused: still may clear, and says so in a toast', async () => {
    grants = false
    await openData()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="settings-kept-ask"]')).not.toBeNull()
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="settings-kept-ask"]')!.click()
    await vi.waitFor(() => {
      expect(toasts().map((t) => t.message)).toContain(
        "The browser declined. A backup is a copy it can't clear."
      )
    })
    expect(text('settings-kept-state')).toBe('The browser may clear it')
  })

  it('already kept: protected, no button', async () => {
    kept = true
    await openData()
    await vi.waitFor(() => {
      expect(text('settings-kept-state')).toBe('Protected')
    })
    expect(host.querySelector('[data-test-id="settings-kept-ask"]')).toBeNull()
  })

  it('no Storage API: may clear, no button, the page as ever', async () => {
    Reflect.deleteProperty(window.navigator, 'storage')
    await openData()
    await vi.waitFor(() => {
      expect(text('settings-kept-state')).toBe('The browser may clear it')
    })
    expect(host.querySelector('[data-test-id="settings-kept-ask"]')).toBeNull()
    expect(button('Export full backup (JSON)')).toBeDefined()
  })
})

describe('Last backup', () => {
  it("none yet, then the full backup writes its own date, in a file with the app's name", async () => {
    const saved: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      saved.push(this.download)
    })
    await openData()
    expect(text('settings-last-backup')).toBe('None yet')
    button('Export full backup (JSON)')!.click()
    await vi.waitFor(() => {
      expect(localStorage.getItem(LAST_BACKUP_KEY)).not.toBeNull()
    })
    const at = localStorage.getItem(LAST_BACKUP_KEY)!
    expect(Number.isNaN(Date.parse(at))).toBe(false)
    expect(text('settings-last-backup')).not.toBe('None yet')
    expect(saved).toEqual([
      expect.stringMatching(/^token-circles-backup-all-profiles-\d{4}-\d{2}-\d{2}\.json$/),
    ])
    click.mockRestore()
  })

  it('a CSV of one kind is not a backup', async () => {
    await openData()
    button('Transactions (CSV)')!.click()
    await vi.waitFor(() => {
      expect(button('Transactions (CSV)')).toBeDefined()
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(localStorage.getItem(LAST_BACKUP_KEY)).toBeNull()
    expect(text('settings-last-backup')).toBe('None yet')
  })

  it('a restore sets the date of the backup it restored, and asks to keep the data', async () => {
    const file = await (await getStorageAdapter()).exportData()
    // Midday in June of this year: the same day in any zone, and shown without a year.
    const year = new Date().getFullYear()
    file.export_date = `${year}-06-15T12:00:00.000Z`
    await openData()
    const input = host.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]')!
    const picked = new File([JSON.stringify(file)], 'backup.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [picked], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const request = await vi.waitFor(() => {
      const [open] = confirmRequests()
      expect(open).toBeDefined()
      return open!
    })
    void acceptConfirm(request.id)
    await vi.waitFor(() => {
      expect(localStorage.getItem(LAST_BACKUP_KEY)).toBe(`${year}-06-15T12:00:00.000Z`)
    })
    expect(text('settings-last-backup')).toBe('15 Jun')
    // And the browser was asked to keep it, before the reload.
    expect(asks).toBe(1)
    expect(localStorage.getItem(KEEP_ASKED_KEY)).not.toBeNull()
  })
})

describe('signed in, with the data on the server', () => {
  it('neither row is drawn', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    resetAdapter()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
      )
    )
    setSettingsTab('data')
    const { default: Settings } = await import('../Settings')
    dispose = render(() => <Settings />, host)
    await vi.waitFor(() => {
      expect(button('Export full backup (JSON)')).toBeDefined()
    })
    expect(host.querySelector('[data-test-id="settings-kept-here"]')).toBeNull()
  })
})

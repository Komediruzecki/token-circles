/**
 * Settings, General, Appearance reads its texts through the layer (settings/appearance.messages.ts):
 * drawn in the test language, no word of it is left outside the brackets. Rendered against the
 * local-first router on fake-indexeddb.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { setPage } from '../../core/appStore'
import { openLanguage } from '../../core/language'
import { setSettingsTab } from '../../core/settingsStore'
import { getDB } from '../../core/storage/idb'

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
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  await openLanguage('en')
})

describe('Settings > General > Appearance', () => {
  it('reads every text through the layer, and follows a change of language', async () => {
    setPage('settings')
    setSettingsTab('general')
    const { default: Settings } = await import('../Settings')
    dispose = render(() => <Settings />, host)
    const card = await vi.waitFor(() => {
      const found = host.querySelector('[data-tour="settings-theme"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(card.textContent).toContain('AppearanceThemeDarkDuskPatinaPatina light')
    expect(unmovedTexts(card)).toContain('Theme')

    await openLanguage('en-XA')
    expect(card.textContent).toContain('⟦Ţĥéɱé··⟧')
    expect(unmovedTexts(card)).toEqual([])
  })
})

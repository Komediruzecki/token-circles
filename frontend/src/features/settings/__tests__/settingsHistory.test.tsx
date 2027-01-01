/**
 * Settings and the browser's Back: one press leaves the section on screen for another place. The
 * rail replaces the history entry it is pressed on, so two entries in a row can show the same
 * section, and Back then went from a section to itself. An entry with the same address as the one
 * above it fires popstate only, and Settings stayed where it was.
 *
 * The real Settings state and rail over jsdom's history; the sections themselves are left out.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsState } from '../settingsState'

vi.mock('../../../core/storage/storageFactory', async (original) => ({
  ...(await original<object>()),
  getStorageMode: () => 'self-hosted',
}))
vi.mock('../../../core/apiFetch', () => ({
  apiFetch: async () => new Response('{}', { status: 503 }),
}))
vi.mock('../GeneralSection', () => ({ GeneralSection: () => null }))
vi.mock('../AccountSection', () => ({
  AccountSection: (props: { state: SettingsState }) => (
    <button
      data-test-id="plan-link"
      onClick={(e) => {
        props.state.openBilling(e.currentTarget)
      }}
    >
      Plan
    </button>
  ),
}))
vi.mock('../HouseholdSection', () => ({ HouseholdSection: () => null }))
vi.mock('../DataSection', () => ({
  DataSection: (props: { state: SettingsState }) => (
    <button
      data-test-id="settings-row-api"
      onClick={(e) => {
        props.state.openView('api', e.currentTarget)
      }}
    >
      API access
    </button>
  ),
}))
vi.mock('../BillingView', () => ({ BillingView: () => null }))
vi.mock('../ApiView', () => ({
  ApiView: (props: { state: SettingsState }) => (
    <button
      data-test-id="view-back"
      onClick={() => {
        props.state.closeView()
      }}
    >
      Back
    </button>
  ),
}))

import Settings from '../../Settings'

let host: HTMLDivElement
let dispose: (() => void) | undefined

const byId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const shown = () =>
  host
    .querySelector('[data-test-id^="settings-section-"]')!
    .getAttribute('data-test-id')!
    .replace('settings-section-', '')
/** The section on screen and, apart from it, an open subview. */
const place = () => (byId('view-back') ? `${shown()}/api` : shown())
const route = () => window.location.hash.replace(/^#/, '').split('?')[0]
/** jsdom moves through its history in tasks of its own: past any that are still on their way. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const go = async (hash: string) => {
  window.location.hash = hash
  await settle()
}
const pick = async (tab: string) => {
  byId(`settings-tab-${tab}`)!.click()
  await settle()
}
const press = async (id: string) => {
  byId(id)!.click()
  await settle()
}
const back = async () => {
  history.back()
  await settle()
}
const forward = async () => {
  history.forward()
  await settle()
}
const open = () => {
  dispose = render(() => <Settings />, host)
}

beforeEach(async () => {
  window.scrollTo = () => {}
  host = document.body.appendChild(document.createElement('div'))
  // What Settings was opened from, under every entry of a test.
  await go('#dashboard')
  await go('#settings')
  open()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

describe('Back in Settings', () => {
  it('goes from a linked section to the one before it, and Forward returns to it', async () => {
    await go('#settings?tab=account')
    expect(place()).toBe('account')
    await back()
    expect(place()).toBe('general')
    await forward()
    expect(place()).toBe('account')
    await back()
    await back()
    expect(route()).toBe('dashboard')
  })

  it('leaves Settings in one press after a linked section was left by the rail', async () => {
    await go('#settings?tab=account')
    await pick('general')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('leaves Settings in one press after a linked API access was closed', async () => {
    await pick('data')
    await go('#settings?view=api')
    expect(place()).toBe('data/api')
    await press('view-back')
    expect(place()).toBe('data')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('leaves Settings in one press after Back, another section, Forward and that section again', async () => {
    await pick('account')
    await press('plan-link')
    expect(place()).toBe('billing')
    await back()
    await pick('data')
    await forward()
    expect(place()).toBe('billing')
    await pick('data')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('leaves Settings in one press after Billing was left by the rail for the section it came from', async () => {
    await pick('account')
    await press('plan-link')
    await pick('account')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('still does after a reload', async () => {
    await pick('account')
    await press('plan-link')
    dispose?.()
    open()
    expect(place()).toBe('billing')
    await pick('account')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('stops at every section that differs from the one left', async () => {
    await pick('account')
    await press('plan-link')
    await pick('data')
    await press('settings-row-api')
    expect(place()).toBe('data/api')
    await back()
    expect(place()).toBe('data')
    await back()
    expect(place()).toBe('account')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('returns from About to the top of General, which is another place', async () => {
    await go('#settings?tab=about')
    await back()
    expect(route()).toBe('settings')
    expect(place()).toBe('general')
    await back()
    expect(route()).toBe('dashboard')
  })

  it('does not count a visit from another page as the entry under it', async () => {
    await go('#goals')
    await go('#settings')
    await back()
    expect(route()).toBe('goals')
    await back()
    expect(route()).toBe('settings')
  })
})

describe('an address that names no section', () => {
  it('leaves Billing, as #settings alone does', async () => {
    await go('#settings?view=billing')
    expect(place()).toBe('billing')
    await go('#settings?tab=bogus')
    expect(place()).toBe('general')
    await back()
    expect(place()).toBe('billing')
  })

  it('keeps the section open otherwise', async () => {
    await pick('data')
    await go('#settings?tab=bogus')
    expect(place()).toBe('data')
  })
})

/**
 * Settings and the browser's Back: one press leaves the section on screen for another place. The
 * rail replaces the history entry it is pressed on, so two entries in a row can show the same
 * section, and Back then went from a section to itself. An entry with the same address as the one
 * above it fires popstate only, and Settings stayed where it was.
 *
 * The real Settings state and rail over jsdom's history; the sections themselves are left out.
 */
import { Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsState } from '../settingsState'

const app = vi.hoisted(() => ({
  mode: 'self-hosted',
  /** What a request answers, by its path; any other fails. */
  answers: {} as Record<string, object>,
}))
vi.mock('../../../core/storage/storageFactory', async (original) => ({
  ...(await original<object>()),
  getStorageMode: () => app.mode,
}))
vi.mock('../../../core/apiFetch', () => ({
  apiFetch: async (path: string) =>
    path in app.answers
      ? new Response(JSON.stringify(app.answers[path]))
      : new Response('{}', { status: 503 }),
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
vi.mock('../BillingView', () => ({
  BillingView: (props: { state: SettingsState }) => (
    <>
      <Show when={props.state.billingConfirming()}>
        {(words) => <p data-test-id="waiting">{words()}</p>}
      </Show>
      <button
        data-test-id="choose-plan"
        onClick={() => void props.state.choosePlan('pro', 'monthly')}
      >
        Choose
      </button>
      <button
        data-test-id="portal"
        onClick={() => void props.state.redirectToStripe('/api/billing/portal', 'No', 'manage')}
      >
        Manage
      </button>
    </>
  ),
}))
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

import { setPeriod } from '../../../core/periodStore'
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
  app.mode = 'self-hosted'
  app.answers = {}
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

describe('entries the version before made', () => {
  // A tab left open over an update: its entries have a section and no name.
  const older = (hash: string) => {
    history.pushState({ tcSettingsTab: 'general' }, '', hash)
  }

  it('Forward over two of one section stays where it went', async () => {
    dispose?.()
    older('#settings?period=2026-01')
    older('#settings?period=2026-02')
    open()
    await back()
    expect(window.location.hash).toBe('#settings?period=2026-01')
    await forward()
    expect(window.location.hash).toBe('#settings?period=2026-02')
  })
})

describe('the way to Stripe', () => {
  it.each([
    ['choosing a plan', 'choose-plan', '/api/billing/checkout'],
    ['the billing portal', 'portal', '/api/billing/portal'],
  ])('keeps the chosen period over %s', async (_name, button, path) => {
    sessionStorage.removeItem('tc_period_for_return')
    app.answers[path] = { url: '#stripe' }
    setPeriod({ mode: 'month', year: 2026, month: 2 })
    await go('#settings?view=billing')
    await press(button)
    expect(route()).toBe('stripe')
    expect(JSON.parse(sessionStorage.getItem('tc_period_for_return')!)).toEqual({
      period: '2026-03',
    })
  })
})

describe('an address that names no section', () => {
  it('costs no second Back in local-first, which has no Billing', async () => {
    app.mode = 'serverless'
    dispose?.()
    open()
    await pick('data')
    await go('#settings?tab=billing')
    expect(place()).toBe('data')
    await back()
    expect(route()).toBe('dashboard')
  })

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

describe('Back from paying', () => {
  it('opens Billing and waits for the plan that was paid for, once', async () => {
    dispose?.()
    app.answers = { '/api/billing/status': { plan: 'free', status: null, interval: null } }
    sessionStorage.setItem('tc:paid-return', '{"plan":"basic","interval":"annual"}')
    open()
    await settle()
    expect(place()).toBe('billing')
    expect(byId('waiting')?.textContent).toBe('Confirming your subscription with Stripe…')

    dispose?.()
    await go('#settings')
    open()
    await settle()
    expect(byId('waiting')).toBeNull()
  })
})

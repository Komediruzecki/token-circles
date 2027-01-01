/**
 * On an example profile, Settings, Household says what sharing does and that it needs an account
 * (example profiles proposal, item 7). Local-first has no households, so a visitor on the example
 * data saw transfers and balances and nothing about sharing.
 *
 * The card shows only in local-first on an example profile: an own local profile and a signed-in
 * account never see it. Its button leaves the examples for the sign-up screen.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile } from '../../core/appStore'
import * as demoMode from '../../core/demoMode'
import { takeSignUpFirst } from '../../core/signUpFirst'
import { getDB } from '../../core/storage/idb'
import HouseholdManager from '../HouseholdManager'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setCurrentProfile(null)
  vi.restoreAllMocks()
})

function mount(name: string) {
  const profile = { id: 1, name, created_at: '2026-01-01T00:00:00.000Z' }
  setCurrentProfile(profile as never)
  dispose = render(() => <HouseholdManager profiles={[{ id: 1, name }]} />, host)
}

const card = () => host.querySelector('[data-test-id="household-sharing-explainer"]')

describe('Household sharing card on the example profiles', () => {
  it('lists the four levels and says sharing needs an account', () => {
    mount('Example Mid Income')
    expect(card()?.querySelector('h3')?.textContent).toBe('Share a profile with your household')
    expect(card()?.textContent).toContain('Sharing needs an account.')
    const levels = [...(card()?.querySelectorAll('dt') ?? [])].map((dt) => dt.textContent)
    expect(levels).toEqual(['Private', 'Totals only', 'View only', 'View and edit'])
  })

  it('leaves the examples for an account from its button', () => {
    const leave = vi.spyOn(demoMode, 'leaveExamplesForAccount').mockImplementation(() => {})
    mount('Example Low Income')
    const button = host.querySelector<HTMLButtonElement>(
      '[data-test-id="household-create-account"]'
    )
    expect(button?.textContent?.trim()).toBe('Create account')
    button!.click()
    expect(leave).toHaveBeenCalledTimes(1)
    expect(takeSignUpFirst()).toBe(true)
  })

  it('is not shown on an own local profile', () => {
    mount('Personal')
    expect(card()).toBeNull()
  })

  it('is not shown on a signed-in account', () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }))
    mount('Example Mid Income')
    expect(card()).toBeNull()
  })
})

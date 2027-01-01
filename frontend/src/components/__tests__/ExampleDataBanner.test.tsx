/**
 * Slim Example data top strip shown only when browsing built-in example profiles in local-first
 * mode. Never shown on own local-only profiles or while signed in to an account.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { EXAMPLE_PROFILE_NAMES } from '../../core/demoMode'
import { askForSignUp, takeSignUpFirst } from '../../core/signUpFirst'
import { ExampleDataBanner } from '../ExampleDataBanner'
import bannerCss from '../ExampleDataBanner.module.css?raw'
import type { Profile } from '../../types/models'

const own = vi.hoisted(() => ({ start: vi.fn() }))
vi.mock('../../features/firstMonth/doors', () => ({ startOwnProfile: own.start }))
const said = vi.hoisted(() => vi.fn())
vi.mock('../../core/api', async (real) => ({
  ...(await real<Record<string, unknown>>()),
  toast: said,
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const profile = (id: number, name: string): Profile => ({
  id,
  name,
  created_at: '2026-01-01T00:00:00.000Z',
})

const selectProfiles = vi.fn()

function mount(
  serverMode: boolean,
  onSignIn: () => void = () => undefined,
  opts: { variant?: 'bar' | 'strip'; compact?: boolean } = {}
) {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <ExampleDataBanner
        serverMode={serverMode}
        onSignIn={onSignIn}
        selectProfiles={selectProfiles}
        variant={opts.variant}
        compact={opts.compact}
      />
    ),
    host
  )
}

beforeEach(() => {
  sessionStorage.clear()
  setCurrentProfile(null)
  setProfiles([profile(10, 'Our flat')])
  own.start.mockReset()
  said.mockReset()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setCurrentProfile(null)
  setProfiles([])
})

describe('with the example profiles alone', () => {
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`[data-test-id="example-data-${name}"]`)
  const examplesAlone = () => {
    const examples = EXAMPLE_PROFILE_NAMES.map((name, index) => profile(index + 1, name))
    setProfiles(examples)
    setCurrentProfile(examples[0]!)
  }

  it('opens a profile of their own, with Create account beside it', async () => {
    const onSignIn = vi.fn()
    examplesAlone()
    mount(false, onSignIn)
    expect(button('banner')?.textContent).not.toContain('to get started')
    expect(button('start')?.textContent).toBe('Start with no account')

    own.start.mockReturnValue(new Promise(() => {}))
    button('start')!.click()
    button('start')!.click()
    expect(own.start).toHaveBeenCalledTimes(1)
    expect(own.start).toHaveBeenCalledWith(selectProfiles)
    button('cta')!.click()
    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it('has both in the panel on a phone', () => {
    examplesAlone()
    mount(false, () => undefined, { variant: 'strip' })
    expect(button('start')).toBeNull()
    button('toggle')!.click()
    expect([...button('panel')!.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Start with no account',
      'Create account',
      'Sign in',
    ])
  })

  it.each(['bar', 'strip'] as const)(
    'leads to the sign-in screen, on Sign in or on Create account (%s)',
    (variant) => {
      const onSignIn = vi.fn()
      examplesAlone()
      mount(false, onSignIn, { variant })
      // Asked for earlier in this tab, and never come to.
      askForSignUp()
      button('toggle')?.click()
      button('sign-in')!.click()
      expect(onSignIn).toHaveBeenCalledTimes(1)
      expect(takeSignUpFirst()).toBe(false)

      button('toggle')?.click()
      button('cta')!.click()
      expect(onSignIn).toHaveBeenCalledTimes(2)
      expect(takeSignUpFirst()).toBe(true)
    }
  )

  it('says when it did not open, and can be tried again', async () => {
    examplesAlone()
    mount(false)
    own.start.mockRejectedValue(new Error('no'))
    button('start')!.click()
    await vi.waitFor(() => {
      expect(said).toHaveBeenCalledWith("Your own profile didn't open. Try again.", 'error')
    })
    expect(button('start')!.disabled).toBe(false)
  })
})

describe('ExampleDataBanner visibility and action', () => {
  it.each(EXAMPLE_PROFILE_NAMES)(
    'shows for %s in local-first mode with a single Create account pill CTA and no demo copy',
    (name) => {
      const onSignIn = vi.fn()
      setCurrentProfile(profile(1, name))
      mount(false, onSignIn)

      const banner = host.querySelector('[data-test-id="example-data-banner"]')
      expect(banner).not.toBeNull()
      expect(banner?.textContent).toContain('Showing example data.')
      expect(banner?.textContent).toContain('Create a free account to get started.')
      expect(banner?.textContent?.toLowerCase()).not.toContain('demo')

      // One filled button, Sign in as text beside it, and no dismiss button.
      const buttons = host.querySelectorAll('button')
      expect([...buttons].map((b) => b.textContent)).toEqual(['Sign in', 'Create account'])
      const cta = host.querySelector<HTMLButtonElement>('[data-test-id="example-data-cta"]')
      expect(cta?.textContent?.trim()).toBe('Create account')

      cta!.click()
      expect(onSignIn).toHaveBeenCalledTimes(1)
    }
  )

  it('supports header-strip variant for the mobile top bar and compact mode when title is shown', () => {
    const onSignIn = vi.fn()
    setCurrentProfile(profile(1, 'Example High Income'))
    mount(false, onSignIn, { variant: 'strip', compact: false })

    const banner = host.querySelector('[data-test-id="example-data-banner"]')
    expect(banner?.getAttribute('data-placement')).toBe('header-strip')
    expect(banner?.textContent).toContain('Example data')
    expect(banner?.textContent?.toLowerCase()).not.toContain('demo')
    // One button in the strip; Create account is in the panel it opens.
    expect(host.querySelector('[data-test-id="example-data-cta"]')).toBeNull()
    const toggle = host.querySelector<HTMLButtonElement>('[data-test-id="example-data-toggle"]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.click()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('[data-test-id="example-data-panel"]')?.textContent).toContain(
      'This is example data'
    )
    const cta = host.querySelector<HTMLButtonElement>('[data-test-id="example-data-cta"]')
    expect(cta?.textContent?.trim()).toBe('Create account')
    cta!.click()
    expect(onSignIn).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-test-id="example-data-panel"]')).toBeNull()
  })

  it('closes the panel on Escape and gives focus back to its button', () => {
    setCurrentProfile(profile(1, 'Example Mid Income'))
    mount(false, () => undefined, { variant: 'strip' })
    const toggle = host.querySelector<HTMLButtonElement>('[data-test-id="example-data-toggle"]')!
    toggle.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(host.querySelector('[data-test-id="example-data-panel"]')).toBeNull()
    expect(document.activeElement).toBe(toggle)
  })

  it.each(['Personal Profile', 'Our flat', 'Household'])(
    'stays hidden on own local-only profile %s',
    (name) => {
      setCurrentProfile(profile(10, name))
      mount(false)

      expect(host.querySelector('[data-test-id="example-data-banner"]')).toBeNull()
    }
  )

  it('stays hidden when serverMode is true even if a profile shares an example name', () => {
    setCurrentProfile(profile(1, 'Example Mid Income'))
    mount(true)

    expect(host.querySelector('[data-test-id="example-data-banner"]')).toBeNull()
  })

  it('stays hidden when no profile is selected', () => {
    mount(false)

    expect(host.querySelector('[data-test-id="example-data-banner"]')).toBeNull()
  })

  it('hides and reappears reactively when switching between example and own local profiles', () => {
    setCurrentProfile(profile(1, 'Example Mid Income'))
    mount(false)
    expect(host.querySelector('[data-test-id="example-data-banner"]')).not.toBeNull()

    setCurrentProfile(profile(4, 'Our flat'))
    expect(host.querySelector('[data-test-id="example-data-banner"]')).toBeNull()

    setCurrentProfile(profile(2, 'Example High Income'))
    expect(host.querySelector('[data-test-id="example-data-banner"]')).not.toBeNull()
  })
})

describe('ExampleDataBanner stylesheet rules', () => {
  it('stays flat and compact with rounded pill CTAs, no backdrop-filter, and no fixed/sticky positioning', () => {
    const css = bannerCss.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toContain('background: var(--card-bg)')
    expect(css).toContain('border: 1px solid var(--border)')
    expect(css).toContain('border-radius: 999px')
    expect(css).not.toContain('backdrop-filter')
    expect(css).not.toMatch(/position:\s*(?:fixed|sticky)/)
  })
})

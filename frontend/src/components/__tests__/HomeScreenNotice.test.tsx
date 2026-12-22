/**
 * The Home Screen notice (HomeScreenNotice.tsx): never over a dialog, the setup wizard or a tour,
 * gone for good after either button, and its button opens the Add to Home Screen steps.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as onboarding from '../../core/onboardingStore'
import {
  HOME_SCREEN_NOTICE_KEY,
  homeScreenNoticeWanted,
  resetHomeScreenNoticeForTest,
  watchOwnEntries,
} from '../../core/ownEntries'
import { setShowTourSelection, setSpotlightActive } from '../../core/spotlightStore'
import HomeScreenNotice, { modalOpen } from '../HomeScreenNotice'

// The setup wizard's open state, without the wizard's own start-up (it writes to the account).
vi.mock('../../core/onboardingStore', async () => {
  const { createSignal } = await import('solid-js')
  const [onboardingOpen, setOnboardingOpen] = createSignal(false)
  return { onboardingOpen, setOnboardingOpen }
})
const setOnboardingOpen = (onboarding as unknown as { setOnboardingOpen: (v: boolean) => void })
  .setOnboardingOpen

let host: HTMLDivElement
let dispose: (() => void) | undefined

function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <HomeScreenNotice />, host)
}

const notice = () => document.querySelector('[data-test-id="home-screen-notice"]')

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  resetHomeScreenNoticeForTest()
  window.location.hash = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  document.querySelectorAll('[data-test-dialog]').forEach((el) => {
    el.remove()
  })
  setSpotlightActive(false)
  setShowTourSelection(false)
  setOnboardingOpen(false)
  vi.useRealTimers()
})

describe('what it waits behind', () => {
  it('shows when nothing else is open', () => {
    mount()
    expect(notice()).not.toBeNull()
    expect(notice()?.textContent).toContain('seven days')
  })

  it('a modal dialog: hidden while it is open, back once it closes', () => {
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    dialog.dataset.testDialog = ''
    document.body.appendChild(dialog)
    expect(modalOpen()).toBe(true)
    mount()
    expect(notice()).toBeNull()
    dialog.remove()
    vi.advanceTimersByTime(900)
    expect(notice()).not.toBeNull()
  })

  it('an open <dialog>', () => {
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    dialog.dataset.testDialog = ''
    document.body.appendChild(dialog)
    mount()
    expect(notice()).toBeNull()
  })

  it('a tour', () => {
    setSpotlightActive(true)
    mount()
    expect(notice()).toBeNull()
    setSpotlightActive(false)
    expect(notice()).not.toBeNull()
  })

  it('the tour picker', () => {
    setShowTourSelection(true)
    mount()
    expect(notice()).toBeNull()
  })

  it('the setup wizard', () => {
    setOnboardingOpen(true)
    mount()
    expect(notice()).toBeNull()
  })
})

describe('closing it', () => {
  function wanted() {
    watchOwnEntries({
      localFirst: true,
      ownProfileOpen: () => true,
      page: () => 'import',
      iosSafariTab: () => true,
      askByItself: async () => true,
    })
    expect(homeScreenNoticeWanted()).toBe(true)
  }

  it('the close button: gone for good', () => {
    wanted()
    mount()
    document.querySelector<HTMLButtonElement>('[data-test-id="home-screen-notice-close"]')!.click()
    expect(homeScreenNoticeWanted()).toBe(false)
    expect(localStorage.getItem(HOME_SCREEN_NOTICE_KEY)).not.toBeNull()
  })

  it('its button opens the Add to Home Screen steps, and it is gone for good', () => {
    wanted()
    mount()
    document.querySelector<HTMLButtonElement>('[data-test-id="home-screen-notice-steps"]')!.click()
    expect(window.location.hash).toBe('#settings?tab=general')
    expect(homeScreenNoticeWanted()).toBe(false)
    expect(localStorage.getItem(HOME_SCREEN_NOTICE_KEY)).not.toBeNull()
  })
})

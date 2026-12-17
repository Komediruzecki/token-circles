/**
 * "Tour this page" in a page's header: one tap starts that page's tour, the button is gone for that
 * page once the tour ends (finished or ended early), and Show page tours again brings it back.
 * Pages without a tour never show it.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { resetGlobalUtilityStoreForTests } from '../../../core/globalUtilityStore'
import {
  activeTourId,
  endSpotlight,
  resetAllTours,
  spotlightActive,
  spotlightStep,
} from '../../../core/spotlightStore'
import { resetRailStateForTests } from '../../OrbitRail/railState'
import { GlobalHeaderActions } from '../GlobalHeaderActions'

vi.mock('../../../features/dashboardRedesign/activityStore', () => ({
  getUnreadActivityCount: () => 0,
  refreshActivityFeeds: () => Promise.resolve(),
  resetActivityStore: () => {},
}))

let dispose: (() => void) | undefined
let host: HTMLDivElement

function stubViewport(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone ? /max-width/.test(query) : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  resetRailStateForTests()
}

beforeEach(() => {
  localStorage.clear()
  stubViewport(false)
  resetGlobalUtilityStoreForTests()
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  if (spotlightActive()) endSpotlight()
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  resetAllTours()
  localStorage.clear()
  vi.unstubAllGlobals()
  resetRailStateForTests()
})

const tourButton = () => host.querySelector<HTMLButtonElement>('[data-test-id="page-tour-btn"]')

describe('the page tour button', () => {
  it('starts the page tour at once, leads the header actions, and goes when the tour ends', () => {
    setPage('accounts')
    dispose = render(() => <GlobalHeaderActions page="accounts" />, host)

    const button = tourButton()!
    expect(button.getAttribute('aria-label')).toBe('Tour this page')
    expect(button.title).toBe('Tour this page: Accounts')
    expect(host.querySelector('button')).toBe(button)

    button.click()
    expect(spotlightActive()).toBe(true)
    expect(activeTourId()).toBe('accounts')
    expect(spotlightStep()).toBe(0)

    endSpotlight()
    expect(tourButton()).toBeNull()
  })

  it('comes back after Show page tours again', () => {
    setPage('budgets')
    dispose = render(() => <GlobalHeaderActions page="budgets" />, host)
    tourButton()!.click()
    endSpotlight()
    expect(tourButton()).toBeNull()

    resetAllTours()
    expect(tourButton()).not.toBeNull()
  })

  it('is not drawn on a page without a tour', () => {
    setPage('people')
    dispose = render(() => <GlobalHeaderActions page="people" />, host)
    expect(host.querySelector('[data-global-utility="search"]')).not.toBeNull()
    expect(tourButton()).toBeNull()
  })

  it('sits in the phone strip for the page on screen', () => {
    stubViewport(true)
    setPage('goals')
    dispose = render(() => <GlobalHeaderActions variant="strip" />, host)
    tourButton()!.click()
    expect(activeTourId()).toBe('goals')
  })
})

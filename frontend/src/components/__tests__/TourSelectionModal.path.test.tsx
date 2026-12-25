/**
 * Tours: the path of tours and the money basics beside it. A circle on the path is a choice, and the one
 * filled button starts the tour that is chosen.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { onboardingOpen, skipOnboarding } from '../../core/onboardingStore'
import {
  activeTourId,
  endSpotlight,
  loadCompletedTours,
  openMoneyBasicsGuide,
  setShowTourSelection,
  setTourModalRequest,
  showTourSelection,
  SPOTLIGHT_TOURS,
  spotlightActive,
  tourSteps,
} from '../../core/spotlightStore'
import { pages as routerPages } from '../../router'
import {
  guideOfTour,
  MONEY_BASICS_GUIDES,
  nextRecommendedTourId,
  orderedPathTourIds,
  TOUR_PATH_STAGES,
} from '../tours/tourPathData'
import TourSelectionModal from '../TourSelectionModal'

let host: HTMLDivElement
let dispose: (() => void) | undefined

function stubMatchMedia(mobile: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: mobile && query.includes('719px'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  window.location.hash = 'dashboard'
  setShowTourSelection(true)
  vi.stubGlobal('fetch', async () => new Response('[]', { status: 200 }))
  stubMatchMedia(false)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  if (spotlightActive()) endSpotlight()
  setTourModalRequest(null)
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const open = () => {
  dispose = render(() => <TourSelectionModal />, host)
}
const done = (...ids: string[]) => {
  localStorage.setItem(
    'finance_spotlight_tours',
    JSON.stringify(Object.fromEntries(ids.map((id) => [id, true])))
  )
}
const byId = (id: string) => document.body.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const press = (id: string) => {
  byId(id)!.click()
}
const text = (id: string) => byId(id)?.textContent ?? ''
/** The choice of a tour on the path. */
const stop = (id: string) => host.querySelector<HTMLInputElement>(`input[value="${id}"]`)!
const chosen = () => host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value
const header = () => host.querySelector('h2')!.parentElement!.textContent

describe('tourPathData', () => {
  it('includes every spotlight tour exactly once across the four path stages', () => {
    const pathIds = orderedPathTourIds()
    const storeIds = SPOTLIGHT_TOURS.map((t) => t.id)
    expect(new Set(pathIds).size).toBe(pathIds.length)
    expect([...pathIds].sort()).toEqual([...storeIds].sort())
    expect(TOUR_PATH_STAGES).toHaveLength(4)
  })

  it('opens a page the app has from every guide, and gives every tour a guide there is', () => {
    for (const guide of MONEY_BASICS_GUIDES) {
      expect(guide.page in routerPages, `route ${guide.page}`).toBe(true)
    }
    const guides = new Set(MONEY_BASICS_GUIDES.map((guide) => guide.id))
    for (const id of orderedPathTourIds()) expect(guides.has(guideOfTour(id)), id).toBe(true)
  })

  it('picks the first uncompleted tour along the path', () => {
    expect(nextRecommendedTourId({})).toBe('dashboard')
    expect(nextRecommendedTourId({ dashboard: true, accounts: true })).toBe('transactions')
    const all = Object.fromEntries(orderedPathTourIds().map((id) => [id, true]))
    expect(nextRecommendedTourId(all)).toBe('dashboard')
  })
})

describe('the path of tours', () => {
  it('opens with the next tour chosen, and says the progress once', () => {
    done('dashboard', 'accounts')
    open()

    expect(byId('tour-snake-path')).not.toBeNull()
    expect(byId('tour-mobile-path')).toBeNull()
    expect(host.querySelectorAll('[class*="tourCard"]')).toHaveLength(SPOTLIGHT_TOURS.length)
    expect(chosen()).toBe('transactions')
    expect(text('tour-preview-bar')).toContain('Transactions4 steps')
    expect(header()).toContain('2 of 16 done')
    expect(host.textContent.match(/2 of 16|2\/16/g)).toHaveLength(1)
  })

  it('takes a press as a choice, which the foot describes and its button starts', () => {
    open()

    stop('budgets').click()
    expect(showTourSelection()).toBe(true)
    expect(spotlightActive()).toBe(false)
    expect(chosen()).toBe('budgets')
    expect(text('tour-preview-bar')).toContain('Budgets')
    expect(text('tour-preview-bar')).toContain('Assign monthly category targets')
    expect(text('tour-guide-link')).toBe('Guide: Zero-based budgets')

    press('tour-continue-btn')
    expect(spotlightActive()).toBe(true)
    expect(activeTourId()).toBe('budgets')
    expect(showTourSelection()).toBe(false)
  })

  it('has one filled button, whatever is chosen and whatever is done', () => {
    done('dashboard')
    open()
    const filled = () => [...host.querySelectorAll('button[class*="start"]')]
    expect(filled().map((button) => button.textContent)).toEqual(['Start tour'])
    stop('loans').click()
    expect(filled().map((button) => button.textContent)).toEqual(['Start tour'])
  })

  it('starts a tour at once on a double click, and on Enter', () => {
    open()
    stop('loans').click()
    stop('loans').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(activeTourId()).toBe('loans')
    endSpotlight()
    dispose!()
    setShowTourSelection(true)

    open()
    // The tour's own keys are heard at the window, where Enter means the next step.
    const next = vi.fn()
    window.addEventListener('keydown', next)
    stop('goals').click()
    stop('goals').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    )
    window.removeEventListener('keydown', next)
    expect(activeTourId()).toBe('goals')
    expect(showTourSelection()).toBe(false)
    expect(next).not.toHaveBeenCalled()
  })

  it('starts the whole round from the word beside the button', () => {
    open()
    press('tour-full-btn')
    expect(activeTourId()).toBe('full')
    expect(tourSteps()).toHaveLength(SPOTLIGHT_TOURS.flatMap((tour) => tour.steps).length)
    expect(showTourSelection()).toBe(false)
  })

  it('winds down a phone under 720 px', () => {
    stubMatchMedia(true)
    open()

    expect(byId('tour-mobile-path')).not.toBeNull()
    expect(byId('tour-snake-path')).toBeNull()
    expect(host.querySelectorAll('[class*="tourCard"]')).toHaveLength(SPOTLIGHT_TOURS.length)
    stop('settings').click()
    press('tour-continue-btn')
    expect(activeTourId()).toBe('settings')
  })

  it('lights the crest once every tour is done', () => {
    done(...SPOTLIGHT_TOURS.map((tour) => tour.id).slice(1))
    open()
    expect(byId('tour-master-crest')!.className).not.toContain('masterLit')
    expect(text('tour-master-crest')).toBe('App master')
    dispose!()

    done(...SPOTLIGHT_TOURS.map((tour) => tour.id))
    open()
    expect(byId('tour-master-crest')!.className).toContain('masterLit')
    expect(text('tour-master-crest')).toBe('App masterDone')
    expect(header()).toContain('16 of 16 done')
  })
})

describe('the three dots', () => {
  it('hold setup again, and starting over only once a tour is done', () => {
    open()
    press('tours-more')
    expect(byId('tour-open-onboarding')).not.toBeNull()
    expect(byId('tour-reset-all')).toBeNull()

    press('tour-open-onboarding')
    expect(showTourSelection()).toBe(false)
    expect(onboardingOpen()).toBe(true)
    skipOnboarding()
  })

  it('ask before the tours start over, say where, and stay open to show it', async () => {
    done('dashboard', 'accounts')
    open()
    stop('loans').click()

    press('tours-more')
    press('tour-reset-all')
    const [asked] = confirmRequests()
    expect(asked.message).toBe('All tours count as new again in this browser.')
    resolveConfirm(asked.id, false)
    await Promise.resolve()
    expect(Object.keys(loadCompletedTours())).toEqual(['dashboard', 'accounts'])

    press('tours-more')
    press('tour-reset-all')
    resolveConfirm(confirmRequests()[0].id, true)
    await vi.waitFor(() => {
      expect(header()).toContain('0 of 16 done')
    })
    expect(loadCompletedTours()).toEqual({})
    expect(showTourSelection()).toBe(true)
    expect(chosen()).toBe('dashboard')
  })
})

describe('Money basics', () => {
  it('is a tab, and each guide opens its page', () => {
    open()
    press('tour-tab-basics')

    expect(byId('tour-basics-panel')).not.toBeNull()
    for (const guide of MONEY_BASICS_GUIDES) {
      expect(byId(`money-guide-${guide.id}`), guide.id).not.toBeNull()
    }
    for (const word of ['Stocks & ETFs', 'Real estate', 'Gold & metals', 'Cash & bonds']) {
      expect(text('money-guide-investments')).toContain(word)
    }
    for (const months of ['1m', '3m', '6m']) {
      expect(text('money-guide-emergency-fund')).toContain(months)
    }

    press('money-guide-open-budgets')
    expect(showTourSelection()).toBe(false)
    expect(window.location.hash).toBe('#budgets')
  })

  it("comes up at the chosen tour's guide from the link under it", () => {
    open()
    stop('loans').click()
    press('tour-guide-link')

    expect(byId('tour-tab-basics')!.getAttribute('aria-selected')).toBe('true')
    const guide = byId('money-guide-loans')!
    expect(guide.className).toContain('marked')
    expect(document.activeElement).toBe(guide)
    expect(host.querySelectorAll('[class*="marked"]')).toHaveLength(1)

    // The tab opened by hand marks none.
    press('tour-tab-app')
    press('tour-tab-basics')
    expect(host.querySelectorAll('[class*="marked"]')).toHaveLength(0)
  })

  it('is one arrow key from the tours', () => {
    open()
    const tablist = host.querySelector<HTMLElement>('[role="tablist"]')!
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(byId('tour-basics-panel')).not.toBeNull()
    expect(document.activeElement).toBe(byId('tour-tab-basics'))

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(byId('tour-snake-path')).not.toBeNull()
    expect(document.activeElement).toBe(byId('tour-tab-app'))
  })

  it('leaves the words out of its pictures on a phone, where they would be too small', () => {
    stubMatchMedia(true)
    open()
    press('tour-tab-basics')
    expect(text('money-guide-net-worth')).not.toContain('Liabilities')
    expect(text('money-guide-net-worth')).toContain('Net worth explained')
  })

  it('opens straight at how the seven circles work, and goes back to the guides', () => {
    openMoneyBasicsGuide('seven-circles', { openDetail: true })
    open()

    const detail = text('money-guide-detail-seven-circles')
    expect(detail).toContain('How the seven circles work')
    expect(detail).toContain('Clear picture')
    expect(detail).toContain('More than enough')
    expect(detail).toContain('Emergency cushions (1, 3, and 6 months)')
    // What production holds back is one country's: its words must never stand in this text.
    expect(detail).not.toContain('salary conversion')
    expect(detail).not.toContain('voluntary 3rd pillar')
    expect(detail).not.toContain('401(k)')

    press('money-guide-back')
    expect(byId('money-guide-detail-seven-circles')).toBeNull()
    expect(document.activeElement).toBe(byId('money-guide-read-seven-circles'))

    press('money-guide-read-seven-circles')
    expect(byId('money-guide-detail-seven-circles')).not.toBeNull()
    expect(document.activeElement).toBe(byId('money-guide-back'))

    // Left through the tabs, it is the guides that come up the next time.
    press('tour-tab-app')
    expect(byId('tour-snake-path')).not.toBeNull()
    press('tour-tab-basics')
    expect(byId('money-guide-detail-seven-circles')).toBeNull()
    expect(byId('money-guide-seven-circles')).not.toBeNull()
  })

  it('starts the Progress tour, or opens Progress, from under that text', () => {
    openMoneyBasicsGuide('seven-circles', { openDetail: true })
    open()
    press('money-guide-detail-start-tour')
    expect(activeTourId()).toBe('progress')
    expect(showTourSelection()).toBe(false)
    endSpotlight()
    dispose!()

    openMoneyBasicsGuide('seven-circles', { openDetail: true })
    open()
    press('money-guide-detail-open-progress')
    expect(showTourSelection()).toBe(false)
    expect(window.location.hash).toBe('#progress')
  })
})

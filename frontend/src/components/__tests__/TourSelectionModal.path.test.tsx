/**
 * Guided Path & Money Basics modal tests (Direction A).
 * Verifies path completeness, desktop serpentine vs mobile S-curve rendering,
 * Money Basics tab wiring, preview bar sync, and App Master mastery state.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activeTourId,
  endSpotlight,
  openMoneyBasicsGuide,
  setShowTourSelection,
  setTourModalRequest,
  showTourSelection,
  SPOTLIGHT_TOURS,
  spotlightActive,
} from '../../core/spotlightStore'
import { pages as routerPages } from '../../router'
import {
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

describe('tourPathData', () => {
  it('includes every spotlight tour exactly once across the four path stages', () => {
    const pathIds = orderedPathTourIds()
    const storeIds = SPOTLIGHT_TOURS.map((t) => t.id)
    expect(new Set(pathIds).size).toBe(pathIds.length)
    expect([...pathIds].sort()).toEqual([...storeIds].sort())
    expect(TOUR_PATH_STAGES).toHaveLength(4)
  })

  it('wires every Money Basics guide to a valid app route and tour', () => {
    const tourIds = new Set(SPOTLIGHT_TOURS.map((t) => t.id))
    for (const guide of MONEY_BASICS_GUIDES) {
      expect(guide.page in routerPages, `route ${guide.page}`).toBe(true)
      expect(tourIds.has(guide.linkedTourId), `tour ${guide.linkedTourId}`).toBe(true)
    }
  })

  it('picks the first uncompleted tour along the path', () => {
    expect(nextRecommendedTourId({})).toBe('dashboard')
    expect(nextRecommendedTourId({ dashboard: true, accounts: true })).toBe('transactions')
    const all = Object.fromEntries(orderedPathTourIds().map((id) => [id, true]))
    expect(nextRecommendedTourId(all)).toBe('dashboard')
  })
})

describe('TourSelectionModal Guided Path & Money Basics', () => {
  it('renders the desktop serpentine path with 16 nodes, preview bar, and App Master crest', () => {
    localStorage.setItem(
      'finance_spotlight_tours',
      JSON.stringify({ dashboard: true, accounts: true })
    )
    dispose = render(() => <TourSelectionModal />, host)

    expect(host.querySelector('[data-test-id="tour-snake-path"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="tour-mobile-path"]')).toBeNull()
    expect(host.querySelectorAll('[class*="tourCard"]')).toHaveLength(SPOTLIGHT_TOURS.length)
    expect(host.querySelector('[data-test-id="tour-master-crest"]')).not.toBeNull()

    const continueBtn = host.querySelector('[data-test-id="tour-continue-btn"]')
    expect(continueBtn?.textContent).toContain('Continue: Transactions')

    const preview = host.querySelector('[data-test-id="tour-preview-bar"]')
    expect(preview?.textContent).toContain('Transactions')

    // Focusing Loans updates the bottom preview bar.
    const loansBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Loans')
    )
    expect(loansBtn).toBeDefined()
    loansBtn!.dispatchEvent(new FocusEvent('focus'))
    expect(preview?.textContent).toContain('Loans')
    expect(preview?.textContent).toContain('Guide: Loans & Amortization')
  })

  it('switches to Money Basics via tab or linked guide chip and navigates to the target page', () => {
    dispose = render(() => <TourSelectionModal />, host)

    const basicsTab = host.querySelector<HTMLButtonElement>('[data-test-id="tour-tab-basics"]')!
    basicsTab.click()

    expect(host.querySelector('[data-test-id="tour-basics-panel"]')).not.toBeNull()
    for (const guide of MONEY_BASICS_GUIDES) {
      expect(host.querySelector(`[data-test-id="money-guide-${guide.id}"]`)).not.toBeNull()
    }

    const investmentsCard = host.querySelector('[data-test-id="money-guide-investments"]')
    expect(investmentsCard?.textContent).toContain('Stocks & ETFs')
    expect(investmentsCard?.textContent).toContain('Real Estate')
    expect(investmentsCard?.textContent).toContain('Gold & Metals')
    expect(investmentsCard?.textContent).toContain('Cash & Bonds')

    const cushionCard = host.querySelector('[data-test-id="money-guide-emergency-fund"]')
    expect(cushionCard?.textContent).toContain('1m')
    expect(cushionCard?.textContent).toContain('3m')
    expect(cushionCard?.textContent).toContain('6m')

    const openBudgets = host.querySelector<HTMLButtonElement>(
      '[data-test-id="money-guide-open-budgets"]'
    )!
    openBudgets.click()

    expect(showTourSelection()).toBe(false)
    expect(window.location.hash).toBe('#budgets')
  })

  it('supports keyboard ArrowRight/ArrowLeft switching between tabs', () => {
    dispose = render(() => <TourSelectionModal />, host)

    const tablist = host.querySelector<HTMLElement>('[role="tablist"]')!
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(host.querySelector('[data-test-id="tour-basics-panel"]')).not.toBeNull()

    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(host.querySelector('[data-test-id="tour-snake-path"]')).not.toBeNull()
  })

  it('starts the chosen tour when a path circle is clicked', () => {
    dispose = render(() => <TourSelectionModal />, host)

    const budgetsBtn = [...host.querySelectorAll<HTMLButtonElement>('[class*="tourCard"]')].find(
      (b) => b.textContent?.startsWith('Budgets')
    )
    expect(budgetsBtn).toBeDefined()
    budgetsBtn!.click()

    expect(spotlightActive()).toBe(true)
    expect(activeTourId()).toBe('budgets')
    expect(showTourSelection()).toBe(false)
  })

  it('renders only the mobile vertical path and compact Money Basics cards under 720 px', () => {
    stubMatchMedia(true)
    dispose = render(() => <TourSelectionModal />, host)

    expect(host.querySelector('[data-test-id="tour-mobile-path"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="tour-snake-path"]')).toBeNull()
    expect(host.querySelectorAll('[class*="tourCard"]')).toHaveLength(SPOTLIGHT_TOURS.length)

    host.querySelector<HTMLButtonElement>('[data-test-id="tour-tab-basics"]')!.click()
    const card = host.querySelector('[data-test-id="money-guide-net-worth"]')
    expect(card?.className).toContain('guideCardCompact')
  })

  it('illuminates the App Master crest once all 16 tours are completed', () => {
    const allDone = Object.fromEntries(SPOTLIGHT_TOURS.map((t) => [t.id, true]))
    localStorage.setItem('finance_spotlight_tours', JSON.stringify(allDone))
    dispose = render(() => <TourSelectionModal />, host)

    const master = host.querySelector('[data-test-id="tour-master-crest"]')
    expect(master?.className).toContain('masterLit')
    expect(host.textContent).toContain(
      `${SPOTLIGHT_TOURS.length}/${SPOTLIGHT_TOURS.length} tours completed`
    )
  })

  it('opens directly to the inline Seven Circles walkthrough via openMoneyBasicsGuide', () => {
    openMoneyBasicsGuide('seven-circles', { openDetail: true })
    dispose = render(() => <TourSelectionModal />, host)

    const detail = host.querySelector('[data-test-id="money-guide-detail-seven-circles"]')
    expect(detail).not.toBeNull()
    expect(detail?.textContent).toContain('How the seven circles work')
    expect(detail?.textContent).toContain('Clear picture')
    expect(detail?.textContent).toContain('More than enough')
    expect(detail?.textContent).toContain('Emergency cushions (1, 3, and 6 months)')
    // Prod-gate guard: country-specific held-back terms must never appear in the guide modal.
    expect(detail?.textContent).not.toContain('salary conversion')
    expect(detail?.textContent).not.toContain('voluntary 3rd pillar')
    expect(detail?.textContent).not.toContain('401(k)')

    // Back to Money Basics returns to the 6-card grid and restores focus to Read guide.
    host.querySelector<HTMLButtonElement>('[data-test-id="money-guide-back"]')!.click()
    expect(host.querySelector('[data-test-id="money-guide-detail-seven-circles"]')).toBeNull()
    const readBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="money-guide-read-seven-circles"]'
    )!
    expect(readBtn).not.toBeNull()
    expect(document.activeElement).toBe(readBtn)

    // Read guide re-opens the walkthrough and moves focus to the Back button.
    readBtn.click()
    expect(host.querySelector('[data-test-id="money-guide-detail-seven-circles"]')).not.toBeNull()
    expect(document.activeElement).toBe(
      host.querySelector<HTMLButtonElement>('[data-test-id="money-guide-back"]')
    )

    // Footer "Switch to App Tours" resets activeGuideDetail so returning to Money Basics shows the grid.
    const switchBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Switch to App Tours'
    )!
    expect(switchBtn).toBeDefined()
    switchBtn.click()
    expect(host.querySelector('[data-test-id="tour-snake-path"]')).not.toBeNull()
    host.querySelector<HTMLButtonElement>('[data-test-id="tour-tab-basics"]')!.click()
    expect(host.querySelector('[data-test-id="money-guide-detail-seven-circles"]')).toBeNull()
    expect(host.querySelector('[data-test-id="money-guide-seven-circles"]')).not.toBeNull()

    // Re-open walkthrough and Start Progress tour launches the progress spotlight tour.
    host
      .querySelector<HTMLButtonElement>('[data-test-id="money-guide-read-seven-circles"]')!
      .click()
    host.querySelector<HTMLButtonElement>('[data-test-id="money-guide-detail-start-tour"]')!.click()
    expect(spotlightActive()).toBe(true)
    expect(activeTourId()).toBe('progress')
    expect(showTourSelection()).toBe(false)
  })
})

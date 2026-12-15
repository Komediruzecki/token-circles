/**
 * Smart Guided Tour Spotlight tests:
 * - Ignores elements inside inactive keep-alive pages (`data-page-active="false"`) and `display: none`
 *   responsive variants.
 * - Uses instant scroll on cross-page jumps, smooth scroll on same-page jumps, and skips redundant
 *   scroll when a header is already at the top of the viewport.
 * - Settles quickly (~350ms) when the target page is active and unbusy, while waiting patiently while
 *   loading indicators are present.
 * - Swaps copy to `emptyDescription` on `data-tour-empty="true"`, auto-skips `skipWhenEmpty`,
 *   `skipIfUnavailable`, and `writeOnly` (on read-only profiles) directionally with an honest counter.
 * - Tracks target size changes via `ResizeObserver` and disconnects on cleanup.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile } from '../../core/appStore'
import { markPageReady, resetPageReadiness } from '../../core/pageReadiness'
import {
  endSpotlight,
  nextSpotlightStep,
  prevSpotlightStep,
  setSpotlightActive,
  setSpotlightStep,
  setTourSteps,
  spotlightActive,
} from '../../core/spotlightStore'
import Spotlight from '../Spotlight'
import type { SpotlightStep } from '../../core/spotlightStore'
import type { Profile } from '../../types/models'

const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let host: HTMLDivElement | undefined
let pageRoot: HTMLDivElement | undefined
let dispose: (() => void) | undefined
let scrollLog: Array<{ key: string; behavior?: ScrollBehavior; block?: ScrollLogicalPosition }>
const savedResizeObserver = globalThis.ResizeObserver

const mockRect = (
  el: HTMLElement,
  r: { top: number; left: number; width: number; height: number }
) => {
  el.getBoundingClientRect = () =>
    ({
      ...r,
      x: r.left,
      y: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      toJSON: () => r,
    }) as DOMRect
}

const makePageContainer = (name: string, active: boolean): HTMLDivElement => {
  const div = document.createElement('div')
  div.setAttribute('data-page-container', name)
  div.setAttribute('data-page-active', active ? 'true' : 'false')
  div.style.display = active ? 'block' : 'none'
  pageRoot!.appendChild(div)
  return div
}

const mountSpotlight = (steps: SpotlightStep[]) => {
  setTourSteps(steps)
  setSpotlightStep(0)
  setSpotlightActive(true)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <Spotlight />, host)
  return host
}

const glowRect = () => host?.querySelector<SVGRectElement>('svg rect[stroke-width="2"]') ?? null

beforeEach(() => {
  resetPageReadiness()
  setCurrentProfile(null)
  scrollLog = []
  pageRoot = document.createElement('div')
  document.body.appendChild(pageRoot)
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
  Element.prototype.scrollIntoView = function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions
  ) {
    scrollLog.push({
      key: this.getAttribute('data-tour') ?? '?',
      behavior: typeof arg === 'object' ? arg.behavior : undefined,
      block: typeof arg === 'object' ? arg.block : undefined,
    })
  }
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  pageRoot?.remove()
  pageRoot = undefined
  endSpotlight()
  setCurrentProfile(null)
  resetPageReadiness()
  globalThis.ResizeObserver = savedResizeObserver
  vi.restoreAllMocks()
})

describe('Spotlight active-page and visibility filtering', () => {
  it('ignores matching anchors inside inactive keep-alive pages and highlights the active one', async () => {
    const inactive = makePageContainer('dashboard', false)
    const hiddenEl = document.createElement('div')
    hiddenEl.setAttribute('data-tour', 'shared-anchor')
    mockRect(hiddenEl, { top: 0, left: 0, width: 0, height: 0 })
    inactive.appendChild(hiddenEl)

    const active = makePageContainer('transactions', true)
    const visibleEl = document.createElement('div')
    visibleEl.setAttribute('data-tour', 'shared-anchor')
    mockRect(visibleEl, { top: 180, left: 300, width: 400, height: 60 })
    active.appendChild(visibleEl)

    mountSpotlight([
      {
        title: 'Active page target',
        description: 'Should lock onto the active page only.',
        targetSelector: '[data-tour="shared-anchor"]',
        requiredPage: 'transactions',
      },
    ])

    await settle(60)
    const glow = glowRect()
    expect(glow).not.toBeNull()
    expect(Number(glow!.getAttribute('y'))).toBe(180 - 6)
    expect(Number(glow!.getAttribute('width'))).toBe(400 + 12)
  })

  it('skips display:none responsive duplicates and picks the visible control', async () => {
    const page = makePageContainer('transactions', true)
    const mobileBtn = document.createElement('button')
    mobileBtn.setAttribute('data-tour', 'transactions-filters')
    mobileBtn.style.display = 'none'
    mockRect(mobileBtn, { top: 0, left: 0, width: 0, height: 0 })
    page.appendChild(mobileBtn)

    const desktopBar = document.createElement('div')
    desktopBar.setAttribute('data-tour', 'transactions-filters')
    mockRect(desktopBar, { top: 200, left: 120, width: 800, height: 40 })
    page.appendChild(desktopBar)

    mountSpotlight([
      {
        title: 'Smart filters',
        description: 'Filter your entries.',
        targetSelector: '[data-tour="transactions-filters"]',
        requiredPage: 'transactions',
      },
    ])

    await settle(60)
    const glow = glowRect()
    expect(glow).not.toBeNull()
    expect(Number(glow!.getAttribute('width'))).toBe(800 + 12)
  })
})

describe('Spotlight cross-page vs same-page scroll behavior', () => {
  it('uses instant scroll on cross-page jumps and smooth scroll on same-page jumps', async () => {
    const dash = makePageContainer('dashboard', true)
    const dashHeader = document.createElement('div')
    dashHeader.setAttribute('data-tour', 'dashboard-header')
    mockRect(dashHeader, { top: 20, left: 100, width: 300, height: 44 })
    dash.appendChild(dashHeader)

    const tx = makePageContainer('transactions', false)
    const txFar = document.createElement('div')
    txFar.setAttribute('data-tour', 'tx-far')
    mockRect(txFar, { top: 960, left: 100, width: 500, height: 120 })
    tx.appendChild(txFar)

    const txLower = document.createElement('div')
    txLower.setAttribute('data-tour', 'tx-lower')
    mockRect(txLower, { top: 1300, left: 100, width: 500, height: 120 })
    tx.appendChild(txLower)

    mountSpotlight([
      {
        title: 'Dashboard',
        description: 'Top header at scrollY 0.',
        targetSelector: '[data-tour="dashboard-header"]',
        requiredPage: 'dashboard',
      },
      {
        title: 'Cross-page target',
        description: 'Below fold on transactions.',
        targetSelector: '[data-tour="tx-far"]',
        requiredPage: 'transactions',
      },
      {
        title: 'Same-page target',
        description: 'Further down on transactions.',
        targetSelector: '[data-tour="tx-lower"]',
        requiredPage: 'transactions',
      },
    ])

    await settle(60)
    // Header at top: 20 with scrollY === 0 is already at the top; no redundant scrollIntoView.
    expect(scrollLog).toEqual([])

    // Switch active page to transactions and advance step -> cross-page uses instant scroll.
    dash.setAttribute('data-page-active', 'false')
    dash.style.display = 'none'
    tx.setAttribute('data-page-active', 'true')
    tx.style.display = 'block'
    nextSpotlightStep()

    await settle(80)
    expect(scrollLog).toHaveLength(1)
    expect(scrollLog[0]).toMatchObject({ key: 'tx-far', behavior: 'instant' })

    // Next step on the same page uses smooth scroll.
    nextSpotlightStep()
    await settle(150)
    expect(scrollLog).toHaveLength(2)
    expect(scrollLog[1]).toMatchObject({ key: 'tx-lower', behavior: 'smooth' })
  })
})

describe('Spotlight fast settle vs loading wait', () => {
  it('settles quickly (~350ms) when page is active and ready instead of waiting 6 seconds', async () => {
    makePageContainer('portfolio', true)
    markPageReady('portfolio')

    const c = mountSpotlight([
      {
        title: 'Missing on ready page',
        description: 'No such anchor.',
        targetSelector: '[data-tour="does-not-exist"]',
        requiredPage: 'portfolio',
      },
    ])

    await settle(500)
    expect(c.textContent).toContain("This step's feature isn't visible")
  })

  it('waits past 350ms while loading-state is active, then locks on when target mounts', async () => {
    const page = makePageContainer('goals', true)
    const loader = document.createElement('div')
    loader.setAttribute('data-test-id', 'loading-state')
    loader.setAttribute('aria-busy', 'true')
    mockRect(loader, { top: 100, left: 100, width: 600, height: 200 })
    page.appendChild(loader)

    const c = mountSpotlight([
      {
        title: 'Goals list',
        description: 'Your savings goals.',
        targetSelector: '[data-tour="goals-list"]',
        requiredPage: 'goals',
      },
    ])

    await settle(480)
    // Still loading: must not flash target-missing after 350ms.
    expect(c.textContent).not.toContain("This step's feature isn't visible")

    // Finish loading and mount target.
    loader.remove()
    const list = document.createElement('div')
    list.setAttribute('data-tour', 'goals-list')
    mockRect(list, { top: 200, left: 100, width: 600, height: 240 })
    page.appendChild(list)
    markPageReady('goals')

    await settle(60)
    expect(c.textContent).not.toContain("This step's feature isn't visible")
    expect(glowRect()).not.toBeNull()
  })
})

describe('Spotlight empty states, conditional skipping, and read-only mode', () => {
  it('renders emptyDescription on data-tour-empty="true" and skips skipWhenEmpty directionally', async () => {
    const page = makePageContainer('loans', true)
    markPageReady('loans')

    const header = document.createElement('h1')
    header.setAttribute('data-tour', 'loans-header')
    mockRect(header, { top: 100, left: 100, width: 200, height: 40 })
    page.appendChild(header)

    const list = document.createElement('section')
    list.setAttribute('data-tour', 'loans-list')
    list.setAttribute('data-tour-empty', 'true')
    mockRect(list, { top: 180, left: 100, width: 600, height: 180 })
    page.appendChild(list)

    const whatIf = document.createElement('p')
    whatIf.setAttribute('data-tour', 'loans-what-if')
    whatIf.setAttribute('data-tour-empty', 'true')
    mockRect(whatIf, { top: 380, left: 100, width: 400, height: 30 })
    page.appendChild(whatIf)

    const tail = document.createElement('div')
    tail.setAttribute('data-tour', 'next-section')
    mockRect(tail, { top: 440, left: 100, width: 400, height: 60 })
    page.appendChild(tail)

    const c = mountSpotlight([
      {
        title: 'Loans',
        description: 'Loans overview.',
        targetSelector: '[data-tour="loans-header"]',
        requiredPage: 'loans',
      },
      {
        title: 'Your loans',
        description: 'Populated loans description.',
        emptyDescription: 'Add your first loan here to track payoff dates.',
        targetSelector: '[data-tour="loans-list"]',
        requiredPage: 'loans',
      },
      {
        title: 'What if',
        description: 'Test extra payments.',
        targetSelector: '[data-tour="loans-what-if"]',
        requiredPage: 'loans',
        skipWhenEmpty: true,
      },
      {
        title: 'Next section',
        description: 'Follow-up step.',
        targetSelector: '[data-tour="next-section"]',
        requiredPage: 'loans',
      },
    ])

    await settle(60)
    expect(c.textContent).toContain('Step 1 of 4')

    nextSpotlightStep()
    await settle(60)
    expect(c.textContent).toContain('Step 2 of 4')
    expect(c.textContent).toContain('Add your first loan here to track payoff dates.')
    expect(c.textContent).not.toContain('Populated loans description.')

    // Advance onto skipWhenEmpty step -> skips forward to Next section, counter stays honest (3 of 3).
    nextSpotlightStep()
    await settle(80)
    expect(c.textContent).toContain('Next section')
    expect(c.textContent).toContain('Step 3 of 3')

    // Go back -> skips backward past What if straight to Your loans (2 of 3).
    prevSpotlightStep()
    await settle(80)
    expect(c.textContent).toContain('Your loans')
    expect(c.textContent).toContain('Step 2 of 3')
  })

  it('auto-skips skipIfUnavailable steps on a settled page without a missing banner', async () => {
    const page = makePageContainer('portfolio', true)
    markPageReady('portfolio')

    const header = document.createElement('h1')
    header.setAttribute('data-tour', 'portfolio-header')
    mockRect(header, { top: 100, left: 100, width: 200, height: 40 })
    page.appendChild(header)

    const c = mountSpotlight([
      {
        title: 'Portfolio',
        description: 'Track your holdings.',
        targetSelector: '[data-tour="portfolio-header"]',
        requiredPage: 'portfolio',
      },
      {
        title: 'Refresh prices',
        description: 'Pull latest prices.',
        targetSelector: '[data-tour="portfolio-refresh"]',
        requiredPage: 'portfolio',
        skipIfUnavailable: true,
      },
    ])

    await settle(60)
    expect(c.textContent).toContain('Portfolio')
    expect(spotlightActive()).toBe(true)

    nextSpotlightStep()
    await settle(500)
    // Last step was unavailable and skipIfUnavailable -> tour finished cleanly with no error banner.
    expect(spotlightActive()).toBe(false)
    expect(c.textContent).not.toContain("This step's feature isn't visible")
  })

  it('pre-skips writeOnly steps on read-only (view-only) household profiles', async () => {
    setCurrentProfile({
      id: 9,
      name: 'Partner',
      visibility: 'household_view',
      is_owner: 0,
    } as unknown as Profile)

    const page = makePageContainer('goals', true)
    markPageReady('goals')
    const header = document.createElement('h1')
    header.setAttribute('data-tour', 'goals-header')
    mockRect(header, { top: 100, left: 100, width: 200, height: 40 })
    page.appendChild(header)

    const list = document.createElement('div')
    list.setAttribute('data-tour', 'goals-list')
    mockRect(list, { top: 200, left: 100, width: 400, height: 120 })
    page.appendChild(list)

    const c = mountSpotlight([
      {
        title: 'Savings goals',
        description: 'Header.',
        targetSelector: '[data-tour="goals-header"]',
        requiredPage: 'goals',
      },
      {
        title: 'Add a goal',
        description: 'Hidden when view-only.',
        targetSelector: '[data-tour="goals-add"]',
        requiredPage: 'goals',
        writeOnly: true,
      },
      {
        title: 'Your goals',
        description: 'Goal cards.',
        targetSelector: '[data-tour="goals-list"]',
        requiredPage: 'goals',
      },
    ])

    await settle(60)
    // Counter already excludes the writeOnly step from the very first paint.
    expect(c.textContent).toContain('Step 1 of 2')

    c.querySelector<HTMLButtonElement>('button:last-child')!.click()
    await settle(60)
    expect(c.textContent).toContain('Your goals')
    expect(c.textContent).toContain('Step 2 of 2')
  })
})

describe('Spotlight ResizeObserver cutout tracking', () => {
  it('updates the highlight rect when the active target resizes and disconnects on cleanup', async () => {
    let observedCallback: ResizeObserverCallback | null = null
    const observeSpy = vi.fn()
    const disconnectSpy = vi.fn()

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observedCallback = cb
      }
      observe = observeSpy
      unobserve = vi.fn()
      disconnect = disconnectSpy
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

    const page = makePageContainer('dashboard', true)
    const card = document.createElement('section')
    card.setAttribute('data-tour', 'dashboard-charts')
    mockRect(card, { top: 150, left: 100, width: 500, height: 100 })
    page.appendChild(card)

    mountSpotlight([
      {
        title: 'Charts',
        description: 'Grows as async data lands.',
        targetSelector: '[data-tour="dashboard-charts"]',
        requiredPage: 'dashboard',
      },
    ])

    await settle(60)
    expect(observeSpy).toHaveBeenCalledWith(card)
    expect(Number(glowRect()!.getAttribute('height'))).toBe(100 + 12)

    mockRect(card, { top: 150, left: 100, width: 500, height: 260 })
    observedCallback!([], {} as ResizeObserver)
    await settle(40)
    expect(Number(glowRect()!.getAttribute('height'))).toBe(260 + 12)

    endSpotlight()
    await settle(20)
    expect(disconnectSpy).toHaveBeenCalled()
  })
})

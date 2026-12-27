import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { skipOnboarding, startOnboarding } from '../../../core/onboardingStore'
import { startAboutFollow } from '../followAboutAnchor'

describe('startAboutFollow', () => {
  let resizeCallback: (() => void) | null = null
  let scrollCalls = 0
  let aboutTop = 60
  let stop: (() => void) | null = null
  const origRO = globalThis.ResizeObserver

  beforeEach(() => {
    resizeCallback = null
    scrollCalls = 0
    aboutTop = 60
    document.body.innerHTML =
      '<div data-test-id="settings-section-general"><div data-test-id="settings-about"></div></div>'
    const about = document.querySelector<HTMLElement>('[data-test-id="settings-about"]')!
    about.scrollIntoView = vi.fn(() => {
      scrollCalls += 1
      aboutTop = 60
    })
    about.getBoundingClientRect = () =>
      ({
        top: aboutTop,
        left: 0,
        right: 300,
        bottom: aboutTop + 300,
        width: 300,
        height: 300,
        x: 0,
        y: aboutTop,
        toJSON: () => ({}),
      }) as DOMRect
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = () => {
          cb([], this as unknown as ResizeObserver)
        }
      }
      observe() {}
      unobserve() {}
      disconnect() {
        resizeCallback = null
      }
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    stop?.()
    stop = null
    skipOnboarding()
    document.body.innerHTML = ''
    globalThis.ResizeObserver = origRO
  })

  it('re-aligns on General resize until a scroll moves About away', async () => {
    let pageY = 1200
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => pageY })
    stop = startAboutFollow()
    await Promise.resolve()
    expect(scrollCalls).toBe(1)

    // A card grows above About without a user scroll: ResizeObserver re-aligns.
    aboutTop = 260
    resizeCallback?.()
    expect(scrollCalls).toBe(2)

    // A scroll that isn't ours (scrollbar drag / window.scrollTo) moves both page and About: stop.
    pageY = 1251
    aboutTop = 9
    window.dispatchEvent(new Event('scroll'))
    expect(resizeCallback).toBeNull()
    expect(scrollCalls).toBe(2)
  })

  it('keeps following when a card grows before align own delayed scroll event fires', async () => {
    const pageY = 1200
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => pageY })
    stop = startAboutFollow()
    await Promise.resolve()
    expect(scrollCalls).toBe(1)

    // Exact order: align ran (pageY=1200, aboutTop=60), a card above About grows before the
    // delayed scroll event from align's scrollIntoView arrives (pageY is still 1200, aboutTop
    // moved to 360), then ResizeObserver runs: About must still be followed.
    aboutTop = 360
    window.dispatchEvent(new Event('scroll'))
    resizeCallback?.()
    expect(scrollCalls).toBe(2)
    expect(resizeCallback).not.toBeNull()
  })

  it('stops when a modal dialog opens over Settings', async () => {
    stop = startAboutFollow()
    await Promise.resolve()
    expect(scrollCalls).toBe(1)

    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.appendChild(dialog)

    resizeCallback?.()
    expect(scrollCalls).toBe(1)
    expect(resizeCallback).toBeNull()
  })

  it('stops when the setup wizard opens', async () => {
    stop = startAboutFollow()
    await Promise.resolve()
    expect(scrollCalls).toBe(1)

    startOnboarding()
    resizeCallback?.()
    expect(scrollCalls).toBe(1)
    expect(resizeCallback).toBeNull()
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EDGE_FADE_MS,
  isPageReady,
  isWipeDisabledForSession,
  LIFTED_CHROME,
  onPageReady,
  resetPageTransitionState,
  signalPageReady,
  transitionToPage,
  WIPE_DURATION_MS,
} from '../pageTransition'

type MockVT = (cb: () => void | Promise<void>) => {
  ready: Promise<void>
  finished: Promise<void>
}

function setStartViewTransition(fn: MockVT | undefined) {
  if (fn === undefined) {
    Reflect.deleteProperty(document, 'startViewTransition')
    return
  }
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    writable: true,
    value: fn,
  })
}

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
}

beforeEach(() => {
  resetPageTransitionState()
  mockMatchMedia(false)
  document.body.innerHTML = ''
})

afterEach(() => {
  setStartViewTransition(undefined)
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('pageTransition (PR 4)', () => {
  it('never calls startViewTransition under prefers-reduced-motion: reduce', async () => {
    mockMatchMedia(true)
    const vtSpy = vi.fn<MockVT>()
    setStartViewTransition(vtSpy)
    const apply = vi.fn()

    await transitionToPage('transactions', apply)

    expect(vtSpy).not.toHaveBeenCalled()
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('swaps cleanly when startViewTransition is unavailable or triggered from the phone drawer', async () => {
    setStartViewTransition(undefined)
    const apply1 = vi.fn()
    await transitionToPage('budgets', apply1)
    expect(apply1).toHaveBeenCalledTimes(1)

    const vtSpy = vi.fn<MockVT>()
    setStartViewTransition(vtSpy)
    const apply2 = vi.fn()
    await transitionToPage('bills', apply2, { fromDrawer: true })
    expect(vtSpy).not.toHaveBeenCalled()
    expect(apply2).toHaveBeenCalledTimes(1)
  })

  it('applies temporary view-transition-name only during the wipe, animates clipPath/transform/opacity, and cleans up', async () => {
    const rail = document.createElement('div')
    rail.setAttribute('data-orbit-rail', '')
    const disc = document.createElement('span')
    disc.setAttribute('data-disc', 'transactions')
    disc.getBoundingClientRect = () => new DOMRect(16, 100, 44, 44)
    rail.appendChild(disc)
    const addBtn = document.createElement('button')
    addBtn.id = 'orbit-add-btn'
    const toasts = document.createElement('div')
    toasts.setAttribute('data-toast-container', '')
    const menu = document.createElement('button')
    menu.setAttribute('data-rail-toggle', '')
    document.body.append(rail, addBtn, toasts, menu)

    let releaseFinished!: () => void
    const finishedPromise = new Promise<void>((resolve) => {
      releaseFinished = resolve
    })

    const observedNamesWhileRunning: Record<string, string> = {}
    const rootAnimateCalls: Array<{ frames: Keyframe[]; opts: KeyframeAnimationOptions }> = []
    document.documentElement.animate = vi.fn((frames, opts) => {
      rootAnimateCalls.push({
        frames: frames as Keyframe[],
        opts: opts as KeyframeAnimationOptions,
      })
      return { cancel: vi.fn() } as unknown as Animation
    })

    setStartViewTransition(
      vi.fn<MockVT>((cb) => {
        observedNamesWhileRunning.rail = rail.style.viewTransitionName
        observedNamesWhileRunning.add = addBtn.style.viewTransitionName
        observedNamesWhileRunning.toasts = toasts.style.viewTransitionName
        observedNamesWhileRunning.menu = menu.style.viewTransitionName
        const ready = Promise.resolve(cb())
        return { ready, finished: finishedPromise }
      })
    )

    const apply = vi.fn(() => {
      // Simulate fast (<100 ms) page readiness so hold resolves immediately.
      signalPageReady('transactions')
    })

    const pending = transitionToPage('transactions', apply)
    await vi.waitFor(() => {
      expect(rootAnimateCalls.length).toBe(1)
    })

    expect(observedNamesWhileRunning).toEqual({
      rail: 'tc-rail',
      add: 'tc-add',
      toasts: 'tc-toasts',
      menu: 'tc-toggle',
    })
    expect(rootAnimateCalls[0]!.opts.duration).toBe(WIPE_DURATION_MS)
    expect(rootAnimateCalls[0]!.opts.pseudoElement).toBe('::view-transition-new(root)')
    expect(Object.keys(rootAnimateCalls[0]!.frames[0]!)).toEqual(['clipPath'])

    releaseFinished()
    await pending

    // Zero view-transition-name left at rest.
    expect(rail.style.viewTransitionName).toBe('')
    expect(addBtn.style.viewTransitionName).toBe('')
    expect(toasts.style.viewTransitionName).toBe('')
    expect(menu.style.viewTransitionName).toBe('')
    expect(EDGE_FADE_MS).toBe(120)
  })

  it('never fades what it holds still: each name is without the browser cross-fade', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/index.css'), 'utf8')
    const ruled = (rule: string) =>
      new RegExp(String.raw`((?:::view-transition-[^{}]+)+)\{\s*${rule};\s*\}`).exec(css)?.[1] ?? ''
    // The new one alone: with the old one under it, words and lines stood bolder until the wipe ended.
    for (const { name } of LIFTED_CHROME) {
      expect(ruled('animation: none'), name).toContain(`::view-transition-group(${name})`)
      expect(ruled('animation: none'), name).toContain(`::view-transition-new(${name})`)
      expect(ruled('display: none'), name).toContain(`::view-transition-old(${name})`)
    }
  })

  it('disables the wipe for the session after two consecutive slow wipes (<14 frames)', async () => {
    let now = 0
    vi.spyOn(window.performance, 'now').mockImplementation(() => now)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined)
    document.documentElement.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation)

    const vtSpy = vi.fn<MockVT>((cb) => {
      const ready = Promise.resolve(cb())
      const finished = ready.then(() => {
        // Advance clock past 320 ms while zero rAF frames fired -> slow wipe.
        now += 350
      })
      return { ready, finished }
    })
    setStartViewTransition(vtSpy)

    expect(isWipeDisabledForSession()).toBe(false)
    await transitionToPage('pageA', () => undefined, { holdMs: 0 })
    expect(isWipeDisabledForSession()).toBe(false)
    await transitionToPage('pageB', () => undefined, { holdMs: 0 })
    expect(isWipeDisabledForSession()).toBe(true)

    const callsBefore = vtSpy.mock.calls.length
    await transitionToPage('pageC', () => undefined, { holdMs: 0 })
    expect(vtSpy.mock.calls.length).toBe(callsBefore)
  })

  it('skips an in-flight transition on rapid navigation and leaves zero leaked view-transition-name', async () => {
    const rail = document.createElement('div')
    rail.setAttribute('data-orbit-rail', '')
    document.body.append(rail)

    let releaseFirst!: () => void
    const skipSpy = vi.fn()
    const vtSpy = vi.fn((cb: () => void | Promise<void>) => {
      const ready = Promise.resolve(cb())
      const finished = new Promise<void>((resolve) => {
        releaseFirst = resolve
      })
      return { ready, finished, skipTransition: skipSpy }
    })
    setStartViewTransition(vtSpy)

    const apply1 = vi.fn(() => {
      signalPageReady('transactions')
    })
    const apply2 = vi.fn()

    const first = transitionToPage('transactions', apply1, { holdMs: 0 })
    await vi.waitFor(() => {
      expect(rail.style.viewTransitionName).toBe('tc-rail')
    })

    // Rapid second navigation while the first wipe is still animating.
    await transitionToPage('bills', apply2, { holdMs: 0 })
    expect(skipSpy).toHaveBeenCalledTimes(1)
    expect(vtSpy).toHaveBeenCalledTimes(1)
    expect(apply2).toHaveBeenCalledTimes(1)
    expect(rail.style.viewTransitionName).toBe('')

    releaseFirst()
    await first
    expect(rail.style.viewTransitionName).toBe('')
  })

  it('never runs a superseded transition callback or catch fallback after a newer navigation', async () => {
    let runDeferredCb!: () => void | Promise<void>
    let rejectReady!: (err: Error) => void
    const skipSpy = vi.fn(() => {
      rejectReady(new DOMException('Transition skipped', 'AbortError'))
    })
    const vtSpy = vi.fn((cb: () => void | Promise<void>) => {
      runDeferredCb = cb
      const ready = new Promise<void>((_, reject) => {
        rejectReady = reject
      })
      const finished = ready.catch(() => undefined)
      return { ready, finished, skipTransition: skipSpy }
    })
    setStartViewTransition(vtSpy)

    let currentPage = 'dashboard'
    const first = transitionToPage(
      'settings',
      () => {
        currentPage = 'settings'
      },
      { holdMs: 0 }
    )

    // Newer navigation arrives before the first transition's updateCallback ran.
    await transitionToPage(
      'bills',
      () => {
        currentPage = 'bills'
      },
      { holdMs: 0 }
    )
    expect(currentPage).toBe('bills')

    // Even if the browser invokes the skipped updateCallback late, it must not overwrite 'bills'.
    await runDeferredCb()
    await first
    expect(currentPage).toBe('bills')
  })

  it('skips View Transition immediately when skipTransition is set and cancels any in-flight wipe', async () => {
    const rail = document.createElement('div')
    rail.setAttribute('data-orbit-rail', '')
    document.body.append(rail)

    let releaseFirst!: () => void
    const skipSpy = vi.fn()
    const vtSpy = vi.fn((cb: () => void | Promise<void>) => {
      const ready = Promise.resolve(cb())
      const finished = new Promise<void>((resolve) => {
        releaseFirst = resolve
      })
      return { ready, finished, skipTransition: skipSpy }
    })
    setStartViewTransition(vtSpy)

    const applyDirect = vi.fn()
    await transitionToPage('goals', applyDirect, { skipTransition: true })
    expect(vtSpy).not.toHaveBeenCalled()
    expect(applyDirect).toHaveBeenCalledTimes(1)

    const first = transitionToPage(
      'transactions',
      () => {
        signalPageReady('transactions')
      },
      {
        holdMs: 0,
      }
    )
    await vi.waitFor(() => {
      expect(rail.style.viewTransitionName).toBe('tc-rail')
    })

    const applyTourJump = vi.fn()
    await transitionToPage('analytics', applyTourJump, { skipTransition: true })
    expect(skipSpy).toHaveBeenCalledTimes(1)
    expect(applyTourJump).toHaveBeenCalledTimes(1)
    expect(rail.style.viewTransitionName).toBe('')

    releaseFirst()
    await first
  })

  it('tracks page readiness via isPageReady and notifies onPageReady listeners', () => {
    expect(isPageReady('portfolio')).toBe(false)
    const fired = vi.fn()
    const unsub = onPageReady('portfolio', fired)
    expect(fired).not.toHaveBeenCalled()

    signalPageReady('portfolio')
    expect(isPageReady('portfolio')).toBe(true)
    expect(fired).toHaveBeenCalledTimes(1)

    // Subscribing after readiness fires synchronously.
    const late = vi.fn()
    onPageReady('portfolio', late)
    expect(late).toHaveBeenCalledTimes(1)

    unsub()
    resetPageTransitionState()
    expect(isPageReady('portfolio')).toBe(false)
  })
})

/**
 * Redesigned page transition (DESIGN.md section 8).
 *
 * One circle wipe from the destination's rail token through the same-document View Transitions
 * API: 320 ms (--motion-slow, --ease-standard) with a 1.5 px --sidebar-accent edge line fading
 * over the last 120 ms. Rail, add button, phone strip, and toasts receive temporary
 * `view-transition-name` only while a transition runs (never at rest).
 *
 * Safety rules:
 * - Reduced motion: never calls `document.startViewTransition`; swaps immediately.
 * - Unsupported browser or phone drawer choice: swaps immediately.
 * - Hold 0..100 ms on first visit so fast (<100 ms) data paints with zero loading blocks.
 * - Low-end circuit breaker: two consecutive wipes under 14 frames (~45 fps) disable the wipe
 *   for the rest of the session.
 */

import { holdGround } from './ground'
import { EASE } from './motion'
import {
  isPageReady,
  isPageVisited,
  markPageReady,
  markPageVisited,
  onPageReady,
  resetPageReadiness,
} from './pageReadiness'

export { isPageReady, markPageVisited, onPageReady }

export const WIPE_DURATION_MS = 320
export const EDGE_FADE_MS = 120
export const PAGE_HOLD_MS = 100
export const MIN_WIPE_FRAMES = 14

const SVG_NS = 'http://www.w3.org/2000/svg'

interface ViewTransitionLike {
  ready: Promise<void>
  finished: Promise<void>
  skipTransition?: () => void
}

type DocumentWithVT = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionLike
}

export interface PageTransitionOptions {
  /** Phone drawer choice swaps under the scrim; the drawer slide is the move. */
  fromDrawer?: boolean
  /** Swap immediately without a View Transition (e.g. guided tour cross-page jumps). */
  skipTransition?: boolean
  /** Override wait hold (default 100 ms on first visit, 0 ms when already visited). */
  holdMs?: number
}

const readyWaiters = new Map<string, Set<() => void>>()
let consecutiveSlowWipes = 0
let wipeDisabled = false
let inFlightPage: string | null = null
let activeTransition: ViewTransitionLike | null = null
let activeCleanup: (() => void) | null = null

export function signalPageReady(page: string): void {
  markPageVisited(page)
  markPageReady(page)
  const waiters = readyWaiters.get(page)
  if (!waiters) return
  readyWaiters.delete(page)
  for (const resolve of waiters) resolve()
}

export function isWipeDisabledForSession(): boolean {
  return wipeDisabled
}

export function resetPageTransitionState(): void {
  readyWaiters.clear()
  resetPageReadiness()
  consecutiveSlowWipes = 0
  wipeDisabled = false
  inFlightPage = null
  activeTransition = null
  activeCleanup = null
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function waitForPageReady(page: string, holdMs: number): Promise<void> {
  if (holdMs <= 0 || isPageVisited(page)) return Promise.resolve()
  return new Promise<void>((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const set = readyWaiters.get(page)
      set?.delete(done)
      if (set && set.size === 0) readyWaiters.delete(page)
      resolve()
    }
    const set = readyWaiters.get(page) ?? new Set<() => void>()
    set.add(done)
    readyWaiters.set(page, set)
    const timer = window.setTimeout(done, holdMs)
  })
}

function visibleRect(selector: string): DOMRect | null {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return rect
}

function findWipeOrigin(page: string): { cx: number; cy: number; r0: number } {
  const safe = page.replace(/[^a-zA-Z0-9_-]/g, '')
  const candidates = [
    `[data-disc="${safe}"]`,
    `[data-node="${safe}"]`,
    `[data-test-id="nav-link-${safe}"]`,
    '[aria-label="Toggle sidebar"]',
  ]
  for (const selector of candidates) {
    const rect = visibleRect(selector)
    if (rect) {
      return {
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        r0: Math.max(8, Math.min(rect.width, rect.height) / 2),
      }
    }
  }
  return { cx: 38, cy: 120, r0: 18 }
}

/** What stands still during the wipe. A phone's menu button lies over its strip, so it is lifted with
 *  it: left in the page's picture, it was gone under the strip until the wipe was over. */
export const LIFTED_CHROME: ReadonlyArray<{ selector: string; name: string }> = [
  { selector: '[data-orbit-rail]', name: 'tc-rail' },
  { selector: '#orbit-add-btn', name: 'tc-add' },
  { selector: '[data-rail-strip]', name: 'tc-strip' },
  { selector: '[data-rail-toggle]', name: 'tc-toggle' },
  { selector: '[data-toast-container]', name: 'tc-toasts' },
]

function applyTemporaryTransitionNames(): HTMLElement[] {
  const applied: HTMLElement[] = []
  for (const { selector, name } of LIFTED_CHROME) {
    const el = document.querySelector<HTMLElement>(selector)
    if (!el) continue
    el.style.viewTransitionName = name
    applied.push(el)
  }
  return applied
}

function restoreTransitionNames(applied: HTMLElement[]): void {
  for (const el of applied) {
    el.style.viewTransitionName = ''
  }
}

function mountEdgeLine(
  cx: number,
  cy: number,
  r0: number,
  r1: number
): { cleanup: () => void } | null {
  if (typeof document.createElementNS !== 'function') return null
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.position = 'fixed'
  host.style.inset = '0'
  host.style.pointerEvents = 'none'
  host.style.margin = '0'
  host.style.padding = '0'
  host.style.border = '0'
  host.style.background = 'transparent'
  host.style.overflow = 'hidden'
  host.style.width = '100vw'
  host.style.height = '100vh'
  host.style.zIndex = '2147483647'

  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.style.display = 'block'

  const circle = document.createElementNS(SVG_NS, 'circle')
  circle.setAttribute('cx', String(cx))
  circle.setAttribute('cy', String(cy))
  circle.setAttribute('r', String(r0))
  circle.setAttribute('fill', 'none')
  circle.setAttribute('stroke', 'var(--sidebar-accent, var(--primary))')
  circle.setAttribute('stroke-width', '1.5')
  circle.setAttribute('vector-effect', 'non-scaling-stroke')
  circle.style.transformOrigin = `${cx}px ${cy}px`

  svg.appendChild(circle)
  host.appendChild(svg)
  document.body.appendChild(host)

  const ratio = r1 / Math.max(1, r0)
  const animations: Animation[] = []
  if (typeof circle.animate === 'function') {
    animations.push(
      circle.animate([{ transform: 'scale(1)' }, { transform: `scale(${ratio.toFixed(4)})` }], {
        duration: WIPE_DURATION_MS,
        easing: EASE.standard,
        fill: 'both',
      })
    )
  }
  if (typeof svg.animate === 'function') {
    animations.push(
      svg.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: EDGE_FADE_MS,
        delay: WIPE_DURATION_MS - EDGE_FADE_MS,
        easing: EASE.exit,
        fill: 'both',
      })
    )
  }

  return {
    cleanup: () => {
      for (const anim of animations) {
        try {
          anim.cancel()
        } catch {
          /* ignore already finished */
        }
      }
      host.remove()
    },
  }
}

/**
 * Run a page switch with the circle wipe when supported and appropriate; otherwise swap at once.
 */
export async function transitionToPage(
  page: string,
  apply: () => void,
  options: PageTransitionOptions = {}
): Promise<void> {
  if (inFlightPage === page && !options.skipTransition) return

  // Never overlap two View Transitions: rapid programmatic or keyboard navigation skips the
  // in-flight wipe cleanly and swaps immediately so Chromium never stacks top-layer snapshots.
  if (activeTransition) {
    const prev = activeTransition
    activeTransition = null
    activeCleanup?.()
    activeCleanup = null
    try {
      prev.skipTransition?.()
    } catch {
      /* ignore already finished */
    }
    inFlightPage = null
    apply()
    markPageVisited(page)
    return
  }

  const doc = document as DocumentWithVT
  const canWipe =
    !options.skipTransition &&
    !options.fromDrawer &&
    !wipeDisabled &&
    !prefersReducedMotion() &&
    !document.hidden &&
    typeof doc.startViewTransition === 'function'

  if (!canWipe) {
    apply()
    markPageVisited(page)
    return
  }

  inFlightPage = page
  const holdMs = options.holdMs ?? (isPageVisited(page) ? 0 : PAGE_HOLD_MS)
  const { cx, cy, r0 } = findWipeOrigin(page)
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  const r1 = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy))

  const appliedNames = applyTemporaryTransitionNames()
  let edge: { cleanup: () => void } | null = null
  let rafId = 0
  let frames = 0
  let counting = false
  let cleaned = false
  let applied = false
  const startTime = window.performance.now()

  const runApplyOnce = () => {
    if (applied) return
    applied = true
    apply()
  }

  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    counting = false
    if (rafId) window.cancelAnimationFrame(rafId)
    edge?.cleanup()
    edge = null
    restoreTransitionNames(appliedNames)
    if (applied) markPageVisited(page)
    if (inFlightPage === page) inFlightPage = null
    if (activeCleanup === cleanup) activeCleanup = null
  }

  activeCleanup = cleanup

  const tick = () => {
    if (!counting) return
    frames += 1
    rafId = window.requestAnimationFrame(tick)
  }

  let vt: ViewTransitionLike | null = null
  const releaseGround = holdGround()
  try {
    vt = doc.startViewTransition!(async () => {
      if (cleaned) return
      runApplyOnce()
      await waitForPageReady(page, holdMs)
    })
    activeTransition = vt

    await vt.ready
    if (cleaned) return

    counting = true
    rafId = window.requestAnimationFrame(tick)

    if (typeof document.documentElement.animate === 'function') {
      document.documentElement.animate(
        [
          { clipPath: `circle(${r0.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)` },
          { clipPath: `circle(${r1.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)` },
        ],
        {
          duration: WIPE_DURATION_MS,
          easing: EASE.standard,
          fill: 'both',
          pseudoElement: '::view-transition-new(root)',
        }
      )
    }

    edge = mountEdgeLine(cx, cy, r0, r1)
    await vt.finished

    const elapsed = window.performance.now() - startTime
    if (!cleaned && elapsed >= 200) {
      if (frames < MIN_WIPE_FRAMES) {
        consecutiveSlowWipes += 1
        if (consecutiveSlowWipes >= 2) wipeDisabled = true
      } else {
        consecutiveSlowWipes = 0
      }
    }
  } catch {
    // If startViewTransition throws or is aborted on its own, ensure state still updated cleanly.
    // Never run apply() if a newer navigation already superseded and cleaned up this transition.
    if (!cleaned) runApplyOnce()
  } finally {
    if (vt && activeTransition === vt) activeTransition = null
    cleanup()
    releaseGround()
  }
}

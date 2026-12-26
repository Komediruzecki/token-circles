/**
 * Spotlight Component
 * Full-screen walkthrough overlay with target highlighting and tooltip
 */
import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js'
import { isActivatableTarget, isEditableTarget } from '../core/domFocus'
import { expectsPageReadiness, isPageReady, onPageReady } from '../core/pageReadiness'
import { activeIsReadOnly } from '../core/profileAccess'
import {
  endSpotlight,
  nextSpotlightStep,
  prevSpotlightStep,
  skipCurrentSpotlightStep,
  skippedSpotlightSteps,
  spotlightActive,
  spotlightStep,
  tourKeyAction,
  tourSteps,
  visibleStepProgress,
} from '../core/spotlightStore'
import styles from './Spotlight.module.css'
import { placeTip } from './spotlightPlacement'
import { saysWhenEmpty, TOUR_STEPS } from './tourSteps.messages'
import type { SpotlightStep } from '../core/spotlightStore'

const TOOLTIP_WIDTH = 320
// What the tip measures when it cannot be measured (not laid out yet, or no layout at all as in
// jsdom). The tallest tip the tour walk measured on main on 2026-11-01, Settings tabs at both
// widths: erring tall only makes a side look too small, never lets the tip run over the target.
const TOOLTIP_FALLBACK_HEIGHT = 247
// At this width and under, the tip spans the screen this far in from each edge (its width is set
// to match in Spotlight.module.css), so it can go above, below or over a target, never beside it.
const PHONE_MAX_WIDTH = 480
const PHONE_TIP_INSET = 16

/** Hard timeout while waiting for a lazy page chunk or async fetch to finish mounting. */
const TARGET_LOAD_TIMEOUT_MS = 6000
/** Short grace window once the target page is active and settled with no loading indicator. */
const TARGET_SETTLE_GRACE_MS = 350

/**
 * How to scroll a step's target into view: centred when it fits on the screen, from its top when
 * it does not.
 *
 * Centring a target taller than the screen opened it at its middle, with its heading and first
 * rows scrolled off the top: Retirement's assumptions, the category list and, on a phone,
 * Holdings. 'start' shows where it begins. The room is what is left between the root's
 * scroll-padding-top, the strip a phone keeps clear for the menu button, and its
 * scroll-padding-bottom, the one kept for the quick add button (Layout.module.css):
 * scrollIntoView stops inside them, so those strips are no room to show the target in.
 */
function revealBlock(targetHeight: number): ScrollLogicalPosition {
  const root = window.getComputedStyle(document.documentElement)
  const padTop = parseFloat(root.scrollPaddingTop) || 0
  const padBottom = parseFloat(root.scrollPaddingBottom) || 0
  return targetHeight > window.innerHeight - padTop - padBottom ? 'start' : 'center'
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function safeAttrValue(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '')
}

/** Whether the environment lays out elements (true in browsers, false in unmocked jsdom). */
function documentHasLayout(): boolean {
  const rootRect = document.documentElement.getBoundingClientRect()
  if (rootRect.width > 0 || rootRect.height > 0) return true
  const bodyRect = document.body.getBoundingClientRect()
  return bodyRect.width > 0 || bodyRect.height > 0
}

/**
 * Whether `el` is actually visible on screen (and, when inside a keep-alive page container,
 * belongs to the active page). Rejects `display: none`, `visibility: hidden`, `[hidden]`,
 * `[inert]`, inactive keep-alive pages, and zero-size rects in real browsers.
 */
function isElementVisible(el: HTMLElement, requiredPage?: string): boolean {
  if (!el.isConnected) return false

  const pageContainer = el.closest<HTMLElement>('[data-page-container]')
  if (pageContainer) {
    if (pageContainer.getAttribute('data-page-active') !== 'true') return false
    if (requiredPage && pageContainer.getAttribute('data-page-container') !== requiredPage) {
      return false
    }
  }

  if (el.closest('[hidden], [inert]') !== null) return false

  let node: HTMLElement | null = el
  while (node && node !== document.documentElement) {
    if (node.hidden || node.style.display === 'none') return false
    const style = window.getComputedStyle(node)
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false
    }
    node = node.parentElement
  }

  if (documentHasLayout()) {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
  }

  return true
}

/** Find the first visible element matching `selector` on the active page (or global chrome). */
function findVisibleTarget(selector: string, requiredPage?: string): HTMLElement | null {
  const matches = document.querySelectorAll<HTMLElement>(selector)
  for (const el of matches) {
    if (isElementVisible(el, requiredPage)) return el
  }
  return null
}

/** Whether `el` (or its ancestor) marks an empty-state placeholder for guided tour copy/skipping. */
function isEmptyTourTarget(el: HTMLElement): boolean {
  return (
    el.getAttribute('data-tour-empty') === 'true' || el.closest('[data-tour-empty="true"]') !== null
  )
}

function hasPageHost(): boolean {
  return document.querySelector('[data-page-container]') !== null
}

function getActivePageContainer(requiredPage?: string): HTMLElement | null {
  if (requiredPage) {
    const safe = safeAttrValue(requiredPage)
    return document.querySelector<HTMLElement>(
      `[data-page-container="${safe}"][data-page-active="true"]`
    )
  }
  return document.querySelector<HTMLElement>('[data-page-container][data-page-active="true"]')
}

/** Whether the active page container is replaced by a totals-only or read-only placeholder screen. */
function isPageRestricted(container: HTMLElement): boolean {
  return (
    container.querySelector(
      '[data-test-id="totals-only-page"], [data-test-id="read-only-page"]'
    ) !== null
  )
}

/**
 * Whether the destination page is still switching, suspended, or loading async data.
 * Returns true when no `<App>` page host is mounted (standalone unit tests) so they keep the
 * full 6s wait budget.
 */
function isPageBusy(requiredPage?: string): boolean {
  if (!hasPageHost()) return true
  const container = getActivePageContainer(requiredPage)
  if (!container) return true
  if (container.querySelector('[data-page-loader]') !== null) return true

  const busyIndicators = container.querySelectorAll<HTMLElement>(
    '[data-test-id="loading-state"], [aria-busy="true"]'
  )
  for (const indicator of busyIndicators) {
    if (isElementVisible(indicator, requiredPage)) return true
  }

  if (requiredPage && expectsPageReadiness(requiredPage) && !isPageReady(requiredPage)) {
    return true
  }

  return false
}

interface WaitResult {
  el: HTMLElement | null
  restricted: boolean
}

function waitForVisibleTarget(
  selector: string,
  requiredPage?: string
): { promise: Promise<WaitResult>; cancel: () => void } {
  let settled = false
  let observer: MutationObserver | null = null
  let unsubReady: (() => void) | null = null
  let hardTimer: number | undefined
  let settleTimer: number | undefined
  let resolvePromise!: (res: WaitResult) => void

  const cleanup = () => {
    observer?.disconnect()
    observer = null
    unsubReady?.()
    unsubReady = null
    if (hardTimer !== undefined) {
      window.clearTimeout(hardTimer)
      hardTimer = undefined
    }
    if (settleTimer !== undefined) {
      window.clearTimeout(settleTimer)
      settleTimer = undefined
    }
  }

  const finish = (res: WaitResult) => {
    if (settled) return
    settled = true
    cleanup()
    resolvePromise(res)
  }

  const evaluate = () => {
    if (settled) return
    if (hasPageHost()) {
      const container = getActivePageContainer(requiredPage)
      if (container && isPageRestricted(container)) {
        finish({ el: null, restricted: true })
        return
      }
    }
    const found = findVisibleTarget(selector, requiredPage)
    if (found) {
      finish({ el: found, restricted: false })
      return
    }
    if (!isPageBusy(requiredPage)) {
      if (settleTimer === undefined) {
        settleTimer = window.setTimeout(() => {
          settleTimer = undefined
          if (settled) return
          if (hasPageHost()) {
            const container = getActivePageContainer(requiredPage)
            if (container && isPageRestricted(container)) {
              finish({ el: null, restricted: true })
              return
            }
          }
          const finalMatch = findVisibleTarget(selector, requiredPage)
          if (finalMatch) {
            finish({ el: finalMatch, restricted: false })
            return
          }
          if (!isPageBusy(requiredPage)) {
            finish({ el: null, restricted: false })
          }
        }, TARGET_SETTLE_GRACE_MS)
      }
    } else if (settleTimer !== undefined) {
      window.clearTimeout(settleTimer)
      settleTimer = undefined
    }
  }

  const promise = new Promise<WaitResult>((resolve) => {
    resolvePromise = resolve

    // Immediate synchronous check before allocating observers.
    if (hasPageHost()) {
      const container = getActivePageContainer(requiredPage)
      if (container && isPageRestricted(container)) {
        finish({ el: null, restricted: true })
        return
      }
    }
    const immediate = findVisibleTarget(selector, requiredPage)
    if (immediate) {
      finish({ el: immediate, restricted: false })
      return
    }

    observer = new MutationObserver(() => {
      evaluate()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    })

    if (requiredPage) {
      unsubReady = onPageReady(requiredPage, () => {
        evaluate()
      })
    }

    hardTimer = window.setTimeout(() => {
      const lastChance = findVisibleTarget(selector, requiredPage)
      finish({ el: lastChance, restricted: false })
    }, TARGET_LOAD_TIMEOUT_MS)

    evaluate()
  })

  return {
    promise,
    cancel: () => {
      if (settled) return
      settled = true
      cleanup()
    },
  }
}

/**
 * Wait until a programmatic scroll has finished moving so the spotlight paints once at the
 * target's final coordinates instead of flickering across intermediate scroll frames.
 */
function waitForScrollSettle(behavior: ScrollBehavior): {
  promise: Promise<void>
  cancel: () => void
} {
  let settled = false
  let rafId = 0
  let idleTimer: number | undefined
  let capTimer: number | undefined
  let resolvePromise!: () => void

  const cleanup = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (idleTimer !== undefined) {
      window.clearTimeout(idleTimer)
      idleTimer = undefined
    }
    if (capTimer !== undefined) {
      window.clearTimeout(capTimer)
      capTimer = undefined
    }
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('scrollend', onScrollEnd)
  }

  const finish = () => {
    if (settled) return
    settled = true
    cleanup()
    resolvePromise()
  }

  const onScroll = () => {
    if (settled) return
    if (idleTimer !== undefined) window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(finish, 90)
  }

  const onScrollEnd = () => {
    if (settled) return
    rafId = window.requestAnimationFrame(finish)
  }

  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve

    if (behavior === 'instant' || prefersReducedMotion()) {
      rafId = window.requestAnimationFrame(finish)
      return
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scrollend', onScrollEnd, { passive: true })
    // If the browser does not move (already at scroll boundary or jsdom mock), settle quickly.
    idleTimer = window.setTimeout(finish, 75)
    capTimer = window.setTimeout(finish, 650)
  })

  return {
    promise,
    cancel: () => {
      if (settled) return
      settled = true
      cleanup()
    },
  }
}

export default function Spotlight() {
  const [highlight, setHighlight] = createSignal({
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    rx: 8,
    visible: false,
  })
  const [tooltip, setTooltip] = createSignal<{
    top: number
    left: number
    placement: string
    /** Set only when the tip sits beside its target narrower than its own width. */
    width?: number
  }>({ top: 0, left: 0, placement: 'bottom' })
  const [tooltipReady, setTooltipReady] = createSignal(false)
  const [targetMissing, setTargetMissing] = createSignal(false)
  const [activeTargetEmpty, setActiveTargetEmpty] = createSignal(false)
  const [viewport, setViewport] = createSignal({ w: window.innerWidth, h: window.innerHeight })

  let tooltipRef: HTMLDivElement | undefined

  /**
   * The tip's size at its own width (`width` left out) or at `width`, and whether its content
   * overflows there. The width set for the last placement is put back as it was, so this reads
   * the same whatever that placement was.
   */
  const measureTip = (width?: number) => {
    const el = tooltipRef
    if (!el) return null
    const kept = el.style.width
    const wanted = width === undefined ? '' : `${width}px`
    if (kept !== wanted) el.style.width = wanted
    const size = {
      width: el.offsetWidth,
      height: el.offsetHeight,
      overflows: el.scrollWidth > el.clientWidth,
    }
    if (kept !== wanted) el.style.width = kept
    return size
  }

  const steps = createMemo(() => tourSteps())
  const stepIdx = createMemo(() => spotlightStep())
  const currentStep = createMemo(() => steps()[stepIdx()])

  /** Steps statically known not to apply in the current access mode (e.g. write-only on view-only). */
  const staticallySkipped = createMemo<ReadonlySet<number>>(() => {
    const readOnly = activeIsReadOnly()
    if (!readOnly) return new Set()
    const skip = new Set<number>()
    const list = steps()
    for (let i = 0; i < list.length; i++) {
      if (list[i]?.writeOnly) skip.add(i)
    }
    return skip
  })

  const effectiveSkipped = createMemo<ReadonlySet<number>>(() => {
    const runtime = skippedSpotlightSteps()
    const stat = staticallySkipped()
    if (stat.size === 0) return runtime
    if (runtime.size === 0) return stat
    const merged = new Set<number>(runtime)
    for (const idx of stat) merged.add(idx)
    return merged
  })

  const progress = createMemo(() =>
    visibleStepProgress(stepIdx(), steps().length, effectiveSkipped())
  )
  const isFirst = createMemo(() => !progress().hasPrev)
  const isLast = createMemo(() => !progress().hasNext)

  const stepDescription = createMemo(() => {
    const step = currentStep()
    if (!step) return ''
    const { anchor, description, emptyDescription } = step
    if (activeTargetEmpty()) {
      if (emptyDescription) return emptyDescription
      if (anchor && !description && saysWhenEmpty(anchor)) return TOUR_STEPS.empty(anchor)
    }
    return description ?? (anchor ? TOUR_STEPS.says(anchor) : '')
  })

  const stepTitle = (step: SpotlightStep) =>
    step.title ?? (step.anchor ? TOUR_STEPS.title(step.anchor) : '')

  let activeTarget: HTMLElement | null = null
  let resizeObserver: ResizeObserver | null = null
  let scrollingToTarget = false
  let prevStepPage: string | undefined
  let repositionRaf = 0
  let dirtyDuringFrame = false

  const detachActiveTarget = () => {
    resizeObserver?.disconnect()
    resizeObserver = null
    activeTarget = null
  }

  const applyLayout = (target: HTMLElement, step: SpotlightStep) => {
    setTargetMissing(false)
    const rect = target.getBoundingClientRect()
    const pad = 6

    setHighlight({
      top: rect.top - pad,
      left: rect.left - pad,
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
      rx: Math.min(8, (rect.height + pad * 2) / 4),
      visible: true,
    })

    // Measured every time: the tip's height follows its copy, from 167px to 247px on the tours
    // as they are. offsetWidth/Height ignore the entry transform, so mid-animation is fine. At its
    // own width: a narrower one set for the last placement is not what this one starts from.
    const own = measureTip()
    const tip = {
      width: own?.width || TOOLTIP_WIDTH,
      height: own?.height || TOOLTIP_FALLBACK_HEIGHT,
    }
    const vw = window.innerWidth
    setTooltip(
      placeTip({
        viewport: { width: vw, height: window.innerHeight },
        target: rect,
        tip,
        preferred: step.placement,
        pinnedLeft: vw <= PHONE_MAX_WIDTH ? PHONE_TIP_INSET : undefined,
        fromStart: revealBlock(rect.height) === 'start',
        heightAt: (width) => {
          const size = measureTip(width)
          // A tip not laid out (no height) or whose content overflows that width stays as it is.
          return size && size.height > 0 && !size.overflows ? size.height : null
        },
      })
    )
    setTooltipReady(true)
  }

  const runReposition = () => {
    if (!spotlightActive() || scrollingToTarget) return
    const step = currentStep()
    if (!step) return
    if (!step.targetSelector) {
      const vw = window.innerWidth
      const vh = window.innerHeight
      setHighlight({ top: 0, left: 0, width: 0, height: 0, rx: 8, visible: false })
      setTooltip({
        top: vh / 2 - 100,
        left: vw / 2 - TOOLTIP_WIDTH / 2,
        placement: 'center',
      })
      setTargetMissing(false)
      setTooltipReady(true)
      return
    }
    if (
      !activeTarget ||
      !activeTarget.isConnected ||
      !isElementVisible(activeTarget, step.requiredPage)
    ) {
      const next = findVisibleTarget(step.targetSelector, step.requiredPage)
      if (!next) return
      attachActiveTarget(next)
    }
    if (activeTarget) {
      applyLayout(activeTarget, step)
    }
  }

  const scheduleReposition = () => {
    if (!spotlightActive() || scrollingToTarget || !tooltipReady()) return
    if (repositionRaf === 0) {
      runReposition()
      repositionRaf = window.requestAnimationFrame(() => {
        repositionRaf = 0
        if (dirtyDuringFrame) {
          dirtyDuringFrame = false
          runReposition()
        }
      })
    } else {
      dirtyDuringFrame = true
    }
  }

  const attachActiveTarget = (target: HTMLElement) => {
    if (activeTarget === target) return
    detachActiveTarget()
    activeTarget = target
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleReposition()
      })
      resizeObserver.observe(target)
    }
  }

  const showTargetMissing = () => {
    detachActiveTarget()
    const vw = window.innerWidth
    const vh = window.innerHeight
    setHighlight({ top: 0, left: 0, width: 0, height: 0, rx: 8, visible: false })
    setTooltip({ top: vh / 2 - 100, left: vw / 2 - TOOLTIP_WIDTH / 2, placement: 'center' })
    setTargetMissing(true)
    setTooltipReady(true)
  }

  const handleNext = () => {
    nextSpotlightStep(staticallySkipped())
  }

  const handlePrev = () => {
    prevSpotlightStep(staticallySkipped())
  }

  // Effect: when the step changes, resolve its visible target, handle smart skipping / empty-state
  // copy, scroll cleanly before revealing, and lock the final highlight + tooltip in one paint.
  let runSeq = 0
  createEffect(() => {
    if (!spotlightActive()) {
      prevStepPage = undefined
      detachActiveTarget()
      return
    }
    const step = currentStep()
    if (!step) return

    const myRun = ++runSeq
    const runStep = stepIdx()
    const isStale = () => myRun !== runSeq || stepIdx() !== runStep || !spotlightActive()

    detachActiveTarget()
    scrollingToTarget = false
    setHighlight({ top: 0, left: 0, width: 0, height: 0, rx: 8, visible: false })
    setTargetMissing(false)
    setActiveTargetEmpty(false)
    setTooltipReady(false)

    // Skip write-only steps immediately on read-only (view-only / totals-only) profiles.
    if (step.writeOnly && activeIsReadOnly()) {
      skipCurrentSpotlightStep(staticallySkipped())
      return
    }

    const crossPage = Boolean(
      step.requiredPage && prevStepPage !== undefined && step.requiredPage !== prevStepPage
    )

    if (!step.targetSelector) {
      const timer = window.setTimeout(() => {
        if (isStale()) return
        prevStepPage = step.requiredPage
        runReposition()
      }, 50)
      onCleanup(() => {
        window.clearTimeout(timer)
      })
      return
    }

    const waitHandle = waitForVisibleTarget(step.targetSelector, step.requiredPage)
    let scrollHandle: { promise: Promise<void>; cancel: () => void } | null = null

    onCleanup(() => {
      waitHandle.cancel()
      scrollHandle?.cancel()
      scrollingToTarget = false
    })

    void waitHandle.promise.then(async ({ el, restricted }) => {
      if (isStale()) return

      if (restricted || (!el && step.skipIfUnavailable)) {
        skipCurrentSpotlightStep(staticallySkipped())
        return
      }

      if (!el) {
        prevStepPage = step.requiredPage
        showTargetMissing()
        return
      }

      const emptyState = isEmptyTourTarget(el)
      if (emptyState && step.skipWhenEmpty) {
        skipCurrentSpotlightStep(staticallySkipped())
        return
      }

      setActiveTargetEmpty(emptyState)
      prevStepPage = step.requiredPage

      const rect = el.getBoundingClientRect()
      const margin = 80
      const atTopOfPage = (window.scrollY || 0) <= 1
      const clippedTop = rect.top < 0 || (!atTopOfPage && rect.top < margin)
      const clippedBottom = rect.bottom > window.innerHeight - margin
      const needsScroll = clippedTop || clippedBottom

      if (needsScroll) {
        const behavior: ScrollBehavior =
          crossPage || prefersReducedMotion() ? ('instant' as ScrollBehavior) : 'smooth'
        scrollingToTarget = true
        try {
          el.scrollIntoView({ behavior, block: revealBlock(rect.height) })
        } catch {
          el.scrollIntoView({ behavior: 'auto', block: revealBlock(rect.height) })
        }
        scrollHandle = waitForScrollSettle(behavior)
        await scrollHandle.promise
        scrollingToTarget = false
        if (isStale()) return
      }

      // Re-verify the target remained mounted during scroll (e.g. a list swapped nodes).
      const liveTarget =
        el.isConnected && isElementVisible(el, step.requiredPage)
          ? el
          : findVisibleTarget(step.targetSelector, step.requiredPage)
      if (!liveTarget) {
        if (step.skipIfUnavailable) {
          skipCurrentSpotlightStep(staticallySkipped())
        } else {
          showTargetMissing()
        }
        return
      }

      attachActiveTarget(liveTarget)
      applyLayout(liveTarget, step)
    })
  })

  // Effect: reposition on resize/scroll (leading-edge rAF throttled, suppressed during programmatic
  // scrollIntoView to prevent mid-scroll flicker).
  createEffect(() => {
    if (!spotlightActive()) return

    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight })
      scheduleReposition()
    }
    const onScroll = () => {
      scheduleReposition()
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, { passive: true })

    onCleanup(() => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll)
      if (repositionRaf) {
        window.cancelAnimationFrame(repositionRaf)
        repositionRaf = 0
      }
      dirtyDuringFrame = false
      detachActiveTarget()
    })
  })

  // Keyboard navigation
  createEffect(() => {
    if (!spotlightActive()) return

    const onKey = (e: KeyboardEvent) => {
      // `includeResting` because ←/→ are exactly the keys a range input and a radio group
      // drive themselves, and the tour overlay does not take focus.
      const action = tourKeyAction(e.key, {
        modifier: e.ctrlKey || e.metaKey || e.altKey,
        editableFocus: isEditableTarget(document.activeElement, { includeResting: true }),
        activatableFocus: isActivatableTarget(document.activeElement),
      })
      if (!action) return
      // preventDefault matters as much as the guard: without it, Enter on the tour's own Next
      // button both activated the button and advanced the step, skipping two at a time.
      e.preventDefault()
      if (action === 'next') handleNext()
      else if (action === 'prev') handlePrev()
      else endSpotlight()
    }
    // Escape ends the tour and nothing else. The tour is drawn over the page (z-index 10000, the
    // dialogs 1000 to 9999), so a dialog, a menu or the command bar open under it stays open for
    // the next Escape. Taken first, as it comes in, and kept from the rest.
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      endSpotlight()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onEscape, true)
    onCleanup(() => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onEscape, true)
    })
  })

  const tooltipStyle = () => {
    const t = tooltip()
    return {
      top: `${t.top}px`,
      left: `${t.left}px`,
      ...(t.width === undefined ? {} : { width: `${t.width}px` }),
    }
  }

  return (
    <Show when={currentStep()}>
      {(step) => (
        <div class={styles.overlay}>
          {/* Backdrop with cutout highlight */}
          <svg class={styles.backdropSvg} viewBox={`0 0 ${viewport().w} ${viewport().h}`}>
            <defs>
              <mask id="spotlight-mask">
                <rect width="100%" height="100%" fill="white" />
                {highlight().visible && (
                  <rect
                    x={highlight().left}
                    y={highlight().top}
                    width={highlight().width}
                    height={highlight().height}
                    rx={highlight().rx}
                    fill="black"
                  />
                )}
              </mask>
            </defs>
            <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)" mask="url(#spotlight-mask)" />
            {/* Border glow around highlight */}
            {highlight().visible && (
              <rect
                x={highlight().left}
                y={highlight().top}
                width={highlight().width}
                height={highlight().height}
                rx={highlight().rx}
                fill="none"
                stroke="var(--primary, #3b82f6)"
                stroke-width="2"
                opacity="0.8"
              />
            )}
          </svg>

          {/* Tooltip. Placement comes out of tooltipStyle(), which computes the position outright,
              so there are no per-placement classes to toggle here. */}
          <div
            ref={tooltipRef}
            // Marks the tour's card for the dialogs under it: focus here keeps its Tab
            // (utils/dialogFocus.ts).
            data-tour-card
            class={styles.tooltip}
            classList={{ [styles.visible]: tooltipReady() }}
            style={tooltipStyle()}
          >
            {targetMissing() && step().targetSelector && (
              <div class={styles.targetMissing}>{TOUR_STEPS.notHere}</div>
            )}

            <div class={styles.stepCounter}>
              {TOUR_STEPS.stepOf({
                step: String(progress().current),
                steps: String(progress().total),
              })}
            </div>

            <h3 class={styles.title}>{stepTitle(step())}</h3>
            <p class={styles.description}>{stepDescription()}</p>

            <div class={styles.actions}>
              <button class={styles.btnGhost} onClick={endSpotlight}>
                {TOUR_STEPS.end}
              </button>
              <div class={styles.navActions}>
                <button class={styles.btnGhost} onClick={handlePrev} disabled={isFirst()}>
                  {TOUR_STEPS.back}
                </button>
                <button class={styles.btnPrimary} onClick={handleNext}>
                  {isLast() ? TOUR_STEPS.finish : TOUR_STEPS.next}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Show>
  )
}

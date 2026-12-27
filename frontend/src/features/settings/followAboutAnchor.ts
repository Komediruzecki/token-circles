/**
 * Scroll to About Token Circles (`#settings?tab=about`) and keep it at the top of the screen while
 * async cards above it finish loading. Stops as soon as the person scrolls (by input, scrollbar or
 * script) or the setup wizard or any modal dialog opens.
 */
import { onboardingOpen } from '../../core/onboardingStore'

const STOP_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

function overlayOpen(): boolean {
  return onboardingOpen() || document.querySelector('[aria-modal="true"]') !== null
}

export function startAboutFollow(): () => void {
  const ac = new AbortController()
  let ro: ResizeObserver | undefined
  let anchoredTop: number | null = null
  let anchoredY = 0
  const about = () => document.querySelector<HTMLElement>('[data-test-id="settings-about"]')

  const stop = () => {
    if (ac.signal.aborted) return
    ac.abort()
    ro?.disconnect()
    clearTimeout(timer)
  }

  const align = () => {
    if (ac.signal.aborted || overlayOpen()) {
      stop()
      return
    }
    const el = about()
    if (!el) return
    el.scrollIntoView?.({ block: 'start', behavior: 'instant' })
    anchoredY = window.scrollY
    anchoredTop = el.getBoundingClientRect().top
  }

  for (const ev of STOP_EVENTS) {
    window.addEventListener(ev, stop, { passive: true, signal: ac.signal })
  }
  window.addEventListener(
    'scroll',
    () => {
      if (anchoredTop === null) return
      const el = about()
      // Stop only when both the page scroll position and About's screen position moved: scroll
      // anchoring moves only the first, and a card growing above About moves only the second.
      const pageMoved = Math.abs(window.scrollY - anchoredY) > 2
      const aboutMoved = el !== null && Math.abs(el.getBoundingClientRect().top - anchoredTop) > 2
      if (pageMoved && aboutMoved) stop()
    },
    { passive: true, signal: ac.signal }
  )

  const timer = setTimeout(stop, 4000)
  queueMicrotask(() => {
    if (ac.signal.aborted) return
    const general = document.querySelector('[data-test-id="settings-section-general"]')
    if (general && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(align)
      ro.observe(general)
    }
    align()
  })

  return stop
}

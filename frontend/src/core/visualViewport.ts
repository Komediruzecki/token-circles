import { createEffect, createMemo, onCleanup } from 'solid-js'
import { usePageShown } from './pageShown'
import { lockDocumentScroll } from './scrollLock'
import type { Accessor } from 'solid-js'

let activeListeners = 0

/**
 * A phone on its side with its keyboard up has less than this left, px: too little for a sheet's head and foot
 * over and under what is asked (formDialog.module.css).
 */
const LOW = 280

function updateVisualViewportMetrics(): void {
  if (typeof window === 'undefined') return
  const vv = window.visualViewport
  const h = vv?.height ?? window.innerHeight
  const top = Math.max(0, Math.round(vv?.offsetTop ?? 0))
  const bottom = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0
  if (h > 0) {
    document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`)
  }
  document.documentElement.style.setProperty('--vvt', `${top}px`)
  document.documentElement.style.setProperty('--vvb', `${bottom}px`)
  // Fingers that zoom in make it lower too, and leave as much room as before.
  document.documentElement.toggleAttribute('data-low-view', h * (vv?.scale ?? 1) < LOW)
}

/**
 * Syncs `--vvh`, `--vvt`, and `--vvb` on `<html>` with `window.visualViewport` while a modal or
 * sheet is open so mobile bottom sheets sit directly above the on-screen keyboard without panning
 * the page behind them. `data-low-view` stands there while hardly anything is left.
 */
export function useVisualViewportHeight(active: Accessor<boolean>): void {
  createEffect(() => {
    if (!active() || typeof window === 'undefined') return
    if (activeListeners === 0) {
      updateVisualViewportMetrics()
      window.visualViewport?.addEventListener('resize', updateVisualViewportMetrics)
      window.visualViewport?.addEventListener('scroll', updateVisualViewportMetrics)
      window.addEventListener('resize', updateVisualViewportMetrics)
    }
    activeListeners += 1
    let released = false
    onCleanup(() => {
      if (released) return
      released = true
      activeListeners = Math.max(0, activeListeners - 1)
      if (activeListeners === 0) {
        window.visualViewport?.removeEventListener('resize', updateVisualViewportMetrics)
        window.visualViewport?.removeEventListener('scroll', updateVisualViewportMetrics)
        window.removeEventListener('resize', updateVisualViewportMetrics)
        document.documentElement.style.removeProperty('--vvh')
        document.documentElement.style.removeProperty('--vvt')
        document.documentElement.style.removeProperty('--vvb')
        document.documentElement.removeAttribute('data-low-view')
      }
    })
  })
}

/**
 * Locks background document scrolling and tracks `visualViewport` height while a modal or bottom
 * sheet is mounted so mobile keyboards never displace the page behind it.
 *
 * Only while its page is on screen: the browser's Back leaves a window open on a page that is hidden,
 * and the page one comes to scrolls. One put into <body> (`Portal`) isn't hidden with its page, and
 * says so with `overPages`.
 */
export function useSheetViewport(
  active: Accessor<boolean>,
  options: { overPages?: boolean } = {}
): void {
  const shown = usePageShown()
  const held = createMemo(() => active() && (options.overPages === true || shown()))
  useVisualViewportHeight(held)
  createEffect(() => {
    if (!held()) return
    onCleanup(lockDocumentScroll())
  })
}

import { createEffect, onCleanup } from 'solid-js'
import { lockDocumentScroll } from './scrollLock'
import type { Accessor } from 'solid-js'

let activeListeners = 0

function updateVisualViewportHeight(): void {
  if (typeof window === 'undefined') return
  const h = window.visualViewport?.height ?? window.innerHeight
  if (h > 0) {
    document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`)
  }
}

/**
 * Syncs `--vvh` on `<html>` with `window.visualViewport.height` while a modal or sheet is open so
 * mobile bottom sheets size to the visible area above the on-screen keyboard.
 */
export function useVisualViewportHeight(active: Accessor<boolean>): void {
  createEffect(() => {
    if (!active() || typeof window === 'undefined') return
    if (activeListeners === 0) {
      updateVisualViewportHeight()
      window.visualViewport?.addEventListener('resize', updateVisualViewportHeight)
      window.addEventListener('resize', updateVisualViewportHeight)
    }
    activeListeners += 1
    let released = false
    onCleanup(() => {
      if (released) return
      released = true
      activeListeners = Math.max(0, activeListeners - 1)
      if (activeListeners === 0) {
        window.visualViewport?.removeEventListener('resize', updateVisualViewportHeight)
        window.removeEventListener('resize', updateVisualViewportHeight)
        document.documentElement.style.removeProperty('--vvh')
      }
    })
  })
}

/**
 * Locks background document scrolling and tracks `visualViewport` height while a modal or bottom
 * sheet is mounted so mobile keyboards never displace the page behind it.
 */
export function useSheetViewport(active: Accessor<boolean>): void {
  useVisualViewportHeight(active)
  createEffect(() => {
    if (!active()) return
    onCleanup(lockDocumentScroll())
  })
}

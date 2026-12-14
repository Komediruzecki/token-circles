import { createSignal, onCleanup, onMount } from 'solid-js'
import type { Accessor } from 'solid-js'

/**
 * Tracks whether a sticky page header is currently pinned so it can fade from a transparent
 * resting state into a subtle top ground gradient without a divider rule.
 */
export function useStickyHeader(getEl: () => HTMLElement | undefined): Accessor<boolean> {
  const [stuck, setStuck] = createSignal(false)

  onMount(() => {
    const el = getEl()
    if (typeof IntersectionObserver === 'undefined' || !el) return
    const top = parseFloat(window.getComputedStyle(el).top)
    const offset = Number.isFinite(top) ? top + 1 : 1
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(entry !== undefined && entry.intersectionRatio < 1)
      },
      { threshold: [1], rootMargin: `-${offset}px 0px 0px 0px` }
    )
    observer.observe(el)
    onCleanup(() => {
      observer.disconnect()
    })
  })

  return stuck
}

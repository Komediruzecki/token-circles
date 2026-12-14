import { createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import type { Accessor } from 'solid-js'

/**
 * Tracks whether a sticky page header is currently pinned so it can fade from a transparent
 * resting state into a subtle top ground gradient without a divider rule.
 *
 * Re-attaches when `enabled()` toggles or the viewport resizes across breakpoints so the
 * IntersectionObserver rootMargin always matches the active `position: sticky` top offset.
 */
export function useStickyHeader(
  getEl: () => HTMLElement | undefined,
  enabled?: Accessor<boolean>
): Accessor<boolean> {
  const [stuck, setStuck] = createSignal(false)
  const [mounted, setMounted] = createSignal(false)
  const [resizeTick, setResizeTick] = createSignal(0)

  onMount(() => {
    setMounted(true)
    if (typeof window === 'undefined') return
    const onResize = () => setResizeTick((n) => n + 1)
    window.addEventListener('resize', onResize, { passive: true })
    onCleanup(() => {
      window.removeEventListener('resize', onResize)
    })
  })

  createEffect(() => {
    if (!mounted()) return
    resizeTick()
    const active = enabled ? enabled() : true
    if (!active) {
      setStuck(false)
      return
    }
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

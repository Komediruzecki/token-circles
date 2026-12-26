import { onCleanup, onMount } from 'solid-js'

/** More than any page is long, and what a browser can still count in. */
const BELOW = 1_000_000

/**
 * Tells a sticky row standing in the page from one held in place at the top.
 *
 * Held, it needs a solid ground, because others scroll under it. In its place that ground would show as
 * a box: the page's own light changes from one end of the screen to the other. So a row standing in the
 * page carries `data-in-flow`, and its stylesheet takes the ground away there. Where the browser cannot
 * tell, no row is marked and every one keeps its ground.
 *
 * `reach` is how far under its place at the top a row already counts as held: a row that comes up under
 * another one held there covers it from the first touch.
 *
 * Returns the `ref` for each row.
 */
export function createFlowMarks(reach = 1): (row: HTMLElement) => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined
  const rows = new Set<HTMLElement>()
  let observer: IntersectionObserver | undefined
  /** How far down a row is held. Every row of one list is held at the same place. */
  let place = 0
  const placeOf = (row: HTMLElement) => parseFloat(window.getComputedStyle(row).top) || 0

  const mark = (entries: IntersectionObserverEntry[]) => {
    // Another setting, made while this page waited behind Settings, can hold the rows lower. Coming
    // back to the page is a change to each row, so that is told here.
    const [first] = rows
    if (first && placeOf(first) !== place) {
      again()
      return
    }
    for (const { target, boundingClientRect, rootBounds } of entries)
      target.toggleAttribute('data-in-flow', boundingClientRect.top >= (rootBounds?.top ?? 0))
  }
  const watch = (row: HTMLElement) => {
    if (!observer) {
      place = placeOf(row)
      observer = new IntersectionObserver(mark, {
        threshold: [0, 1],
        // Everything under that place is watched, also what is below the screen: a row that comes from
        // there to the top in one go, on the way back to a scrolled list, would cross nothing else.
        rootMargin: `${String(-place - reach)}px 0px ${String(BELOW)}px 0px`,
      })
    }
    observer.observe(row)
  }
  // Another width can hold the rows at another place.
  const again = () => {
    observer?.disconnect()
    observer = undefined
    for (const row of rows) watch(row)
  }
  window.addEventListener('resize', again)
  onCleanup(() => {
    window.removeEventListener('resize', again)
    observer?.disconnect()
  })

  return (row) => {
    onMount(() => {
      rows.add(row)
      watch(row)
    })
    onCleanup(() => {
      rows.delete(row)
      observer?.unobserve(row)
    })
  }
}

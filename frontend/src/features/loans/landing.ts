/**
 * Where a press in the loan review leaves focus and the page (LoanReview.tsx, LoanDetail.tsx).
 *
 * Focus always has a place: the row a press answers goes at once, and the history read after it
 * answers again, so focus goes to the first of the press's places still on the page, and goes there
 * again after each answer if it fell to the page meanwhile.
 *
 * The page keeps its place: a Take back brings the review's card back above the schedule, which
 * pushed the page down by its height. Safari does not correct that by itself (Chrome's scroll
 * anchoring does some of it), so the place focus goes to is measured before the press and after
 * each change, and the page scrolls by the difference. The row after the pressed one takes the
 * pressed row's place.
 */

/** What a press leaves to `landing`. */
export interface LandingOptions {
  /** The next row's same button: it takes the pressed row's place. */
  next?: HTMLElement | null
  /** Where else focus can go, in order, read again each time. */
  then: () => readonly (HTMLElement | null | undefined)[]
  /** Scroll so the place focus goes to stays where it was (a Take back). */
  keepPlace?: boolean
}

/**
 * Scrolls `el` to the middle of the screen, smoothly unless the person asked for less motion, and puts
 * focus on it or on `focus` inside it: where "Show" goes.
 */
export function bringIntoView(el: HTMLElement, focus: HTMLElement = el): void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView?.({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  focus.focus({ preventScroll: true })
}

const top = (el: Element) => el.getBoundingClientRect().top

/** Whether focus is nowhere a person can see: on the page itself, or on a node that is gone. */
function focusLost(pressed: HTMLElement | null | undefined): boolean {
  const active = document.activeElement
  return (
    active === null ||
    active === document.body ||
    active === document.documentElement ||
    !active.isConnected ||
    active === pressed
  )
}

/**
 * Measures the press's places now, and answers what to call after each change: it puts focus on
 * the first of them still on the page if focus fell, and with `keepPlace` scrolls it back.
 */
export function landing(
  pressed: HTMLElement | null | undefined,
  options: LandingOptions
): () => void {
  const pressedTop = pressed ? top(pressed) : null
  const tops = new Map<HTMLElement, number>()
  for (const el of options.then()) if (el) tops.set(el, top(el))
  if (options.next && pressedTop !== null) tops.set(options.next, pressedTop)
  // The first call follows the press itself: focus goes to its place whatever had it (Safari
  // leaves a pressed button unfocused). After that only when it fell to the page.
  let first = true
  return () => {
    const target = [options.next, ...options.then()].find(
      (el): el is HTMLElement => !!el && el.isConnected
    )
    if (!target) return
    if (first || focusLost(pressed)) target.focus({ preventScroll: true })
    first = false
    if (!options.keepPlace) return
    const want = tops.get(target)
    if (want === undefined) return
    const moved = top(target) - want
    // The loan's page scrolls as a whole (its table scrolls only sideways).
    if (Math.abs(moved) >= 1) window.scrollBy(0, moved)
  }
}

/**
 * The fold buttons around `el`, innermost first: a year's, then its section's. A list's own fold
 * button is where focus goes when its last row goes.
 */
export function foldsAround(el: HTMLElement | null | undefined): HTMLElement[] {
  const folds: HTMLElement[] = []
  for (let at = el?.closest<HTMLElement>('[data-fold-group]'); at;) {
    const group = at
    // Its own fold button, not one of a group inside it.
    const fold = [...group.querySelectorAll<HTMLElement>('[data-fold]')].find(
      (button) => button.closest('[data-fold-group]') === group
    )
    if (fold && fold !== el) folds.push(fold)
    at = group.parentElement?.closest<HTMLElement>('[data-fold-group]') ?? null
  }
  return folds
}

/** The same button of the row after `button`'s row (`[data-row]`), if there is one. */
export function nextRowButton(button: HTMLElement): HTMLElement | null {
  const row = button.closest<HTMLElement>('[data-row]')
  const id = button.dataset.testId
  if (!row || !id) return null
  for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
    const same = next.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
    if (same) return same
  }
  return null
}

/** How long the place is kept after the answer that knows the press: what else the write moved. */
const LINGER_MS = 1000

/**
 * Settles again whenever the page's height changes, for LINGER_MS: the loan read again after the
 * same write can still move what is above the place (its schedule, the payment line). One at a
 * time: the place of the latest press.
 */
export function lingering(settle: () => void): void {
  stopLingering()
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => {
    settle()
  })
  observer.observe(document.body)
  const timer = setTimeout(stopLingering, LINGER_MS)
  stop = () => {
    observer.disconnect()
    clearTimeout(timer)
  }
}

let stop: (() => void) | null = null

/** A new press keeps its own place: the last one's lingering ends. */
export function stopLingering(): void {
  stop?.()
  stop = null
}

/**
 * The arithmetic of a list that renders only the rows near the screen.
 *
 * Every item has a height: the one measured when it was last on screen, else an estimate. Prefix
 * sums of those heights place every item (`offsetsOf`), so the rows above the rendered ones become
 * one spacer of exactly their height, and the rows below another. Positions are in list
 * coordinates: 0 is the top of the list's first item.
 *
 * Anchoring keeps what the person sees still while heights and items change above it: before a
 * change, note the first few items at the top of the screen and where each starts against it
 * (`anchorsAt`); after it, scroll by however far the first of them still there moved
 * (`anchorShift`), so an anchor that was itself replaced or deleted hands over to the next.
 * Browsers do this natively (CSS scroll anchoring) only for content they can see change, and a
 * spacer that grows by the height of rows that came back is not one of them, so the list does it
 * itself.
 *
 * Pure: no DOM. virtualWindow.ts wires it to the window.
 */

/** offsets[i] is item i's top; offsets[n] is the list's height. */
export function offsetsOf(sizes: ArrayLike<number>): Float64Array {
  const out = new Float64Array(sizes.length + 1)
  for (let i = 0; i < sizes.length; i++) out[i + 1] = out[i]! + Math.max(0, sizes[i]!)
  return out
}

/** The item whose box holds `y`: the first one whose bottom is below it; n past the end. */
export function indexAt(offsets: Float64Array, y: number): number {
  const n = offsets.length - 1
  if (n <= 0) return 0
  if (y < 0) return 0
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (offsets[mid + 1]! <= y) lo = mid + 1
    else hi = mid
  }
  return lo
}

export interface Range {
  /** First item rendered. */
  start: number
  /** One past the last item rendered. */
  end: number
}

/**
 * The items to render for the screen [top, bottom), with `overscan` pixels more on each side.
 *
 * `current` is kept while it still covers the screen with at least half the overscan on each side,
 * so scrolling a few pixels re-renders nothing; it is replaced once the screen nears its edge.
 */
export function rangeFor(
  offsets: Float64Array,
  top: number,
  bottom: number,
  overscan: number,
  current?: Range | null
): Range {
  const n = offsets.length - 1
  if (n <= 0) return { start: 0, end: 0 }
  const start = Math.min(indexAt(offsets, top - overscan), n)
  const end = Math.min(n, indexAt(offsets, bottom + overscan) + 1)
  if (current && current.end <= n) {
    const needStart = indexAt(offsets, top - overscan / 2)
    const needEnd = Math.min(n, indexAt(offsets, bottom + overscan / 2) + 1)
    const wanted = end - start
    if (
      current.start <= needStart &&
      current.end >= needEnd &&
      current.end - current.start <= wanted * 2 + 4
    ) {
      return current
    }
  }
  return { start, end: Math.max(start, end) }
}

export interface Anchor {
  key: string
  /** How far below the item's top the screen's top line is. */
  delta: number
}

/**
 * The items at the screen's top line, first one first, each with how far into it the line falls.
 * More than one, so a change that removes the first can still keep the screen still by the next.
 */
export function anchorsAt(
  offsets: Float64Array,
  keyAt: (index: number) => string,
  top: number,
  count = 4
): Anchor[] {
  const n = offsets.length - 1
  const out: Anchor[] = []
  for (let i = indexAt(offsets, Math.max(0, top)); i < n && out.length < count; i++) {
    out.push({ key: keyAt(i), delta: top - offsets[i]! })
  }
  return out
}

/**
 * How far to scroll so the first anchor still in the list sits where it sat. 0 when none of them
 * is left, or nothing moved.
 */
export function anchorShift(
  offsets: Float64Array,
  indexOf: (key: string) => number,
  anchors: readonly Anchor[],
  top: number
): number {
  for (const anchor of anchors) {
    const i = indexOf(anchor.key)
    if (i < 0 || i >= offsets.length - 1) continue
    return offsets[i]! + anchor.delta - top
  }
  return 0
}

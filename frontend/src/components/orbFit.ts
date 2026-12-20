/**
 * Fitting the quick entry's orb (GuidedOrbit): the step's question, the amount and the step count
 * stack in the middle of a ring, and every corner of every line has to sit inside the ring's inner
 * edge with room to spare. A ring is narrowest at the top and bottom, so a line's width is only half the question:
 * how far it sits from the centre matters as much.
 *
 * The amount steps down the type ramp until it fits the ring as drawn. When even the smallest size
 * does not fit (a long amount, or text the browser draws larger than asked), the ring grows to fit
 * instead: the text never shrinks below the 12 px floor and never runs into the ring.
 */

/** A line of text as laid out: its box, in CSS px. Lines are centred horizontally. */
export interface Line {
  width: number
  height: number
}

/**
 * The radius of the smallest circle, centred on a stack of centred lines, that holds every
 * corner of every line. The stack itself is centred vertically, `gap` px between lines.
 */
export function stackRadius(lines: readonly Line[], gap: number): number {
  if (lines.length === 0) return 0
  const total = lines.reduce((sum, l) => sum + l.height, 0) + gap * (lines.length - 1)
  let top = -total / 2
  let radius = 0
  for (const line of lines) {
    const bottom = top + line.height
    const farY = Math.max(Math.abs(top), Math.abs(bottom))
    radius = Math.max(radius, Math.hypot(line.width / 2, farY))
    top = bottom + gap
  }
  return radius
}

export interface OrbFitInput {
  /** The amount line's width and height per px of font size, as measured. */
  amountPerPx: Line
  /**
   * The amount line as measured at each of `amountSizes`, when it was: used instead of
   * `amountPerPx`. Text does not scale linearly with its size (glyph advances snap to whole px), so
   * a line measured at 20 px and scaled to 12 px can come out narrower than it is drawn at 12 px.
   */
  amountAt?: (px: number) => Line
  /** Font sizes the amount may take, largest first. The last is the floor. */
  amountSizes: readonly number[]
  /** The lines over the amount and under it, as measured: they keep their size. */
  above: readonly Line[]
  below: readonly Line[]
  /** Space between lines, px. */
  gap: number
  /** Space every corner keeps from the ring's inner edge, px. */
  clear: number
  /** The inner radius of the ring at its usual size, px. */
  baseInner: number
}

export interface OrbFit {
  /** The amount's font size, px. */
  amountPx: number
  /** The ring's inner radius: `baseInner`, or larger when the text needs it. */
  inner: number
}

/** The largest amount size that fits the usual ring, or the floor size in a ring grown to fit. */
export function fitOrb(input: OrbFitInput): OrbFit {
  const { amountPerPx, amountAt, amountSizes, above, below, gap, clear, baseInner } = input
  const amountLine = (px: number): Line =>
    amountAt?.(px) ?? { width: amountPerPx.width * px, height: amountPerPx.height * px }
  const need = (px: number) => stackRadius([...above, amountLine(px), ...below], gap) + clear
  for (const px of amountSizes) {
    if (need(px) <= baseInner) return { amountPx: px, inner: baseInner }
  }
  const floor = amountSizes[amountSizes.length - 1]
  return { amountPx: floor, inner: Math.max(baseInner, Math.ceil(need(floor))) }
}

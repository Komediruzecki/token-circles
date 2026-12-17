/**
 * Where the add button's chips sit (brand redesign).
 *
 * The chips lie on a quarter orbit round the button, from straight above it to its left: 0 and 90
 * degrees for two, 0, 45 and 90 for three. A chip is a disc with a glyph and, to its left, a pill
 * with the label, whose right end runs in under the disc. One radius per input type: the smallest
 * that leaves PILL_TO_DISC between any pill and the next chip's disc, whatever the label's length.
 * The unit tests check that it also keeps every label in the table SCREEN_EDGE from the edge of a
 * 390 px phone, and that no chip touches another or the button.
 *
 * A narrower phone has less room left of the button. When a label would not fit there, the fan
 * stands its chips in a column straight above the button instead (fanLayout), so every label
 * has the width of the screen and none is cut short.
 *
 * Every number the fan is drawn from is here, so the look can be tuned in one place. Positions are
 * relative to the button's centre, x to the right and y down, as the screen has them.
 */

/** A mouse gets the smaller chips; touch, a coarse pointer or a screen 768 px wide or less, the bigger. */
export type FanInput = 'mouse' | 'touch'

/**
 * What sits behind the open fan. `soft-focus`: the page dimmed evenly and out of focus round the
 * fan. `dim`: the even dimming alone.
 */
export type OrbitAddBackdrop = 'soft-focus' | 'dim'

export const ORBIT_ADD = {
  /** Disc diameter and pill height of a chip. */
  chip: {
    mouse: { disc: 40, pill: 32 },
    touch: { disc: 48, pill: 40 },
  },
  /** The pill: text starts this far in, ends this far before the disc, inside a 1 px edge. */
  pillPadStart: 16,
  pillTextToDisc: 12,
  pillBorder: 1,
  /** The "T" keycap on Add transaction, mouse layouts only: its width and the gap before it. */
  keycap: { width: 20, gap: 10 },
  /** At least this much between a pill and the next chip's disc. */
  pillToDisc: 8,
  /** At least this much between a label and the screen's left edge, on a 390 px phone. */
  screenEdge: 12,
  /** The button as a 390 px phone draws it (Layout.module.css: --fab-size and --fab-offset). */
  phone: { width: 390, buttonSize: 52, buttonOffset: 16 },
  /** The light round the resting button. The lane beside the page keeps clear of it too. */
  halo: 6,
  /** How far the orbit line runs past each end chip before it has faded out, in degrees. */
  lineOvershoot: 12,
  /** The dots on the resting button, one per chip, centred on its rim. */
  satellites: { show: true, size: 5, outline: 1.5 },
  /**
   * Behind the open fan the page is dimmed evenly, the fan's area included. With `soft-focus` it
   * is also out of focus round the fan, which adds no darkness of its own; with `dim` it is the
   * dimming alone. This line picks between the two. With less transparency asked for, or where
   * the browser cannot blur what is behind an element, soft focus is the dimming alone
   * (OrbitAdd.module.css).
   */
  backdrop: 'soft-focus' as OrbitAddBackdrop,
  /**
   * The soft focus, on an ellipse with the fan's box's proportions through the box's far corner,
   * `margin` out from every chip and the button. Up to `flat` times that corner's distance it is at
   * its strongest; from there it eases out, `steps` stops on a curve with no kink at either end,
   * to nothing at `reach` times the distance. How strong it is is the look's (OrbitAdd.module.css).
   */
  softFocus: { margin: 8, flat: 1, reach: 1.6, steps: 20 },
} as const

/** The chips' angles from straight above the button, round to its left, in degrees. */
export function chipAngles(count: number): readonly number[] {
  if (count === 2) return [0, 90]
  if (count === 3) return [0, 45, 90]
  throw new Error(`orbitAddGeometry: a fan holds two or three chips, not ${count}`)
}

const rad = (deg: number) => (deg * Math.PI) / 180

/** sin and cos of a chip's angle, rounded so the styles they go into stay short. */
export function chipTrig(angle: number): { sin: number; cos: number } {
  const round = (n: number) => Math.round(n * 10000) / 10000
  return { sin: round(Math.sin(rad(angle))), cos: round(Math.cos(rad(angle))) }
}

/**
 * The radius for an input type: the smallest whole number of pixels that leaves `pillToDisc`
 * between each chip's pill and the next chip's disc, for two chips and for three.
 *
 * The next chip sits lower and further left, so a pill long enough to reach over its disc leaves
 * only the vertical gap, R (cos a - cos b) - pill / 2 - disc / 2; a shorter pill leaves more.
 */
export function fanRadius(input: FanInput): number {
  const { disc, pill } = ORBIT_ADD.chip[input]
  let radius = 0
  for (const count of [2, 3]) {
    const angles = chipAngles(count)
    for (let i = 0; i + 1 < angles.length; i++) {
      const drop = Math.cos(rad(angles[i])) - Math.cos(rad(angles[i + 1]))
      radius = Math.max(radius, (ORBIT_ADD.pillToDisc + pill / 2 + disc / 2) / drop)
    }
  }
  return Math.ceil(radius - 1e-9)
}

/** How wide a chip's pill is, for a label of `textWidth` pixels. */
export function pillWidth(textWidth: number, input: FanInput, keycap: boolean): number {
  const { disc } = ORBIT_ADD.chip[input]
  const cap = keycap && input === 'mouse' ? ORBIT_ADD.keycap.width + ORBIT_ADD.keycap.gap : 0
  return (
    ORBIT_ADD.pillBorder * 2 +
    ORBIT_ADD.pillPadStart +
    textWidth +
    cap +
    disc / 2 +
    ORBIT_ADD.pillTextToDisc
  )
}

export interface Circle {
  kind: 'circle'
  x: number
  y: number
  r: number
}
export interface Rect {
  kind: 'rect'
  left: number
  top: number
  right: number
  bottom: number
}
export type Shape = Circle | Rect

/** One chip as drawn: its disc and its pill, relative to the button's centre. */
export interface ChipShape {
  angle: number
  disc: Circle
  pill: Rect
}

/**
 * The chips of a fan, from the pill widths of its labels, top chip first. The pill's right end
 * is at the disc's centre: it runs in under the disc by half the disc.
 */
export function fanChips(
  pillWidths: readonly number[],
  input: FanInput,
  radius = fanRadius(input)
): ChipShape[] {
  const { disc, pill } = ORBIT_ADD.chip[input]
  const angles = chipAngles(pillWidths.length)
  return pillWidths.map((width, i) => {
    const x = -radius * Math.sin(rad(angles[i]))
    const y = -radius * Math.cos(rad(angles[i]))
    return {
      angle: angles[i],
      disc: { kind: 'circle', x, y, r: disc / 2 },
      pill: { kind: 'rect', left: x - width, top: y - pill / 2, right: x, bottom: y + pill / 2 },
    }
  })
}

/** The gap between two shapes: negative when they overlap. */
export function gapBetween(a: Shape, b: Shape): number {
  if (a.kind === 'circle' && b.kind === 'circle') {
    return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r
  }
  if (a.kind === 'rect' && b.kind === 'rect') {
    const dx = Math.max(a.left - b.right, b.left - a.right, 0)
    const dy = Math.max(a.top - b.bottom, b.top - a.bottom, 0)
    if (dx === 0 && dy === 0) {
      return -Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top)
    }
    return Math.hypot(dx, dy)
  }
  const circle = (a.kind === 'circle' ? a : b) as Circle
  const rect = (a.kind === 'rect' ? a : b) as Rect
  const nx = Math.min(Math.max(circle.x, rect.left), rect.right)
  const ny = Math.min(Math.max(circle.y, rect.top), rect.bottom)
  return Math.hypot(circle.x - nx, circle.y - ny) - circle.r
}

/**
 * How the fan stands its chips: on the quarter orbit, or in a column straight above the button
 * when a label would not fit left of it on the orbit.
 */
export type FanLayout = 'orbit' | 'column'

/**
 * The column's chips: discs straight above the button, the lowest `pillToDisc` clear of the
 * button's halo, each next one a disc and `pillToDisc` higher. Distances from the button's
 * centre, top chip first, as the orbit lists them.
 */
export function columnDistances(count: number, input: FanInput, buttonSize: number): number[] {
  const { disc, pill } = ORBIT_ADD.chip[input]
  const lowest = buttonShape(buttonSize).r + ORBIT_ADD.pillToDisc + disc / 2
  const pitch = Math.max(disc, pill / 2 + disc / 2) + ORBIT_ADD.pillToDisc
  return Array.from({ length: count }, (_, i) => lowest + (count - 1 - i) * pitch)
}

/** The column's chips as drawn, top first, in the same shapes as fanChips gives. */
export function columnChips(
  pillWidths: readonly number[],
  input: FanInput,
  buttonSize: number
): ChipShape[] {
  const { disc, pill } = ORBIT_ADD.chip[input]
  const distances = columnDistances(pillWidths.length, input, buttonSize)
  return pillWidths.map((width, i) => {
    const y = -distances[i]
    return {
      angle: 0,
      disc: { kind: 'circle', x: 0, y, r: disc / 2 },
      pill: { kind: 'rect', left: -width, top: y - pill / 2, right: 0, bottom: y + pill / 2 },
    }
  })
}

/**
 * The orbit while every label fits left of the button with `screenEdge` to spare, the column
 * once one would not. `centreX` is the button's centre from the screen's left edge, and the
 * widths are the pills' full widths, before any ellipsis.
 */
export function fanLayout(
  pillWidths: readonly number[],
  input: FanInput,
  centreX: number,
  radius = fanRadius(input)
): FanLayout {
  const fits = fanChips(pillWidths, input, radius).every(
    (chip) => centreX + chip.pill.left >= ORBIT_ADD.screenEdge
  )
  return fits ? 'orbit' : 'column'
}

/** The button with its halo, as a circle at the centre. */
export function buttonShape(buttonSize: number): Circle {
  return { kind: 'circle', x: 0, y: 0, r: buttonSize / 2 + ORBIT_ADD.halo }
}

/**
 * The box the fan covers, relative to the button's centre: every chip, and the button with its
 * halo. The soft focus behind the fan is at its strongest over this box.
 */
export function fanBox(chips: readonly ChipShape[], buttonSize: number) {
  const button = buttonShape(buttonSize)
  let left = -button.r
  let top = -button.r
  for (const chip of chips) {
    left = Math.min(left, chip.pill.left, chip.disc.x - chip.disc.r)
    top = Math.min(top, chip.pill.top, chip.disc.y - chip.disc.r)
  }
  return { left, top, right: button.r, bottom: button.r }
}

/**
 * The soft focus's half-axes, out to where it has eased out to nothing: the ellipse through the
 * fan's box's far corner, with the margin, scaled by `reach`. `box` is relative to the button's
 * centre, as `fanBox` gives it.
 */
export function softFocusAxes(box: { left: number; top: number }): { x: number; y: number } {
  const { margin, reach } = ORBIT_ADD.softFocus
  return {
    x: Math.round((margin - box.left) * Math.SQRT2 * reach),
    y: Math.round((margin - box.top) * Math.SQRT2 * reach),
  }
}

/** From 0 to 1 with no slope at either end, and no change of slope either. */
const easeOut = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/**
 * The soft focus's stops from the button out: `at`, how far along the half-axes (0 to 1), and
 * `strength`, from 1 (at its strongest) to 0 (the page in focus).
 */
export function softFocusStops(): readonly { at: number; strength: number }[] {
  const { flat, reach, steps } = ORBIT_ADD.softFocus
  const start = flat / reach
  const stops = [{ at: 0, strength: 1 }]
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    stops.push({ at: start + (1 - start) * t, strength: 1 - easeOut(t) })
  }
  return stops
}

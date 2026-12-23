/**
 * The seven circles as one drawing: every circle starts at the same point, so each holds the ones
 * before it. A finished circle is four lines, thick to thin and wider apart inwards, the way an
 * engraver shades; the one being made fills with fine lines as far as it has come; the ones to come
 * are a hairline. Geometry only: Growth.tsx draws it.
 */
import type { PathCircle } from '../../../../shared/guidance/path'

/** A line of the drawing: a whole circle by its radius, or one that stops beside the words. */
export interface GrowthLine {
  r?: number
  d?: string
  width?: number
  edge?: boolean
}

export interface GrowthRing {
  circle: number
  lines: GrowthLine[]
  /** Where the circle's words stand: the box from its top to the next circle's, in px. */
  label: { top: number; height: number; pad: number; width: number }
  /** The amount in the circle being made, small enough to fit across it; null for the CSS size. */
  figurePx: number | null
}

export interface GrowthDrawing {
  width: number
  height: number
  /** The centre line, and the point the circles share. */
  x: number
  base: number
  rings: GrowthRing[]
}

/** How finely the circle being made is filled: a line for each 24th of the way. */
const STEPS = 24
/** The lines inside a finished circle's edge: how far in, and how thick. */
export const INNER: readonly (readonly [number, number])[] = [
  [2.2, 1],
  [4.8, 0.7],
  [8, 0.45],
]
/**
 * How much taller each circle is than the one before it, and where its words start, by state. With
 * four finished the fifth is 378 wide: a phone's width less a little air.
 */
const ROOM = {
  reached: [
    [106, 40],
    [66, 32],
    [54, 20],
    [49, 16],
    [49, 16],
    [49, 16],
    [49, 16],
  ],
  current: [
    [178, 52],
    [124, 22],
    [112, 16],
    [106, 14],
    [103, 12],
    [103, 12],
    [103, 12],
  ],
  later: [
    [106, 40],
    [44, 15],
    [44, 14],
    [44, 14],
    [44, 14],
    [44, 14],
    [44, 14],
  ],
} as const
/** The words of the circle being made: its name, the amount and the share. */
const WORDS = 62
/** The amount's size in Growth.module.css, and about how wide one of its characters is. */
const FIGURE_PX = { phone: 31, wide: 42 }
const FIGURE_CHAR = 0.55
const SMALLEST_FIGURE = 19

const n2 = (v: number): number => Math.round(v * 100) / 100

/** How wide a circle of `dia` is, `up` above the point it starts from. */
const across = (dia: number, up: number): number => 2 * Math.sqrt(Math.max(0, up * (dia - up)))

export type GrowthSize = 'phone' | 'wide'

/** A phone's drawing is a little larger on a wider phone, and never smaller than its words need. */
const scaleFor = (size: GrowthSize, width: number): number =>
  size === 'wide' ? 1.32 : width < 370 ? 1 : Math.min(1.12, (width - 12) / 378)

/**
 * `text` is how much larger the browser draws the words than the CSS asks (1 at the usual size, 2
 * for a phone set to 200%): the circles grow with them, so no words lie over the next circle's.
 */
export function growthOf(
  circles: readonly PathCircle[],
  { size, width, text = 1 }: { size: GrowthSize; width: number; text?: number }
): GrowthDrawing {
  const k = scaleFor(size, width) * text
  let sum = 0
  const sizes = circles.map((c, i) => {
    const [tall, room] = ROOM[c.state][i]
    // The first circle's words move up to make room for its months.
    const pad = c.state === 'current' && (c.months ?? 0) > 3 ? 38 : room
    sum += tall * k
    return { dia: sum, pad: pad * k }
  })
  const W = Math.ceil(sum) + 4
  const H = Math.ceil(sum) + 3
  const x = W / 2
  const base = H - 1.5
  /** A circle that stops on both sides of the words, on two rays from the point they all share. */
  const open = (dia: number, ray: number): string => {
    const dx = dia * Math.cos(ray) * Math.sin(ray)
    const up = dia * Math.cos(ray) ** 2
    const r = n2(dia / 2)
    return `M${n2(x + dx)} ${n2(base - up)}A${r} ${r} 0 1 1 ${n2(x - dx)} ${n2(base - up)}`
  }
  const rings = circles.map((c, i): GrowthRing => {
    const { dia, pad } = sizes[i]
    const inside = i > 0 ? sizes[i - 1].dia : 0
    const top = base - dia
    const next = i > 0 ? base - inside : base - 6
    const label = {
      top: n2(top),
      height: n2(next - top),
      pad: n2(pad),
      width: n2(Math.min(dia * 0.86, 300 * k, text > 1 ? width : Infinity)),
    }
    const lines: GrowthLine[] = [{ r: n2(dia / 2), edge: true }]
    let figurePx: number | null = null
    if (c.state === 'reached') {
      const thicker = size === 'wide' ? 1.2 : 1
      for (const [gap, thick] of INNER) {
        lines.push({ r: n2((dia - gap * k) / 2), width: n2(thick * thicker) })
      }
    }
    if (c.state === 'current') {
      const wordsScale = size === 'wide' ? k : text
      // The height the words begin at, from the point below.
      const words = dia - pad - WORDS * wordsScale - 1
      const long = (c.at?.length ?? 0) * FIGURE_CHAR
      const room = Math.min(across(dia, dia - pad - 48 * wordsScale), width) - 24
      if (long * FIGURE_PX[size] * text > room) {
        figurePx = Math.max(SMALLEST_FIGURE, Math.floor(room / long / text))
      }
      const amount = (long * (figurePx ?? FIGURE_PX[size]) * text) / 2 + 10
      const ray = Math.atan(Math.max((i > 0 ? 74 : 70) * k, amount) / words)
      const steps = c.months === null ? STEPS : 12
      const from = i > 0 ? inside : 14 * k
      const drawn = c.months ?? Math.floor((c.measure ?? 0) * steps + 1e-9)
      for (let j = 1; j <= drawn; j++) {
        const at = from + ((dia - from) * j) / steps
        if (at >= dia - 1) continue
        lines.push(at < words ? { r: n2(at / 2) } : { d: open(at, ray) })
      }
    }
    return { circle: c.circle, lines, label, figurePx }
  })
  return { width: W, height: H, x: n2(x), base, rings }
}

/** About how wide one character of a circle's small print is. */
const SMALL_CHAR = { phone: 6.3, wide: 7.4 }

/**
 * What a reached circle took, as much of it as fits across: "€881 left a month", else
 * "€881 left", else nothing. The circle's own sheet always says it whole. `text` as in `growthOf`.
 */
export function tookThatFits(
  took: string | null,
  ring: GrowthRing,
  size: GrowthSize,
  text = 1
): string | null {
  if (took === null) return null
  const room = ring.label.width - 8
  const fits = (words: string): boolean => words.length * SMALL_CHAR[size] * text <= room
  if (fits(took)) return took
  const short = took.replace(/ (?:a month|put by|in reach|reached)$/, '')
  return fits(short) ? short : null
}

/** Older finished circles are a little deeper, the newest is the freshest. */
export const toneOf = (i: number, done: number): string =>
  `color-mix(in oklab, var(--old), var(--new) ${done > 1 ? Math.round((i / (done - 1)) * 100) : 100}%)`

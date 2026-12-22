/**
 * The seven circles as seven rings, each through the next: the row that says how many are reached,
 * and the pager of a circle's sheet. A ring is a band of parallel lines, and where it passes over
 * another it leaves a gap around itself. Geometry only: Chain.tsx draws it.
 *
 * The ones to come lie underneath, then the one being made, then the finished ones, each over the
 * one before. Below the line between a pair the earlier ring is drawn once more, on top: that links
 * them. The rings overlap far enough for that line to run clear of both bands.
 */
import type { PathCircle } from '../../../../shared/guidance/path'

export interface ChainSize {
  /** A ring across, and how far the next one starts after it. */
  ring: number
  step: number
  /** How thick a ring's band is, how many lines make it, and the gap it leaves around itself. */
  band: number
  lines: number
  gap: number
}

export const ROW: ChainSize = { ring: 34, step: 22, band: 4.4, lines: 3, gap: 1.6 }
export const PAGER: ChainSize = { ring: 62, step: 45, band: 5, lines: 3, gap: 1.6 }

export interface ChainPiece {
  /** The ring's place, from 0. */
  i: number
  /** Drawn only inside this box: x, y, width, height. */
  clip: readonly [number, number, number, number] | null
}

export interface ChainDrawing {
  width: number
  height: number
  /** The rings to draw, first to last. */
  pieces: ChainPiece[]
}

type State = PathCircle['state']
const RANK: Record<State, number> = { later: 0, current: 1, reached: 2 }

export const outerRadius = (size: ChainSize): number => size.ring / 2 - 0.6
export const centreOf = (size: ChainSize, i: number): number => size.ring / 2 + i * size.step

export function chainOf(states: readonly State[], size: ChainSize): ChainDrawing {
  const R = outerRadius(size)
  const y = size.ring / 2
  const done = states.filter((s) => s === 'reached').length
  const pieces: ChainPiece[] = states
    .map((_, i) => i)
    .sort((a, b) => RANK[states[a]] - RANK[states[b]] || a - b)
    .map((i) => ({ i, clip: null }))
  for (let i = 0; i < done - 1; i++) {
    pieces.push({ i, clip: [centreOf(size, i), y, size.step, R + 2] })
  }
  // The ring being made hangs in the last finished one.
  if (done > 0 && states[done] === 'current') {
    pieces.push({ i: done, clip: [centreOf(size, done) - size.step, y, size.step, R + 2] })
  }
  return { width: size.ring + 6 * size.step, height: size.ring, pieces }
}

/** The radii of a ring's lines, outermost first. */
export function radiiOf(size: ChainSize): number[] {
  const R = outerRadius(size)
  return Array.from(
    { length: size.lines },
    (_, j) => Math.round((R - (size.band * j) / (size.lines - 1)) * 100) / 100
  )
}

/** The part of a ring that is made, from twelve o'clock: its lines and its two ends. */
export function madeOf(
  size: ChainSize,
  i: number,
  share: number
): { arcs: string[]; ends: string } {
  const R = outerRadius(size)
  const [x, y] = [centreOf(size, i), size.ring / 2]
  const angle = Math.min(0.9999, share) * Math.PI * 2
  const n = (v: number): number => Math.round(v * 100) / 100
  const at = (r: number, a: number): string => `${n(x + r * Math.sin(a))} ${n(y - r * Math.cos(a))}`
  const big = share > 0.5 ? 1 : 0
  const radii = radiiOf(size)
  const inner = radii[radii.length - 1]
  return {
    arcs: radii.map((r) => `M${at(r, 0)}A${r} ${r} 0 ${big} 1 ${at(r, angle)}`),
    ends: `M${at(inner, 0)}L${at(R, 0)}M${at(inner, angle)}L${at(R, angle)}`,
  }
}

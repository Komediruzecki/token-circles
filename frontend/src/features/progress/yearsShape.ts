/**
 * What every year kept, as one line drawn like the circles: a curve through each year's own point
 * that never swings past one (Fritsch and Carlson), on the line of zero. Geometry only.
 */
import { INNER } from './growthShape'

export interface YearsDrawing {
  width: number
  height: number
  /** The line of zero, from the top. */
  zero: number
  /** A year lost money, so part of the line runs under zero. */
  below: boolean
  strokes: { d: string; width: number }[]
  /** Where each year's point is: across in percent, down in px. */
  points: { left: number; top: number }[]
}

const n2 = (v: number): number => Math.round(v * 100) / 100

export function yearsLine(kept: readonly number[], width: number, height: number): YearsDrawing {
  const n = kept.length
  const low = Math.min(0, ...kept)
  const high = Math.max(0, ...kept)
  // Nothing kept and nothing lost: a flat line, on zero.
  const range = high - low || 1
  const x = (i: number): number => (n > 1 ? (i / (n - 1)) * width : width)
  const y = (v: number): number => 2 + (1 - (v - low) / range) * (height - 4)
  const slope = kept.slice(1).map((v, i) => v - kept[i])
  const lean = kept.map((_, i) => {
    if (n < 2) return 0
    if (i === 0) return slope[0]
    if (i === n - 1) return slope[n - 2]
    const [a, b] = [slope[i - 1], slope[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  const third = n > 1 ? width / (n - 1) / 3 : 0
  const at = (across: number, value: number, gap: number): string =>
    `${n2(across)} ${n2(y(value) + gap)}`
  const line = (gap: number): string =>
    kept
      .map((v, i) => {
        if (i === 0) return `M${at(x(0), v, gap)}`
        const leaving = at(x(i - 1) + third, kept[i - 1] + lean[i - 1] / 3, gap)
        return `C${leaving} ${at(x(i) - third, v - lean[i] / 3, gap)} ${at(x(i), v, gap)}`
      })
      .join('')
  return {
    width,
    height,
    zero: n2(y(0)),
    below: low < 0,
    strokes: [[0, 1.7] as const, ...INNER].map(([gap, thick]) => ({ d: line(gap), width: thick })),
    points: kept.map((v, i) => ({ left: n2((x(i) / width) * 100), top: n2(y(v)) })),
  }
}

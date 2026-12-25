/**
 * The strings the app's charts are drawn with: thin upright lines, as on a harp, whose length is an
 * amount. Under two lines the lit part of a string is what income left over, and a dashed one is what
 * was missing; under one line they hang from it and fade; a bar is a bundle of them.
 */

export type StringKind =
  /** What went out: the page's ink, faint. */
  | 'spent'
  /** What was left, or simply the amount: the lit part. */
  | 'kept'
  /** Hangs from a line and fades out before the axis, which may not start at zero. */
  | 'hung'
  /** What was missing: dashed, in the colour of an expense. */
  | 'short'
  /** Below zero, or below the other line, where that is no loss: dashed, in the page's ink. */
  | 'below'

export interface ChartString {
  x: number
  top: number
  bottom: number
  kind: StringKind
  /** The y it grows from as the chart draws. */
  from: number
  /** How far along the chart it stands, 0 to 1. */
  at: number
  /** The point of the series nearest to it. */
  index: number
}

/** A single point has no width of its own: its strings stand this far to either side. */
const ALONE = 40

const between = (a: number, b: number, t: number) => a + (b - a) * t

/** Where the strings stand, and between which two points of the series each one is. */
function places(xs: readonly number[], gap: number) {
  if (xs.length === 0) return []
  const alone = xs.length === 1
  const from = alone ? xs[0]! - ALONE : xs[0]!
  const to = alone ? xs[0]! + ALONE : xs[xs.length - 1]!
  const count = Math.max(1, Math.round((to - from) / gap))
  return Array.from({ length: count + 1 }, (_, k) => {
    const at = k / count
    const p = alone ? 0 : at * (xs.length - 1)
    const i = Math.min(xs.length - 1, Math.floor(p))
    return {
      x: between(from, to, at),
      at,
      i,
      j: Math.min(xs.length - 1, i + 1),
      t: p - i,
      index: Math.round(p),
    }
  })
}

/** Shorter than this, in px, a part of a string is not drawn. */
const LEAST = 0.5

/**
 * Income over expenses: each string is as long as the larger of the two. `inY` and `outY` are the two
 * lines' y at every x, evenly spaced, and `base` is zero's.
 */
export function stringsOfTwo(
  xs: readonly number[],
  inY: readonly number[],
  outY: readonly number[],
  base: number,
  gap: number
): ChartString[] {
  return places(xs, gap).flatMap(({ x, at, i, j, t, index }) => {
    const income = between(inY[i]!, inY[j]!, t)
    const spent = between(outY[i]!, outY[j]!, t)
    const paid = Math.max(income, spent)
    const strings: ChartString[] = []
    if (base - paid > LEAST)
      strings.push({ x, at, index, top: paid, bottom: base, from: base, kind: 'spent' })
    if (spent - income > LEAST)
      strings.push({ x, at, index, top: income, bottom: spent, from: spent, kind: 'kept' })
    else if (income - spent > LEAST)
      strings.push({ x, at, index, top: spent, bottom: income, from: income, kind: 'short' })
    return strings
  })
}

/** What parts two lines: lit where the first is the better one, dashed where the second is. */
export function stringsBetween(
  xs: readonly number[],
  firstY: readonly number[],
  secondY: readonly number[],
  gap: number,
  better: 'higher' | 'lower'
): ChartString[] {
  return places(xs, gap).flatMap(({ x, at, i, j, t, index }): ChartString[] => {
    const first = between(firstY[i]!, firstY[j]!, t)
    const second = between(secondY[i]!, secondY[j]!, t)
    if (Math.abs(first - second) <= LEAST) return []
    return [
      {
        x,
        at,
        index,
        top: Math.min(first, second),
        bottom: Math.max(first, second),
        from: second,
        kind: first < second === (better === 'higher') ? 'kept' : 'below',
      },
    ]
  })
}

/**
 * One line, with strings that hang from it. They reach `reach` px down at most and never past `floor`.
 * Where the axis crosses zero they stop there, and below it they hang from zero, dashed.
 */
export function stringsOfOne(
  xs: readonly number[],
  ys: readonly number[],
  gap: number,
  { reach, floor, zero }: { reach: number; floor: number; zero?: number }
): ChartString[] {
  return places(xs, gap).flatMap(({ x, at, i, j, t, index }): ChartString[] => {
    const y = between(ys[i]!, ys[j]!, t)
    if (zero !== undefined && y > zero)
      return y - zero > LEAST
        ? [{ x, at, index, top: zero, bottom: y, from: zero, kind: 'below' }]
        : []
    const bottom = Math.min(zero ?? floor, y + reach)
    return bottom - y > LEAST ? [{ x, at, index, top: y, bottom, from: y, kind: 'hung' }] : []
  })
}

/** A bar as a bundle of strings, from `base` to `y`: three or more, fewer where it is thin. */
export function stringsOfBar(
  index: number,
  count: number,
  left: number,
  width: number,
  y: number,
  base: number,
  kind: StringKind
): ChartString[] {
  if (Math.abs(y - base) <= LEAST) return []
  const strings = width >= 8 ? Math.max(3, Math.round(width / 5) + 1) : width >= 5 ? 2 : 1
  return Array.from({ length: strings }, (_, k) => ({
    x: strings === 1 ? left + width / 2 : left + (width * k) / (strings - 1),
    top: Math.min(y, base),
    bottom: Math.max(y, base),
    from: base,
    kind,
    index,
    at: (index + k / strings) / Math.max(1, count),
  }))
}

/** Straight segments through the points. */
export const linePath = (xs: readonly number[], ys: readonly number[]): string =>
  xs.length === 1
    ? `M ${(xs[0]! - ALONE).toFixed(1)} ${ys[0]!.toFixed(1)} L ${(xs[0]! + ALONE).toFixed(1)} ${ys[0]!.toFixed(1)}`
    : xs.map((x, i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${ys[i]!.toFixed(1)}`).join(' ')

/**
 * A badge's engraving, as on a banknote: strands of lace crossing each other around the badge's own
 * mark, in a square of 300 with its middle at 150. Progress and a shared badge draw the same one.
 * The band sets its petals (6, 8, 12, 16), so all of a band's small ones are one drawing;
 * a badge's own name sets how fine the lace of its large one is. Drawn in curves, as the seal is.
 */
import { ACHIEVEMENTS } from './definitions'
import type { AchievementId, Band } from './definitions'

const RANK: Record<Band, number> = { beginnings: 0, building: 1, mastery: 2, legacy: 3 }
const PETALS = [6, 8, 12, 16]
const C = 150
const TAU = Math.PI * 2

const tenth = (v: number): number => Math.round(v * 10)
const write = (tenths: number[]): string =>
  tenths.reduce((text, v) => {
    const said = String(v / 10).replace(/^(-?)0\./, '$1.')
    return text + (text !== '' && !said.startsWith('-') ? ' ' : '') + said
  }, '')

/** A closed line around the centre, `r` at every angle, in `parts` smooth curves. */
function around(r: (a: number) => number, parts: number): string {
  const at = (i: number): [number, number] => {
    const a = (i / parts) * TAU
    return [C + r(a) * Math.sin(a), C - r(a) * Math.cos(a)]
  }
  const near = 1e-3
  /** A third of the way along the line's own slope at point `i`. */
  const lean = (i: number): [number, number] => {
    const [a, b] = [at(i - near), at(i + near)]
    return [(b[0] - a[0]) / (6 * near), (b[1] - a[1]) / (6 * near)]
  }
  const start = at(0)
  let [x, y] = [tenth(start[0]), tenth(start[1])]
  let d = `M${x / 10} ${y / 10}`
  for (let i = 1; i <= parts; i++) {
    const [px, py] = at(i)
    const [lx, ly] = lean(i)
    const [nx, ny] = [tenth(px), tenth(py)]
    const values = [tenth(px - lx) - x, tenth(py - ly) - y, nx - x, ny - y]
    if (i === 1) {
      const [ox, oy] = lean(0)
      d += `c${write([tenth(start[0] + ox) - x, tenth(start[1] + oy) - y, ...values])}s`
    } else d += (i > 2 && values[0] >= 0 ? ' ' : '') + write(values)
    x = nx
    y = ny
  }
  return `${d}Z`
}

/** Two sets of strands crossing each other, their swing following the petals. */
function lace(
  petals: number,
  [mid, swing]: readonly [number, number],
  waves: number,
  strands: number,
  deep: number,
  turn = 0
): string {
  let out = ''
  for (const sign of [1, -1]) {
    for (let l = 0; l < strands; l++) {
      const phase = (TAU * l) / strands + (sign < 0 ? Math.PI / strands : 0)
      out += around((a) => {
        const petal = deep * Math.cos(petals * a + turn)
        const e = 1 - deep / 2 + petal / 2
        return mid * (1 - deep * 0.1 + petal * 0.1) + swing * e * Math.sin(sign * waves * a + phase)
      }, waves * 4)
    }
  }
  return out
}

const small = new Map<Band, string>()

/** The lace of every small badge in a band. */
export function smallLace(band: Band): string {
  let d = small.get(band)
  if (d === undefined) {
    const rank = RANK[band]
    const petals = PETALS[rank]
    d = lace(petals, [114, [32, 31, 29, 28][rank]], petals * [4, 3, 2, 2][rank], 2, 0.62)
    small.set(band, d)
  }
  return d
}

/** A badge's large engraving, outermost pattern last. */
export function largeLace(id: AchievementId): string[] {
  const rank = RANK[ACHIEVEMENTS.find((a) => a.id === id)!.band]
  const petals = PETALS[rank]
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const waves = petals * [4 + (h % 2), 3 + (h % 2), 3, 2][rank]
  const layers = [lace(petals, [106, [31, 29, 27, 25][rank]], waves, 3, 0.7)]
  if (rank > 0) layers.push(lace(petals, [104, 13], petals * [0, 5, 3, 3][rank], 2, 0.4, Math.PI))
  if (rank > 1) layers.push(lace(petals, [134, 7], petals * [0, 0, 4, 3][rank], 2, 0.5, Math.PI))
  if (rank > 2) layers.push(lace(petals, [80, 5], petals * 4, 2, 0.3))
  return layers
}

/** The number a badge stands for, where it has one; the others keep their glyph. */
export const MARK: Partial<Record<AchievementId, string>> = {
  'first-entry': '1',
  'hundred-entries': '100',
  'thousand-entries': '1k',
  'five-thousand-entries': '5k',
  'ten-thousand-entries': '10k',
  'twenty-thousand-entries': '20k',
  'a-quarter': '3',
  'half-a-year': '6',
  'a-year': '12',
  'two-years': '24',
  'three-years': '36',
  'five-years': '60',
  'ten-years': '120',
  'twenty-years': '240',
  'saver-x3': '×3',
  'saver-x6': '×6',
}

/** That number's size by how many characters it has, small and large. */
export const NUMBER = { small: [0, 92, 88, 74], large: [0, 70, 66, 56] }

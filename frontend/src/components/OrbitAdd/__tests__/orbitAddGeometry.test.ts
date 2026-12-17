/**
 * The add fan's geometry (components/OrbitAdd/orbitAddGeometry.ts): chips at 0 and 90 degrees, or
 * 0, 45 and 90, on one radius per input type, the smallest that keeps 8 px between a pill and the
 * next chip's disc. Checked here for every label the page adds list holds, with the longest as the
 * top chip: no chip touches another or the button, and on a 390 px phone every label stays 12 px
 * clear of the screen's left edge.
 *
 * A label's width is worked out from the advance widths of the redesign's text face, IBM Plex Sans
 * Medium at 14 px (@fontsource/ibm-plex-sans, weight 500), read from the font file's metrics table.
 * Kerning only narrows these labels. The browser test measures the drawn fan as well.
 *
 * The soft focus behind the fan: its ease is checked here, and what it draws, by the browser
 * (tests/redesign/orbit-add-backdrop.spec.ts).
 */
import { describe, expect, it } from 'vitest'
import { ADD_TRANSACTION, PAGE_ADDS } from '../../../core/pageAdds'
import {
  buttonShape,
  chipAngles,
  columnChips,
  columnDistances,
  fanBox,
  fanChips,
  fanLayout,
  fanRadius,
  gapBetween,
  ORBIT_ADD,
  pillWidth,
  softFocusAxes,
  softFocusStops,
} from '../orbitAddGeometry'
import type { ChipShape, FanInput, Shape } from '../orbitAddGeometry'

/** IBM Plex Sans Medium: advance widths in thousandths of an em. */
const ADVANCE: Record<string, number> = {
  ' ': 236,
  a: 549,
  b: 592,
  c: 509,
  d: 592,
  e: 555,
  f: 340,
  g: 538,
  h: 580,
  i: 265,
  j: 265,
  k: 548,
  l: 285,
  m: 882,
  n: 580,
  o: 562,
  p: 592,
  q: 592,
  r: 383,
  s: 494,
  t: 365,
  u: 580,
  v: 512,
  w: 799,
  x: 530,
  y: 514,
  z: 487,
  A: 660,
}

const textWidth = (label: string) =>
  Array.from(label).reduce((sum, ch) => {
    const advance = ADVANCE[ch]
    if (advance === undefined) throw new Error(`no advance width for "${ch}" in "${label}"`)
    return sum + advance
  }, 0) *
  (14 / 1000)

const PAGE_LABELS = Object.values(PAGE_ADDS).flatMap((adds) => adds!.map((add) => add.label))
const LONGEST = [...PAGE_LABELS].sort((a, b) => textWidth(b) - textWidth(a))[0]

/** Every fan the list can make, as labels: two chips, and three with the longest on top. */
function fans(): string[][] {
  const out: string[][] = []
  for (const label of PAGE_LABELS) {
    out.push([label, ADD_TRANSACTION.label])
    out.push([LONGEST, label, ADD_TRANSACTION.label])
  }
  return out
}

function chipsFor(labels: string[], input: FanInput): ChipShape[] {
  return fanChips(
    labels.map((label) => pillWidth(textWidth(label), input, label === ADD_TRANSACTION.label)),
    input
  )
}

describe('the radius', () => {
  it('is the smallest that keeps a pill 8 px from the next disc: 151 px with a mouse, 178 on touch', () => {
    expect(fanRadius('mouse')).toBe(151)
    expect(fanRadius('touch')).toBe(178)
    // One pixel less and a long pill above the 45 degree chip comes within 8 px of its disc.
    for (const input of ['mouse', 'touch'] as const) {
      const long = pillWidth(textWidth(LONGEST), input, false)
      const tight = fanChips([long, long, long], input, fanRadius(input) - 1)
      expect(gapBetween(tight[0].pill, tight[1].disc)).toBeLessThan(ORBIT_ADD.pillToDisc)
    }
  })

  it('puts two chips at 0 and 90 degrees and three at 0, 45 and 90', () => {
    expect(chipAngles(2)).toEqual([0, 90])
    expect(chipAngles(3)).toEqual([0, 45, 90])
    expect(() => chipAngles(4)).toThrow()
    const [top, mid, last] = fanChips([100, 100, 100], 'touch', 178)
    expect(top.disc).toMatchObject({ x: -0, y: -178 })
    expect(mid.disc.x).toBeCloseTo(-125.87, 1)
    expect(mid.disc.y).toBeCloseTo(-125.87, 1)
    expect(last.disc.x).toBeCloseTo(-178, 6)
    expect(last.disc.y).toBeCloseTo(0, 6)
  })

  it('takes the longest label in the table as the top chip', () => {
    expect(LONGEST).toBe('Add retirement goal')
  })
})

describe('every fan the list can make', () => {
  for (const input of ['mouse', 'touch'] as const) {
    it(`leaves 8 px between each pill and the next disc (${input})`, () => {
      for (const labels of fans()) {
        const chips = chipsFor(labels, input)
        for (let i = 0; i + 1 < chips.length; i++) {
          const gap = gapBetween(chips[i].pill, chips[i + 1].disc)
          expect(gap, `${labels.join(' / ')}: chip ${i}`).toBeGreaterThanOrEqual(
            ORBIT_ADD.pillToDisc
          )
        }
      }
    })

    it(`has no chip touching another chip or the button (${input})`, () => {
      const size = input === 'touch' ? ORBIT_ADD.phone.buttonSize : 56
      for (const labels of fans()) {
        const chips = chipsFor(labels, input)
        const button = buttonShape(size)
        chips.forEach((chip, i) => {
          for (const part of [chip.pill, chip.disc]) {
            expect(gapBetween(part, button), `${labels[i]} and the button`).toBeGreaterThan(0)
          }
          chips.slice(i + 1).forEach((other, k) => {
            const pairs: Array<[Shape, Shape]> = [
              [chip.pill, other.pill],
              [chip.pill, other.disc],
              [chip.disc, other.pill],
              [chip.disc, other.disc],
            ]
            for (const [a, b] of pairs) {
              expect(gapBetween(a, b), `${labels[i]} and ${labels[i + 1 + k]}`).toBeGreaterThan(0)
            }
          })
        })
      }
    })
  }

  it('keeps every label 12 px inside a 390 px phone (touch)', () => {
    const { width, buttonSize, buttonOffset } = ORBIT_ADD.phone
    const centre = width - buttonOffset - buttonSize / 2
    let tightest = Infinity
    for (const labels of fans()) {
      for (const chip of chipsFor(labels, 'touch')) {
        const left = centre + chip.pill.left
        tightest = Math.min(tightest, left)
        expect(left, labels.join(' / ')).toBeGreaterThanOrEqual(ORBIT_ADD.screenEdge)
      }
    }
    // Add transaction, due left of the button, is the one that comes closest.
    expect(tightest).toBeCloseTo(14.07, 1)
  })

  it('draws the fan over a box the backing covers: every chip and the button with its halo', () => {
    const chips = chipsFor(['Add bill', 'Add subscription', ADD_TRANSACTION.label], 'touch')
    const box = fanBox(chips, ORBIT_ADD.phone.buttonSize)
    const button = buttonShape(ORBIT_ADD.phone.buttonSize)
    expect(box.right).toBe(button.r)
    expect(box.bottom).toBe(button.r)
    for (const chip of chips) {
      expect(chip.pill.left).toBeGreaterThanOrEqual(box.left)
      expect(chip.disc.y - chip.disc.r).toBeGreaterThanOrEqual(box.top)
    }
    expect(box.top).toBe(-178 - 24)
  })
})

describe('gapBetween', () => {
  it('measures circles, rectangles and one of each, negative when they overlap', () => {
    const a: Shape = { kind: 'circle', x: 0, y: 0, r: 5 }
    const b: Shape = { kind: 'circle', x: 20, y: 0, r: 5 }
    expect(gapBetween(a, b)).toBe(10)
    const r1: Shape = { kind: 'rect', left: 0, top: 0, right: 10, bottom: 10 }
    const r2: Shape = { kind: 'rect', left: 13, top: 14, right: 20, bottom: 20 }
    expect(gapBetween(r1, r2)).toBe(5)
    const r3: Shape = { kind: 'rect', left: 8, top: 0, right: 20, bottom: 10 }
    expect(gapBetween(r1, r3)).toBe(-2)
    const c: Shape = { kind: 'circle', x: 5, y: 20, r: 4 }
    expect(gapBetween(r1, c)).toBe(6)
  })
})

describe('the soft focus behind the fan', () => {
  const stops = softFocusStops()
  const ramp = stops.slice(1)
  const slopes = ramp
    .slice(1)
    .map((stop, i) => (ramp[i].strength - stop.strength) / (stop.at - ramp[i].at))
  const mean = 1 / (1 - ramp[0].at)

  it('is at its strongest from the button out to where it starts to ease, and nothing at the end', () => {
    expect(stops[0]).toEqual({ at: 0, strength: 1 })
    expect(ramp[0].strength).toBe(1)
    expect(ramp[0].at).toBeCloseTo(ORBIT_ADD.softFocus.flat / ORBIT_ADD.softFocus.reach, 10)
    expect(stops.at(-1)).toEqual({ at: 1, strength: 0 })
  })

  it('only ever eases out, away from the button', () => {
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i].at).toBeGreaterThan(stops[i - 1].at)
      expect(stops[i].strength).toBeLessThanOrEqual(stops[i - 1].strength)
    }
  })

  it('starts and ends its easing without a kink: flat at both ends, no sudden turn between', () => {
    expect(slopes[0]).toBeLessThan(mean * 0.05)
    expect(slopes.at(-1)).toBeLessThan(mean * 0.05)
    for (let i = 1; i < slopes.length; i++) {
      expect(Math.abs(slopes[i] - slopes[i - 1])).toBeLessThan(mean * 0.3)
    }
  })

  it("is at its strongest over the whole box: the box's far corner, margin and all, is inside where it eases", () => {
    const { margin, flat, reach } = ORBIT_ADD.softFocus
    const box = { left: -300, top: -220 }
    const { x, y } = softFocusAxes(box)
    const corner = Math.hypot((margin - box.left) / x, (margin - box.top) / y)
    expect(corner).toBeCloseTo(1 / reach, 2)
    expect(corner).toBeLessThanOrEqual(flat / reach + 0.005)
    // The box's proportions.
    expect(x / y).toBeCloseTo((margin - box.left) / (margin - box.top), 2)
  })

  it('is one of the two backdrops', () => {
    expect(['soft-focus', 'dim']).toContain(ORBIT_ADD.backdrop)
  })
})

describe('a narrower phone', () => {
  const { buttonSize, buttonOffset } = ORBIT_ADD.phone
  const centreAt = (width: number) => width - buttonOffset - buttonSize / 2
  const widthsFor = (labels: string[], input: FanInput) =>
    labels.map((label) => pillWidth(textWidth(label), input, label === ADD_TRANSACTION.label))

  it('keeps the orbit at 390 px and stands the chips in a column at 360, for every fan', () => {
    for (const labels of fans()) {
      expect(
        fanLayout(widthsFor(labels, 'touch'), 'touch', centreAt(390)),
        labels.join(' / ')
      ).toBe('orbit')
      // Add transaction, left of the button, needs about 101 px of label and 74 are left.
      expect(
        fanLayout(widthsFor(labels, 'touch'), 'touch', centreAt(360)),
        labels.join(' / ')
      ).toBe('column')
    }
  })

  it('in the column, every label is whole 12 px inside a 360 px screen, and no chip touches another', () => {
    for (const labels of fans()) {
      const chips = columnChips(widthsFor(labels, 'touch'), 'touch', buttonSize)
      const button = buttonShape(buttonSize)
      for (const [i, chip] of chips.entries()) {
        expect(centreAt(360) + chip.pill.left).toBeGreaterThanOrEqual(ORBIT_ADD.screenEdge)
        expect(gapBetween(chip.disc, button)).toBeGreaterThanOrEqual(ORBIT_ADD.pillToDisc)
        for (const other of chips.slice(i + 1)) {
          expect(gapBetween(chip.pill, other.disc)).toBeGreaterThanOrEqual(ORBIT_ADD.pillToDisc)
          expect(gapBetween(chip.disc, other.disc)).toBeGreaterThan(0)
          expect(gapBetween(chip.pill, other.pill)).toBeGreaterThan(0)
        }
      }
    }
  })

  it('lists the column top chip first, as the orbit does, with Add transaction nearest the button', () => {
    const d = columnDistances(3, 'touch', buttonSize)
    expect(d[0]).toBeGreaterThan(d[1])
    expect(d[1]).toBeGreaterThan(d[2])
    expect(d[2]).toBe(buttonShape(buttonSize).r + ORBIT_ADD.pillToDisc + 24)
  })
})

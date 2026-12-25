/**
 * The wheel of bills on paper (billWheel.ts): at every width, with one group or five and one bill or as
 * many as it shows, no circle and no name lies on another or leaves the drawing. The first one drawn was
 * crowded on a phone.
 */
import { describe, expect, it } from 'vitest'
import {
  billPlaces,
  groupAngle,
  groupRadius,
  mostBills,
  namedAbove,
  nearestGroup,
  orbitArcs,
  swatchPlace,
  turnBy,
  turnTo,
  wheelShape,
  WIDE_FROM,
} from '../billWheel'

interface Shape {
  what: string
  left: number
  right: number
  top: number
  bottom: number
  /** Set for a circle, whose corners are free. */
  round?: { x: number; y: number; r: number }
}

const circle = (what: string, x: number, y: number, r: number): Shape => ({
  what,
  left: x - r,
  right: x + r,
  top: y - r,
  bottom: y + r,
  round: { x, y, r },
})
const box = (what: string, left: number, top: number, width: number, height: number): Shape => ({
  what,
  left,
  right: left + width,
  top,
  bottom: top + height,
})

/** How far a circle is from a box, px. */
function clear({ x, y, r }: { x: number; y: number; r: number }, b: Shape): number {
  const dx = x - Math.max(b.left, Math.min(x, b.right))
  const dy = y - Math.max(b.top, Math.min(y, b.bottom))
  return Math.hypot(dx, dy) - r
}

/** How far two shapes are apart, px; under 0 they lie on each other. */
function apart(a: Shape, b: Shape): number {
  if (a.round && b.round)
    return Math.hypot(a.round.x - b.round.x, a.round.y - b.round.y) - a.round.r - b.round.r
  if (a.round) return clear(a.round, b)
  if (b.round) return clear(b.round, a)
  return Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)
}

const RAD = Math.PI / 180

/** All that is drawn while `open` rests, at the largest each thing gets, with the text at a size. */
function drawn(
  width: number,
  groups: number,
  bills: number,
  text = 1
): { shape: ReturnType<typeof wheelShape>; all: Shape[] } {
  const shape = wheelShape(width, groups, text)
  const r = shape.groupR[1]
  // Its amount keeps its size, and the name under it grows with the text.
  const middle = shape.large ? 88 : 104
  const all: Shape[] = [box('the total', -middle / 2, -18 - 8 * text, middle, 34 + 16 * text)]
  const turn = turnTo(0, 0, groups, shape.rest)
  for (let i = 0; i < groups; i++) {
    const angle = groupAngle(i, groups, turn)
    const [x, y] = [shape.inner * Math.cos(angle * RAD), shape.inner * Math.sin(angle * RAD)]
    all.push(circle(`group ${i}`, x, y, r))
    // The open one is named in the middle, and with large text only that one.
    if (i > 0 && !shape.large)
      all.push(
        box(
          `name of group ${i}`,
          x - shape.groupWord / 2,
          namedAbove(angle) ? y - r - 4 - 16 : y + r + 4,
          shape.groupWord,
          16
        )
      )
  }
  billPlaces(shape, bills).forEach((at, i) => {
    all.push(circle(`bill ${i}`, at.x, at.y, at.r))
    all.push(
      shape.wide
        ? box(`name of bill ${i}`, at.x + at.r + 10, at.y - 1 - 16 * text, at.word, 2 + 32 * text)
        : // Its name, on as many lines as it may take, and its amount.
          box(
            `name of bill ${i}`,
            at.x - at.word / 2,
            at.y + at.r + 5,
            at.word,
            16 * text * (at.lines + 1)
          )
    )
  })
  return { shape, all }
}

// 266 px is the card on a phone of 320, 306 on one of 360 and 336 on one of 390.
const PHONES = [266, 299, 300, 306, 336, 376, 499]
const CARDS = [WIDE_FROM, 560, 620, 700]

const SIZES = [1, 1.1, 1.3, 2].flatMap((text) =>
  [...PHONES, ...CARDS].map((width) => [width, text])
)

describe.each(SIZES)('the wheel %i px wide, the text at %f', (width, text) => {
  const most = mostBills(width, text)
  for (const groups of [1, 2, 3, 4, 5])
    for (let bills = 1; bills <= most; bills++)
      it(`keeps ${groups} groups and ${bills} bills clear of each other and on the card`, () => {
        const { shape, all } = drawn(width, groups, bills, text)
        for (const [i, a] of all.entries()) {
          expect(a.left + shape.cx, `${a.what}, left`).toBeGreaterThanOrEqual(-0.5)
          expect(a.right + shape.cx, `${a.what}, right`).toBeLessThanOrEqual(width + 0.5)
          expect(a.top + shape.cy, `${a.what}, top`).toBeGreaterThanOrEqual(-0.5)
          expect(a.bottom + shape.cy, `${a.what}, bottom`).toBeLessThanOrEqual(shape.height + 0.5)
          for (const b of all.slice(i + 1))
            // With larger text, the empty corner of a box may touch a circle.
            expect(apart(a, b), `${a.what} and ${b.what}`).toBeGreaterThanOrEqual(
              text === 1 ? 0 : -1
            )
        }
      })

  it('gives every bill a finger’s 44 px or, on a wide card, its name to press as well', () => {
    for (const { r } of billPlaces(wheelShape(width, 5, text), most))
      expect(2 * r).toBeGreaterThanOrEqual(width < WIDE_FROM ? 44 : 42)
  })
})

it.each(PHONES)('has 72 px or more for a name, %i px wide', (width) => {
  for (let bills = 1; bills <= mostBills(width); bills++)
    for (const { word } of billPlaces(wheelShape(width, 5), bills))
      expect(word, `${bills} bills`).toBeGreaterThanOrEqual(72)
})

// "Spotify" is 91 px wide with the text twice as large.
it.each(PHONES)('has 91 px or more for a name twice as large, %i px wide', (width) => {
  for (let bills = 1; bills <= mostBills(width, 2); bills++)
    for (const { word } of billPlaces(wheelShape(width, 5, 2), bills))
      expect(word, `${bills} bills`).toBeGreaterThanOrEqual(91)
})

// "Internet Service" and "YouTube Premium", 93 and 104 px wide, were cut off at 83.
it('has room for a name of two words under each of four bills on a phone of 390 px', () => {
  for (const { word, lines } of billPlaces(wheelShape(336, 5), 4))
    expect(word * lines).toBeGreaterThanOrEqual(104)
})

describe('turning it', () => {
  it('brings the group to rest where the wheel opens, never more than half way round', () => {
    for (const rest of [0, 90])
      for (const groups of [2, 3, 5])
        for (const from of [-700, -95, 0, 13, 359, 1000])
          for (let i = 0; i < groups; i++) {
            const to = turnTo(from, i, groups, rest)
            expect(Math.cos((groupAngle(i, groups, to) - rest) * RAD)).toBeCloseTo(1, 6)
            expect(Math.abs(to - from)).toBeLessThanOrEqual(180)
            expect(nearestGroup(to, groups, rest)).toBe(i)
            // Let go a little off, it still means that group.
            expect(nearestGroup(to + 150 / groups, groups, rest)).toBe(i)
          }
  })

  it('goes with a finger on the ring, whichever way that swipes', () => {
    // At the right of the wheel, down turns it forwards by as much as the finger went round.
    expect(turnBy(84, 0, 0, 84 * Math.tan(5 * RAD), 84)).toBeCloseTo(5, 1)
    expect(turnBy(-84, 0, 0, -8, 84)).toBeGreaterThan(5)
    expect(turnBy(0, 84, -8, 0, 84)).toBeGreaterThan(5)
    expect(turnBy(0, -84, 8, 0, 84)).toBeGreaterThan(5)
    // Straight out of the wheel or into it, it stays.
    expect(turnBy(84, 0, 10, 0, 84)).toBeCloseTo(0, 6)
  })

  it('goes on in the middle too, where sideways, up and down each turn it', () => {
    expect(turnBy(3, 2, 20, 0, 84)).toBeGreaterThan(10)
    expect(turnBy(3, 2, 0, 20, 84)).toBeGreaterThan(10)
    expect(turnBy(3, 2, -20, 0, 84)).toBeLessThan(-10)
    expect(turnBy(3, 2, 0, -20, 84)).toBeLessThan(-10)
  })
})

it('makes the largest group the largest circle, by area', () => {
  const shape = wheelShape(326, 5)
  expect(groupRadius(shape, 1650, 1650)).toBe(26)
  expect(groupRadius(shape, 0, 1650)).toBe(20)
  expect(groupRadius(shape, 1650 / 4, 1650)).toBe(23)
})

it('sets the colours round the middle, a finger apart and clear of the largest group', () => {
  const at = Array.from({ length: 6 }, (_, i) => swatchPlace(i, 6))
  for (const [i, a] of at.entries()) {
    const next = at[(i + 1) % 6]
    expect(Math.hypot(a.x - next.x, a.y - next.y)).toBeGreaterThanOrEqual(43)
    expect(Math.hypot(a.x, a.y) + 10).toBeLessThan(84 - 26)
  }
})

describe('an orbit with names on it', () => {
  const R = 84
  const RAD = Math.PI / 180
  const circles = [0, 72, 144, 216, 288].map((a) => ({
    x: R * Math.cos((90 + a) * RAD),
    y: R * Math.sin((90 + a) * RAD),
    r: 22,
  }))
  const whole = [90, 450] as const
  /** How much of the orbit lies in a box, and how much is drawn at all, in degrees. */
  const inside = (
    arcs: [number, number][],
    b: { left: number; right: number; top: number; bottom: number }
  ) =>
    arcs
      .flatMap(([from, to]) =>
        Array.from({ length: Math.round((to - from) * 4) }, (_, i) => from + i / 4)
      )
      .filter((a) => {
        const [x, y] = [R * Math.cos(a * RAD), R * Math.sin(a * RAD)]
        return x > b.left && x < b.right && y > b.top && y < b.bottom
      }).length
  // Under the circle at the lower left, where the orbit comes down past its side.
  const { x, y, r } = circles[1]
  const name = { left: x - 40, right: x + 40, top: y + r + 5.5, bottom: y + r + 21.5 }

  it('goes from circle to circle while none is in its way', () => {
    const arcs = orbitArcs(R, whole, circles, [])
    expect(arcs).toHaveLength(5)
    for (const [from, to] of arcs) expect((to - from) * RAD * R).toBeGreaterThan(40)
  })

  it('leaves room for a name, and no stub between the name and its circle', () => {
    expect(inside(orbitArcs(R, whole, circles, []), name)).toBeGreaterThan(0)
    const arcs = orbitArcs(R, whole, circles, [name])
    expect(inside(arcs, name)).toBe(0)
    for (const [from, to] of arcs) expect((to - from) * RAD * R).toBeGreaterThan(18)
    // The other four pieces are as they were.
    expect(arcs.slice(-4)).toEqual(orbitArcs(R, whole, circles, []).slice(-4))
  })
})

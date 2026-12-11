/**
 * Where a group's flyout opens and how its arc runs (components/OrbitRail/orbitGeometry.ts). The
 * arc is a circle centred on the group token. Every page's node sits on it, at least 18 px inside
 * the flyout; the caption starts where the first label starts (the design review
 * found the mockup's caption ragged); the flyout stays inside the window; the reveal starts at the token.
 */
import { describe, expect, it } from 'vitest'
import { layoutOrbit, ORBIT, satelliteAngle, SATELLITES } from '../orbitGeometry'
import { RAIL_GROUPS } from '../railModel'
import type { OrbitInput } from '../orbitGeometry'

/** The path's start, its radius and its end: `M x0 y0 A r r 0 0 1 x1 y1`. */
function ends(path: string): [number, number, number, number, number] {
  const m = /^M (-?[\d.]+) (-?[\d.]+) A (-?[\d.]+) (-?[\d.]+) 0 0 1 (-?[\d.]+) (-?[\d.]+)$/.exec(
    path
  )
  expect(m, path).not.toBeNull()
  const [x0, y0, r, , x1, y1] = m!.slice(1).map(Number)
  return [x0, y0, r, x1, y1]
}

/**
 * How far a point lies outside a rectangle from (0, 0) to (w, h) with corners of radius `corner`:
 * negative inside, 0 on the edge (a rounded rectangle's signed distance).
 */
function outside(x: number, y: number, box: { w: number; h: number }, corner: number): number {
  const qx = Math.abs(x - box.w / 2) - (box.w / 2 - corner)
  const qy = Math.abs(y - box.h / 2) - (box.h / 2 - corner)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner
}

const base: OrbitInput = {
  tokenX: 38,
  tokenY: 300,
  railRight: 76,
  viewportHeight: 720,
  count: 4,
  rowHeight: 40,
  touch: false,
}

describe('layoutOrbit', () => {
  it.each([
    ['centred on its token', base],
    ['pushed down from the top edge', { ...base, tokenY: 40 }],
    ['pushed up from the bottom edge', { ...base, tokenY: 690, count: 3 }],
    ['on a touch screen', { ...base, tokenX: 44, railRight: 88, rowHeight: 44, touch: true }],
  ])('puts every node on the arc, %s', (_case, input) => {
    const o = layoutOrbit(input)
    for (const node of o.nodes) {
      expect(Math.hypot(node.x - o.cx, node.y - o.cy)).toBeCloseTo(o.r, 6)
      // Within a rounding error of the floor, never short of it by more.
      expect(node.x).toBeGreaterThanOrEqual(ORBIT.minNodeX - 1e-9)
    }
    expect(o.top).toBeGreaterThanOrEqual(ORBIT.margin)
    expect(o.top + o.height).toBeLessThanOrEqual(input.viewportHeight - ORBIT.margin)
  })

  it('centres the arc on the token, beside the rail', () => {
    const o = layoutOrbit(base)
    expect(o.left).toBe(base.railRight + ORBIT.gap)
    // The arc is drawn inside the flyout's border.
    expect(o.left + ORBIT.border + o.cx).toBe(base.tokenX)
    expect(o.top + ORBIT.border + o.cy).toBe(base.tokenY)
    expect(o.height).toBe(ORBIT.padTop + 4 * 40 + ORBIT.padBottom + 2 * ORBIT.border)
  })

  it("starts the caption at the first label's left edge", () => {
    const o = layoutOrbit(base)
    expect(o.captionX).toBe(o.nodes[0].x + ORBIT.labelOffset)
  })

  it('lays the rows down the flyout, one row height apart', () => {
    const o = layoutOrbit(base)
    expect(o.nodes.map((n) => n.y)).toEqual([56, 96, 136, 176])
  })

  it('draws the arc through the flyout from top to bottom', () => {
    const o = layoutOrbit(base)
    const [x0, y0, r, x1, y1] = ends(o.path)
    expect(r).toBeCloseTo(o.r, 1)
    expect(y0).toBeLessThan(o.nodes[0].y)
    expect(y1).toBeGreaterThan(o.nodes[3].y)
    expect(Math.hypot(x0 - o.cx, y0 - o.cy)).toBeCloseTo(o.r, 1)
    expect(Math.hypot(x1 - o.cx, y1 - o.cy)).toBeCloseTo(o.r, 1)
  })

  // The flyout's 22 px corner, inside its 1 px border: the arc's svg is clipped to it.
  const CORNER = 21

  it('keeps its corner in step with the flyout the arc is clipped to', () => {
    expect(ORBIT.radius - ORBIT.border).toBe(CORNER)
  })

  it.each([
    ['four rows, centred on the token', base],
    ['three rows, centred on the token', { ...base, count: 3 }],
    ['four rows, pushed down from the top edge', { ...base, tokenY: 40 }],
    ['three rows, pushed up from the bottom edge', { ...base, tokenY: 690, count: 3 }],
    [
      'four rows on a touch screen',
      { ...base, tokenX: 44, railRight: 88, rowHeight: 44, touch: true },
    ],
    [
      'three rows on a touch screen',
      { ...base, tokenX: 44, railRight: 88, rowHeight: 44, touch: true, count: 3 },
    ],
  ])('runs the arc past the inner rounded edge at both ends, %s', (_case, input) => {
    const o = layoutOrbit(input)
    const inner = { w: ORBIT.maxWidth, h: o.height - 2 * ORBIT.border }
    const [x0, y0, , x1, y1] = ends(o.path)
    // Both ends lie on or past the rounded edge, so the clip ends the arc there, the same way at
    // the top and at the bottom: never in the middle of the flyout, never out past a corner.
    expect(outside(x0, y0, inner, CORNER)).toBeGreaterThanOrEqual(-1e-6)
    expect(outside(x1, y1, inner, CORNER)).toBeGreaterThanOrEqual(-1e-6)
    // And only just past it: a stroke's width, not a long run hidden under the border.
    expect(outside(x0, y0, inner, CORNER)).toBeLessThanOrEqual(3)
    expect(outside(x1, y1, inner, CORNER)).toBeLessThanOrEqual(3)
    // Every node is inside the clip, so none is cut.
    for (const node of o.nodes) expect(outside(node.x, node.y, inner, CORNER)).toBeLessThan(-4)
  })

  it('opens the reveal from the token and covers the whole flyout when open', () => {
    const o = layoutOrbit(base)
    // The clip-path measures from the outside of the border.
    expect(o.left + o.originX).toBe(base.tokenX)
    expect(o.top + o.originY).toBe(base.tokenY)
    const far = Math.hypot(ORBIT.maxWidth - o.originX, Math.max(o.originY, o.height - o.originY))
    expect(o.revealRadius).toBeGreaterThanOrEqual(far)
  })
})

describe('satelliteAngle', () => {
  const fan = (count: number) => Array.from({ length: count }, (_, i) => satelliteAngle(i, count))
  /** Centre to centre along the 76 px rail's satellite ring (a 40 px disc, 8.5 px off it). */
  const chord = (degrees: number) => 2 * 28.5 * Math.sin((degrees * Math.PI) / 360)

  it("centres a token's satellites on its right, one step apart", () => {
    expect(fan(1)).toEqual([0])
    for (const count of [2, 3, 4]) {
      const angles = fan(count)
      expect(angles[0] + angles[count - 1]).toBeCloseTo(0, 9)
      for (let i = 1; i < count; i++) expect(angles[i] - angles[i - 1]).toBe(SATELLITES.step)
    }
  })

  it('closes up a long row so the fan stays within its span, every dot 2 px clear of the next', () => {
    for (let count = 2; count <= 8; count++) {
      const angles = fan(count)
      expect(angles[count - 1] - angles[0]).toBeLessThanOrEqual(SATELLITES.span + 1e-9)
      // 5 px dots: 7 px centre to centre leaves 2 px between them.
      expect(chord(angles[1] - angles[0]), `${count} satellites`).toBeGreaterThanOrEqual(7)
    }
  })

  // Where the stylesheet puts them: the satellites' ring (half the disc and 8.5 px) and one row
  // to the next (a token and the gap between tokens), on the 76 px rail and the captioned one.
  const RAILS = [
    { rail: '76 px rail', ring: 20 + 8.5, row: 40 + 4 },
    { rail: 'captioned rail', ring: 22 + 8.5, row: 62 + 6 },
  ]

  it.each(RAILS)(
    "sets one group's satellites apart from the next one's on the $rail: 1.6 times the step",
    ({ ring, row }) => {
      const dot = (i: number, count: number, y0: number) => {
        const a = (satelliteAngle(i, count) * Math.PI) / 180
        return { x: ring * Math.cos(a), y: y0 + ring * Math.sin(a) }
      }
      const sizes = RAIL_GROUPS.map((g) => g.pages.length)
      for (let g = 1; g < sizes.length; g++) {
        const [above, below] = [sizes[g - 1], sizes[g]]
        const last = dot(above - 1, above, 0)
        const first = dot(0, below, row)
        const between = Math.hypot(first.x - last.x, first.y - last.y)
        const inside = Math.max(
          ...[above, below].map((n) => {
            const [a, b] = [dot(0, n, 0), dot(1, n, 0)]
            return Math.hypot(a.x - b.x, a.y - b.y)
          })
        )
        expect(between, `${RAIL_GROUPS[g - 1].id} to ${RAIL_GROUPS[g].id}`).toBeGreaterThanOrEqual(
          1.6 * inside
        )
      }
    }
  )
})

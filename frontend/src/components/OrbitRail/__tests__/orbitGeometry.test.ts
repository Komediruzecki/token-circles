/**
 * Where a group's flyout opens and how its arc runs (components/OrbitRail/orbitGeometry.ts). The
 * arc is a circle centred on the group token. Every page's node sits on it, at least 18 px inside
 * the flyout; the caption starts where the first label starts (the design review
 * found the mockup's caption ragged); the flyout stays inside the window; the reveal starts at the token.
 */
import { describe, expect, it } from 'vitest'
import { layoutOrbit, ORBIT } from '../orbitGeometry'
import type { OrbitInput } from '../orbitGeometry'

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
    const m = /^M ([\d.]+) ([\d.]+) A ([\d.]+) ([\d.]+) 0 0 1 ([\d.]+) ([\d.]+)$/.exec(o.path)
    expect(m).not.toBeNull()
    const [x0, y0, r, , x1, y1] = m!.slice(1).map(Number)
    expect(r).toBeCloseTo(o.r, 1)
    expect(y0).toBeLessThan(o.nodes[0].y)
    expect(y1).toBeGreaterThan(o.nodes[3].y)
    expect(Math.hypot(x0 - o.cx, y0 - o.cy)).toBeCloseTo(o.r, 1)
    expect(Math.hypot(x1 - o.cx, y1 - o.cy)).toBeCloseTo(o.r, 1)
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

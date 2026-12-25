/**
 * How large a control is to a finger, whatever its box looks like. phone-floors.ts and fingertips.ts
 * measure every control under a root; this is for one, scrolled into view first.
 */
import type { Locator } from '@playwright/test'

/**
 * The width and height of the area a tap lands on `target`: the largest of its box and its box grown by
 * the `::before` or the `::after` ring drawn outside it, each counted only where a tap a pixel inside
 * every edge, across the middle, lands on the target. A neighbour on top of a ring, or an ancestor
 * clipping it, leaves the box, and one on top of the box leaves 0.
 */
export async function hitArea(target: Locator): Promise<{ w: number; h: number }> {
  return target.evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const r = el.getBoundingClientRect()
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2]
    const lands = (x: number, y: number) => {
      const at = document.elementFromPoint(x, y)
      return at !== null && (at === el || el.contains(at))
    }
    const out = (inset: string, moved: number) =>
      inset.endsWith('px') ? Math.max(0, moved - parseFloat(inset)) : 0
    const rings = ['::before', '::after']
      .map((pseudo) => window.getComputedStyle(el, pseudo))
      .filter((ring) => ring.content !== 'none' && ring.position === 'absolute')
      .map((ring) => {
        // One placed at 50% is moved back over the middle by its transform.
        const { e: x, f: y } = new DOMMatrix(ring.transform)
        return [out(ring.top, -y), out(ring.right, x), out(ring.bottom, y), out(ring.left, -x)]
      })
    const areas = [[0, 0, 0, 0], ...rings].map(([up, right, down, left]) => {
      const [x0, x1] = [r.left - left!, r.right + right!]
      const [y0, y1] = [r.top - up!, r.bottom + down!]
      const across = lands(x0 + 1, cy) && lands(x1 - 1, cy) && lands(cx, cy)
      const tall = lands(cx, y0 + 1) && lands(cx, y1 - 1)
      return [across ? x1 - x0 : 0, tall ? y1 - y0 : 0]
    })
    const most = (way: number) => Math.round(Math.max(...areas.map((a) => a[way]!)) * 10) / 10
    return { w: most(0), h: most(1) }
  })
}

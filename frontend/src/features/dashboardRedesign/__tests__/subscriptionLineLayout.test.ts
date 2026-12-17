import { describe, expect, it } from 'vitest'
import { intersects } from '../../../components/charts'
import {
  layoutSubscriptionLine,
  LINE,
  nodesFit,
  pillWidth,
  spreadNodes,
} from '../subscriptionLineLayout'
import type { LineNodeInput } from '../subscriptionLineLayout'

const NAMES = [
  'Sample Streamly Plus',
  'Sample Cloud Locker',
  'Sample Gym Membership',
  'Sample Music Family',
  'Sample Phone Line',
  'Sample Parking Permit',
  'Sample Very Long Insurance Premium Name',
]

/** A day per entry; a count above 1 makes a pill with a date and an optional cue. */
function crowd(days: Array<[day: number, count: number]>, compact = false): LineNodeInput[] {
  return days.map(([day, count], idx) => {
    const key = `d${day}`
    const at = ((day / 30) * 78 + 10) / 100
    if (count > 1) {
      const text = compact ? `${count} due` : `${count} due · €${(count * 21.5).toFixed(2)}`
      return {
        key,
        at,
        w: pillWidth(text),
        h: LINE.pillH,
        callouts: [
          { id: `${key}:date`, lines: [`${day} Dec`], prefer: 'above', priority: 100 - idx },
          { id: `${key}:cue`, lines: ['Open list'], prefer: 'below', priority: 1, optional: true },
        ],
      }
    }
    return {
      key,
      at,
      w: LINE.circle,
      h: LINE.circle,
      callouts: [
        {
          id: `${key}:single`,
          lines: [NAMES[idx % NAMES.length]!, `${day} Dec · €12.99`],
          prefer: idx % 2 === 0 ? 'above' : 'below',
          priority: 100 - idx,
        },
      ],
    }
  })
}

function check(width: number, nodes: LineNodeInput[]) {
  const layout = layoutSubscriptionLine(width, nodes)
  const nodeBoxes = nodes.map((n) => ({
    x: layout.nodeX[n.key]! - n.w / 2,
    y: -n.h / 2,
    w: n.w,
    h: n.h,
  }))
  const labels = Object.values(layout.callouts)
  const boxes = [...nodeBoxes, ...labels]
  const clashes: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (intersects(boxes[i]!, boxes[j]!)) clashes.push(`${i}x${j}`)
    }
  }
  const all = nodes.flatMap((n) => n.callouts.map((c) => c.id))
  return { layout, clashes, all }
}

describe('subscriptions line layout', () => {
  it('spreads nodes in date order with room between them, inside the axis', () => {
    const xs = spreadNodes(600, [
      { at: 0.1, w: 36 },
      { at: 0.1, w: 36 },
      { at: 0.11, w: 90 },
      { at: 0.88, w: 36 },
    ])
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!)
    expect(xs[1]! - xs[0]!).toBeGreaterThanOrEqual(36 + LINE.nodeGap - 0.01)
    expect(xs[2]! - xs[1]!).toBeGreaterThanOrEqual(63 + LINE.nodeGap - 0.01)
    expect(xs[3]!).toBeLessThanOrEqual(600 - 18)
  })

  it('the crowded week from the browser check: nothing covers anything at desktop widths', () => {
    const week = crowd([
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
      [6, 1],
      [8, 2],
      [9, 2],
      [27, 1],
    ])
    for (const width of [560, 640, 760, 900, 1100]) {
      const { layout, clashes, all } = check(width, week)
      expect(clashes, `width ${width}`).toEqual([])
      // Every callout is drawn or listed as left off; names are never silently lost.
      expect([...Object.keys(layout.callouts), ...layout.hidden].sort()).toEqual([...all].sort())
      // Names are only left off when even a narrow callout has no room.
      const namesHidden = layout.hidden.filter((id) => id.endsWith(':single'))
      if (width >= 760) expect(namesHidden).toEqual([])
    }
  })

  it('keeps the zigzag when there is room: alternate days above and below', () => {
    const spaced = crowd([
      [1, 1],
      [10, 1],
      [20, 1],
    ])
    const { layout } = check(900, spaced)
    expect(layout.callouts['d1:single']!.y).toBeLessThan(0)
    expect(layout.callouts['d10:single']!.y).toBeGreaterThan(0)
    expect(layout.callouts['d20:single']!.y).toBeLessThan(0)
    // A callout stays over its own node.
    for (const n of spaced) {
      const c = layout.callouts[`${n.key}:single`]!
      expect(c.x).toBeLessThan(layout.nodeX[n.key]!)
      expect(c.x + c.w).toBeGreaterThan(layout.nodeX[n.key]!)
    }
  })

  it('never overlaps across random crowds, with short pills when full ones do not fit', () => {
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let round = 0; round < 60; round++) {
      const days = new Set<number>()
      const n = 2 + Math.floor(rand() * 10)
      while (days.size < n) days.add(Math.floor(rand() * 31))
      const spec = [...days]
        .sort((a, b) => a - b)
        .map((d): [number, number] => [d, rand() < 0.25 ? 2 + Math.floor(rand() * 3) : 1])
      const width = 480 + Math.floor(rand() * 700)
      // The view's rule: drop totals from the pills when the full pills do not fit.
      const full = crowd(spec)
      const nodes = nodesFit(
        width,
        full.map((n) => n.w)
      )
        ? full
        : crowd(spec, true)
      const { clashes } = check(width, nodes)
      expect(clashes, `round ${round}, width ${width}`).toEqual([])
    }
  })
})

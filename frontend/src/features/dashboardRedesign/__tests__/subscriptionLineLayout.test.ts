import { describe, expect, it } from 'vitest'
import { intersects } from '../../../components/charts'
import {
  groupSameDay,
  layoutSubscriptionLine,
  LINE,
  lineNeeds,
  spreadNodes,
  stackFaces,
  stackWidth,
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

/** A day per entry; a count above 1 makes a stack of brand circles with its date, count and total. */
function crowd(days: Array<[day: number, count: number]>): LineNodeInput[] {
  return days.map(([day, count], idx) => {
    const key = `d${day}`
    const at = ((day / 30) * 78 + 10) / 100
    const prefer = idx % 2 === 0 ? 'above' : 'below'
    if (count > 1) {
      return {
        key,
        at,
        w: stackWidth(count),
        h: LINE.circle,
        callouts: [
          {
            id: `${key}:stack`,
            lines: [`${day} Dec`, `${count} · €${(count * 21.5).toFixed(2)}`],
            prefer,
            priority: 100 - idx,
          },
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
          prefer,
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
    expect(xs[1]! - xs[0]!).toBeGreaterThanOrEqual(LINE.minPitch - 0.01)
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

  it('never overlaps across random crowds, fitting or scrolling', () => {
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
      const nodes = crowd(spec)
      const { clashes, layout } = check(width, nodes)
      // Neighbours keep the readable spacing whether the line fits or scrolls.
      const xs = nodes.map((n) => layout.nodeX[n.key]!)
      for (let i = 1; i < xs.length; i++) {
        expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(LINE.minPitch - 0.01)
      }
      expect(clashes, `round ${round}, width ${width}`).toEqual([])
    }
  })

  it('groups charges only when they fall on the same day', () => {
    const groups = groupSameDay([
      { id: 'a', nextDate: '2027-01-05' },
      { id: 'b', nextDate: '2027-01-06' },
      { id: 'c', nextDate: '2027-01-05' },
      { id: 'd', nextDate: '2027-01-04' },
      { id: 'e', nextDate: '2027-01-05' },
    ])
    expect(groups.map((g) => [g.date, g.items.map((i) => i.id)])).toEqual([
      ['2027-01-04', ['d']],
      ['2027-01-05', ['a', 'c', 'e']],
      ['2027-01-06', ['b']],
    ])
  })

  it('a stack shows up to three brand circles and counts the rest as +N', () => {
    expect(stackFaces(1)).toEqual({ shown: 1, extra: 0 })
    expect(stackFaces(2)).toEqual({ shown: 2, extra: 0 })
    expect(stackFaces(3)).toEqual({ shown: 3, extra: 0 })
    expect(stackFaces(4)).toEqual({ shown: 3, extra: 1 })
    expect(stackFaces(9)).toEqual({ shown: 3, extra: 6 })
    // Each extra face sits one step right of the last; "+N" takes one face of its own.
    expect(stackWidth(1)).toBe(LINE.circle)
    expect(stackWidth(2)).toBe(LINE.circle + LINE.stackStep)
    expect(stackWidth(3)).toBe(LINE.circle + 2 * LINE.stackStep)
    expect(stackWidth(4)).toBe(LINE.circle + 3 * LINE.stackStep)
    expect(stackWidth(12)).toBe(stackWidth(4))
  })

  it('scrolls only when the nodes do not fit at the readable spacing', () => {
    const month = crowd([
      [1, 1],
      [3, 1],
      [5, 3],
      [9, 2],
      [12, 1],
      [15, 1],
      [19, 1],
      [22, 1],
      [26, 1],
      [29, 5],
    ])
    const needs = lineNeeds(month)
    // Ten nodes need at least nine readable gaps between their centres.
    expect(needs).toBeGreaterThanOrEqual(9 * LINE.minPitch)

    const fits = layoutSubscriptionLine(needs, month)
    expect(fits.scroll).toBe(false)
    expect(fits.width).toBe(needs)

    const narrow = layoutSubscriptionLine(needs - 1, month)
    expect(narrow.scroll).toBe(true)
    expect(narrow.width).toBeGreaterThan(needs)
    for (const n of month) {
      expect(narrow.nodeX[n.key]! - n.w / 2).toBeGreaterThanOrEqual(0)
      expect(narrow.nodeX[n.key]! + n.w / 2).toBeLessThanOrEqual(narrow.width)
    }

    // A few charges on a wide card never scroll.
    const few = crowd([
      [2, 1],
      [14, 3],
      [27, 1],
    ])
    expect(layoutSubscriptionLine(560, few).scroll).toBe(false)
    expect(layoutSubscriptionLine(560, few).width).toBe(560)
  })

  it('a scrolled month keeps every callout clear of every node and callout', () => {
    const month = crowd(
      Array.from({ length: 22 }, (_, i): [number, number] => [
        i + Math.floor(i / 3),
        i % 5 === 0 ? 4 : 1,
      ])
    )
    for (const width of [376, 520, 700]) {
      const { layout, clashes, all } = check(width, month)
      expect(layout.scroll, `width ${width}`).toBe(true)
      expect(clashes, `width ${width}`).toEqual([])
      expect([...Object.keys(layout.callouts), ...layout.hidden].sort()).toEqual([...all].sort())
      // At the readable spacing every name has room at full or narrowed width.
      expect(layout.hidden, `width ${width}`).toEqual([])
    }
  })
})

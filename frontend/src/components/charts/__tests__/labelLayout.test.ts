/**
 * The label layout's promise: whatever the labels ask for, no two placed labels intersect, none
 * covers an obstacle, and none leaves the bounds. A label with no room is overflow, never drawn on
 * top of another.
 */
import { describe, expect, it } from 'vitest'
import {
  intersects,
  layoutLabels,
  overlappingPairs,
  segmentHitsRect,
  textWidth,
} from '../labelLayout'
import type { LabelRequest, Rect } from '../labelLayout'

const bounds: Rect = { x: 0, y: 0, w: 300, h: 200 }

function expectClean(placed: Array<Rect & { id: string }>, obstacles: Rect[] = []) {
  expect(overlappingPairs(placed)).toEqual([])
  for (const p of placed) {
    for (const o of obstacles) expect(intersects(p, o), `${p.id} covers an obstacle`).toBe(false)
    expect(p.x).toBeGreaterThanOrEqual(bounds.x)
    expect(p.y).toBeGreaterThanOrEqual(bounds.y)
    expect(p.x + p.w).toBeLessThanOrEqual(bounds.x + bounds.w)
    expect(p.y + p.h).toBeLessThanOrEqual(bounds.y + bounds.h)
  }
}

describe('layoutLabels', () => {
  it('keeps a label at its first choice when nothing is in the way', () => {
    const { placed, overflow } = layoutLabels(
      [{ id: 'a', w: 40, h: 14, candidates: [{ x: 10, y: 10 }] }],
      { bounds }
    )
    expect(overflow).toEqual([])
    expect(placed[0]).toMatchObject({ id: 'a', x: 10, y: 10, leader: null })
  })

  it('stacks three labels that all want the same spot (a line ending on its band)', () => {
    const want = { x: 250, y: 100 }
    const reqs: LabelRequest[] = ['end', 'hi', 'lo'].map((id, i) => ({
      id,
      w: 40,
      h: id === 'end' ? 30 : 14,
      priority: 10 - i,
      anchor: want,
      candidates: [want],
      slide: { step: 3, max: 90 },
    }))
    const { placed, overflow } = layoutLabels(reqs, { bounds, gap: 3 })
    expect(overflow).toEqual([])
    expect(placed).toHaveLength(3)
    expectClean(placed)
    // Every label that had to move away from the point says where it belongs.
    for (const p of placed) {
      const nx = Math.min(Math.max(want.x, p.x), p.x + p.w)
      const ny = Math.min(Math.max(want.y, p.y), p.y + p.h)
      const away = Math.hypot(nx - want.x, ny - want.y) > 4
      expect(p.leader !== null, `${p.id} leader`).toBe(away)
    }
    expect(placed.some((p) => p.leader !== null)).toBe(true)
  })

  it('never covers an obstacle, such as the end marker', () => {
    const dot: Rect = { x: 244, y: 94, w: 12, h: 12 }
    const { placed } = layoutLabels(
      [{ id: 'a', w: 40, h: 14, candidates: [{ x: 240, y: 95 }], slide: { step: 4, max: 40 } }],
      { bounds, obstacles: [dot], gap: 2 }
    )
    expectClean(placed, [dot])
  })

  it('hands back what does not fit, instead of drawing it over another label', () => {
    const tiny: Rect = { x: 0, y: 0, w: 100, h: 30 }
    const reqs: LabelRequest[] = ['a', 'b', 'c'].map((id) => ({
      id,
      w: 90,
      h: 14,
      candidates: [{ x: 0, y: 8 }],
      slide: { step: 2, max: 20 },
    }))
    const { placed, overflow } = layoutLabels(reqs, { bounds: tiny, gap: 2 })
    expect(placed.length + overflow.length).toBe(3)
    expect(overflow.length).toBeGreaterThan(0)
    expect(overlappingPairs(placed)).toEqual([])
  })

  it('places the higher priority first, whatever the order asked', () => {
    const { placed } = layoutLabels(
      [
        {
          id: 'low',
          w: 40,
          h: 14,
          priority: 1,
          candidates: [{ x: 10, y: 10 }],
          slide: { step: 4, max: 40 },
        },
        { id: 'high', w: 40, h: 14, priority: 9, candidates: [{ x: 10, y: 10 }] },
      ],
      { bounds }
    )
    expect(placed.find((p) => p.id === 'high')).toMatchObject({ x: 10, y: 10 })
    expect(placed.find((p) => p.id === 'low')!.y).not.toBe(10)
  })

  it('prefers a later spot clear of the lines over an earlier one on a line', () => {
    const line = { x1: 0, y1: 17, x2: 300, y2: 17 }
    const { placed } = layoutLabels(
      [
        {
          id: 'a',
          w: 40,
          h: 14,
          candidates: [
            { x: 10, y: 10 },
            { x: 10, y: 40 },
          ],
        },
      ],
      { bounds, lines: [line] }
    )
    expect(placed[0]!.y).toBe(40)
  })

  it('still places a label on a line when that is the only free spot', () => {
    const line = { x1: 0, y1: 17, x2: 300, y2: 17 }
    const { placed, overflow } = layoutLabels(
      [{ id: 'a', w: 40, h: 14, candidates: [{ x: 10, y: 10 }] }],
      { bounds, lines: [line] }
    )
    expect(overflow).toEqual([])
    expect(placed[0]!.y).toBe(10)
  })

  it('stays clean over many crowded random requests', () => {
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let round = 0; round < 50; round++) {
      const obstacles: Rect[] = [{ x: rand() * 280, y: rand() * 180, w: 12, h: 12 }]
      const reqs: LabelRequest[] = Array.from({ length: 12 }, (_, i) => ({
        id: `l${i}`,
        w: 20 + rand() * 80,
        h: 14,
        priority: Math.floor(rand() * 5),
        candidates: [{ x: rand() * 260, y: rand() * 180 }],
        slide: { step: 4, max: 60 },
      }))
      const { placed, overflow } = layoutLabels(reqs, { bounds, obstacles, gap: 2 })
      expect(placed.length + overflow.length).toBe(12)
      expectClean(placed, obstacles)
    }
  })
})

describe('segmentHitsRect', () => {
  const r: Rect = { x: 10, y: 10, w: 20, h: 10 }
  it('sees a segment crossing the box', () => {
    expect(segmentHitsRect({ x1: 0, y1: 15, x2: 40, y2: 15 }, r)).toBe(true)
    expect(segmentHitsRect({ x1: 0, y1: 0, x2: 40, y2: 30 }, r)).toBe(true)
  })
  it('sees a segment that misses it', () => {
    expect(segmentHitsRect({ x1: 0, y1: 0, x2: 40, y2: 0 }, r)).toBe(false)
    expect(segmentHitsRect({ x1: 0, y1: 30, x2: 5, y2: 0 }, r)).toBe(false)
  })
})

describe('textWidth', () => {
  it('grows with the text and the weight', () => {
    expect(textWidth('Projected')).toBeGreaterThan(textWidth('End'))
    expect(textWidth('€1.25M', 12, 600)).toBeGreaterThan(textWidth('€1.25M', 12, 400))
    expect(textWidth('')).toBe(0)
  })
})

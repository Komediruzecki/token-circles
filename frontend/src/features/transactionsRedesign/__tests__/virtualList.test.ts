/**
 * The virtual list's arithmetic (virtualList.ts): where each item sits, which items a screen
 * needs, and how far to scroll so the rows in view stay put when heights change above them.
 */
import { describe, expect, it } from 'vitest'
import { anchorsAt, anchorShift, indexAt, offsetsOf, rangeFor } from '../virtualList'

describe('virtual list arithmetic', () => {
  it('places items by the sum of the heights above them', () => {
    const offsets = offsetsOf([10, 20, 30])
    expect(Array.from(offsets)).toEqual([0, 10, 30, 60])
    expect(Array.from(offsetsOf([]))).toEqual([0])
  })

  it('finds the item under a line, and clamps past either end', () => {
    const offsets = offsetsOf([10, 20, 30])
    expect(indexAt(offsets, -5)).toBe(0)
    expect(indexAt(offsets, 0)).toBe(0)
    expect(indexAt(offsets, 9.9)).toBe(0)
    expect(indexAt(offsets, 10)).toBe(1)
    expect(indexAt(offsets, 59)).toBe(2)
    expect(indexAt(offsets, 60)).toBe(3)
  })

  it('renders the screen plus the overscan, and a bounded number of rows however long the list', () => {
    const offsets = offsetsOf(new Array(10_000).fill(50))
    const range = rangeFor(offsets, 100_000, 100_800, 400)
    expect(range).toEqual({ start: 1992, end: 2025 })
    expect(range.end - range.start).toBeLessThan(40)
    expect(rangeFor(offsets, 0, 800, 400)).toEqual({ start: 0, end: 25 })
    expect(rangeFor(offsetsOf([]), 0, 800, 400)).toEqual({ start: 0, end: 0 })
  })

  it('keeps the rendered range while a small scroll stays inside it', () => {
    const offsets = offsetsOf(new Array(1000).fill(50))
    const first = rangeFor(offsets, 5000, 5800, 400)
    expect(rangeFor(offsets, 5050, 5850, 400, first)).toBe(first)
    const moved = rangeFor(offsets, 5600, 6400, 400, first)
    expect(moved).not.toBe(first)
    expect(moved.start).toBeGreaterThan(first.start)
  })

  it('scrolls by however far the row in view moved when rows above it change', () => {
    const before = offsetsOf([40, 40, 40, 40, 40])
    const keys = ['a', 'b', 'c', 'd', 'e']
    // The screen's top is 15px into row c.
    const anchors = anchorsAt(before, (i) => keys[i]!, 95)
    expect(anchors[0]).toEqual({ key: 'c', delta: 15 })
    // A row taller than its estimate above c, and one more row above it.
    const afterKeys = ['new', 'a', 'b', 'c', 'd', 'e']
    const after = offsetsOf([50, 40, 70, 40, 40, 40])
    const shift = anchorShift(after, (key) => afterKeys.indexOf(key), anchors, 95)
    expect(shift).toBe(80)
    // Nothing above moved: nothing to scroll.
    expect(anchorShift(before, (key) => keys.indexOf(key), anchors, 95)).toBe(0)
  })

  it('keeps the screen still by the next row when the row in view is deleted', () => {
    const before = offsetsOf([40, 40, 40, 40])
    const keys = ['a', 'b', 'c', 'd']
    const anchors = anchorsAt(before, (i) => keys[i]!, 50)
    expect(anchors.map((a) => a.key)).toEqual(['b', 'c', 'd'])
    const afterKeys = ['a', 'c', 'd']
    const after = offsetsOf([40, 40, 40])
    // b is gone; c sat at 80 and now sits at 40, so the screen moves up by 40 to keep c in place.
    expect(anchorShift(after, (key) => afterKeys.indexOf(key), anchors, 50)).toBe(-40)
  })
})

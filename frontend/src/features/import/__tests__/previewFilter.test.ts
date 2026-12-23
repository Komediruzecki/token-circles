import { describe, expect, it } from 'vitest'
import { filterCounts, visibleRowIndices } from '../previewFilter'
import type { PreviewRowSets } from '../previewFilter'

const sets: PreviewRowSets = {
  new: [1, 3, 6],
  changed: [2],
  waiting: [4],
  'read-differently': [1, 3],
  mirrored: [2, 5],
  existing: [0],
  duplicates: [5, 6],
}

describe('visibleRowIndices', () => {
  it('shows every row for all', () => {
    expect(visibleRowIndices('all', 7, sets)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('shows the rows behind each group, in the sheet order', () => {
    expect(visibleRowIndices('new', 7, { ...sets, new: [6, 1, 3] })).toEqual([1, 3, 6])
    expect(visibleRowIndices('changed', 7, sets)).toEqual([2])
    expect(visibleRowIndices('waiting', 7, sets)).toEqual([4])
    expect(
      visibleRowIndices('read-differently', 7, { ...sets, 'read-differently': [3, 1] })
    ).toEqual([1, 3])
    expect(visibleRowIndices('mirrored', 7, sets)).toEqual([2, 5])
    expect(visibleRowIndices('existing', 7, sets)).toEqual([0])
    expect(visibleRowIndices('duplicates', 7, sets)).toEqual([5, 6])
  })

  it('ignores an index past the last row', () => {
    expect(visibleRowIndices('waiting', 3, { ...sets, waiting: [1, 9] })).toEqual([1])
  })
})

describe('filterCounts', () => {
  it('counts each group once per row', () => {
    expect(filterCounts(7, { ...sets, mirrored: [2, 5, 5] })).toEqual({
      all: 7,
      new: 3,
      changed: 1,
      waiting: 1,
      'read-differently': 2,
      mirrored: 2,
      existing: 1,
      duplicates: 2,
    })
  })
})

describe('the New filter', () => {
  it('counts the rows the import adds, once each, and none past the last row', () => {
    expect(filterCounts(7, { ...sets, new: [2, 2, 4, 9] }).new).toBe(2)
    expect(filterCounts(7, { ...sets, new: [] }).new).toBe(0)
  })

  it('shows the same rows it counts', () => {
    const withNew = { ...sets, new: [5, 0, 5, 12] }
    expect(visibleRowIndices('new', 7, withNew)).toEqual([0, 5])
    expect(visibleRowIndices('new', 7, withNew)).toHaveLength(filterCounts(7, withNew).new)
  })
})

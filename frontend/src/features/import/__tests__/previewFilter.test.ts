import { describe, expect, it } from 'vitest'
import { filterCounts, visibleRowIndices } from '../previewFilter'
import type { PreviewRowSets } from '../previewFilter'

const sets: PreviewRowSets = {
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
      waiting: 1,
      'read-differently': 2,
      mirrored: 2,
      existing: 1,
      duplicates: 2,
    })
  })
})

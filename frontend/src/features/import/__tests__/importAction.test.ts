import { describe, expect, it } from 'vitest'
import { importAction } from '../importAction'

const ready = { otherChanges: false, counting: false, importing: false }

describe("the import's one action", () => {
  it('names the rows it adds', () => {
    expect(importAction({ ...ready, newRows: 4 })).toEqual({
      label: 'Import 4 new rows',
      disabled: false,
    })
    expect(importAction({ ...ready, newRows: 1 })).toEqual({
      label: 'Import 1 new row',
      disabled: false,
    })
    expect(importAction({ ...ready, newRows: 1204 }).label).toBe('Import 1,204 new rows')
  })

  it('offers nothing when the rows it sends add and change nothing', () => {
    expect(importAction({ ...ready, newRows: 0 })).toEqual({
      label: 'Nothing new to import',
      disabled: true,
    })
  })

  it('still imports when no row is new but rows link, book or wait at a check', () => {
    expect(importAction({ ...ready, newRows: 0, otherChanges: true })).toEqual({
      label: 'Import (no new rows)',
      disabled: false,
    })
  })

  it('counts the transactions the rows changed in the sheet update', () => {
    expect(importAction({ ...ready, newRows: 3, changedRows: 2 }).label).toBe(
      'Import 3 new rows, update 2'
    )
    expect(importAction({ ...ready, newRows: 0, changedRows: 1 })).toEqual({
      label: 'Update 1 transaction',
      disabled: false,
    })
    expect(importAction({ ...ready, newRows: 0, changedRows: 1204, otherChanges: true })).toEqual({
      label: 'Update 1,204 transactions',
      disabled: false,
    })
  })

  it('waits for the first count', () => {
    expect(importAction({ ...ready, newRows: null })).toEqual({
      label: 'Counting new rows',
      disabled: true,
    })
    expect(importAction({ ...ready, newRows: null, otherChanges: true }).disabled).toBe(true)
  })

  it('keeps the last label during a recount, and waits for it', () => {
    expect(importAction({ ...ready, newRows: 3, counting: true })).toEqual({
      label: 'Import 3 new rows',
      disabled: true,
    })
    expect(importAction({ ...ready, newRows: 0, otherChanges: true, counting: true })).toEqual({
      label: 'Import (no new rows)',
      disabled: true,
    })
  })

  it('imports the selected rows, without a number, when the count failed', () => {
    expect(importAction({ ...ready, newRows: null, countFailed: true })).toEqual({
      label: 'Import selected rows',
      disabled: false,
    })
    expect(
      importAction({ ...ready, newRows: null, countFailed: true, counting: true }).disabled
    ).toBe(true)
  })

  it('waits while the import runs', () => {
    expect(importAction({ ...ready, newRows: 3, importing: true }).disabled).toBe(true)
  })
})

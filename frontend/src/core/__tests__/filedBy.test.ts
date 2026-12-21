/**
 * Who filed a row (shared/filedBy.ts): the rules the two runtimes share. What each runtime stores
 * is in shared/contract/scenarios/filedBy.ts; the Worker's own writes in worker/test/filed-by.test.ts.
 */
import { describe, expect, it } from 'vitest'
import {
  filedAfterMove,
  filedColumns,
  filedMarkOf,
  namesCategory,
  NOT_FILED,
  readFiledMark,
  restoredFiled,
} from '../../../../shared/filedBy'
import { readReviewDetail, writeReviewDetail } from '../../../../shared/transferReviews'

const AT = '2026-03-02T09:00:00.000Z'
const row = (category_id: number | null, filed_category_id: number | null) => ({
  category_id,
  filed_by: filed_category_id === null ? null : 'keyword',
  filed_category_id,
  filed_at: filed_category_id === null ? null : AT,
})
const app = { by: 'keyword', at: AT }

describe('filedMarkOf', () => {
  it('reads the app’s filing only while the row is under the category it chose', () => {
    expect(filedMarkOf(row(7, 7))).toEqual(app)
    // A write that changes the category and knows nothing of the columns.
    expect(filedMarkOf(row(8, 7))).toBeNull()
    expect(filedMarkOf(row(null, 7))).toBeNull()
    expect(filedMarkOf(row(7, null))).toBeNull()
  })

  it('reads a row with no category, or without the columns, as nobody’s filing', () => {
    expect(filedMarkOf(row(null, null))).toBeNull()
    expect(filedMarkOf({ category_id: 7 })).toBeNull()
    expect(filedMarkOf({})).toBeNull()
  })

  it('reads a value it does not know as the person’s', () => {
    expect(filedMarkOf({ ...row(7, 7), filed_by: 'magic' })).toBeNull()
  })
})

describe('filedAfterMove', () => {
  it('takes a row the app filed under the category along', () => {
    expect(filedAfterMove(row(7, 7), 7, 9)).toEqual(filedColumns(readFiledMark(app), 9))
    expect(filedAfterMove(row(7, 7), 7, null)).toEqual(NOT_FILED)
  })

  it('never turns a row the person moved between the two into the app’s', () => {
    // Filed under 7 by the app, moved to 9 by the person: folding 7 into 9 makes the two ids equal.
    expect(filedAfterMove(row(9, 7), 7, 9)).toEqual(NOT_FILED)
    // Filed under 9 by the app, moved to 7 by the person.
    expect(filedAfterMove(row(7, 9), 7, 9)).toEqual(NOT_FILED)
  })

  it('leaves every other row as it is', () => {
    expect(filedAfterMove(row(9, 9), 7, 9)).toBeNull()
    expect(filedAfterMove(row(null, null), 7, 9)).toBeNull()
  })
})

describe('restoredFiled', () => {
  const map = new Map([
    [7, 70],
    [8, 80],
  ])
  it('moves the choice to the restored category', () => {
    expect(restoredFiled(row(7, 7), map)).toEqual({
      filed_by: 'keyword',
      filed_category_id: 70,
      filed_at: AT,
    })
  })
  it('drops a choice the file has no category for, and has none for an older file', () => {
    expect(restoredFiled(row(7, 5), map)).toEqual(NOT_FILED)
    expect(restoredFiled({ category_id: 7 }, map)).toEqual(NOT_FILED)
    expect(restoredFiled({ ...row(7, 7), filed_by: 3 }, map)).toEqual(NOT_FILED)
  })
})

describe('namesCategory', () => {
  it('is true for any category an edit sends, none included', () => {
    expect(namesCategory({ category_id: 7 })).toBe(true)
    expect(namesCategory({ category_id: null })).toBe(true)
    expect(namesCategory({ notes: 'x' })).toBe(false)
    expect(namesCategory(null)).toBe(false)
  })
})

describe('a link’s record', () => {
  const restore = {
    type: 'expense',
    account_id: 1,
    transfer_account_id: null,
    category_id: 7,
    category_name: '',
    date: '2026-03-02',
    transfer_date: null,
    description: 'Market 12',
    notes: '',
    note_line: null,
  }
  const detail = readReviewDetail(null)

  it('keeps who filed each row, and says nothing for a person', () => {
    const mark = readFiledMark(app)!
    const second = { category_id: null, category_name: 'Provisions' }
    const filed = {
      ...detail,
      restore: { ...restore, filed: mark },
      second: { ...second, filed: mark },
    }
    expect(readReviewDetail(writeReviewDetail(filed))).toEqual(filed)
    const theirs = { ...detail, restore, second }
    expect(writeReviewDetail(theirs)).not.toContain('iled')
    expect(readReviewDetail(writeReviewDetail(theirs))).toEqual(theirs)
  })
})

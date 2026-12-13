/**
 * What an import's log keeps about the rows it held back (shared/importLogDetails.ts): each row by
 * its row in the source, so Recent imports can say which rows to fix. Invented values only.
 */
import { describe, expect, it } from 'vitest'
import {
  issueMessagesForLog,
  LOGGED_SKIPPED_ROWS,
  skippedRowsForLog,
} from '../../../../shared/importLogDetails'

describe('skippedRowsForLog', () => {
  const skipped = [
    { index: 0, label: '01/03/2026 · Coffee', reason: 'The amount is not a number.' },
    { index: 2, reason: 'The date does not exist.' },
  ]

  it('gives each held row its row in the source, the header being row 1', () => {
    expect(skippedRowsForLog(skipped)).toEqual([
      { row: 2, label: '01/03/2026 · Coffee', reason: 'The amount is not a number.' },
      { row: 4, reason: 'The date does not exist.' },
    ])
  })

  it('maps the rows of a partial import back to the source', () => {
    // The import was sent source rows 3, 7 and 9 (indices); its row 0 is source index 3.
    expect(skippedRowsForLog(skipped, [3, 7, 9]).map((r) => r.row)).toEqual([5, 11])
  })

  it('keeps at most a set number, and drops what it cannot read', () => {
    const many = Array.from({ length: LOGGED_SKIPPED_ROWS + 5 }, (_, index) => ({
      index,
      reason: 'x',
    }))
    expect(skippedRowsForLog(many)).toHaveLength(LOGGED_SKIPPED_ROWS)
    expect(skippedRowsForLog([{ reason: 'no index' }, null, 'text', { index: 1 }])).toEqual([])
    expect(skippedRowsForLog(undefined)).toEqual([])
  })
})

describe('issueMessagesForLog', () => {
  it('keeps each issue sentence', () => {
    expect(
      issueMessagesForLog([
        { kind: 'mirrored_move', message: 'Two rows look alike.' },
        { kind: 'x' },
      ])
    ).toEqual(['Two rows look alike.'])
    expect(issueMessagesForLog(null)).toEqual([])
  })
})

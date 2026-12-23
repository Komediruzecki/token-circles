/**
 * What the screens say after Import anyway and Skip (core/checkedPeriod.ts), and how a waiting row
 * reads (WaitingRows.tsx). Counts come from the rows acted on. Invented values only.
 */
import { describe, expect, it } from 'vitest'
import { emptyCheckedPeriodResult } from '../../../../shared/checkedPeriod'
import { waitingAccounts, waitingAmount } from '../../features/WaitingRows'
import { importedLine, skippedLine, stillWaitingLine } from '../checkedPeriod'
import type { CheckedPeriodItemView } from '../../../../shared/checkedPeriod'

const result = (
  counts: Partial<Record<'imported' | 'linked' | 'already_in' | 'skipped', number>>
) => ({
  ...emptyCheckedPeriodResult(false),
  ...counts,
})

describe('what Import anyway and Skip say', () => {
  it('counts each outcome of Import anyway, in one line', () => {
    expect(importedLine(result({ imported: 1 }))).toBe('1 row imported.')
    expect(importedLine(result({ imported: 2, linked: 1 }))).toBe(
      '2 rows imported, 1 row linked with its transfer.'
    )
    expect(importedLine(result({ linked: 2, already_in: 1 }))).toBe(
      '2 rows linked with their transfers, 1 row already in.'
    )
    expect(importedLine(result({}))).toBe('Nothing imported.')
  })

  it('says a skipped row stays out of later imports too', () => {
    expect(skippedLine(result({ skipped: 1 }))).toBe('1 row skipped. Later imports skip it too.')
    expect(skippedLine(result({ skipped: 3 }))).toBe('3 rows skipped. Later imports skip them too.')
    expect(skippedLine(result({}))).toBe('Nothing skipped.')
  })

  it('names the rows still waiting with the first reason', () => {
    expect(stillWaitingLine(result({}))).toBeNull()
    const refused = {
      ...result({}),
      refused: [
        { id: 4, error: 'Row 4 no longer waits at a balance check.' },
        { id: 5, error: 'Another reason' },
      ],
    }
    expect(stillWaitingLine(refused)).toBe(
      '2 rows still wait: Row 4 no longer waits at a balance check.'
    )
  })
})

describe('a waiting row as it reads', () => {
  const item = (over: Partial<CheckedPeriodItemView>): CheckedPeriodItemView => ({
    id: 1,
    source_id: 11,
    date: '2026-11-10',
    description: 'Market',
    amount: 10.25,
    currency: 'EUR',
    from_account_id: 4,
    from_account: 'Everyday',
    to_account_id: null,
    to_account: null,
    reason: '',
    checks: [],
    created_at: '2026-12-01T08:00:00Z',
    twin: null,
    effect: null,
    ...over,
  })

  it('names the accounts and signs the amount by the side of the move', () => {
    expect(waitingAccounts(item({}))).toBe('Everyday')
    expect(waitingAmount(item({}))).toMatch(/^-.*10\.25/)
    const income = item({
      from_account_id: null,
      from_account: null,
      to_account_id: 4,
      to_account: 'Everyday',
    })
    expect(waitingAccounts(income)).toBe('Everyday')
    expect(waitingAmount(income)).toMatch(/^\+.*10\.25/)
    const move = item({ to_account_id: 6, to_account: 'Jar' })
    expect(waitingAccounts(move)).toBe('Everyday to Jar')
    expect(waitingAmount(move)).toMatch(/^[^+-].*10\.25/)
  })
})

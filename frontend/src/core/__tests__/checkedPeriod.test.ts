/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts): what a request names, how the
 * rows are listed by check, and how a backup moves an item's accounts. Every value is invented.
 */
import { describe, expect, it } from 'vitest'
import {
  CHECKED_PERIOD_KIND,
  CHECKED_PERIOD_MESSAGES,
  checkedPeriodList,
  chosenItems,
  countOutcomes,
  emptyCheckedPeriodResult,
  MAX_CHECKED_PERIOD_IDS,
  namesOneRow,
  readCheckedPeriodDetail,
  readCheckedPeriodRequest,
  RELEASED_AT_ONCE,
  remapCheckedPeriodDetail,
  replayGroups,
  waitingAtCheckLine,
} from '../../../../shared/checkedPeriod'
import type { ReplayItem } from '../../../../shared/checkedPeriod'
import type { TransferReviewRow } from '../../../../shared/transferReviews'

const EVERYDAY = 4
const SAVINGS = 5

const item = (
  id: number,
  date: string,
  checks: Array<{ account_id: number; as_of_date: string }>,
  over: Partial<TransferReviewRow> = {}
): TransferReviewRow =>
  ({
    id,
    profile_id: 1,
    kind: CHECKED_PERIOD_KIND,
    status: 'open',
    first_transaction_id: null,
    first_source_id: 100 + id,
    second_transaction_id: null,
    second_source_id: null,
    pair_key: `checked:${100 + id}`,
    proposed_from_account_id: checks[0]?.account_id ?? null,
    proposed_to_account_id: null,
    proposed_amount: 10.25,
    proposed_currency: 'EUR',
    proposed_date: date,
    proposed_transfer_date: null,
    proposed_description: `Row ${id}`,
    reason: 'A reason',
    detail: JSON.stringify({ checks, row: {}, reading: {} }),
    created_at: '2026-12-01T10:00:00Z',
    decided_at: null,
    ...over,
  }) as TransferReviewRow

const names = (id: number | null) =>
  id === EVERYDAY ? 'Everyday' : id === SAVINGS ? 'Savings' : null

describe('a request for rows waiting at a check', () => {
  it('names its rows by id or by account, never both or neither', () => {
    expect(readCheckedPeriodRequest({ ids: [3, 3, 4] })).toEqual({
      ok: true,
      value: {
        ids: [3, 4],
        accountId: null,
        asOfDate: null,
        dryRun: false,
        confirm: false,
        check: 'keep',
      },
    })
    expect(
      readCheckedPeriodRequest({
        account_id: EVERYDAY,
        as_of_date: '2026-11-30',
        dry_run: true,
        confirmCheckChange: true,
      })
    ).toEqual({
      ok: true,
      value: {
        ids: null,
        accountId: EVERYDAY,
        asOfDate: '2026-11-30',
        dryRun: true,
        confirm: true,
        check: 'keep',
      },
    })
    const choose = { ok: false, fields: { ids: CHECKED_PERIOD_MESSAGES.choose } }
    expect(readCheckedPeriodRequest({})).toEqual(choose)
    expect(readCheckedPeriodRequest({ ids: [1], account_id: EVERYDAY })).toEqual(choose)
  })

  it('refuses ids, accounts and days it cannot read, each in its own words', () => {
    expect(readCheckedPeriodRequest({ ids: [] })).toEqual({
      ok: false,
      fields: { ids: CHECKED_PERIOD_MESSAGES.ids },
    })
    expect(readCheckedPeriodRequest({ ids: [1.5] })).toMatchObject({ ok: false })
    const ids = Array.from({ length: MAX_CHECKED_PERIOD_IDS }, (_, i) => i + 1)
    expect(readCheckedPeriodRequest({ ids })).toMatchObject({ ok: true })
    expect(readCheckedPeriodRequest({ ids: [...ids, ids.length + 1] })).toEqual({
      ok: false,
      fields: { ids: CHECKED_PERIOD_MESSAGES.ids },
    })
    expect(readCheckedPeriodRequest({ account_id: 'abc' })).toEqual({
      ok: false,
      fields: { account_id: CHECKED_PERIOD_MESSAGES.account },
    })
    expect(readCheckedPeriodRequest({ account_id: EVERYDAY, as_of_date: '2026-02-30' })).toEqual({
      ok: false,
      fields: { as_of_date: CHECKED_PERIOD_MESSAGES.asOfDate },
    })
    // A day names one check of an account: alone it names nothing.
    expect(readCheckedPeriodRequest({ ids: [1], as_of_date: '2026-11-30' })).toEqual({
      ok: false,
      fields: { as_of_date: CHECKED_PERIOD_MESSAGES.asOfDate },
    })
  })

  it('chooses the open items of the ids, the account or the one check', () => {
    const open = [
      item(1, '2026-10-10', [{ account_id: EVERYDAY, as_of_date: '2026-10-31' }]),
      item(2, '2026-11-10', [{ account_id: EVERYDAY, as_of_date: '2026-11-30' }]),
      item(3, '2026-11-12', [{ account_id: SAVINGS, as_of_date: '2026-11-30' }]),
      item(4, '2026-11-13', [{ account_id: EVERYDAY, as_of_date: '2026-11-30' }], {
        status: 'linked',
      }),
      item(5, '2026-11-14', [], { kind: 'waiting' }),
    ]
    const ids = (request: Parameters<typeof chosenItems>[1]) =>
      chosenItems(open, request).map((review) => review.id)
    expect(ids({ ids: [2, 4, 5, 9], accountId: null, asOfDate: null })).toEqual([2])
    expect(ids({ ids: null, accountId: EVERYDAY, asOfDate: null })).toEqual([1, 2])
    expect(ids({ ids: null, accountId: EVERYDAY, asOfDate: '2026-11-30' })).toEqual([2])
    expect(ids({ ids: null, accountId: SAVINGS, asOfDate: '2026-10-31' })).toEqual([])
  })
})

describe('the rows waiting at each check', () => {
  it('lists the rows oldest first, counted at each check they wait at', () => {
    const list = checkedPeriodList(
      [
        item(3, '2026-11-12', [{ account_id: EVERYDAY, as_of_date: '2026-11-30' }]),
        // A transfer between two checked accounts waits at both checks.
        item(1, '2026-11-12', [
          { account_id: EVERYDAY, as_of_date: '2026-11-30' },
          { account_id: SAVINGS, as_of_date: '2026-11-30' },
        ]),
        item(2, '2026-10-10', [{ account_id: EVERYDAY, as_of_date: '2026-10-31' }]),
        item(4, '2026-10-11', [{ account_id: EVERYDAY, as_of_date: '2026-10-31' }], {
          status: 'linked',
        }),
      ],
      names
    )
    expect(list.total).toBe(3)
    expect(list.items.map((view) => view.id)).toEqual([2, 1, 3])
    expect(list.checks.map((group) => [group.account, group.as_of_date, group.item_ids])).toEqual([
      ['Everyday', '2026-10-31', [2]],
      ['Everyday', '2026-11-30', [1, 3]],
      ['Savings', '2026-11-30', [1]],
    ])
    expect(list.checks[1].message).toBe('2 rows wait at your 30 Nov 2026 check on Everyday.')
    expect(list.items[1].checks).toEqual([
      { account_id: EVERYDAY, account: 'Everyday', as_of_date: '2026-11-30' },
      { account_id: SAVINGS, account: 'Savings', as_of_date: '2026-11-30' },
    ])
  })

  it('says one row in the singular, and leaves out an account it cannot name', () => {
    expect(waitingAtCheckLine(1, '2026-10-14', 'Everyday')).toBe(
      '1 row waits at your 14 Oct 2026 check on Everyday.'
    )
    expect(waitingAtCheckLine(3, '2026-10-14', null)).toBe('3 rows wait at your 14 Oct 2026 check.')
  })

  it('counts the outcomes from the rows acted on', () => {
    const result = emptyCheckedPeriodResult(false)
    result.items.push(
      { id: 1, outcome: 'imported' },
      { id: 2, outcome: 'linked' },
      { id: 3, outcome: 'imported' },
      { id: 4, outcome: 'already_in' }
    )
    expect(countOutcomes(result)).toMatchObject({
      imported: 2,
      linked: 1,
      already_in: 1,
      skipped: 0,
    })
  })
})

describe('a waiting row in a backup and a replay', () => {
  it('names one row, as a waiting sub-account row does', () => {
    expect(namesOneRow({ kind: CHECKED_PERIOD_KIND, second_source_id: null })).toBe(true)
    expect(namesOneRow({ kind: 'waiting' })).toBe(true)
    expect(namesOneRow({ kind: 'pair', second_source_id: null })).toBe(false)
    expect(namesOneRow({ kind: CHECKED_PERIOD_KIND, second_source_id: 8 })).toBe(false)
  })

  it('moves its checks and default account to the restored ids, dropping one the file lacks', () => {
    const raw = JSON.stringify({
      checks: [
        { account_id: EVERYDAY, as_of_date: '2026-11-30' },
        { account_id: 99, as_of_date: '2026-11-30' },
      ],
      row: { date: '2026-11-10', description: 'Market' },
      reading: { defaultCurrency: 'EUR', defaultAccountId: EVERYDAY, statement: true },
    })
    const moved = readCheckedPeriodDetail(remapCheckedPeriodDetail(raw, new Map([[EVERYDAY, 41]])))
    expect(moved.checks).toEqual([{ account_id: 41, as_of_date: '2026-11-30' }])
    expect(moved.reading).toMatchObject({
      defaultAccountId: 41,
      defaultCurrency: 'EUR',
      statement: true,
    })
    expect(moved.row).toEqual({ date: '2026-11-10', description: 'Market' })
  })

  it('reads an unreadable detail as waiting at no check', () => {
    expect(readCheckedPeriodDetail('not json').checks).toEqual([])
    expect(readCheckedPeriodDetail(null).reading.defaultAccountId).toBeNull()
  })

  it('imports again the rows of one import read alike in one run', () => {
    const replay = (id: number, importId: string, currency: string): ReplayItem => ({
      review: item(id, '2026-11-10', []),
      source: {
        id: 100 + id,
        import_id: importId,
        kind: 'csv',
        source_ref: null,
        raw_row: null,
        occurrence: 1,
      },
      detail: readCheckedPeriodDetail({
        checks: [],
        row: {},
        reading: { defaultCurrency: currency },
      }),
    })
    const groups = replayGroups([
      replay(1, 'a', 'EUR'),
      replay(2, 'b', 'EUR'),
      replay(3, 'a', 'EUR'),
      replay(4, 'a', 'USD'),
    ])
    expect(groups.map((group) => group.map((one) => one.review.id))).toEqual([[1, 3], [2], [4]])
    // A long list goes in parts, in order.
    const many = Array.from({ length: RELEASED_AT_ONCE * 2 + 1 }, (_, i) => replay(i, 'a', 'EUR'))
    const parts = replayGroups(many)
    expect(parts.map((part) => part.length)).toEqual([RELEASED_AT_ONCE, RELEASED_AT_ONCE, 1])
    expect(parts.flat()).toEqual(many)
  })
})

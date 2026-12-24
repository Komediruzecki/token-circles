/**
 * Rows waiting at a balance check, asked as one question (shared/waitingQuestion.ts): the two
 * figures, the check lines, the twin rule, and the list's accounts. Invented accounts, payees,
 * dates and amounts only.
 */
import { describe, expect, it } from 'vitest'
import {
  CHECKED_PERIOD_KIND,
  checkedPeriodList,
  readCheckedPeriodDetail,
  readCheckedPeriodRequest,
  remapCheckedPeriodDetail,
  waitingReads,
} from '../../../../shared/checkedPeriod'
import {
  fallbackTwins,
  heldRowTwins,
  nearerFigure,
  sharePayeeWord,
  waitingCheckLine,
  waitingFigures,
  waitingQuestion,
} from '../../../../shared/waitingQuestion'
import type { CheckedPeriodDetail, WaitingLedger } from '../../../../shared/checkedPeriod'
import type { TransferReviewRow } from '../../../../shared/transferReviews'
import type { WaitingAccountView, WaitingStoredRow } from '../../../../shared/waitingQuestion'

const EVERYDAY = 4
const JAR = 5
const euros = (amount: number) => `€${amount.toFixed(2)}`

const account = (over: Partial<WaitingAccountView> = {}): WaitingAccountView => ({
  account_id: EVERYDAY,
  account: 'Example everyday',
  type: 'checking',
  balance: 225,
  checks: [{ as_of_date: '2026-10-12', balance: 240, source: 'you' }],
  asks: true,
  ...over,
})

describe('the two figures', () => {
  const rows = [
    { id: 1, date: '2026-10-07', effect: -12.4 },
    { id: 2, date: '2026-10-09', effect: -31.5 },
    { id: 3, date: '2026-10-10', effect: -20.1 },
  ]

  it('keeps the balance now, and moves it by the rows', () => {
    expect(waitingFigures(account(), rows)).toEqual({
      keep: 225,
      move: 161,
      counted: [1, 2, 3],
      checks: [{ as_of_date: '2026-10-12', from: 240, to: 176 }],
      same: false,
    })
  })

  it('moves each later check by the rows dated on or before it', () => {
    const figures = waitingFigures(
      account({
        checks: [
          { as_of_date: '2026-10-08', balance: 250, source: 'you' },
          { as_of_date: '2026-10-12', balance: 240, source: 'you' },
        ],
      }),
      rows
    )
    expect(figures?.checks).toEqual([
      { as_of_date: '2026-10-08', from: 250, to: 237.6 },
      { as_of_date: '2026-10-12', from: 240, to: 176 },
    ])
  })

  it('follows the rows: one skipped changes both at once', () => {
    expect(waitingFigures(account(), rows.slice(1))).toMatchObject({ keep: 225, move: 173.4 })
  })

  it('counts an income up, and leaves out a row whose effect is not known', () => {
    const figures = waitingFigures(account(), [
      { id: 1, date: '2026-10-07', effect: 40 },
      { id: 2, date: '2026-10-08', effect: null },
    ])
    expect(figures).toMatchObject({ move: 265, counted: [1] })
  })

  it('asks nothing at a check that is not the person’s own, or with nothing to count', () => {
    for (const source of ['statement', 'bank_api', 'migrated']) {
      const checks = [{ as_of_date: '2026-10-12', balance: 240, source }]
      expect(waitingFigures(account({ checks }), rows), source).toBeNull()
    }
    expect(waitingFigures(account(), [{ id: 9, date: '2026-10-07', effect: null }])).toBeNull()
  })

  it('goes by the rows it is given: one from before a statement leaves nothing to ask', () => {
    const checks = [
      { as_of_date: '2026-09-21', balance: 90, source: 'statement' },
      { as_of_date: '2026-10-12', balance: 240, source: 'you' },
    ]
    const older = { id: 9, date: '2026-09-11', effect: -5 }
    const both = account({ checks, asks: false })
    expect(waitingFigures(both, [older, ...rows])).toBeNull()
    // With the older row skipped, every check left to move is the person's own.
    expect(waitingFigures(both, rows)?.checks.map((check) => check.as_of_date)).toEqual([
      '2026-10-12',
    ])
  })

  it('says when the rows cancel out', () => {
    const figures = waitingFigures(account(), [
      { id: 1, date: '2026-10-07', effect: -10 },
      { id: 2, date: '2026-10-08', effect: 10 },
    ])
    expect(figures).toMatchObject({ keep: 225, move: 225, same: true })
  })

  it('writes each check line as values', () => {
    const line = { as_of_date: '2026-10-12', from: 240, to: 176 }
    expect(waitingCheckLine(line, 'move', euros, '2026-10-14')).toBe(
      '12 Oct check €240.00 → €176.00'
    )
    expect(waitingCheckLine(line, 'keep', euros, '2026-10-14')).toBe('12 Oct check stays €240.00')
    expect(waitingCheckLine(line, 'keep', euros, '2027-01-01')).toBe(
      '12 Oct 2026 check stays €240.00'
    )
  })

  it('takes the nearer figure for another amount', () => {
    const figures = { keep: 225, move: 161 }
    expect(nearerFigure(figures, 170)).toBe('move')
    expect(nearerFigure(figures, 210)).toBe('keep')
    expect(nearerFigure(figures, 193)).toBe('keep')
  })

  it('asks a cash account what is in it', () => {
    expect(waitingQuestion('cash')).toBe('How much is in it now?')
    expect(waitingQuestion('checking')).toBe('What does your bank show now?')
  })
})

describe('the twin', () => {
  const coffee = (date: string) => ({
    type: 'expense',
    account: EVERYDAY,
    transferAccount: null,
    currency: 'EUR',
    amount: 3.2,
    date,
  })

  it('shares a payee word, not a word about how the money moved', () => {
    expect(sharePayeeWord('EXAMPLE COFFEE 0042 ZAGREB', 'Example Coffee')).toBe(true)
    expect(sharePayeeWord('Card payment', 'Card payment Bakery')).toBe(false)
  })

  it('finds a look-alike typed by hand, one for one, the nearest first', () => {
    const stored = [
      { ...coffee('2026-10-01'), item: 'typed-10', sources: [], recognised: [] },
      { ...coffee('2026-10-05'), item: 'typed-14', sources: [], recognised: [] },
    ]
    const found = heldRowTwins(
      [
        { index: 0, row: coffee('2026-10-04'), description: 'Example Coffee' },
        { index: 1, row: coffee('2026-10-03'), description: 'Example Coffee' },
      ],
      stored,
      'statement',
      []
    )
    expect([...found.entries()].sort()).toEqual([
      [0, 'typed-14'],
      [1, 'typed-10'],
    ])
  })

  it('finds none further than five days, in another amount or recognised as a row here', () => {
    const stored = [
      { ...coffee('2026-09-22'), item: 'far', sources: [], recognised: [] },
      { ...coffee('2026-10-03'), amount: 3.21, item: 'cent', sources: [], recognised: [] },
      { ...coffee('2026-10-03'), item: 'seen', sources: [], recognised: [coffee('2026-10-03')] },
    ]
    const held = [{ index: 0, row: coffee('2026-10-03'), description: 'Example Coffee' }]
    expect(heldRowTwins(held, stored, 'statement', []).size).toBe(0)
  })

  it('takes a line of the same sheet the read no longer has, with a payee word in common', () => {
    const held = [{ index: 3, row: coffee('2026-10-03'), description: 'Example Coffee' }]
    const gone = { item: 'line', row: coffee('2026-10-02'), texts: ['Coffee, Example'] }
    expect(heldRowTwins(held, [], 'ledger', [gone]).get(3)).toBe('line')
    const other = { item: 'line', row: coffee('2026-10-02'), texts: ['Bakery'] }
    expect(heldRowTwins(held, [], 'ledger', [other]).size).toBe(0)
  })

  it('falls back for rows held by 6.0.x against the stored rows with a payee word', () => {
    const stored: WaitingStoredRow[] = [
      {
        id: 70,
        date: '2026-10-02',
        description: 'Example Coffee',
        amount: 3.2,
        currency: 'EUR',
        type: 'expense',
        account_id: EVERYDAY,
        transfer_account_id: null,
      },
      {
        id: 71,
        date: '2026-10-03',
        description: 'Kiosk',
        amount: 3.2,
        currency: 'EUR',
        type: 'expense',
        account_id: EVERYDAY,
        transfer_account_id: null,
      },
    ]
    const item = {
      id: 9,
      date: '2026-10-03',
      description: 'EXAMPLE COFFEE 0042',
      amount: 3.2,
      currency: 'EUR',
      from_account_id: EVERYDAY,
      to_account_id: null,
    }
    expect(fallbackTwins([item], stored).get(9)?.id).toBe(70)
    expect(fallbackTwins([item], stored, new Set([70])).size).toBe(0)
  })
})

describe('the list says what the question needs', () => {
  const detail = (over: Partial<CheckedPeriodDetail> = {}): string =>
    JSON.stringify({
      checks: [{ account_id: EVERYDAY, as_of_date: '2026-10-12' }],
      row: { amount: '-12.40' },
      reading: { defaultCurrency: 'EUR' },
      amount_local: 12.4,
      twin: null,
      ...over,
    })
  const review = (id: number, over: Partial<TransferReviewRow> = {}): TransferReviewRow =>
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
      proposed_from_account_id: EVERYDAY,
      proposed_to_account_id: null,
      proposed_amount: 12.4,
      proposed_currency: 'EUR',
      proposed_date: '2026-10-07',
      proposed_transfer_date: null,
      proposed_description: 'Market',
      reason: '',
      detail: detail(),
      created_at: '2026-10-13T08:00:00Z',
      ...over,
    }) as TransferReviewRow
  const ledger = (over: Partial<WaitingLedger> = {}): WaitingLedger => ({
    accounts: [
      { id: EVERYDAY, name: 'Example everyday', type: 'checking', balance: 225, currency: 'EUR' },
      { id: JAR, name: 'Jar', type: 'savings', balance: 10, currency: 'EUR' },
    ],
    anchors: [
      { id: 1, account_id: EVERYDAY, as_of_date: '2026-08-23', balance: 0, source: 'migrated' },
      { id: 2, account_id: EVERYDAY, as_of_date: '2026-09-22', balance: 260, source: 'you' },
      { id: 3, account_id: EVERYDAY, as_of_date: '2026-10-12', balance: 240, source: 'you' },
    ],
    transactions: [],
    ...over,
  })
  const name = (id: number | null) =>
    id === EVERYDAY ? 'Example everyday' : id === JAR ? 'Jar' : null

  it('gives each account its balance, its checks from the earliest row, and asks', () => {
    const list = checkedPeriodList([review(1)], name, ledger())
    expect(list.accounts).toEqual([
      {
        account_id: EVERYDAY,
        account: 'Example everyday',
        type: 'checking',
        balance: 225,
        checks: [{ as_of_date: '2026-10-12', balance: 240, source: 'you' }],
        asks: true,
      },
    ])
    expect(list.items[0]).toMatchObject({ effect: -12.4, twin: null })
  })

  it("asks nothing when a check on or after the rows is a statement's", () => {
    const anchors = ledger().anchors.map((a) => (a.id === 3 ? { ...a, source: 'statement' } : a))
    const list = checkedPeriodList([review(1)], name, ledger({ anchors }))
    expect(list.accounts[0]?.asks).toBe(false)
  })

  it('counts an income up, and knows no value in another currency without Amount (local)', () => {
    const list = checkedPeriodList(
      [
        review(1, { proposed_from_account_id: null, proposed_to_account_id: EVERYDAY }),
        review(2, {
          proposed_currency: 'USD',
          proposed_amount: 20,
          detail: detail({ amount_local: null }),
        }),
        review(3, {
          proposed_currency: 'USD',
          proposed_amount: 20,
          detail: detail({ amount_local: 18.4, row: { amount: '-20', amount_local: '-18.40' } }),
        }),
      ],
      name,
      ledger()
    )
    expect(list.items.map((item) => item.effect)).toEqual([12.4, null, -18.4])
  })

  it('leaves out a move between two accounts that both wait', () => {
    const list = checkedPeriodList(
      [
        review(1, {
          proposed_to_account_id: JAR,
          detail: detail({
            checks: [
              { account_id: EVERYDAY, as_of_date: '2026-10-12' },
              { account_id: JAR, as_of_date: '2026-10-12' },
            ],
          }),
        }),
      ],
      name,
      ledger()
    )
    expect(list.items[0]?.effect).toBeNull()
  })

  it('shows a twin only while it is there with the row’s amount', () => {
    const twin: WaitingStoredRow = {
      id: 70,
      date: '2026-10-06',
      description: 'Market',
      amount: 12.4,
      currency: 'EUR',
      type: 'expense',
      account_id: EVERYDAY,
      transfer_account_id: null,
    }
    const items = [review(1, { detail: detail({ twin: 70 }) })]
    expect(checkedPeriodList(items, name, ledger({ transactions: [twin] })).items[0]?.twin).toEqual(
      { transaction_id: 70, date: '2026-10-06', description: 'Market' }
    )
    const changed = { ...twin, amount: 13.4 }
    expect(
      checkedPeriodList(items, name, ledger({ transactions: [changed] })).items[0]?.twin
    ).toBeNull()
    expect(checkedPeriodList(items, name, ledger()).items[0]?.twin).toBeNull()
  })

  it('reads what to load: the twins, and the days near rows that kept none', () => {
    const older = review(2, {
      proposed_date: '2026-09-22',
      detail: JSON.stringify({ checks: [{ account_id: EVERYDAY, as_of_date: '2026-10-12' }] }),
    })
    expect(waitingReads([review(1, { detail: detail({ twin: 70 }) }), older])).toEqual({
      twinIds: [70],
      accountIds: [EVERYDAY],
      near: { from: '2026-09-17', to: '2026-09-27', accountIds: [EVERYDAY] },
    })
  })
})

describe('the detail keeps the twin and the base value', () => {
  it('reads them, and an item held by 6.0.x has neither', () => {
    const read = readCheckedPeriodDetail(JSON.stringify({ amount_local: 12.4, twin: 70 }))
    expect(read).toMatchObject({ amount_local: 12.4, twin: 70 })
    const older = readCheckedPeriodDetail(JSON.stringify({ checks: [] }))
    expect('twin' in older || 'amount_local' in older).toBe(false)
  })

  it('moves the twin to the restored transaction, or drops it', () => {
    const raw = JSON.stringify({ checks: [{ account_id: 1, as_of_date: '2026-10-12' }], twin: 70 })
    const moved = JSON.parse(remapCheckedPeriodDetail(raw, new Map([[1, 8]]), new Map([[70, 700]])))
    expect(moved).toMatchObject({ twin: 700, checks: [{ account_id: 8 }] })
    const dropped = JSON.parse(remapCheckedPeriodDetail(raw, null, new Map()))
    expect(dropped).toMatchObject({ twin: null, checks: [{ account_id: 1 }] })
  })
})

describe('a request says keep or move', () => {
  it('keeps when it says nothing, and refuses anything else', () => {
    expect(readCheckedPeriodRequest({ ids: [1] })).toMatchObject({
      ok: true,
      value: { check: 'keep' },
    })
    expect(readCheckedPeriodRequest({ ids: [1], check: 'move' })).toMatchObject({
      value: { check: 'move' },
    })
    expect(readCheckedPeriodRequest({ ids: [1], check: 'shift' })).toEqual({
      ok: false,
      fields: { check: "Send check as 'keep' or 'move', or leave it out to keep the checks." },
    })
  })
})

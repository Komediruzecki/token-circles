/**
 * The matcher that links a move recorded twice (shared/transferLinks.ts), read on its own: which
 * pairs link, which wait for review, and why. The planner's use of it is in importPlan.test.ts.
 * Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LINK_SETTINGS,
  effectiveLinkSettings,
  isGenericBankText,
  linkedDescription,
  linkedNotes,
  matchTransfers,
  normalizeLinkText,
  notesWithoutLine,
  proposalDigest,
  readAutoLinkFrom,
  readTransferDecision,
  readTransferSectionDecision,
  readWindowDays,
  suggestedLinks,
  transferPairKey,
} from '../../../../shared/transferLinks'
import type { LinkCandidate, LinkMatch } from '../../../../shared/transferLinks'

const BANK = 1
const WALLET = 2
const JOINT = 3
const SAVINGS = 4

let next = 0
/** A row the matcher reads. Stored unless said otherwise, each with a source of its own. */
const candidate = (over: Partial<LinkCandidate>): LinkCandidate => {
  next += 1
  return {
    ref: `r${String(next).padStart(3, '0')}`,
    incoming: true,
    kind: 'move',
    from: BANK,
    to: WALLET,
    amount: 40,
    currency: 'EUR',
    date: '2026-03-01',
    side: null,
    statementAccount: null,
    fingerprint: null,
    mop: 'bank',
    text: `line ${next}`,
    category: null,
    categoryExcluded: false,
    transferSignal: false,
    rank: [1, 0, 1, 0, next],
    sourceId: null,
    ...over,
  }
}
const out = (over: Partial<LinkCandidate> = {}) =>
  candidate({ kind: 'out', from: BANK, to: null, rank: [1, 1, 1, 0, next + 1], ...over })
const into = (over: Partial<LinkCandidate> = {}) =>
  candidate({
    kind: 'in',
    from: null,
    to: WALLET,
    mop: 'wallet',
    rank: [1, 1, 1, 0, next + 1],
    ...over,
  })

const match = (rows: LinkCandidate[], settings = DEFAULT_LINK_SETTINGS, needsIncoming = true) =>
  matchTransfers(rows, settings, { needsIncoming })
const outcomes = (matches: LinkMatch[]) =>
  matches.map((m) => [m.shape, m.outcome, m.kept.ref, m.other.ref, m.reasons])

describe('settings', () => {
  it('reads the windows as whole days up to the cap, and the link-from date as a day', () => {
    expect(readWindowDays(3)).toBe(3)
    expect(readWindowDays('4')).toBe(4)
    expect(readWindowDays(0)).toBe(0)
    expect([
      readWindowDays(15),
      readWindowDays(-1),
      readWindowDays(1.5),
      readWindowDays('x'),
    ]).toEqual([null, null, null, null])
    expect(readAutoLinkFrom('2026-03-01')).toBe('2026-03-01')
    expect(readAutoLinkFrom('')).toBeNull()
    expect(readAutoLinkFrom(null)).toBeNull()
    expect(readAutoLinkFrom('2026-02-30')).toBeUndefined()
    expect(readAutoLinkFrom('1 March')).toBeUndefined()
  })

  it('never lets the review window be narrower than the link window', () => {
    expect(effectiveLinkSettings({})).toEqual({
      linkWindowDays: 2,
      reviewWindowDays: 5,
      autoLinkFrom: null,
    })
    expect(effectiveLinkSettings({ linkWindowDays: 7, autoLinkFrom: '2026-03-01' })).toEqual({
      linkWindowDays: 7,
      reviewWindowDays: 7,
      autoLinkFrom: '2026-03-01',
    })
  })
})

describe('text', () => {
  it('tells a bank phrase from a memo', () => {
    for (const phrase of [
      '',
      'Transfer',
      'SEPA transfer to Savings',
      'Top-up by *0000',
      'To EUR Shared',
      'From Pocket',
      'Money added from Bank',
      'Wallet**0000*',
      'Interni prijenos',
    ]) {
      expect(isGenericBankText(phrase), phrase).toBe(true)
    }
    for (const memo of ['Rent share March', 'To mum for the dinner', 'Holiday fund']) {
      expect(isGenericBankText(memo), memo).toBe(false)
    }
  })

  it('takes the other leg memo only over a bank phrase', () => {
    expect(linkedDescription('To EUR Shared', 'Rent share')).toBe('Rent share')
    expect(linkedDescription('', 'Rent share')).toBe('Rent share')
    expect(linkedDescription('Holiday fund', 'Rent share')).toBe('Holiday fund')
    expect(linkedDescription('Transfer', 'Top-up by *0000')).toBe('Transfer')
  })

  it('adds the other text with its label once, and keeps every note', () => {
    expect(normalizeLinkText('  Rent  SHARE 2026123 ')).toBe('rent share')
    expect(linkedNotes('', 'Holiday fund', 'Shared statement', 'Rent share')).toBe(
      'Shared statement: Rent share'
    )
    expect(linkedNotes('Mine', 'Holiday fund', 'Shared statement', 'Rent share')).toBe(
      'Mine\nShared statement: Rent share'
    )
    expect(
      linkedNotes(
        'Mine\nShared statement: Rent share',
        'Holiday fund',
        'Shared statement',
        'Rent share'
      )
    ).toBe('Mine\nShared statement: Rent share')
    expect(linkedNotes('Mine', 'Rent share', 'Shared statement', 'rent  share 99999')).toBe('Mine')
    expect(
      notesWithoutLine('Mine\nShared statement: Rent share', 'Shared statement: Rent share')
    ).toBe('Mine')
  })
})

describe('the matcher', () => {
  it('links two rows that read the same move, each the other only candidate (shape b)', () => {
    const a = candidate({ date: '2026-03-01', side: 'from' })
    const b = candidate({ date: '2026-03-02', side: 'to' })
    const [found] = match([a, b])
    expect(found).toMatchObject({
      shape: 'b',
      outcome: 'link',
      from: BANK,
      to: WALLET,
      date: '2026-03-01',
      transferDate: '2026-03-02',
    })
  })

  it('dates the transfer by its legs, not by which row is kept', () => {
    // The wallet's row is kept (it books both accounts and is typed Transfer), but the bank's row
    // records the money leaving, a day after the wallet showed it.
    const bank = candidate({ date: '2026-03-02', side: 'from', rank: [1, 0, 1, 0, 1] })
    const wallet = candidate({ date: '2026-03-01', side: null, rank: [1, 0, 0, 0, 2] })
    const [found] = match([bank, wallet])
    expect(found.kept).toBe(wallet)
    expect([found.date, found.transferDate]).toEqual(['2026-03-02', '2026-03-01'])
  })

  it('keeps the row already in the app', () => {
    const storedRow = candidate({ incoming: false, sourceId: 9, rank: [0, 0, 1, 0, 9] })
    const incoming = candidate({ date: '2026-03-02' })
    const [found] = match([incoming, storedRow])
    expect(found.kept).toBe(storedRow)
    expect(found.outcome).toBe('link')
  })

  it('offers pairs three to five days apart, and nothing further', () => {
    const late = match([candidate({ date: '2026-07-06' }), candidate({ date: '2026-07-09' })])
    expect(outcomes(late).map((o) => [o[1], o[4]])).toEqual([['review', ['late']]])
    expect(match([candidate({ date: '2026-08-17' }), candidate({ date: '2026-08-23' })])).toEqual(
      []
    )
  })

  it('keeps an ambiguous row and its candidates in review, each pair once', () => {
    const a = candidate({ date: '2026-03-01' })
    const b = candidate({ date: '2026-03-02' })
    const c = candidate({ date: '2026-03-02' })
    const found = match([a, b, c])
    expect(found.every((m) => m.outcome === 'review')).toBe(true)
    expect(found.map((m) => [m.kept.ref, m.other.ref].sort()).sort()).toEqual([
      [a.ref, b.ref],
      [a.ref, c.ref],
      [b.ref, c.ref],
    ])
  })

  it('needs mutual uniqueness: a row whose partner has another candidate does not link', () => {
    // a's only candidate is b, but b could also be c's: Actual counts each row alone and would link
    // a with b. Here nothing links.
    const a = out({ date: '2026-03-01', mop: 'bank', text: 'to wallet' })
    const b = into({ date: '2026-03-01', text: 'from bank' })
    const c = out({ from: SAVINGS, date: '2026-03-02', mop: 'savings', text: 'to wallet' })
    const found = match([a, b, c])
    expect(found.map((m) => m.outcome)).toEqual(['review', 'review'])
    expect(found.every((m) => m.reasons.includes('ambiguous'))).toBe(true)
  })

  it('keeps a chain in review: money passed from one account through another to a third', () => {
    // Bank to Wallet, then Wallet to Shared, the same amount the same day, every row one leg.
    const bankOut = out({ from: BANK, mop: 'bank', text: 'to wallet' })
    const walletIn = into({ to: WALLET, mop: 'wallet', text: 'from bank' })
    const walletOut = out({ from: WALLET, mop: 'wallet', text: 'to joint' })
    const jointIn = into({ to: JOINT, mop: 'joint', text: 'from wallet' })
    const found = match([bankOut, walletIn, walletOut, jointIn])
    expect(found.some((m) => m.outcome === 'link')).toBe(false)
    expect(found.length).toBeGreaterThan(0)
  })

  it('links an outflow and an inflow only with a signal, and sends a shared spending category to review', () => {
    // No category on either row: a signal.
    expect(match([out(), into()]).map((m) => [m.shape, m.outcome])).toEqual([['a', 'link']])
    // The same category, excluded from totals (a loan between two people): a signal.
    const loan = { category: 'borrowed', categoryExcluded: true }
    expect(match([out(loan), into(loan)]).map((m) => m.outcome)).toEqual(['link'])
    // The same counted category: review.
    const shared = match([out({ category: 'cars' }), into({ category: 'cars' })])
    expect(outcomes(shared).map((o) => [o[1], o[4]])).toEqual([['review', ['shared_category']]])
    // Different categories: not offered, unless the text names a transfer.
    expect(match([out({ category: 'cars' }), into({ category: 'salary' })])).toEqual([])
    expect(
      match([out({ category: 'cars' }), into({ category: 'salary', transferSignal: true })]).map(
        (m) => m.outcome
      )
    ).toEqual(['link'])
  })

  it('reads a move against one leg of it as shape a: linked bare, reviewed with spending', () => {
    const wallet = candidate({ date: '2026-03-02' })
    expect(match([out({ date: '2026-03-01' }), wallet]).map((m) => [m.shape, m.outcome])).toEqual([
      ['a', 'link'],
    ])
    const spent = match([
      out({ date: '2026-03-01', category: 'shopping' }),
      candidate({ date: '2026-03-02' }),
    ])
    expect(outcomes(spent).map((o) => [o[0], o[1], o[4]])).toEqual([
      ['a', 'review', ['shared_category']],
    ])
  })

  it('never pairs the same line twice, two lines of one statement, or the way back', () => {
    expect(
      match([candidate({ text: 'same', mop: 'bank' }), candidate({ text: 'same', mop: 'bank' })])
    ).toEqual([])
    expect(match([candidate({ fingerprint: 'r1:x' }), candidate({ fingerprint: 'r1:x' })])).toEqual(
      []
    )
    expect(
      match([candidate({ statementAccount: BANK }), candidate({ statementAccount: BANK })])
    ).toEqual([])
    expect(match([candidate({}), candidate({ from: WALLET, to: BANK })])).toEqual([])
    expect(match([candidate({}), candidate({ currency: 'USD' })])).toEqual([])
    expect(match([candidate({}), candidate({ amount: 40.5 })])).toEqual([])
  })

  it('links nothing before the link-from date on its own', () => {
    const settings = { ...DEFAULT_LINK_SETTINGS, autoLinkFrom: '2026-03-01' }
    const before = match(
      [candidate({ date: '2026-02-27' }), candidate({ date: '2026-02-28' })],
      settings
    )
    expect(outcomes(before).map((o) => [o[1], o[4]])).toEqual([['review', ['before_auto_link']]])
  })

  it('offers a card top-up booked to one wallet and received by another (shape c), suggesting the receiver', () => {
    const bank = candidate({ to: WALLET, side: 'from', statementAccount: BANK, date: '2026-03-01' })
    const joint = candidate({ to: JOINT, side: 'to', statementAccount: JOINT, date: '2026-03-02' })
    const [found] = match([bank, joint])
    expect(found).toMatchObject({
      shape: 'c',
      outcome: 'review',
      reasons: ['card_wallet'],
      from: BANK,
      to: JOINT,
      destinations: [WALLET, JOINT],
      date: '2026-03-01',
      transferDate: '2026-03-02',
    })
    // A row with a partner of its own is no shape c.
    const pair = candidate({ to: WALLET, date: '2026-03-01', mop: 'wallet', text: 'from bank' })
    expect(match([bank, joint, pair]).map((m) => m.shape)).toEqual(['b'])
  })

  it('proposes nothing about two stored rows at import; the cleanup pass does', () => {
    const a = candidate({ incoming: false, sourceId: 1, rank: [0, 0, 1, 0, 1] })
    const b = candidate({ incoming: false, sourceId: 2, date: '2026-03-02', rank: [0, 0, 1, 0, 2] })
    expect(match([a, b])).toEqual([])
    expect(match([a, b], DEFAULT_LINK_SETTINGS, false).map((m) => m.outcome)).toEqual(['link'])
  })

  it('never proposes a kept-apart pair again, and brings back a dismissed one only when it changed', () => {
    // The cleanup pass over stored rows, with the decisions stored for them.
    const a = candidate({ incoming: false, sourceId: 1, rank: [0, 0, 1, 0, 1] })
    const b = candidate({ incoming: false, sourceId: 2, date: '2026-03-04', rank: [0, 0, 1, 0, 2] })
    const run = (decisions: Map<string, { status: string; proposal?: string | null }>) =>
      matchTransfers([a, b], DEFAULT_LINK_SETTINGS, { needsIncoming: false, decisions })
    expect(run(new Map()).map((m) => m.outcome)).toEqual(['review'])
    expect(run(new Map([[transferPairKey(2, 1), { status: 'kept_apart' }]]))).toEqual([])
    const offered = run(new Map())[0]
    const digest = proposalDigest({
      from: offered.from,
      to: offered.to,
      amount: 40,
      currency: 'EUR',
      date: offered.date,
      transferDate: offered.transferDate,
    })
    expect(run(new Map([['1:2', { status: 'dismissed', proposal: digest }]]))).toEqual([])
    expect(
      run(new Map([['1:2', { status: 'dismissed', proposal: 'something older' }]])).length
    ).toBe(1)
    // A decided pair never links on its own either.
    const close = candidate({
      incoming: false,
      sourceId: 3,
      date: '2026-03-01',
      rank: [0, 0, 1, 0, 3],
    })
    const near = candidate({
      incoming: false,
      sourceId: 4,
      date: '2026-03-02',
      rank: [0, 0, 1, 0, 4],
    })
    expect(
      matchTransfers([close, near], DEFAULT_LINK_SETTINGS, {
        needsIncoming: false,
        decisions: new Map([['3:4', { status: 'kept_apart' }]]),
      })
    ).toEqual([])
  })
})

describe('review requests', () => {
  it('reads a decision, and refuses one it cannot act on', () => {
    expect(readTransferDecision({ action: 'link', to: 3, sameRoute: true })).toEqual({
      action: 'link',
      to: 3,
      sameRoute: true,
      dryRun: false,
    })
    expect(readTransferDecision({ action: 'keep_apart', dryRun: true })).toMatchObject({
      dryRun: true,
    })
    expect(readTransferDecision({ action: 'merge' })).toEqual({
      error: 'Send action "link", "keep_apart" or "dismiss".',
    })
    expect(readTransferDecision({ action: 'link', to: 'Shared' })).toEqual({
      error: 'Send "to" as the id of the account that got the money.',
    })
    expect(readTransferSectionDecision({ kind: 'pair', action: 'link' })).toEqual({
      kind: 'pair',
      action: 'link',
      dryRun: false,
    })
    expect(readTransferSectionDecision({ kind: 'waiting', action: 'link' })).toEqual({
      error: 'Send kind "pair" or "card_wallet": the section to decide.',
    })
  })

  it('links as suggested: the nearest pair of each row, every row once', () => {
    const items = [
      {
        id: 1,
        kind: 'pair',
        firstTransactionId: 10,
        secondTransactionId: 11,
        gap: 2,
        bothMoves: true,
        suggestedTo: null,
      },
      {
        id: 2,
        kind: 'pair',
        firstTransactionId: 10,
        secondTransactionId: 12,
        gap: 1,
        bothMoves: true,
        suggestedTo: null,
      },
      {
        id: 3,
        kind: 'pair',
        firstTransactionId: 13,
        secondTransactionId: 11,
        gap: 3,
        bothMoves: false,
        suggestedTo: null,
      },
      {
        id: 4,
        kind: 'card_wallet',
        firstTransactionId: 20,
        secondTransactionId: 21,
        gap: 1,
        bothMoves: true,
        suggestedTo: null,
      },
    ]
    expect(suggestedLinks(items).map((item) => item.id)).toEqual([2, 3])
  })
})

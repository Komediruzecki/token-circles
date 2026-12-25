/**
 * Transfers to check: each sentence in English, and no plain word left in the test language. What a press
 * does is held by TransferReviews.test.tsx. The rows waiting at a balance check are in
 * balanceCheckTexts.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  agree,
  byId,
  click,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests } from '../../core/confirmStore'
import { toasts } from '../../core/toastStore'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const FLAT = { id: 1, name: 'Flat', is_owner: true }
const LIST = '/api/transfer-reviews'
const AT_CHECKS = `${LIST}/checked-period`

const row = (id: number, extra: object = {}) => ({
  transaction_id: id,
  source_id: id + 1000,
  date: '2026-07-01',
  amount: 120,
  currency: 'EUR',
  type: 'transfer',
  account_id: 1,
  account: 'Checking',
  transfer_account_id: 2,
  transfer_account: 'Savings',
  description: 'July',
  ...extra,
})
const item = (id: number, kind: string, extra: object = {}, proposal: object = {}) => ({
  id,
  kind,
  created_at: '2026-07-05T10:00:00Z',
  reasons: [],
  reason: 'THE-REASON',
  gap: 3,
  suggested: false,
  same_route: 0,
  destinations: [],
  rows: [row(101), row(102, { date: '2026-07-04' })],
  proposal: {
    from_account_id: 1,
    from_account: 'Checking',
    to_account_id: 2,
    to_account: 'Savings',
    amount: 120,
    currency: 'EUR',
    date: '2026-07-01',
    transfer_date: null,
    description: 'July',
    ...proposal,
  },
  ...extra,
})
const PAIR = item(11, 'pair', { suggested: true }, { transfer_date: '2026-07-04' })
const NAMELESS_PAIR = item(
  12,
  'pair',
  {
    rows: [
      row(103, { type: 'expense', account: null, transfer_account: null, description: '' }),
      row(104, { type: 'income', transfer_account: null }),
    ],
  },
  { from_account: null, to_account: null }
)
const TOP_UP = item(
  22,
  'card_wallet',
  {
    same_route: 2,
    destinations: [
      { account_id: 3, account: 'Pocket' },
      { account_id: 4, account: null },
    ],
  },
  { to_account_id: null, to_account: null }
)
const TOP_UP_FROM_NONE = item(
  23,
  'card_wallet',
  { same_route: 1, destinations: [{ account_id: 3, account: 'Pocket' }] },
  { from_account: null, to_account_id: null, to_account: null }
)
const TOP_UP_PICKED = item(24, 'card_wallet', { suggested: true })
const LEG = item(33, 'waiting', { rows: [row(301, { type: 'income', transfer_account: null })] })
const AT_CHECK = {
  id: 41,
  source_id: 1041,
  date: '2026-07-01',
  description: 'Market',
  amount: 5,
  currency: 'EUR',
  from_account_id: 1,
  from_account: 'Checking',
  to_account_id: null,
  to_account: null,
  reason: 'THE-REASON',
  checks: [{ account_id: 1, account: 'Checking', as_of_date: '2026-07-10' }],
  created_at: '2026-07-05T10:00:00Z',
  twin: null,
  effect: null,
}
const WAITING = {
  total: 1,
  items: [AT_CHECK],
  checks: [
    {
      account_id: 1,
      account: 'Checking',
      as_of_date: '2026-07-10',
      rows: 1,
      message: 'THE-MESSAGE',
      item_ids: [41],
    },
  ],
  accounts: [],
}
const NONE_WAIT = { total: 0, items: [], checks: [], accounts: [] }

const list = (...items: object[]) => ({ items, counts: { pair: 0, card_wallet: 0, waiting: 0 } })
const ids = (n: number) => Array.from({ length: n }, (_, at) => at + 11)
const linked = (n: number) =>
  ids(n).map((review_id) => ({ review_id, transaction_id: 1, removed_transaction_id: 2 }))
const decided = (extra: object) => ({
  dry_run: false,
  linked: [],
  kept_apart: [],
  dismissed: [],
  skipped: [],
  ...extra,
})
const found = (links: number, opens: number, preview: object[] = []) => ({
  dry_run: false,
  linked: links,
  opened: opens,
  skipped: 0,
  items_preview: preview,
})
const inPreview = (action: string, extra: object = {}) => ({
  action,
  kind: 'pair',
  from_account_id: 1,
  from_account: 'Checking',
  to_account_id: 2,
  to_account: 'Savings',
  amount: 120,
  currency: 'EUR',
  date: '2026-07-01',
  transfer_date: null,
  description: 'July',
  reason: 'THE-REASON',
  first_transaction_id: 1,
  second_transaction_id: 2,
  ...extra,
})

const scene = (
  name: string,
  items: Answer,
  {
    says = {},
    here = FLAT,
    act = async () => {},
  }: { says?: Record<string, Answer>; here?: object; act?: () => Promise<unknown> } = {}
): Scene => [
  name,
  { [`GET ${LIST}`]: items, [`GET ${AT_CHECKS}`]: NONE_WAIT, ...says },
  async () => {
    setProfiles([here] as never)
    setCurrentProfile(here as never)
    setPage('transferReviews')
    const { default: TransferReviews } = await import('../TransferReviews')
    await draw(() => <TransferReviews />)
    await act()
  },
]
const then =
  (...acts: readonly (() => Promise<unknown>)[]) =>
  async () => {
    for (const act of acts) await act()
  }

const link = () => press('review-link')
const keepApart = () => press('review-keep-apart')
const dismiss = () => press('review-dismiss')
const likeThis = () => click('[data-test-id="review-same-route"]')
const intoPocket = () => press('review-pick-destination')
const intoTheOther = () => press('review-pick-destination', 1)
const linkAll = () => press('bulk-link-pair')
const search = () => press('transfer-reviews-scan')

const decide = (id: number) => `POST ${LIST}/${id}/decide`
const dry = (request: string) => `${request}?dry_run=1`
const ALL = `POST ${LIST}/decide-all`
const SCAN = `POST ${LIST}/scan`
/** One request, answered first when it only asks and then when it is meant. */
const both = (request: string, first: Answer, then: Answer = first) => ({
  [dry(request)]: first,
  [request]: then,
})

const SECTIONS: readonly Scene[] = [
  scene('every section', list(PAIR, NAMELESS_PAIR, TOP_UP, TOP_UP_FROM_NONE, TOP_UP_PICKED, LEG), {
    says: { [`GET ${AT_CHECKS}`]: WAITING },
  }),
  scene('nothing to check', list()),
  scene('not read', 'offline'),
  scene('not read, unforeseen', 'breaks'),
  scene('linking', list(PAIR), { says: { [decide(11)]: 'waits' }, act: link }),
  scene('keeping apart', list(PAIR), { says: { [decide(11)]: 'waits' }, act: keepApart }),
  scene('dismissing', list(PAIR), { says: { [decide(11)]: 'waits' }, act: dismiss }),
  scene('asking for all pairs', list(PAIR), { says: { [dry(ALL)]: 'waits' }, act: linkAll }),
  scene('asking for all top-ups', list(TOP_UP_PICKED), {
    says: { [dry(ALL)]: 'waits' },
    act: () => press('bulk-link-card-wallet'),
  }),
  scene('searching', list(), { says: { [dry(SCAN)]: 'waits' }, act: search }),
]
const route = (n: number) => both(decide(22), decided({ linked: linked(n) }))
const QUESTIONS: readonly Scene[] = [
  scene('one top-up on a route', list(TOP_UP), { says: route(1), act: then(likeThis, intoPocket) }),
  scene('two top-ups on a route', list(TOP_UP), {
    says: route(2),
    act: then(likeThis, intoTheOther),
  }),
  scene('one on a route to keep apart', list(TOP_UP), {
    says: both(decide(22), decided({ kept_apart: ids(1) })),
    act: then(likeThis, keepApart),
  }),
  scene('two on a route to keep apart', list(TOP_UP), {
    says: both(decide(22), decided({ kept_apart: ids(2) })),
    act: then(likeThis, keepApart),
  }),
  scene('one on a route to dismiss', list(TOP_UP), {
    says: both(decide(22), decided({ dismissed: ids(1) })),
    act: then(likeThis, dismiss),
  }),
  scene('two on a route to dismiss', list(TOP_UP), {
    says: both(decide(22), decided({ dismissed: ids(2) })),
    act: then(likeThis, dismiss),
  }),
  scene('one pair as suggested', list(PAIR), {
    says: { [dry(ALL)]: decided({ linked: linked(1) }) },
    act: linkAll,
  }),
  scene('seven pairs as suggested', list(PAIR), {
    says: { [dry(ALL)]: decided({ linked: linked(7) }) },
    act: linkAll,
  }),
  scene('one pair found to link', list(), {
    says: { [dry(SCAN)]: found(1, 0, [inPreview('link')]) },
    act: search,
  }),
  scene('one pair found to open', list(), {
    says: {
      [dry(SCAN)]: found(0, 1, [inPreview('review', { from_account: null, to_account: null })]),
    },
    act: search,
  }),
  scene('one pair of each found', list(), {
    says: { [dry(SCAN)]: found(1, 1, [inPreview('link'), inPreview('review')]) },
    act: search,
  }),
  scene('pairs found to link', list(), { says: { [dry(SCAN)]: found(2, 0) }, act: search }),
  scene('pairs found to open', list(), { says: { [dry(SCAN)]: found(0, 2) }, act: search }),
  scene('pairs of each found', list(), { says: { [dry(SCAN)]: found(4, 3) }, act: search }),
]
const all = (applied: Answer) => ({
  says: both(ALL, decided({ linked: linked(1) }), applied),
  act: then(linkAll, agree),
})
const searched = (applied: Answer) => ({
  says: both(SCAN, found(1, 0), applied),
  act: then(search, agree),
})
const NOTICES: readonly Scene[] = [
  scene('linked', list(PAIR), {
    says: { [decide(11)]: decided({ linked: linked(1) }) },
    act: link,
  }),
  scene('kept apart', list(PAIR), {
    says: { [decide(11)]: decided({ kept_apart: ids(1) }) },
    act: keepApart,
  }),
  scene('dismissed', list(PAIR), {
    says: { [decide(11)]: decided({ dismissed: ids(1) }) },
    act: dismiss,
  }),
  scene('nothing changed', list(PAIR), { says: { [decide(11)]: decided({}) }, act: link }),
  scene('saved, not shown', list(PAIR), { says: { [decide(11)]: 'unread' }, act: link }),
  scene('not updated', list(PAIR), { says: { [decide(11)]: 'breaks' }, act: link }),
  scene('two linked', list(TOP_UP), { says: route(2), act: then(likeThis, intoPocket, agree) }),
  scene('two kept apart', list(TOP_UP), {
    says: both(decide(22), decided({ kept_apart: ids(2) })),
    act: then(likeThis, keepApart, agree),
  }),
  scene('two dismissed', list(TOP_UP), {
    says: both(decide(22), decided({ dismissed: ids(2) })),
    act: then(likeThis, dismiss, agree),
  }),
  scene('no top-ups', list(TOP_UP), {
    says: { [dry(decide(22))]: decided({}) },
    act: then(likeThis, intoPocket),
  }),
  scene('top-up not linked', list(TOP_UP), {
    says: { [decide(22)]: 'breaks' },
    act: intoPocket,
  }),
  scene('top-up not updated', list(TOP_UP), { says: { [decide(22)]: 'breaks' }, act: dismiss }),
  scene('none suggested', list(PAIR), { says: { [dry(ALL)]: decided({}) }, act: linkAll }),
  scene(
    'one skipped',
    list(PAIR),
    all(decided({ linked: linked(1), skipped: [{ review_id: 1, error: 'THE-WHY' }] }))
  ),
  scene(
    'two skipped',
    list(PAIR),
    all(
      decided({
        linked: linked(1),
        skipped: [
          { review_id: 1, error: 'THE-WHY' },
          { review_id: 2, error: 'ANOTHER-WHY' },
        ],
      })
    )
  ),
  scene('all not linked', list(PAIR), all('breaks')),
  scene('none found', list(), { says: { [dry(SCAN)]: found(0, 0) }, act: search }),
  scene('one linked by the search', list(), searched(found(1, 0))),
  scene('one opened by the search', list(), searched(found(0, 1))),
  scene('two of each by the search', list(), searched(found(2, 2))),
  scene('none left by the search', list(), searched(found(0, 0))),
  scene('not searched', list(), searched('breaks')),
]
const SCENES: readonly Scene[] = [...SECTIONS, ...QUESTIONS, ...NOTICES]

/** Names and rows from the account, longer ones first. */
const THEIRS = [
  'ANOTHER-WHY',
  'THE-REASON',
  'Checking',
  'THE-WHY',
  'Savings',
  'Market',
  'Pocket',
  'July',
  'Flat',
  'EUR',
]

setTheStage({ now: new Date('2026-12-25T09:00:00') })
afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
  window.location.hash = ''
})

const plain = (text: string) => text.replaceAll('\u00a0', ' ')
const part = (id: string) => words(byId(id))

describe('the sections, word for word', () => {
  const ROWS = [
    ...['1 Jul 2026', '€120.00', 'Checking to Savings', 'July'],
    ...['4 Jul 2026', '€120.00', 'Checking to Savings', 'July'],
  ]

  it('possible pairs', async () => {
    await play(SCENES, 'every section')
    expect(words(one('[data-test-id="transfer-reviews-header"]')).slice(0, 2)).toEqual([
      'Transfers to check',
      'Check existing transactions',
    ])
    expect(part('section-pair')).toEqual([
      ...['Possible pairs', '2', 'About possible pairs', 'Link all 1 as suggested'],
      ...ROWS,
      'THE-REASON',
      ...['Checking to Savings, €120.00, 1 Jul 2026 (arrives 4 Jul 2026)', 'One transfer:'],
      ...['Link', 'Keep apart', 'Dismiss'],
      ...['1 Jul 2026', '-€120.00', 'No account', 'No description'],
      ...['1 Jul 2026', '+€120.00', 'Checking', 'July'],
      'THE-REASON',
      ...['Account to Account, €120.00, 1 Jul 2026', 'One transfer:'],
      ...['Link', 'Keep apart', 'Dismiss'],
    ])
  })

  it('card or wallet', async () => {
    await play(SCENES, 'every section')
    expect(part('section-card-wallet')).toEqual([
      ...['Card or wallet', '3', 'About card or wallet', 'Link all 1 as suggested'],
      ...ROWS,
      'One top-up or two? THE-REASON',
      'Pick which account received €120.00 from Checking on 1 Jul 2026.',
      'Choose destination:',
      'Do the same for the 2 others like this',
      ...['Pocket', 'Account #4', 'Two moves', 'Dismiss'],
      ...ROWS,
      'One top-up or two? THE-REASON',
      'Pick which account received €120.00 from your account on 1 Jul 2026.',
      'Choose destination:',
      'Do the same for the 1 other like this',
      ...['Pocket', 'Two moves', 'Dismiss'],
      ...ROWS,
      'One top-up or two? THE-REASON',
      ...['Checking to Savings, €120.00, 1 Jul 2026', 'One transfer:'],
      ...['Two moves', 'Dismiss'],
    ])
    expect(lines('[data-test-id="section-card-wallet"] [data-test-id="review-proposal"]')[0]).toBe(
      'Choose destination: Pick which account received €120.00 from Checking on 1 Jul 2026.'
    )
  })

  it('waiting for the other side', async () => {
    await play(SCENES, 'every section')
    expect(part('section-waiting')).toEqual([
      ...['Waiting for the other side', '1', 'About waiting for the other side'],
      ...['1 Jul 2026', '+€120.00', 'Checking', 'July', 'THE-REASON', 'Keep apart', 'Dismiss'],
    ])
  })

  it('waiting at a balance check', async () => {
    await play(SCENES, 'every section')
    expect(part('section-checked-period').slice(0, 4)).toEqual([
      ...['Waiting at a balance check', '1', 'About waiting at a balance check'],
      '1 row waits at your 10 Jul 2026 check on Checking.',
    ])
  })

  it.each([
    [
      'pair',
      'Two imported rows that may record the same move between your accounts. Linking merges them into one transfer and keeps both source records.',
    ],
    [
      'card-wallet',
      'A card top-up booked to one account while another wallet recorded the arrival. Pick which account got the money, or keep both moves separate.',
    ],
    ['waiting', 'Sub-account moves held out of your totals until the matching statement arrives.'],
    [
      'checked-period',
      'Imported rows dated inside a balance check that counts. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already.',
    ],
  ])('what "%s" is', async (section, says) => {
    await play(SCENES, 'every section')
    await press(`transfer-reviews-${section}-info`)
    expect(one('[role="tooltip"]').textContent).toBe(says)
  })

  it('nothing to check, or no list', async () => {
    await play(SCENES, 'nothing to check')
    expect(part('transfer-reviews-empty')).toEqual([
      'Nothing waiting to check',
      'Every transfer between your accounts is settled.',
      'Back to Transactions',
    ])
  })

  it('no list', async () => {
    await play(SCENES, 'not read')
    expect(part('transfer-reviews-error')).toEqual([
      'Transfers to check did not load.',
      "You're offline. Reconnect and try again.",
      'Try again',
    ])
  })

  it.each([
    ['linking', 'review-link', 'Linking...'],
    ['keeping apart', 'review-keep-apart', 'Saving...'],
    ['dismissing', 'review-dismiss', 'Dismissing...'],
    ['asking for all pairs', 'bulk-link-pair', 'Checking...'],
    ['asking for all top-ups', 'bulk-link-card-wallet', 'Checking...'],
    ['searching', 'transfer-reviews-scan', 'Checking...'],
  ])('%s', async (scene, button, says) => {
    await play(SCENES, scene)
    expect(byId(button).textContent.trim()).toBe(says)
  })
})

describe('the questions, word for word', () => {
  const LINE = 'Checking to Savings, €120.00'
  it.each([
    [
      'one top-up on a route',
      'Link 1 top-up to Pocket?',
      [
        'Link 1 top-up on this route into transfers to Pocket.',
        'Each pair keeps both source records and can be unlinked later.',
      ],
      'Link 1 to Pocket',
    ],
    [
      'two top-ups on a route',
      'Link 2 top-ups to Account #4?',
      [
        'Link 2 top-ups on this route into transfers to Account #4.',
        'Each pair keeps both source records and can be unlinked later.',
      ],
      'Link 2 to Account #4',
    ],
    [
      'one on a route to keep apart',
      'Keep apart 1 item?',
      ['Keep 1 item on this route as separate moves. Future imports will not propose them again.'],
      'Keep apart 1',
    ],
    [
      'two on a route to keep apart',
      'Keep apart 2 items?',
      ['Keep 2 items on this route as separate moves. Future imports will not propose them again.'],
      'Keep apart 2',
    ],
    [
      'one on a route to dismiss',
      'Dismiss 1 item?',
      ['Dismiss 1 item on this route without deciding.'],
      'Dismiss 1',
    ],
    [
      'two on a route to dismiss',
      'Dismiss 2 items?',
      ['Dismiss 2 items on this route without deciding.'],
      'Dismiss 2',
    ],
    [
      'one pair as suggested',
      'Link 1 pair as suggested?',
      [
        'This links 1 pair into single transfers, keeping both source records on each transfer.',
        `${LINE}, 1 Jul 2026 (arrives 4 Jul 2026)`,
      ],
      'Link 1',
    ],
    [
      'seven pairs as suggested',
      'Link 7 pairs as suggested?',
      [
        'This links 7 pairs into single transfers, keeping both source records on each transfer.',
        `${LINE}, 1 Jul 2026 (arrives 4 Jul 2026)`,
        ...['Review #12', 'Review #13', 'Review #14', 'Review #15'],
        'And 2 more.',
      ],
      'Link 7',
    ],
    [
      'one pair found to link',
      'Check existing transactions',
      [
        'Found 1 clear pair to link in your existing imported transactions.',
        `Link: ${LINE} (1 Jul 2026)`,
      ],
      'Link 1 pair',
    ],
    [
      'one pair found to open',
      'Check existing transactions',
      [
        'Found 1 pair to open for review in your existing imported transactions.',
        'Review: Account to Account, €120.00 (1 Jul 2026)',
      ],
      'Open 1 pair',
    ],
    [
      'one pair of each found',
      'Check existing transactions',
      [
        'Found 1 clear pair to link and 1 pair to open for review in your existing imported transactions.',
        `Link: ${LINE} (1 Jul 2026)`,
        `Review: ${LINE} (1 Jul 2026)`,
      ],
      'Link and open',
    ],
    [
      'pairs found to link',
      'Check existing transactions',
      ['Found 2 clear pairs to link in your existing imported transactions.'],
      'Link 2 pairs',
    ],
    [
      'pairs found to open',
      'Check existing transactions',
      ['Found 2 pairs to open for review in your existing imported transactions.'],
      'Open 2 pairs',
    ],
    [
      'pairs of each found',
      'Check existing transactions',
      [
        'Found 4 clear pairs to link and 3 pairs to open for review in your existing imported transactions.',
        'And 2 more.',
      ],
      'Link and open',
    ],
  ])('%s', async (scene, title, message, yes) => {
    await play(SCENES, scene)
    const [asked] = confirmRequests()
    expect([asked.title, [asked.message].flat().map(plain), asked.confirmText]).toEqual([
      title,
      message,
      yes,
    ])
  })
})

describe('the notices, word for word', () => {
  it.each([
    ['linked', 'success', ['Linked into one transfer.']],
    ['kept apart', 'success', ['Kept apart. Future imports will not propose this pair again.']],
    ['dismissed', 'success', ['Dismissed.']],
    ['nothing changed', 'success', ['Nothing changed.']],
    ['saved, not shown', 'success', ['Saved. The list shows what changed.']],
    ['not updated', 'error', ["Couldn't update that transfer. Try again."]],
    ['two linked', 'success', ['Linked 2 pairs into transfers.']],
    ['two kept apart', 'success', ['Kept 2 pairs apart.']],
    ['two dismissed', 'success', ['Dismissed 2 items.']],
    ['no top-ups', 'info', ['No matching top-ups could be linked.']],
    ['top-up not linked', 'error', ["Couldn't link that top-up. Try again."]],
    ['top-up not updated', 'error', ["Couldn't update that item. Try again."]],
    ['none suggested', 'info', ['No suggested items are ready to link.']],
    ['one skipped', 'warning', ['Linked into one transfer.', '1 item was skipped: THE-WHY']],
    ['two skipped', 'warning', ['Linked into one transfer.', '2 items were skipped: THE-WHY']],
    ['all not linked', 'error', ["Couldn't link the suggested pairs. Try again."]],
    ['none found', 'info', ['No unlinked transfer pairs found.']],
    ['one linked by the search', 'success', ['1 pair linked.']],
    ['one opened by the search', 'success', ['1 pair opened for review.']],
    ['two of each by the search', 'success', ['2 pairs linked, 2 pairs opened for review.']],
    ['none left by the search', 'success', ['No unlinked transfer pairs found.']],
    ['not searched', 'error', ["Couldn't scan existing transactions. Try again."]],
  ])('%s', async (scene, kind, says) => {
    await play(SCENES, scene)
    expect(toasts().map(({ message }) => message)).toEqual(says)
    expect(toasts().at(-1)?.type).toBe(kind)
  })
})

noPlainWordIsLeft(SCENES, THEIRS)

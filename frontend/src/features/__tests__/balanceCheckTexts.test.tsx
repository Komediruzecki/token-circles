/**
 * An account's balance checks, the ones that are off, and the rows waiting at a check: each sentence in
 * English, and no plain word left in the test language. What a press does is held by
 * balanceCheck.test.tsx and waitingQuestion.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANCHOR_MESSAGES } from '../../../../shared/balanceAnchors'
import {
  byId,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type,
  words,
} from '../../__tests__/scenes'
import { asked, saidOf } from '../../components/lineForm/testing'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { confirmRequests } from '../../core/confirmStore'
import { toasts } from '../../core/toastStore'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)
const { Refusal } = await import('../../__tests__/fakeServer')

const FLAT = { id: 1, name: 'Flat', is_owner: true }
const ANCHORS = 'GET /api/accounts/10/anchors'
const WAITING = '/api/transfer-reviews/checked-period'

const check = (id: number, extra: object = {}) => ({
  id,
  account_id: 10,
  as_of_date: '2026-11-30',
  balance: 100,
  source: 'you',
  currency: 'EUR',
  holds: null,
  available: null,
  note: '',
  computed: 100,
  drift: 0,
  drift_at_save: 0,
  accepted: false,
  accepted_at: null,
  flagged: false,
  period: { from: '2026-10-14', to: '2026-11-30', rows: 23 },
  created_at: null,
  updated_at: null,
  ...extra,
})
const OFF = check(1, { computed: 112.4, drift: -12.4, drift_at_save: -12.4, flagged: true })
const report = (anchors: object[], extra: object = {}) => ({
  account_id: 10,
  balance: 100,
  drift_tolerance: 5,
  drift_check: 1,
  works_back_from: null,
  anchors,
  ...extra,
})
const NONE_WAIT = { total: 0, items: [], checks: [], accounts: [] }

const row = (id: number, extra: object = {}) => ({
  id,
  source_id: id + 1000,
  date: '2026-11-07',
  description: 'Market',
  amount: 12.4,
  currency: 'EUR',
  from_account_id: 10,
  from_account: 'Checking',
  to_account_id: null,
  to_account: null,
  reason: 'THE-REASON',
  checks: [],
  created_at: '2026-12-01T10:00:00Z',
  twin: null,
  effect: -12.4,
  ...extra,
})
const TWIN = { transaction_id: 7, date: '2026-11-06', description: 'Bakery' }
/** The rows waiting at the check of 30 November, and what the account's question starts from. */
const waiting = (items: { id: number }[], { source = 'you', kind = 'giro' } = {}) => ({
  total: items.length,
  items,
  checks: [
    {
      account_id: 10,
      account: 'Checking',
      as_of_date: '2026-11-30',
      rows: items.length,
      message: 'THE-MESSAGE',
      item_ids: items.map(({ id }) => id),
    },
  ],
  accounts: [
    {
      account_id: 10,
      account: 'Checking',
      type: kind,
      balance: 100,
      checks: [{ as_of_date: '2026-11-30', balance: 100, source }],
      asks: source === 'you',
    },
  ],
})
const result = (extra: object = {}) => ({
  dry_run: false,
  imported: 0,
  linked: 0,
  already_in: 0,
  skipped: 0,
  items: [],
  refused: [],
  ...extra,
})

const scene = (
  name: string,
  checks: Answer,
  {
    says = {},
    rows = NONE_WAIT,
    opening = false,
    type: kind,
    act = async () => {},
  }: {
    says?: Record<string, Answer>
    rows?: Answer
    opening?: boolean
    /** The account's type. */
    type?: string
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  { [ANCHORS]: checks, [`GET ${WAITING}?account_id=10`]: rows, ...says },
  async () => {
    setProfiles([FLAT] as never)
    setCurrentProfile(FLAT as never)
    const { BalanceCheckDialog } = await import('../BalanceCheck')
    await draw(() => (
      <BalanceCheckDialog
        account={{ id: 10, name: 'Checking', type: kind }}
        opening={opening}
        onClose={() => {}}
      />
    ))
    await act()
  },
]
const offList = (name: string, ...accounts: string[]): Scene => [
  name,
  {},
  async () => {
    const { BalanceChecksList } = await import('../BalanceCheck')
    await draw(() => (
      <BalanceChecksList
        checks={accounts.map((account_name) => ({ ...OFF, account_name }))}
        onOpen={() => {}}
      />
    ))
  },
]
const then =
  (...acts: readonly (() => Promise<unknown>)[]) =>
  async () => {
    for (const act of acts) await act()
  }
/** Sent as Enter sends it: a browser's own checks are not a scene of this dialog. */
const send = (form: string) => async () => {
  byId(form).dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  await settle()
}
const write = (id: string, value: string) => () => type(`[data-test-id="${id}"]`, value)

const accept = () => press('balance-check-accept')
const ACCEPT = 'POST /api/accounts/10/anchors/1/accept'
const today = () => press('balance-check-enter-today')
const sendToday = send('balance-check-today-form')
const fifty = write('balance-check-today-input', '50')
const TODAY = 'POST /api/accounts/10/history'
const WORKS_BACK = report([OFF], { works_back_from: '2026-11-30' })
const opened = write('balance-check-opening-day', '2026-10-01')
const openedWith = write('balance-check-opening-balance', '50')
const sendOpening = send('balance-check-opening-form')
const OPENING = 'POST /api/accounts/10/opening'

const accepted = { accepted: true, drift: -12.4 }
const CHECKS: readonly Scene[] = [
  scene(
    'every kind of check',
    report([
      check(9, { source: 'migrated', drift: null }),
      check(8, { drift: null }),
      check(7, { source: 'bank_api', ...accepted, accepted_at: '2026-12-02T12:00:00Z' }),
      check(6, { source: 'statement', ...accepted }),
      check(5, { source: 'elsewhere' }),
      check(4, { drift: -6, drift_at_save: -6 }),
      check(3, { drift: -2, drift_at_save: -2 }),
      check(2, { drift: -7, drift_at_save: 0 }),
      check(1, { drift: -7, drift_at_save: 2, holds: 25, available: 75 }),
    ])
  ),
  scene('a check that is over', report([{ ...OFF, computed: 87.6, drift: 12.4 }])),
  scene(
    'checks of what is owed',
    report([
      { ...OFF, id: 2, balance: -100, computed: -112.4, drift: 12.4 },
      { ...OFF, balance: -100, computed: -87.6, drift: -12.4 },
    ])
  ),
  scene('a check that is off', report([OFF])),
  scene(
    'checks that are off, one after a day and one with no start',
    report([
      { ...OFF, id: 3, period: { from: null, to: '2026-11-30', rows: 1 } },
      { ...OFF, id: 2, period: { from: '2026-11-29', to: '2026-11-30', rows: 1 } },
      { ...OFF, period: { from: '2025-12-20', to: '2026-11-30', rows: 1 } },
    ])
  ),
  scene('no checks', report([], { drift_check: 0 })),
  scene('loading', 'waits'),
  scene('not read', 'breaks'),
  scene('accepting', report([OFF]), { says: { [ACCEPT]: 'waits' }, act: accept }),
  scene('accepted', report([OFF]), { act: accept }),
  scene('not accepted', report([OFF]), { says: { [ACCEPT]: 'breaks' }, act: accept }),
  scene('today', report([OFF]), { act: today }),
  scene('today, a card that is ahead', report([OFF]), { type: 'credit', act: then(today, fifty) }),
  scene('today, no number', report([OFF]), { act: then(today, sendToday) }),
  scene('today, a wallet', report([OFF]), { type: 'cash', act: today }),
  scene('today, sent', report([OFF]), {
    says: { [TODAY]: 'waits' },
    act: then(today, fifty, sendToday),
  }),
  scene('today saved', report([OFF]), { act: then(today, fifty, sendToday) }),
  scene('today not saved', report([OFF]), {
    says: { [TODAY]: 'breaks' },
    act: then(today, fifty, sendToday),
  }),
  scene('worked back', WORKS_BACK),
  scene('an opening', WORKS_BACK, { opening: true }),
  scene('an opening, no day', WORKS_BACK, { opening: true, act: sendOpening }),
  scene('an opening, no number', WORKS_BACK, { opening: true, act: then(opened, sendOpening) }),
  scene('an opening, too late', WORKS_BACK, {
    opening: true,
    act: then(write('balance-check-opening-day', '2026-11-30'), openedWith, sendOpening),
  }),
  scene('an opening, its balance too late', WORKS_BACK, {
    opening: true,
    act: then(
      opened,
      openedWith,
      () => press('line-add-balance_date'),
      write('balance-check-opening-balance-day', '2026-12-01'),
      sendOpening
    ),
  }),
  scene('an opening, sent', WORKS_BACK, {
    says: { [OPENING]: 'waits' },
    opening: true,
    act: then(opened, openedWith, sendOpening),
  }),
  scene('an opening saved', WORKS_BACK, {
    opening: true,
    act: then(opened, openedWith, sendOpening),
  }),
  scene('an opening not saved', WORKS_BACK, {
    says: { [OPENING]: 'breaks' },
    opening: true,
    act: then(opened, openedWith, sendOpening),
  }),
  offList('one is off', 'Checking'),
  offList('two are off', 'Checking', 'Savings'),
]

const atCheck = (
  name: string,
  rows: Answer,
  act?: () => Promise<unknown>,
  says?: Record<string, Answer>
) => scene(name, report([check(1)]), { rows, act, says })
const TWO = waiting([row(1), row(2, { description: '' })])
const ASKED_NOTHING = waiting([row(1), row(2)], { source: 'statement' })
const IMPORT = `POST ${WAITING}/import`
const SKIP = `POST ${WAITING}/skip`

const pick = (figure: string) => () => press(`waiting-figure-${figure}`)
const other = (amount: string) =>
  then(pick('other'), () => type('[data-test-id="waiting-other-amount"]', amount))
const importThem = () => press('waiting-import-answer')
const importOne = () => press('waiting-row-import')
const importAll = () => press('waiting-import-all')
const skipOne = () => press('waiting-row-skip')
const skipAll = () => press('waiting-skip-all')
const IN = result({ imported: 1, items: [{ id: 1, outcome: 'imported' }] })
const REFUSED = [
  { id: 1, error: 'THE-WHY' },
  { id: 2, error: 'ANOTHER-WHY' },
]

const ROWS: readonly Scene[] = [
  atCheck('two rows', TWO),
  atCheck('cash', waiting([row(1)], { kind: 'cash' }), pick('other')),
  atCheck('the check kept', TWO, pick('keep')),
  atCheck('the check moved', TWO, pick('move')),
  atCheck('another amount, no number', TWO, other('x')),
  atCheck('nothing asked', ASKED_NOTHING),
  atCheck(
    'a move, money in, and a twin',
    waiting(
      [
        row(1, { to_account_id: 11, to_account: 'Savings', effect: null }),
        row(2, { from_account_id: null, from_account: null, to_account_id: 10, twin: TWIN }),
        row(3, { twin: { ...TWIN, date: '2025-12-31', description: '' } }),
      ],
      { source: 'statement' }
    )
  ),
  atCheck('a twin that is another payment', waiting([row(1, { twin: TWIN })]), () =>
    press('waiting-twin-another')
  ),
  atCheck('importing the counted', TWO, then(pick('keep'), importThem), { [IMPORT]: 'waits' }),
  atCheck('importing one', ASKED_NOTHING, importOne, { [IMPORT]: 'waits' }),
  atCheck('importing all', ASKED_NOTHING, importAll, { [IMPORT]: 'waits' }),
  atCheck('skipping one', TWO, skipOne, { [SKIP]: 'waits' }),
  atCheck('skipping all', TWO, skipAll, { [SKIP]: 'waits' }),
  atCheck('skipping all, nothing asked', ASKED_NOTHING, skipAll, { [SKIP]: 'waits' }),
  atCheck('skipping a twin', waiting([row(1, { twin: TWIN })]), () => press('waiting-twin-same'), {
    [SKIP]: 'waits',
  }),
  atCheck('a check that would change', ASKED_NOTHING, importOne, {
    [IMPORT]: new Refusal(409, { error: 'THE-QUESTION', code: 'anchor_check_changes' }),
  }),
]
const did = (name: string, answer: Answer): Scene =>
  atCheck(name, ASKED_NOTHING, importOne, { [IMPORT]: answer })
const answered = (name: string, answer: Answer, act = pick('move'), saved: Answer = {}): Scene =>
  atCheck(name, TWO, then(act, importThem), { [IMPORT]: answer, [TODAY]: saved })
const skipped = (name: string, answer: Answer): Scene =>
  atCheck(name, TWO, skipOne, { [SKIP]: answer })
const balances = (account: string | null) => [{ account_id: 10, account, balance: 50 }]
const OUTCOMES: readonly Scene[] = [
  did('one imported', IN),
  did('two imported', result({ imported: 2 })),
  did('one linked', result({ linked: 1 })),
  did('two linked', result({ linked: 2 })),
  did('one there already', result({ already_in: 1 })),
  did('two there already', result({ already_in: 2 })),
  did('some of each', result({ imported: 2, linked: 1, already_in: 1 })),
  did('none imported', result()),
  did('one still waits', result({ refused: REFUSED.slice(0, 1) })),
  did('two still wait', result({ refused: REFUSED })),
  did('imported, not shown', 'unread'),
  did('not imported', 'breaks'),
  skipped('one skipped', result({ skipped: 1 })),
  skipped('two skipped', result({ skipped: 2 })),
  skipped('none skipped', result()),
  skipped('skipped, not shown', 'unread'),
  skipped('not skipped', 'breaks'),
  answered('imported, with its balance', { ...IN, balances: balances('Checking') }),
  answered('imported, with no name', { ...IN, balances: balances(null) }),
  answered('imported, one still waits', { ...IN, refused: REFUSED.slice(0, 1) }),
  answered('the counted imported, not shown', 'unread'),
  answered('the counted not imported', 'breaks'),
  answered('imported, and today matches', IN, other('100')),
  answered('imported, and today is over', IN, other('112.40')),
  answered('imported, and today is under', IN, other('99')),
  answered('imported, and today is not saved', IN, other('99'), 'breaks'),
  atCheck(
    'the check stays',
    ASKED_NOTHING,
    then(importOne, () => press('confirm-cancel')),
    {
      [IMPORT]: new Refusal(409, { error: 'THE-QUESTION', code: 'anchor_check_changes' }),
    }
  ),
]
const SCENES: readonly Scene[] = [...CHECKS, ...ROWS, ...OUTCOMES]

/** Names and rows from the account, longer ones first. */
const THEIRS = [
  // The schema's own sentences, which are shared with the server.
  ANCHOR_MESSAGES.balance,
  ANCHOR_MESSAGES.openingDay,
  ANCHOR_MESSAGES.openingBalanceDay,
  'THE-QUESTION',
  'ANOTHER-WHY',
  'Checking',
  'THE-WHY',
  'Savings',
  'Market',
  'Bakery',
  'Flat',
  'EUR',
]

setTheStage({ now: new Date('2026-12-25T09:00:00') })
afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
})

const plain = (text: string) => text.replaceAll('\u00a0', ' ')
const part = (id: string) => words(byId(id))
/** An open form, and the two buttons at the foot that are its own. */
const form = (id: string) => [
  ...part(id),
  ...words(one('[data-test-id="balance-check"] > :last-child')),
]
const notices = () => toasts().map(({ type: kind, message }) => [kind, plain(message)])

describe('the checks, word for word', () => {
  it('every kind of check', async () => {
    await play(SCENES, 'every kind of check')
    const head = (who: string) => ['30 Nov 2026', who, '€100.00']
    expect(words(one('[data-test-id="balance-check"] ol'))).toEqual([
      ...head('You entered'),
      'Available €75.00, with €25.00 held. Holds are not drift.',
      'Off by €7.00 now. When it was saved it was off by €2.00, within what this account allows.',
      ...head('You entered'),
      "Off by €7.00 now. It matched the app's count when it was saved.",
      ...head('You entered'),
      'Off by €2.00, within what this account allows.',
      ...head('You entered'),
      'Off by €6.00.',
      ...head('Balance'),
      "Matches the app's count.",
      ...head('From a statement'),
      'Off by €12.40.',
      ...head('From your bank'),
      'Off by €12.40, accepted 2 Dec 2026.',
      ...head('You entered'),
      "First check, so there's nothing to compare it with yet.",
      ...head('Opening balance'),
      'Where the app starts counting.',
    ])
  })

  it('a check that is off', async () => {
    await play(SCENES, 'a check that is off')
    expect(part('balance-check')).toEqual([
      ...['Balance check', 'Checking', 'Close'],
      ...['Balance now', '€100.00', 'Your 30 Nov 2026 check plus every row after it.'],
      'Checks',
      ...['30 Nov 2026', 'You entered', '€100.00'],
      '€12.40 less than the app counted.',
      ...['The app counted', '€112.40', 'Allowed', '€5.00'],
      ...['Period', '15 Oct to 30 Nov 2026, 23 rows'],
      ...['Accept the difference on 30 Nov 2026', 'Accept'],
      'Add the rows the app is missing and the difference shrinks. Accept it, and it stays on record on this check.',
      "Enter today's balance",
    ])
  })

  it('a check that is over', async () => {
    await play(SCENES, 'a check that is over')
    expect(part('balance-check-reset').slice(0, 3)).toEqual([
      '€12.40 more than the app counted.',
      ...['The app counted', '€87.60'],
    ])
  })

  it('checks of what is owed', async () => {
    await play(SCENES, 'checks of what is owed')
    expect(lines('[data-test-id="balance-check-difference"]')).toEqual([
      'You owe €12.40 more than the app counted.',
      'You owe €12.40 less than the app counted.',
    ])
  })

  it('the days a check covers', async () => {
    await play(SCENES, 'checks that are off, one after a day and one with no start')
    expect(lines('dl > div:last-child dd')).toEqual([
      '21 Dec 2025 to 30 Nov 2026, 1 row',
      '30 Nov 2026, 1 row',
      'Up to 30 Nov 2026, 1 row',
    ])
  })

  it('no checks', async () => {
    await play(SCENES, 'no checks')
    expect(part('balance-check').slice(3)).toEqual([
      ...['Balance now', '€100.00', 'Your opening balance plus every row.'],
      'Drift checks are off for this account, so its checks are never flagged.',
      "No checks yet. Enter today's balance and the app compares it with its count.",
      "Enter today's balance",
    ])
  })

  it.each([
    ['loading', 'Loading the checks…'],
    ['not read', "Couldn't load this account's checks."],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(part('balance-check').slice(3)).toEqual([says])
  })

  it('accepting', async () => {
    await play(SCENES, 'accepting')
    expect(byId('balance-check-accept').textContent.trim()).toBe('Accepting…')
  })

  it.each([
    ['one is off', '1 check is off by more than its account allows.', ['Checking']],
    ['two are off', '2 checks are off by more than their accounts allow.', ['Checking', 'Savings']],
  ])('%s', async (scene, says, accounts) => {
    await play(SCENES, scene)
    expect(part('balance-checks')).toEqual([
      'Balance checks',
      says,
      ...accounts.flatMap((account) => [
        ...[account, '30 Nov 2026: off by €12.40'],
        ...[`Open the balance check for ${account}`, 'Open'],
      ]),
    ])
  })
})

describe("today's balance and the opening one, word for word", () => {
  it.each([
    ['today', [], [], 'Save'],
    ['today, no number', [], ['Enter the balance as a number, like 1250.00.'], 'Save'],
    ['today, sent', [], [], 'Saving…'],
    ['today not saved', ["Couldn't save the balance."], [], 'Save'],
  ])('%s', async (scene, notice, error, save) => {
    await play(SCENES, scene)
    expect(form('balance-check-today-form')).toEqual([
      ...notice,
      ...['€', "Your bank's balance now", ...error, 'Overdrawn'],
      ...['Cancel', save],
    ])
  })

  it('today, a card that is ahead', async () => {
    await play(SCENES, 'today, a card that is ahead')
    expect(form('balance-check-today-form')).toEqual([
      ...['€', "Your bank's balance now"],
      ...['That is money the bank owes you. If you owe it, press "Owed".', 'Owed'],
      ...['Cancel', 'Save'],
    ])
  })

  it('today, a wallet', async () => {
    await play(SCENES, 'today, a wallet')
    expect(part('balance-check-today-form')).toEqual(['€', 'Cash now'])
  })

  it('worked back', async () => {
    await play(SCENES, 'worked back')
    expect(part('balance-check-works-back')).toEqual([
      'Before your first check',
      'Add the day the account opened and its balance on that day or a later one, up to 30 Nov 2026. The app works back from there, and the account adds up from that day on.',
      'Until 30 Nov 2026, the app works this balance back from that check: its balance less the rows in between.',
      'Add opening balance',
    ])
  })

  it('an opening', async () => {
    await play(SCENES, 'an opening')
    expect(form('balance-check-opening-form')).toEqual([
      ...['Opened on', '€', 'Balance', 'Overdrawn', 'Balance from a later day'],
      ...['Cancel', 'Save'],
    ])
  })

  it.each([
    [
      'an opening, no day',
      ['Enter the day the account opened.', 'Enter the balance as a number, like 1250.00.'],
    ],
    ['an opening, no number', ['', 'Enter the balance as a number, like 1250.00.']],
    ['an opening, too late', ['The account has to open before its first balance check.', '']],
    [
      'an opening, its balance too late',
      [
        '',
        '',
        'Give the balance for the opening day or a later one, up to its first balance check.',
      ],
    ],
  ])('%s', async (scene, wrong) => {
    await play(SCENES, scene)
    const asks = byId('balance-check-opening-form')
    expect(
      ['Opened on', 'Balance', 'Balance on']
        .slice(0, wrong.length)
        .map((question) => saidOf(asked(asks, question)))
    ).toEqual(wrong)
  })

  it("the balance's own day", async () => {
    await play(SCENES, 'an opening, its balance too late')
    expect(byId('balance-check-opening-info').getAttribute('aria-label')).toBe(
      'A day after the account opened, up to 30 Nov 2026. Without one, the balance is from the opening day.'
    )
  })

  it.each([
    ['an opening, sent', [], 'Saving…'],
    ['an opening not saved', ["Couldn't save the opening balance."], 'Save'],
  ])('%s', async (scene, notice, save) => {
    await play(SCENES, scene)
    expect(form('balance-check-opening-form')).toEqual([
      ...[...notice, 'Opened on', '€', 'Balance', 'Overdrawn', 'Balance from a later day'],
      ...['Cancel', save],
    ])
  })
})

describe('the waiting rows, word for word', () => {
  const MARKET = ['Market', '7 Nov 2026', '·', 'Checking', '-€12.40']
  const buttons = (...of: ('Import anyway' | 'Skip' | 'Same payment' | 'Another payment')[]) =>
    of.flatMap((name) => [`${name}: Market, 7 Nov 2026`, name])

  it('two rows', async () => {
    await play(SCENES, 'two rows')
    expect(part('balance-check-waiting')).toEqual([
      'Waiting at a balance check',
      'An import left these rows out: importing them would change the check. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well.',
      '2 rows wait at your 30 Nov 2026 check on Checking.',
      ...[...MARKET, ...buttons('Skip')],
      ...['No description', '7 Nov 2026', '·', 'Checking', '-€12.40'],
      ...['Skip: No description, 7 Nov 2026', 'Skip'],
      'What does your bank show now?',
      ...['€75.20', '€100.00', 'Another amount'],
      '30 Nov check €100.00 → €75.20',
      ...['Import 2 rows', 'Skip all'],
    ])
  })

  it('cash, and one row', async () => {
    await play(SCENES, 'cash')
    const said = part('balance-check-waiting-group')
    for (const says of ['How much is in it now?', 'Cash now', 'Import 1 row'])
      expect(said).toContain(says)
  })

  it.each([
    ['the check kept', '30 Nov check stays €100.00'],
    ['the check moved', '30 Nov check €100.00 → €75.20'],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(part('waiting-check-lines')).toEqual([says])
  })

  it('another amount', async () => {
    await play(SCENES, 'another amount, no number')
    const said = part('waiting-question')
    for (const says of ["Your bank's balance now", 'Enter the balance as a number, like 1250.00.'])
      expect(said).toContain(says)
  })

  it('nothing asked', async () => {
    await play(SCENES, 'nothing asked')
    expect(part('balance-check-waiting-group').slice(1)).toEqual([
      ...[...MARKET, ...buttons('Import anyway', 'Skip')],
      ...[...MARKET, ...buttons('Import anyway', 'Skip')],
      ...['Import all anyway', 'Skip all'],
    ])
  })

  it('a move, money in, and a twin', async () => {
    await play(SCENES, 'a move, money in, and a twin')
    const rows = [...stage().querySelectorAll('[data-test-id="waiting-row"]')]
    expect(rows.map((it) => it.textContent.replaceAll('\u00a0', ' '))).toEqual([
      'Market7 Nov 2026 · Checking to Savings€12.40Import anywaySkip',
      'Market7 Nov 2026+€12.40SkipAlready in: Bakery, 6 NovSame paymentAnother payment',
      'Market7 Nov 2026 · Checking-€12.40SkipAlready in: No description, 31 Dec 2025Same paymentAnother payment',
    ])
    expect(words(byId('waiting-twin')).slice(-4)).toEqual(
      buttons('Same payment', 'Another payment')
    )
  })

  it.each([
    ['importing the counted', 'waiting-import-answer'],
    ['importing one', 'waiting-row-import'],
    ['importing all', 'waiting-import-all'],
    ['skipping one', 'waiting-row-skip'],
    ['skipping all', 'waiting-skip-all'],
    ['skipping all, nothing asked', 'waiting-skip-all'],
    ['skipping a twin', 'waiting-twin-same'],
  ])('%s', async (scene, button) => {
    await play(SCENES, scene)
    expect(byId(button).textContent.trim()).toBe('Working…')
  })

  it('a check that would change', async () => {
    await play(SCENES, 'a check that would change')
    expect(confirmRequests()).toMatchObject([
      {
        title: 'Change a checked period?',
        message: 'THE-QUESTION',
        confirmText: 'Change it anyway',
        cancelText: 'Keep my check',
      },
    ])
  })
})

describe('the notices, word for word', () => {
  it.each([
    ['accepted', [['success', 'Accepted. The difference stays on your 30 Nov 2026 check.']]],
    ['not accepted', [['error', "Couldn't accept the difference."]]],
    [
      'today saved',
      [['success', "Today's balance saved. The app compares it with its own count."]],
    ],
    [
      'an opening saved',
      [['success', 'Opening balance saved. The account adds up from 1 Oct 2026.']],
    ],
    ['one imported', [['success', '1 row imported.']]],
    ['two imported', [['success', '2 rows imported.']]],
    ['one linked', [['success', '1 row linked with its transfer.']]],
    ['two linked', [['success', '2 rows linked with their transfers.']]],
    ['one there already', [['success', '1 row already in.']]],
    ['two there already', [['success', '2 rows already in.']]],
    [
      'some of each',
      [['success', '2 rows imported, 1 row linked with its transfer, 1 row already in.']],
    ],
    ['none imported', [['success', 'Nothing imported.']]],
    [
      'one still waits',
      [
        ['success', 'Nothing imported.'],
        ['warning', '1 row still waits: THE-WHY'],
      ],
    ],
    [
      'two still wait',
      [
        ['success', 'Nothing imported.'],
        ['warning', '2 rows still wait: THE-WHY'],
      ],
    ],
    ['imported, not shown', [['success', 'Imported the rows.']]],
    ['not imported', [['error', "Couldn't import the rows. Nothing changed."]]],
    ['one skipped', [['success', '1 row skipped. Later imports skip it too.']]],
    ['two skipped', [['success', '2 rows skipped. Later imports skip them too.']]],
    ['none skipped', [['success', 'Nothing skipped.']]],
    ['skipped, not shown', [['success', 'Skipped the rows.']]],
    ['not skipped', [['error', "Couldn't skip the rows. Nothing changed."]]],
    ['imported, with its balance', [['success', '1 row imported. Checking is €50.00 now.']]],
    ['imported, with no name', [['success', '1 row imported. The account is €50.00 now.']]],
    [
      'imported, one still waits',
      [
        ['success', '1 row imported.'],
        ['warning', '1 row still waits: THE-WHY'],
      ],
    ],
    ['the counted imported, not shown', [['success', 'Imported the rows.']]],
    ['the counted not imported', [['error', "Couldn't import the rows. Nothing changed."]]],
    [
      'imported, and today matches',
      [
        ['success', '1 row imported.'],
        ['success', "Today's balance saved. It matches the app's count."],
      ],
    ],
    [
      'imported, and today is over',
      [
        ['success', '1 row imported.'],
        ['success', "Today's balance saved. Difference +€12.40."],
      ],
    ],
    [
      'imported, and today is under',
      [
        ['success', '1 row imported.'],
        ['success', "Today's balance saved. Difference -€1.00."],
      ],
    ],
    [
      'imported, and today is not saved',
      [
        ['success', '1 row imported.'],
        ['error', "The rows are in. Today's balance isn't saved: it couldn't be sent."],
      ],
    ],
    ['the check stays', [['info', 'Not imported. Your balance check stays as it was.']]],
  ])('%s', async (scene, says) => {
    await play(SCENES, scene)
    expect(notices()).toEqual(says)
  })
})

noPlainWordIsLeft(SCENES, THEIRS)

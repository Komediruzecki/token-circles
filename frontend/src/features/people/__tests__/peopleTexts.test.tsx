/**
 * Who owes whom: each sentence in English, and no plain word left in the test language. What a press
 * does is held by PeoplePage.test.tsx, PeoplePageRows.test.tsx, PeopleNotNamedRow.test.tsx,
 * PeoplePageForgive.test.tsx and RecordMoneySheet.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ISO_CURRENCY_CODES } from '../../../../../shared/currencyCodes'
import { formatDate } from '../../../../../shared/dateFormat'
import { apiFetchModule } from '../../../__tests__/fakeServer'
import {
  agree,
  byId,
  choose,
  click,
  controls,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  type,
  words,
} from '../../../__tests__/scenes'
import { SAVED_NOT_SHOWN } from '../../../core/afterLostAnswer.messages'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { confirmRequests } from '../../../core/confirmStore'
import { openLanguage } from '../../../core/language'
import { toasts } from '../../../core/toastStore'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
const add = vi.hoisted(() => ({ failed: false }))
vi.mock('../../../core/orbitAdd', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  headerAddsShown: () => add.failed,
}))

const FLAT = { id: 1, name: 'Flat', is_owner: true }
const STUDIO = { id: 2, name: 'Studio', is_owner: true }
const READ_ONLY = { ...FLAT, is_owner: false, visibility: 'household_view' }

const eur = (open: number) => ({ currency: 'EUR', open, open_local: open })
const usd = (open: number) => ({ currency: 'USD', open, open_local: open })
const person = (id: number, name: string, balances: object[], extra: object = {}) => ({
  id,
  profile_id: 1,
  name,
  note: '',
  linked_profile_id: null,
  linked_profile_name: null,
  balances,
  is_open: balances.length > 0,
  last_date: '2026-12-03',
  row_count: 2,
  flag_count: 0,
  created_at: '2026-05-01',
  updated_at: '2026-05-03',
  ...extra,
})
const PIA = person(1, 'Pia', [eur(50), usd(-20)], { note: 'THE-NOTE', flag_count: 1 })
const BEN = person(2, 'Ben', [eur(-15)], { linked_profile_name: 'Studio', flag_count: 2 })
const STU = person(3, 'Studio', [], { linked_profile_name: 'Studio', last_date: null })
const member = (id: number, name: string, balances: object[], row_count: number) => ({
  profile_id: id,
  name,
  balances,
  is_open: balances.length > 0,
  last_date: '2026-12-01',
  row_count,
})
const NONE = { count: 0, balances: [], last_date: null }
const NAMELESS = { count: 2, balances: [eur(35), usd(-5)], last_date: '2026-12-04' }

const row = (id: number, extra: object = {}) => ({
  id,
  date: '2026-12-01',
  description: 'Tickets',
  type: 'expense',
  amount: 50,
  currency: 'EUR',
  loan_role: 'lent',
  category_name: 'Borrowed',
  account_name: 'Checking',
  source: 'loan',
  open_before: 0,
  open_after: 50,
  flag: null,
  ...extra,
})
const OF_PIA = {
  person: { ...PIA, name_key: 'pia' },
  rows: [
    row(101),
    row(102, { type: 'income', loan_role: 'borrowed', open_after: -10, flag: 'THE-FLAG' }),
    row(103, { type: 'income', loan_role: 'repaid', open_after: 0 }),
    row(104, { source: 'household_transfer', loan_role: null, open_after: 20 }),
    row(105, {
      source: 'forgiven',
      loan_role: null,
      description: '',
      category_name: null,
      date: '2026-12-03',
      open_after: 0,
    }),
    row(106, { currency: 'USD', type: 'income', loan_role: 'borrowed', open_after: -20 }),
    row(107, {
      loan_role: 'repaid',
      category_name: 'Groceries',
      date: '2026-12-03',
      open_after: 0,
    }),
    row(108, {
      source: 'household_transfer',
      type: 'income',
      loan_role: null,
      date: '2026-12-03',
      open_after: 0,
    }),
  ],
  balances: PIA.balances,
  last_date: '2026-12-03',
  flag_count: 1,
}
const UNNAMED = {
  rows: [
    row(201),
    row(202, { type: 'income', loan_role: null, description: '', category_name: null }),
  ],
  balances: NAMELESS.balances,
  count: 2,
  last_date: '2026-12-04',
}

const category = (id: number, name: string, extra: object = {}) => ({
  id,
  profile_id: 1,
  name,
  type: 'expense',
  color: '#111111',
  icon: 'tag',
  parent_id: null,
  tax_deductible: false,
  created_at: '2026-05-01',
  ...extra,
})
const LOANS = category(20, 'Borrowed', { holds_loans: true })
const LOANS_IN = category(22, 'Borrowed', { type: 'income', holds_loans: true })
const FOOD = category(21, 'Groceries')
/** What a new entry is answered with. */
const ENTRY = {
  id: 300,
  profile_id: 1,
  type: 'expense',
  description: 'Loan to Pia',
  amount: 5,
  currency: 'EUR',
  amount_local: 5,
  exchange_rate: 1,
  date: '2026-12-25',
  beneficiary: '',
  payor: '',
  category_id: 20,
  account_id: 10,
  notes: '',
  created_at: '2026-12-25',
  updated_at: '2026-12-25',
}
const CHECKING = {
  id: 10,
  profile_id: 1,
  name: 'Checking',
  type: 'giro',
  balance: 9,
  currency: 'EUR',
}
/** Owes you in two currencies. */
const PIA_TWICE = { ...PIA, balances: [eur(50), usd(20)] }
const FULL = {
  people: [PIA, BEN, STU],
  household_members: [member(4, 'Attic', [eur(12)], 1), member(5, 'Shed', [], 3)],
  unnamed: NAMELESS,
}
const NOBODY = { people: [], household_members: [], unnamed: NONE }

const scene = (
  name: string,
  {
    says = {},
    list = FULL,
    here = FLAT,
    act = async () => {},
  }: {
    says?: Record<string, Answer>
    list?: Answer
    here?: object
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  {
    'GET /api/people': list,
    'GET /api/people/1/rows': OF_PIA,
    'GET /api/people/2/rows': { ...OF_PIA, person: BEN },
    'GET /api/people/unnamed/rows': UNNAMED,
    'GET /api/accounts': [CHECKING],
    'GET /api/categories': [LOANS, LOANS_IN, FOOD],
    'POST /api/transactions': ENTRY,
    ...says,
  },
  async () => {
    setProfiles([here, STUDIO] as never)
    setCurrentProfile(here as never)
    setPage('people')
    const { default: PeoplePage } = await import('../PeoplePage')
    await draw(() => <PeoplePage />)
    await act()
  },
]

const openPia = () => click('[data-person-toggle="1"]')
const openNameless = () => click('[data-person-toggle="unnamed"]')
const inPia = (act: () => Promise<unknown>) => async () => {
  await openPia()
  await act()
}
const inNameless = (act: () => Promise<unknown>) => async () => {
  await openNameless()
  await act()
}
/** One thing after the other. */
const then =
  (...acts: readonly (() => Promise<unknown>)[]) =>
  async () => {
    for (const act of acts) await act()
  }

const menu = (item: string) =>
  inPia(async () => {
    await press('person-panel-menu')
    await press(item)
  })
const addFirst = () => press('people-empty-add-btn')
const edit = menu('person-edit-btn')
const name = (value: string) => () => type('[data-test-id="person-name-input"]', value)
/** Sent as Enter sends it: a browser's own checks are not a scene of this page. */
const send = (dialog: string) => async () => {
  one(`[data-test-id="${dialog}"] form`).dispatchEvent(
    new SubmitEvent('submit', { bubbles: true, cancelable: true })
  )
  await settle()
}
const assign = () => press('unnamed-assign-btn')
const pickAll = () => click('[data-test-id="unnamed-select-all"]')
const assignAll = inNameless(then(pickAll, () => press('unnamed-bulk-assign-btn')))
const newOne = then(assign, () => choose('[data-test-id="name-person-select"]', '__new__'))
const newName = () => type('[data-test-id="name-person-new-input"]', 'Kai')
const record = inPia(() => press('record-money-btn'))
/** Record money, once somebody has said what happened. */
const happened = (kind: string) => then(record, () => press(`record-kind-${kind}`))
const lend = happened('lent')
const amount = (value: string) => () => type('[data-test-id="record-amount-input"]', value)
const day = (value: string) => () => type('[data-test-id="record-date-input"]', value)
const merge = menu('person-merge-item')
const remove = menu('person-delete-item')
const forgive = menu('forgive-open-btn')
const pickFood = () => choose('[data-test-id="forgive-category-select"]', '21')
const sendForgive = async () => {
  byId('forgive-form').dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  await settle()
}
const takeBack = inPia(() => press('ledger-remove-forgiven-btn'))

const LISTS: readonly Scene[] = [
  scene('everyone', { act: () => press('toggle-settled-btn') }),
  scene('everyone, settled shut'),
  scene('one person', { list: { ...FULL, people: [BEN], unnamed: { ...NAMELESS, count: 1 } } }),
  scene('nobody', { list: NOBODY }),
  scene('to look at only', { here: READ_ONLY }),
  scene('not read', { list: 'breaks' }),
]
/** An answer nobody foresaw, for the sentence the page has for it. */
const BREAKS = (request: string) => ({ [request]: 'breaks' as const })
const FORGIVE = 'POST /api/people/1/forgive'
const ASSIGN = 'POST /api/transactions/mark-loan'

const NAMELESS_ROWS: readonly Scene[] = [
  scene('unnamed', { act: openNameless }),
  scene('unnamed, all picked', { act: inNameless(pickAll) }),
  scene('unnamed, loading', {
    says: { 'GET /api/people/unnamed/rows': 'waits' },
    act: openNameless,
  }),
  scene('unnamed, not read', { says: BREAKS('GET /api/people/unnamed/rows'), act: openNameless }),
]
const NO_ROWS = { 'GET /api/people/1/rows': { ...OF_PIA, rows: [] } }
const PERSONS: readonly Scene[] = [
  scene('Pia', { act: openPia }),
  scene('Pia, one row', {
    says: { 'GET /api/people/1/rows': { ...OF_PIA, rows: [row(101)] } },
    act: openPia,
  }),
  scene('Pia, all on one day', {
    says: { 'GET /api/people/1/rows': { ...OF_PIA, rows: [row(101), row(102)] } },
    act: openPia,
  }),
  scene('Pia, no rows', { says: NO_ROWS, act: openPia }),
  scene('Pia, no rows, to look at only', { says: NO_ROWS, here: READ_ONLY, act: openPia }),
  scene('Pia, no accounts', { says: { 'GET /api/accounts': [] }, act: openPia }),
  scene('Pia, loading', { says: { 'GET /api/people/1/rows': 'waits' }, act: openPia }),
  scene('Pia, not read', { says: BREAKS('GET /api/people/1/rows'), act: openPia }),
  scene('Pia, menu', { act: inPia(() => press('person-panel-menu')) }),
  scene('Pia, menu, owing twice', {
    list: { ...FULL, people: [PIA_TWICE] },
    act: inPia(() => press('person-panel-menu')),
  }),
  scene('forgiving', { act: forgive }),
  scene('forgiving, with no category', {
    says: { 'GET /api/categories': [LOANS] },
    act: forgive,
  }),
  scene('forgiving, no category picked', { act: then(forgive, sendForgive) }),
  scene('forgiving, sent', {
    says: { [FORGIVE]: 'waits' },
    act: then(forgive, pickFood, sendForgive),
  }),
  scene('not forgiven', { says: BREAKS(FORGIVE), act: then(forgive, pickFood, sendForgive) }),
  scene('forgiven', { act: then(forgive, pickFood, sendForgive) }),
]
const DIALOGS: readonly Scene[] = [
  scene('to add', { list: NOBODY, act: addFirst }),
  scene('to add, no name', { list: NOBODY, act: then(addFirst, send('person-modal')) }),
  scene('to add, sent', {
    list: NOBODY,
    says: { 'POST /api/people': 'waits' },
    act: then(addFirst, name('Kai'), send('person-modal')),
  }),
  scene('not added', {
    list: NOBODY,
    says: BREAKS('POST /api/people'),
    act: then(addFirst, name('Kai'), send('person-modal')),
  }),
  scene('added', {
    list: NOBODY,
    says: { 'POST /api/people': { id: 9, name: 'Kai' } },
    act: then(addFirst, name('Kai'), send('person-modal')),
  }),
  scene('to edit', { act: edit }),
  scene('edited', { act: then(edit, name('Kai'), send('person-modal')) }),

  scene('to assign one', { act: inNameless(assign) }),
  scene('to assign two', { act: assignAll }),
  scene('to assign one to someone new', { act: inNameless(newOne) }),
  scene('to assign one to someone new, no name', {
    act: then(inNameless(newOne), send('name-person-modal')),
  }),
  scene('to assign one to the first person', {
    list: { ...NOBODY, unnamed: NAMELESS },
    act: inNameless(assign),
  }),
  scene('to assign two to the first person', {
    list: { ...NOBODY, unnamed: NAMELESS },
    act: assignAll,
  }),
  scene('to assign, sent', {
    says: { [ASSIGN]: 'waits' },
    act: then(assignAll, send('name-person-modal')),
  }),
  scene('to assign two, nobody picked', {
    act: then(
      assignAll,
      () => choose('[data-test-id="name-person-select"]', ''),
      send('name-person-modal')
    ),
  }),
  scene('not assigned', { says: BREAKS(ASSIGN), act: then(assignAll, send('name-person-modal')) }),
  scene('one assigned', {
    says: { [ASSIGN]: { updated: 1, person_id: 9, person_name: 'Kai' } },
    act: then(inNameless(newOne), newName, send('name-person-modal')),
  }),
  scene('two assigned', {
    says: { [ASSIGN]: { updated: 2, person_id: 1, person_name: 'Pia' } },
    act: then(assignAll, send('name-person-modal')),
  }),
  scene('two assigned, the answer lost', {
    says: { [ASSIGN]: 'unread' },
    act: then(
      assignAll,
      () => choose('[data-test-id="name-person-select"]', '2'),
      send('name-person-modal')
    ),
  }),
  scene('one assigned to someone new, the answer lost', {
    says: { [ASSIGN]: 'unread' },
    act: then(inNameless(newOne), newName, send('name-person-modal')),
  }),
  scene('one updated', {
    says: { [ASSIGN]: { updated: 1, person_id: null, person_name: null } },
    act: then(inNameless(assign), send('name-person-modal')),
  }),
  scene('two updated', {
    says: { [ASSIGN]: { updated: 2, person_id: null, person_name: null } },
    act: then(assignAll, send('name-person-modal')),
  }),

  scene('to record', { act: record }),
  scene('to record, nothing open', {
    list: { ...FULL, people: [{ ...PIA, balances: [] }] },
    act: record,
  }),
  scene('to lend', { act: lend }),
  scene('to borrow', { act: happened('borrowed') }),
  scene('to pay back', { act: happened('you-repaid') }),
  scene('to lend, no amount', { act: then(lend, send('record-loan-modal')) }),
  scene('to lend, no day', { act: then(lend, amount('5'), day(''), send('record-loan-modal')) }),
  scene('to lend, no account', {
    act: then(
      lend,
      amount('5'),
      () => choose('[data-test-id="record-account-select"]', ''),
      send('record-loan-modal')
    ),
  }),
  scene('to lend, sent', {
    says: { 'POST /api/transactions': 'waits' },
    act: then(lend, amount('5'), send('record-loan-modal')),
  }),
  scene('not recorded', {
    says: BREAKS('POST /api/transactions'),
    act: then(lend, amount('5'), send('record-loan-modal')),
  }),
  scene('not recorded, its new category not shown', {
    says: { 'GET /api/categories': [FOOD] },
    act: then(lend, amount('5'), send('record-loan-modal')),
  }),
  scene('lent', { act: then(lend, amount('5'), send('record-loan-modal')) }),
  scene('repaid', { act: then(record, send('record-loan-modal')) }),

  scene('to merge', { act: merge }),
  scene('to merge, nobody picked', {
    act: then(
      merge,
      () => choose('[data-test-id="merge-target-select"]', ''),
      send('merge-person-modal')
    ),
  }),
  scene('to merge, sent', {
    says: { 'POST /api/people/1/merge': 'waits' },
    act: then(merge, send('merge-person-modal')),
  }),
  scene('not merged', {
    says: BREAKS('POST /api/people/1/merge'),
    act: then(merge, send('merge-person-modal')),
  }),
  scene('merged', { act: then(merge, send('merge-person-modal')) }),
]
const QUESTIONS: readonly Scene[] = [
  scene('to delete', { act: remove }),
  scene('deleted', { act: then(remove, agree) }),
  scene('not deleted', { says: BREAKS('DELETE /api/people/1'), act: then(remove, agree) }),
  scene('to remove a forgiven row', { act: takeBack }),
  scene('a forgiven row removed', { act: then(takeBack, agree) }),
  scene('a forgiven row not removed', {
    says: BREAKS('DELETE /api/transactions/105'),
    act: then(takeBack, agree),
  }),
]
const SCENES: readonly Scene[] = [...LISTS, ...NAMELESS_ROWS, ...PERSONS, ...DIALOGS, ...QUESTIONS]

/** Names and rows from the account, longer ones first. */
const THEIRS = [
  'THE-NOTE',
  'THE-FLAG',
  'Groceries',
  'Checking',
  'Borrowed',
  'Tickets',
  'Studio',
  'Attic',
  'Flat',
  'Shed',
  'Pia',
  'Ben',
  'Kai',
  ...ISO_CURRENCY_CODES,
]

setTheStage({ now: new Date('2026-12-25T09:00:00') })
beforeEach(() => {
  add.failed = false
  vi.stubGlobal('scrollBy', () => {})
})
afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
  window.location.hash = ''
})

/** The words of one part of the page. */
const dialog = (id: string) => words(byId(id))
/** What each loan row says, line by line: its name, how much, what happened, what was open after it. */
const rowsSaid = (id: string) =>
  [...document.querySelectorAll(`[data-test-id="${id}"]`)].map((row) => {
    const [first, second] = row.querySelectorAll('[class*="ledgerLine"]:not([class*="Lines"])')
    const after = second.querySelector('[data-test-id="ledger-running-balance"]')
    const flag = row.querySelector('[role="note"]')
    return [...first.children, second.querySelector('p'), after, flag]
      .filter((part) => part !== null)
      .map((part) => part!.textContent.replaceAll('\u00a0', ' '))
  })
const notices = () => toasts().map(({ type, message }) => [type, message.replaceAll('\u00a0', ' ')])
const day3 = formatDate('2026-12-03')
const day1 = formatDate('2026-12-01')

describe('the lists, word for word', () => {
  it('everyone', async () => {
    await play(SCENES, 'everyone')
    expect(words(byId('page-people'))).toEqual([
      'Who owes whom',
      'Search',
      'Activity',
      'Shows the balance over time and every row',
      'Shows the loan rows that name nobody, to assign each to a person',
      'Open balances',
      'Open',
      '2 people with an open balance',
      ...['Not named yet', '2 loan rows · Last 4 Dec'],
      ...['Owed to you', '€35.00', 'You owe', '$5.00'],
      ...['Pia', 'Last 3 Dec', '·', '1 note to check'],
      ...['Owes you', '€50.00', 'You owe', '$20.00'],
      ...['Ben', 'Household: Studio', '·', 'Last 3 Dec', '·', '2 notes to check'],
      ...['You owe', '€15.00'],
      'Household profiles',
      'Household transfers',
      'About household transfers',
      'Manage in Settings',
      ...['Attic', '1 transfer · Last 1 Dec', 'Owes you', '€12.00', 'Link to a person'],
      ...['Shed', '3 transfers · Last 1 Dec', 'Settled', 'Link to a person'],
      ...['Settled (1)', 'Hide'],
      ...['Studio', 'Household', '·', 'No rows yet', 'Settled'],
    ])
  })

  it('says how the settled ones are shown, and what a household transfer is', async () => {
    await play(SCENES, 'everyone, settled shut')
    expect(lines('[data-test-id="toggle-settled-btn"] span')).toEqual(['Settled (1)', 'Show'])
    await press('people-household-info')
    expect(one('[role="tooltip"]').textContent).toBe(
      'Cross-profile transfers with other profiles in your household. Link one to a person to combine them with one-sided loan rows.'
    )
  })

  it('one person, and one row that names nobody', async () => {
    await play(SCENES, 'one person')
    expect(byId('people-open-list').getAttribute('aria-label')).toBe('Open balances')
    expect(dialog('people-open-list').slice(0, 4)).toEqual([
      'Open',
      '1 person with an open balance',
      'Not named yet',
      '1 loan row · Last 4 Dec',
    ])
  })

  it('nobody', async () => {
    await play(SCENES, 'nobody')
    expect(dialog('people-empty')).toEqual([
      'Nobody owes anybody yet',
      'Add the people you lend money to or borrow from. Each loan and repayment stays out of your spending and budgets.',
      'Add person',
      'Review categories',
    ])
  })

  it('the button above, when the one at the bottom right did not load', async () => {
    add.failed = true
    await play(SCENES, 'nobody')
    expect(byId('add-person-btn').textContent.trim()).toBe('Add person')
  })

  it('not read', async () => {
    await play(SCENES, 'not read')
    expect(dialog('people-load-error')).toEqual([
      "Couldn't load Who owes whom. Try again.",
      'Retry',
    ])
  })
})

describe('"Not named yet", word for word', () => {
  /** A loan row: what it is called and how much, then its second line, as they are read. */
  const FIRST = ['Tickets', '€50.00', `You lent · ${day1} · Checking`]
  const SECOND = ['Loan row', '€50.00', `Money in · ${day1} · Checking`]

  it.each([
    ['unnamed', 'Select all'],
    ['unnamed, all picked', '2 selected'],
  ])('%s', async (scene, picked) => {
    await play(SCENES, scene)
    expect(byId('unnamed-panel').getAttribute('aria-label')).toBe('Loan rows that name nobody')
    expect(dialog('unnamed-bulk-bar')).toEqual([picked, 'Assign selected'])
    expect(rowsSaid('unnamed-row')).toEqual([FIRST, SECOND])
    expect(controls().filter((control) => /Tickets|Loan row/.test(control))).toEqual([
      ...['Select Tickets', 'Assign Tickets to a person'],
      ...['Select Loan row', 'Assign Loan row to a person'],
    ])
    expect(byId('unnamed-assign-btn').textContent).toBe('Assign')
  })

  it.each([
    ['unnamed, loading', ['Loading the loan rows']],
    ['unnamed, not read', ['These rows did not load. Try again in a moment.', 'Try again']],
  ])('%s', async (scene, rest) => {
    await play(SCENES, scene)
    expect(dialog('unnamed-panel')).toEqual(rest)
  })
})

describe("a person's open row, word for word", () => {
  const TOP = ['THE-NOTE', 'Record money', 'More actions for Pia']
  const KEY = 'Above zero, Pia owes you. Below zero, you owe Pia.'

  it('its buttons, and its rows', async () => {
    await play(SCENES, 'Pia')
    expect(byId('person-panel').getAttribute('aria-label')).toBe('Pia: balance and history')
    expect(dialog('person-panel').slice(0, TOP.length)).toEqual(TOP)
    expect(byId('person-ledger').getAttribute('aria-label')).toBe('Rows in date order')
    expect(dialog('person-ledger').slice(0, 2)).toEqual(['History', '8 rows'])
    const from = `${day1} · Checking`
    expect(rowsSaid('person-ledger-row')).toEqual([
      ['Tickets', '€50.00', `You lent · ${from}`, 'After: owes you €50.00'],
      ['Tickets', '€50.00', `You borrowed · ${from}`, 'After: you owe €10.00', 'THE-FLAG'],
      ['Tickets', '€50.00', `Repaid to you · ${from}`, 'After: settled'],
      ['Tickets', '€50.00', `Household transfer to them · ${from}`, 'After: owes you €20.00'],
      ['Loan row', '€50.00', `Forgiven · ${day3} · CheckingRemove`, 'After: settled'],
      ['Tickets', '$50.00', `You borrowed · ${from}`, 'After: you owe $20.00'],
      ['Tickets', '€50.00', `You repaid · ${day3} · Groceries · Checking`, 'After: settled'],
      ['Tickets', '€50.00', `Household transfer to you · ${day3} · Checking`, 'After: settled'],
    ])
    expect(byId('ledger-remove-forgiven-btn').getAttribute('aria-label')).toBe(
      'Remove the forgiven row of €50.00'
    )
  })

  it.each([
    ['Pia', `after each of the 7 rows, ${day1} to ${day3}`],
    ['Pia, all on one day', `after each of the 2 rows, on ${day1}`],
  ])('its chart: %s', async (scene, span) => {
    await play(SCENES, scene)
    const chart = dialog('person-balance-chart')
    expect(chart[0]).toBe('Balance over time')
    expect(chart).toContain(KEY)
    expect(chart).toContain(`Your balance with Pia in EUR ${span}. ${KEY}`)
  })

  it('the group of its currencies', async () => {
    await play(SCENES, 'Pia')
    expect(
      one('[data-test-id="person-balance-chart"] [role="group"]').getAttribute('aria-label')
    ).toBe('Currency')
  })

  it('one row', async () => {
    await play(SCENES, 'Pia, one row')
    expect(dialog('person-ledger')[1]).toBe('1 row')
  })

  it.each([
    ['Pia, no rows', 'No rows yet. Record money here, or mark rows as loans on Transactions.'],
    ['Pia, no rows, to look at only', 'No rows with Pia yet.'],
  ])('%s', async (scene, sentence) => {
    await play(SCENES, scene)
    // No count over it: the sentence says there are none.
    expect(dialog('person-ledger')).toEqual(['History', sentence])
  })

  it('no accounts', async () => {
    await play(SCENES, 'Pia, no accounts')
    expect(dialog('person-panel').slice(0, 3)).toEqual([
      ...['THE-NOTE', 'Add an account first', 'Record money'],
    ])
  })

  it.each([
    ['Pia, loading', ["Loading Pia's rows"]],
    ['Pia, not read', ["Pia's rows did not load. Try again in a moment.", 'Try again']],
  ])('%s', async (scene, rest) => {
    await play(SCENES, scene)
    expect(dialog('person-panel')).toEqual([...TOP, ...rest])
  })

  it.each([
    ['Pia, menu', ['Edit', 'Forgive the rest', 'Merge into another person', 'Delete']],
    ['Pia, menu, owing twice', ['Edit', 'Forgive €50.00', 'Forgive $20.00', 'Delete']],
  ])('its menu: %s', async (scene, all) => {
    await play(SCENES, scene)
    expect(dialog('person-menu')).toEqual(all)
  })

  const HEAD = ['Forgive the rest', 'Close', 'Pia', 'Owes you €50.00']
  const PICK = [
    'Count it as spending in',
    'Dated today. Remove the forgiven row from the history later, and the loan is open again.',
    ...['Choose a category', 'Groceries'],
  ]
  const FOOT = ['Cancel', 'Forgive €50.00']

  it.each([
    ['forgiving', [...HEAD, ...PICK, ...FOOT]],
    [
      'forgiving, with no category',
      [
        ...HEAD,
        'Add a spending category first, then come back to forgive this.',
        'Open Categories',
        ...FOOT,
      ],
    ],
    ['forgiving, no category picked', [...HEAD, ...PICK, 'Pick a spending category.', ...FOOT]],
    ['forgiving, sent', [...HEAD, ...PICK, 'Cancel', 'Forgiving...']],
    ['not forgiven', [...HEAD, "Couldn't forgive this loan. Try again.", ...PICK, ...FOOT]],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    expect(dialog('forgive-modal')).toEqual(all)
  })
})

describe('the dialogs, word for word', () => {
  const FIELDS = [
    ...['Name', 'e.g. Ana', 'Note (optional)', 'Optional reminder or context'],
    ...['Link to household profile (optional)'],
    'Linking combines cross-profile transfers with this profile into one balance.',
    ...['Not linked', 'Studio'],
  ]
  it.each([
    ['to add', ['Add person', 'Close', ...FIELDS, 'Cancel', 'Add person']],
    [
      'to add, no name',
      ['Add person', 'Close', 'Give the person a name.', ...FIELDS, 'Cancel', 'Add person'],
    ],
    ['to add, sent', ['Add person', 'Close', ...FIELDS, 'Cancel', 'Saving...']],
    [
      'not added',
      [
        ...['Add person', 'Close', "Couldn't save this person. Try again."],
        ...FIELDS,
        ...['Cancel', 'Add person'],
      ],
    ],
    ['to edit', ['Edit person', 'Close', ...FIELDS, 'Cancel', 'Save changes']],
  ])('of a person: %s', async (scene, all) => {
    await play(SCENES, scene)
    expect(dialog('person-modal')).toEqual(all)
  })

  const WHO = ['Person', 'Pia', 'Ben', 'Studio', '+ New person...']
  const NEW = ['Their name', 'e.g. Ana']
  it.each([
    [
      'to assign one',
      ['Assign a person', 'Close', 'Assign 1 loan row to a person.', ...WHO, 'Cancel', 'Assign'],
    ],
    [
      'to assign two',
      ['Assign a person', 'Close', 'Assign 2 loan rows to a person.', ...WHO, 'Cancel', 'Assign'],
    ],
    [
      'to assign one to someone new',
      [
        ...['Assign a person', 'Close', 'Assign 1 loan row to a person.', ...WHO, ...NEW],
        ...['Cancel', 'Add and assign'],
      ],
    ],
    [
      'to assign one to someone new, no name',
      [
        ...['Assign a person', 'Close', "Enter the person's name."],
        ...['Assign 1 loan row to a person.', ...WHO, ...NEW, 'Cancel', 'Add and assign'],
      ],
    ],
    [
      'to assign one to the first person',
      [
        ...['New person', 'Close', 'Add a person and assign this loan row to them.'],
        ...NEW,
        ...['Cancel', 'Add and assign'],
      ],
    ],
    [
      'to assign two to the first person',
      [
        ...['New person', 'Close', 'Add a person and assign these 2 loan rows to them.'],
        ...NEW,
        ...['Cancel', 'Add and assign'],
      ],
    ],
    [
      'to assign, sent',
      [
        ...['Assign a person', 'Close', 'Assign 2 loan rows to a person.', ...WHO],
        ...['Cancel', 'Assigning...'],
      ],
    ],
    [
      'not assigned',
      [
        ...['Assign a person', 'Close', "Couldn't assign these rows. Try again."],
        ...['Assign 2 loan rows to a person.', ...WHO, 'Cancel', 'Assign'],
      ],
    ],
  ])('of the rows: %s', async (scene, all) => {
    await play(SCENES, scene)
    expect(dialog('name-person-modal')).toEqual(all)
  })

  it('assigned to nobody', async () => {
    await play(SCENES, 'to assign two, nobody picked')
    expect(dialog('name-person-modal')).toContain("Choose a person, or enter a new person's name.")
  })

  const HAPPENED = [
    'What happened',
    ...['They repaid you', 'You lent', 'You borrowed', 'You repaid them'],
  ]
  /** The fields without the long list of currencies, which currencies.test.ts holds. */
  const form = () => {
    const all = dialog('record-loan-modal')
    return all.filter((text) => !/^[A-Z]{3} - /.test(text))
  }
  const FIELDS_OF_IT = ['Amount', '0.00', 'Currency', 'Date', 'Account', 'Checking', 'Description']
  it.each([
    ['to record', 'Owes you €50.00', [], 'Save', 'Repayment from Pia'],
    [
      'not recorded, its new category not shown',
      'Owes you €50.00',
      [SAVED_NOT_SHOWN.category({ name: 'Borrowed' })],
      'Save',
      'Loan to Pia',
    ],
    ['to lend', 'Owes you €50.00', [], 'Save', 'Loan to Pia'],
    ['to borrow', 'Owes you €50.00', [], 'Save', 'Borrowed from Pia'],
    // What you owe her is in dollars, so that is what you pay back.
    ['to pay back', 'You owe $20.00', [], 'Save', 'Repayment to Pia'],
    ['to lend, sent', 'Owes you €50.00', [], 'Saving…', 'Loan to Pia'],
    [
      'not recorded',
      'Owes you €50.00',
      ["Couldn't save this entry. Try again."],
      'Save',
      'Loan to Pia',
    ],
  ])('of an entry: %s', async (scene, open, notice, save, description) => {
    await play(SCENES, scene)
    expect(form()).toEqual([
      ...['Record money', 'Close', 'Pia', open],
      ...notice,
      ...HAPPENED,
      ...FIELDS_OF_IT,
      // What it is called, where nothing is typed.
      description,
      ...['Cancel', save],
    ])
    expect((byId('record-desc-input') as HTMLInputElement).value).toBe(description)
  })

  it('of an entry, with nothing open there is nothing to repay', async () => {
    await play(SCENES, 'to record, nothing open')
    expect(form()).toEqual([
      ...['Record money', 'Close', 'Pia', 'What happened', 'You lent', 'You borrowed'],
      ...[...FIELDS_OF_IT, 'Loan to Pia', 'Cancel', 'Save'],
    ])
  })

  it.each([
    ['to lend, no amount', 'record-amount-input', 'Enter an amount greater than 0.'],
    ['to lend, no day', 'record-date-input', 'Enter a date.'],
    ['to lend, no account', 'record-account-select', 'Choose an account.'],
  ])('of an entry: %s', async (scene, field, message) => {
    await play(SCENES, scene)
    const described = byId(field).getAttribute('aria-describedby')!.split(' ')
    expect(described.map((id) => document.getElementById(id)?.textContent)).toContain(message)
  })

  it.each([
    ['to merge', [], 'Merge'],
    ['to merge, nobody picked', ['Choose another person to merge into.'], 'Merge'],
    ['to merge, sent', [], 'Merging...'],
    ['not merged', ["Couldn't merge these people. Try again."], 'Merge'],
  ])('of a merge: %s', async (scene, error, button) => {
    await play(SCENES, scene)
    expect(dialog('merge-person-modal')).toEqual([
      'Merge Pia into...',
      'Close',
      ...error,
      'All loan rows for Pia will move to the chosen person, and Pia will be removed.',
      'Keep this person',
      'Ben',
      'Studio',
      'Cancel',
      button,
    ])
  })
})

describe('what it asks and answers, word for word', () => {
  it.each([
    [
      'to delete',
      'Delete Pia?',
      'Remove Pia from Who owes whom? People who still have loan rows cannot be deleted until those rows are moved or merged.',
      'Delete',
    ],
    [
      'to remove a forgiven row',
      'Remove the forgiven row?',
      'Pia will owe you €50.00 again, and the row leaves your spending.',
      'Remove',
    ],
  ])('%s', async (scene, title, message, yes) => {
    await play(SCENES, scene)
    expect(confirmRequests()).toMatchObject([{ title, message, confirmText: yes }])
  })

  it.each([
    ['added', 'success', 'Added Kai.'],
    ['edited', 'success', 'Saved changes to Kai.'],
    ['deleted', 'success', 'Removed Pia.'],
    ['not deleted', 'error', 'This person still has loan rows. Move or merge those rows first.'],
    ['one assigned', 'success', 'Assigned 1 loan row to Kai.'],
    ['two assigned', 'success', 'Assigned 2 loan rows to Pia.'],
    ['two assigned, the answer lost', 'success', 'Assigned 2 loan rows to Ben.'],
    ['one assigned to someone new, the answer lost', 'success', 'Assigned 1 loan row to Kai.'],
    ['one updated', 'success', 'Updated 1 loan row.'],
    ['two updated', 'success', 'Updated 2 loan rows.'],
    ['lent', 'success', 'Recorded loan row with Pia.'],
    ['repaid', 'success', 'Recorded repayment with Pia.'],
    ['merged', 'success', 'Merged Pia into Ben.'],
    ['forgiven', 'success', 'Pia no longer owes you €50.00.'],
    ['a forgiven row removed', 'success', 'Pia owes you €50.00 again.'],
    ['a forgiven row not removed', 'error', "Couldn't remove the forgiven row. Try again."],
  ])('%s', async (scene, kind, message) => {
    await play(SCENES, scene)
    expect(notices()).toEqual([[kind, message]])
  })
})

noPlainWordIsLeft(SCENES, THEIRS)

it('the category made for loans keeps its English name in another language, as it is found by it', async () => {
  const sent = vi.spyOn(apiFetchModule, 'apiFetch')
  await openLanguage('en-XA')
  await play(SCENES, 'not recorded, its new category not shown')
  const bodies = sent.mock.calls
    .filter(([url, init]) => url === '/api/categories' && init?.method === 'POST')
    .map(([, init]) => JSON.parse(init!.body as string) as { name: string })
  expect(bodies.map(({ name }) => name)).toEqual(['Borrowed'])
})

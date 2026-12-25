/**
 * Setup's statement step, in every state its cards can be brought to (__tests__/scenes.tsx): what each
 * says in English, and in the test language no plain word is left in any. The import behind the cards is
 * a stand-in, so that a state needs no file: onboardingFirstImport.test.tsx reads real ones.
 */
import { createSignal } from 'solid-js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  byId,
  draw,
  lines,
  noPlainWordIsLeft,
  play as playOf,
  setTheStage,
  words,
} from '../../../__tests__/scenes'
import { listAdapters } from '../../../core/bankImport'
import { dateRangeText, FirstImportPanel } from '../FirstImport'
import type { Scene } from '../../../__tests__/scenes'
import type { ChosenFile, FileState, FirstImport, FirstImportState } from '../FirstImport'

// Of the Import page, whose texts have tests of their own, and the category review has not moved.
vi.mock('../../../features/import/JoinPairs', () => ({ JoinPairs: () => null }))
vi.mock('../../../features/import/PreviewCategories', () => ({ PreviewCategories: () => null }))

interface Card {
  state?: FileState
  problem?: 'unknown' | 'unread'
  currency?: string
  fresh?: number
  here?: number
  repeats?: number
  /** The accounts the file names itself, as YNAB's does. */
  names?: readonly string[]
  belowZero?: readonly string[]
  elsewhere?: number
}
interface Step {
  state?: FirstImportState
  cards?: readonly Card[]
  imported?: number
  into?: readonly string[] | null
  waited?: readonly string[]
  categories?: readonly string[]
}

/** The import as the panel reads it, in one state. */
function standIn(step: Step): FirstImport {
  const cards = step.cards ?? []
  const files: ChosenFile[] = cards.map((card, at) => ({
    file: new File([''], `march-${at + 1}.csv`),
    bankId: 'revolut',
    currency: card.currency,
  }))
  const cardOf = (file: File) => cards[files.findIndex((one) => one.file === file)]
  const [state] = createSignal(step.state ?? 'ready')
  const all: Partial<Record<keyof FirstImport, unknown>> = {
    flow: {
      newCategories: () => step.categories ?? [],
      pickedCategories: () => [],
      error: () => null,
    },
    files: () => files,
    state,
    stateOf: (entry: ChosenFile) => cardOf(entry.file).state ?? 'ready',
    problemOf: (entry: ChosenFile) => cardOf(entry.file).problem ?? 'unread',
    countsOf: (file: File) => ({
      fresh: cardOf(file).fresh ?? 0,
      here: cardOf(file).here ?? 0,
      repeats: cardOf(file).repeats ?? 0,
    }),
    newIn: (file: File) => cardOf(file).fresh ?? 0,
    statementOf: (file: File) => ({ file, targetAccount: 'Everyday' }),
    bank: () => 'Revolut',
    otherAccountOf: (file: File) => {
      const rows = cardOf(file).elsewhere
      return rows === undefined ? null : { name: 'Shared', rows }
    },
    waitLines: () => [],
    waitedLines: () => step.waited ?? [],
    importing: () => false,
    imported: () => (step.imported === undefined ? null : { imported: step.imported }),
    importedInto: () => step.into,
    setAside: () => files.filter(({ file }) => cardOf(file).state !== 'ready'),
    targetChoices: () => [
      { name: 'Everyday', isNew: false },
      { name: 'Revolut EUR', isNew: true },
    ],
    namesAccounts: (row: { file: File }) => cardOf(row.file).names !== undefined,
    fileAccounts: (row: { file: File }) => cardOf(row.file).names ?? [],
    belowZero: (row: { file: File }) => cardOf(row.file).belowZero ?? [],
    typeOf: () => 'credit',
    dateRangeOf: () => ({ from: '2025-12-28', to: '2026-01-03' }),
    failure: () => null,
    // Where it all went is known by setup's own count, and null there for an import that did not say.
    earlier: () => (step.into === null ? { imported: step.imported, into: null } : null),
    attachPicker: () => {},
  }
  return all as unknown as FirstImport
}

const scene = (name: string, step: Step): Scene => [
  name,
  {},
  () => draw(() => <FirstImportPanel importer={standIn(step)} onOpenInImport={() => {}} />),
]
const card = (name: string, ...cards: readonly Card[]): Scene =>
  scene(name, { state: cards[0].state === undefined ? 'ready' : 'nothing-new', cards })
const came = (name: string, imported: number, into: Step['into'], waited?: Step['waited']): Scene =>
  scene(name, { state: 'imported', imported, into, waited })

const SCENES: readonly Scene[] = [
  scene('no file yet', { state: 'empty' }),
  card('being read', { state: 'reading' }),
  ...[1, 1234].map((n) => card(`${n} new`, { fresh: n })),
  ...[1, 1234].map((n) => card(`${n} here already`, { fresh: 3, here: n })),
  ...[1, 1234].map((n) => card(`${n} in an earlier file`, { fresh: 3, repeats: n })),
  ...[1, 1234].map((n) => card(`${n} in another account`, { fresh: 3, elsewhere: n })),
  card('names its accounts', { fresh: 3, names: ['Cash', 'Card', 'Joint'] }),
  card('names five accounts', { fresh: 3, names: ['Cash', 'Card', 'Joint', 'Trip', 'Rent'] }),
  card('one account below zero', { fresh: 3, names: ['Card'], belowZero: ['Card'] }),
  card('two accounts below zero', {
    fresh: 3,
    names: ['Card', 'Trip'],
    belowZero: ['Card', 'Trip'],
  }),
  scene('new categories', { cards: [{ fresh: 3 }], categories: ['Rent', 'Trip'] }),
  scene('five new categories', {
    cards: [{ fresh: 3 }],
    categories: ['Rent', 'Trip', 'Cash', 'Card', 'Joint'],
  }),
  card('nothing new, all here', { state: 'nothing-new', here: 4 }),
  card('nothing new, all in an earlier file', { state: 'nothing-new', repeats: 4 }),
  card('a bank not known', { state: 'unreadable', problem: 'unknown' }, { here: 1 }),
  card('nothing read in it', { state: 'unreadable', problem: 'unread' }, { here: 1 }),
  card('in another currency', { state: 'other-currency', currency: 'USD' }, { here: 1 }),
  came('nothing came in', 0, []),
  scene('come back to, with nothing in', { state: 'imported', into: null }),
  came('nothing came in yet', 0, [], ['']),
  ...[1, 1234].flatMap((n) => [
    came(`${n} came in`, n, null),
    came(`${n} came into one`, n, ['Cash']),
    came(`${n} came into three`, n, ['Cash', 'Card', 'Joint']),
    came(`${n} came into four`, n, ['Cash', 'Card', 'Joint', 'Trip']),
    came(`${n} came into none named`, n, []),
  ]),
]
const play = (name: string) => playOf(SCENES, name)

/** What a person wrote, and what a file, a bank and a currency are called. */
const THEIRS = [
  ...listAdapters().map((bank) => bank.label),
  ...['march-1.csv', 'march-2.csv', 'Everyday', 'Shared', 'Cash', 'Card', 'Joint', 'Trip', 'Rent'],
  ...['EUR', 'USD'],
]

beforeAll(() => import('../../ConfirmDialog'), 120_000)
setTheStage({ now: new Date('2026-11-19T12:00:00Z') })

const said = (id: string) => byId(`onboarding-import-${id}`).textContent

describe('what a card says of its statement', () => {
  it.each([
    ['1 new', 'Revolut · 1 new transaction'],
    ['1234 new', 'Revolut · 1,234 new transactions'],
  ])('%s', async (name, line) => {
    await play(name)
    expect(said('meta')).toBe(line)
    expect(said('dates')).toBe('28\u00a0Dec\u00a02025 to 3\u00a0Jan\u00a02026')
    expect(lines('[data-test-id="onboarding-import-target"] option')).toEqual([
      'Everyday',
      'New account: Revolut EUR',
    ])
  })

  it.each([
    ['1 here already', '1 transaction in it is here already and stays as it is.'],
    ['1234 here already', '1,234 transactions in it are here already and stay as they are.'],
    ['1 in an earlier file', '1 transaction in it is in an earlier file too, and goes in once.'],
    [
      '1234 in an earlier file',
      '1,234 transactions in it are in an earlier file too, and go in once.',
    ],
    ['names its accounts', 'Each row goes to its own account: Cash, Card and Joint.'],
    ['names five accounts', 'Each row goes to its own account: Cash, Card, Joint and 2 more.'],
    ['new categories', 'New categories: Rent and Trip.'],
    ['five new categories', 'New categories: Rent, Trip, Cash and 2 more.'],
  ])('%s', async (name, line) => {
    await play(name)
    expect(lines('p')).toEqual([line])
  })

  it.each([
    [
      '1 in another account',
      '1 transaction in it is in Shared already, with the same date and amount. Does it belong there?',
    ],
    [
      '1234 in another account',
      '1,234 transactions in it are in Shared already, with the same dates and amounts. Does it belong there?',
    ],
  ])('%s', async (name, line) => {
    await play(name)
    expect(lines('p')).toEqual([line])
    expect(said('switch-account')).toBe('Switch to Shared')
  })

  it.each([
    [
      'one account below zero',
      'Starts below zero, as a card often does. What kind of account is it?',
    ],
    [
      'two accounts below zero',
      'These start below zero, as cards often do. What kind of account is each?',
    ],
  ])('%s', async (name, line) => {
    await play(name)
    expect(said('types-lead')).toBe(line)
    expect(lines('[data-test-id="onboarding-import-type"]')[0]).toBe(
      'GiroSavingsInvestmentCashCredit card'
    )
  })

  it.each([
    ['nothing new, all here', 'Nothing new: every transaction in it is here already.'],
    [
      'nothing new, all in an earlier file',
      'Nothing new: every transaction in it is in an earlier file too.',
    ],
    [
      'a bank not known',
      "We don't recognise the bank in this file. The Import page reads it once you match its columns.",
    ],
    [
      'nothing read in it',
      "We couldn't read any transactions in this file. The Import page shows what's in it.",
    ],
    [
      'in another currency',
      'This statement is in USD. Your balances are kept in EUR, so importing it would count its amounts as EUR.',
    ],
  ])('%s', async (name, line) => {
    await play(name)
    expect(lines('p')[0]).toBe(line)
  })

  it('names the file on the buttons of a card set aside', async () => {
    await play('a bank not known')
    expect(byId('onboarding-import-remove').getAttribute('aria-label')).toBe('Remove march-1.csv')
    expect(said('open-file')).toBe('Open march-1.csv in Import')
  })
})

describe('what came in', () => {
  it.each([
    ['nothing came in', 'Nothing new was imported: every transaction in it was here already.'],
    [
      'come back to, with nothing in',
      'Nothing new was imported: every transaction in it was here already.',
    ],
    ['nothing came in yet', 'Nothing was imported yet.'],
    ['1 came in', 'Imported 1 transaction.'],
    ['1234 came in', 'Imported 1,234 transactions.'],
    ['1 came into one', 'Imported 1 transaction into Cash.'],
    ['1234 came into one', 'Imported 1,234 transactions into Cash.'],
    ['1234 came into three', 'Imported 1,234 transactions into Cash, Card and Joint.'],
    ['1 came into four', 'Imported 1 transaction into 4 accounts.'],
    ['1234 came into four', 'Imported 1,234 transactions into 4 accounts.'],
    ['1 came into none named', 'Imported 1 transaction into your account.'],
    ['1234 came into none named', 'Imported 1,234 transactions into your account.'],
  ])('%s', async (name, line) => {
    await play(name)
    expect(said('done')).toBe(line)
  })
})

it('names the banks it reads and the way in from YNAB before a file is chosen', async () => {
  await play('no file yet')
  expect(said('banks')).toMatch(
    /^Reads exports from \S.+ and \S.+\. Any other file goes to the Import page, where you match its columns\.$/
  )
  expect(said('pick')).toBe(
    "Choose a statementCSV or Excel, as your bank's app exports it. Several at once is fine."
  )
})

it.each([
  [
    'being read',
    ['march-1.csv', 'Revolut', 'Remove march-1.csv', 'Reading the statement…', 'Add another file'],
  ],
  [
    '1 new',
    [
      ...['march-1.csv', 'Revolut · 1 new transaction', '28 Dec 2025 to 3 Jan 2026'],
      ...['Remove march-1.csv', 'Goes into', 'Everyday', 'New account: Revolut EUR'],
      'Add another file',
    ],
  ],
  ['1 came in', ['Imported 1 transaction.', 'Bring in another statement']],
])('says all of it in its place: %s', async (name, texts) => {
  await play(name)
  expect(words()).toEqual(texts)
})

it('writes one day once', () => {
  expect(dateRangeText('2026-01-03', '2026-01-03', 2026)).toBe('3\u00a0Jan')
})

noPlainWordIsLeft(SCENES, THEIRS)

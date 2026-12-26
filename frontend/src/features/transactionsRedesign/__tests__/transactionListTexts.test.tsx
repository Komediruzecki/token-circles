/**
 * What Transactions says around its list: the bar of a selection with its menu and dialogs, the sheet of
 * filters, the entries that wait, the days and where an entry's money went. Each sentence in English, and
 * no plain word left in the test language. What a press does is held by the tests beside this one. Invented
 * names and amounts.
 */
import { For } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  choose,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { setProfiles } from '../../../core/appStore'
import * as queue from '../../../core/entryQueue'
import BulkBar from '../BulkBar'
import QueuedRows from '../QueuedRows'
import TransactionFilterSheet from '../TransactionFilterSheet'
import { accountFlowLabel, dayGroupLabel, dayGroupNetLabel } from '../transactionGrouping'
import type { Scene } from '../../../__tests__/scenes'
import type { ReadState } from '../../../components/Figure'
import type { BulkBarProps } from '../BulkBar'
import type { TransactionFilterSheetProps } from '../TransactionFilterSheet'

const line = vi.hoisted(() => ({ connection: 'offline' }))
vi.mock('../../../core/connectivity', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  connection: () => line.connection,
  whenReachable: () => new Promise(() => {}),
}))
vi.mock('../../../core/storage/storageFactory', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getStorageMode: () => 'self-hosted',
}))

const nothing = () => {}
const never = () => new Promise<never>(nothing)
const CATEGORIES = [
  { id: 1, name: 'CAT-A' },
  { id: 2, name: 'CAT-B' },
]
const TAGS = [
  { id: 1, name: 'TAG-A' },
  { id: 2, name: 'TAG-B' },
]

// ── The bar of a selection ───────────────────────────────────────────

const bar = (name: string, own: Partial<BulkBarProps>, then?: () => Promise<unknown>): Scene => [
  name,
  {},
  async () => {
    await draw(() => (
      <BulkBar
        {...{ selectedCount: 2, mobileSelectMode: false, categories: CATEGORIES, tags: TAGS }}
        {...{ categoriesRead: 'ready' as const, tagsRead: 'ready' as const }}
        {...{ onRetryCategories: nothing, onRetryTags: nothing, onClearSelection: nothing }}
        {...{ onExitMobileSelectMode: nothing, onDeleteSelected: nothing }}
        {...{ onReconcileSelected: nothing, onChangeCategory: nothing, onChangeType: nothing }}
        {...{ onApplyTags: never, onCreateTag: never, onMarkAsLoan: never }}
        {...{ people: [{ id: 1, name: 'WHO-A' }] }}
        {...own}
      />
    ))
    await then?.()
    await settle()
  },
]
const category = () => press('bulk-category-btn')
const tag = () => press('bulk-tag-btn')
const fromMenu = async (item: string) => {
  await press('bulk-more')
  await press(item)
}
const lent = () => fromMenu('bulk-mark-loan-btn')
const taking = async () => {
  await tag()
  const [, remove] = document.querySelectorAll<HTMLElement>(
    '[data-test-id="bulk-tag-modal"] [role="group"] button'
  )
  remove!.click()
  await settle()
}
const unread = (read: ReadState) => ({
  ...{ categories: [], tags: [], categoriesRead: read, tagsRead: read },
})

const BAR: readonly Scene[] = [
  bar('two are selected', {}),
  bar('its menu', {}, () => press('bulk-more')),
  bar('a category for one', { selectedCount: 1 }, category),
  bar('a category for two', {}, category),
  bar('a category, the list on its way', unread('waiting'), category),
  bar('a category, the list not read', unread('failed'), category),
  bar('a type for one', { selectedCount: 1 }, () => fromMenu('bulk-type-btn')),
  bar('a type for two', {}, () => fromMenu('bulk-type-btn')),
  bar('tags for one', { selectedCount: 1 }, tag),
  bar('tags for two', {}, tag),
  bar('tags taken off one', { selectedCount: 1 }, taking),
  bar('tags taken off two', {}, taking),
  bar('tags on their way', unread('waiting'), tag),
  bar('tags not read', unread('failed'), tag),
  bar('no tags yet', unread('ready'), tag),
  bar('tags being added', {}, async () => {
    await tag()
    await press('bulk-tag-chips')
    document.querySelector<HTMLElement>('[data-test-id="bulk-tag-chips"] button')!.click()
    await settle()
    await press('bulk-tag-apply')
  }),
  bar('lent, one entry', { selectedCount: 1 }, lent),
  bar('lent, two entries', {}, lent),
  bar('lent, to somebody new', {}, async () => {
    await lent()
    await choose('#bulk-loan-person-select', '__new__')
  }),
  bar('lent, nobody named yet', { people: [] }, lent),
  bar('lent, being saved', {}, async () => {
    await lent()
    await press('bulk-loan-apply')
  }),
]

// ── The sheet of filters ─────────────────────────────────────────────

const own = { profile_id: 1, created_at: '', color: '#888888', icon: '' }
const ACCOUNTS = ['giro', 'savings', 'ib', 'cash', 'credit', 'property', 'later'].map(
  (type, at) => ({
    ...{ id: at + 1, name: `ACCOUNT-${String(at + 1)}`, type },
  })
)
const sheet = (name: string, props: Partial<TransactionFilterSheetProps>): Scene => [
  name,
  {},
  async () => {
    const filters = {
      ...{ categories: CATEGORIES.map((one) => ({ ...own, ...one, type: 'expense' })) },
      ...{ accounts: ACCOUNTS, tags: TAGS.map((one) => ({ ...own, ...one })) },
      ...{ categoriesRead: 'ready', accountsRead: 'ready', tagsRead: 'ready' },
      ...{ onRetryCategories: nothing, onRetryAccounts: nothing, onRetryTags: nothing },
      ...{ selectedCategories: [], selectedAccountIds: [], selectedTags: [] },
      ...{ showReconciled: true, matchCount: 2 },
      ...{ onCategoriesChange: nothing, onAccountsChange: nothing, onTagsChange: nothing },
      ...{ onToggleReconciled: nothing, onResetFilters: nothing, onClose: nothing },
      ...props,
    } as unknown as TransactionFilterSheetProps
    await draw(() => <TransactionFilterSheet {...filters} />)
  },
]
const lists = (read: ReadState) => ({
  ...{ categories: [], accounts: [], tags: [] },
  ...{ categoriesRead: read, accountsRead: read, tagsRead: read },
})
const SHEET: readonly Scene[] = [
  sheet('the filters', {}),
  sheet('one matches, a filter of each kind set', {
    ...{ matchCount: 1, selectedCategories: [1], selectedAccountIds: [1], selectedTags: [1, 2] },
  }),
  sheet('the lists on their way', lists('waiting')),
  sheet('the lists not read', lists('failed')),
  sheet('nothing to filter by yet', lists('ready')),
]

// ── The entries that wait ────────────────────────────────────────────

const REASON = 'THE-REASON.'
const waiting = (key: string, body: object = {}, refused?: string) => ({
  ...{ key, profileId: 1, madeAt: Number(key), ...(refused === undefined ? {} : { refused }) },
  body: {
    ...{ description: 'WHAT-A', amount: 4.5, date: '2026-12-11', beneficiary: '', payor: '' },
    ...{ category_id: 1, currency: 'EUR', amount_local: 4.5, exchange_rate: 1, type: 'expense' },
    ...{ notes: '', account_id: 1, ...body },
  },
})
const queued = (
  name: string,
  entries: readonly ReturnType<typeof waiting>[],
  { online = false, mobile = true } = {}
): Scene => [
  name,
  {},
  async () => {
    line.connection = online ? 'online' : 'offline'
    setProfiles([{ id: 1, name: 'PROFILE-A', is_owner: true }] as never)
    for (const entry of entries)
      localStorage.setItem(queue.entryItem('account-12', entry.key), JSON.stringify(entry))
    queue.setEntryQueueOwner('account-12')
    await draw(() => (
      <QueuedRows
        query={{ sort: 'date', order: 'desc', base: 'EUR' }}
        {...{ activeProfileId: 1, profileIds: [1], categories: CATEGORIES, accounts: ACCOUNTS }}
        {...{ mobile, listRows: [], listSettled: never }}
      />
    ))
  },
]
const BARE = { description: '', category_id: null, account_id: null }
const QUEUED: readonly Scene[] = [
  queued('one waits for a connection', [waiting('1')]),
  queued('they wait to be sent', [waiting('1'), waiting('2', BARE)], { online: true }),
  queued('a transfer, on a wide screen', [waiting('1', { ...BARE, type: 'transfer' })], {
    mobile: false,
  }),
  queued('all of them refused', [waiting('1', {}, REASON)]),
  queued('one of them refused, on a wide screen', [waiting('1', {}, REASON), waiting('2')], {
    mobile: false,
  }),
]

// ── The days, and where the money went ───────────────────────────────

const NAMES = new Map(ACCOUNTS.map(({ id, name }) => [id, name]))
const flow = (
  type: string,
  from: number | null,
  to: number | null,
  forgives: number | null = null
) =>
  accountFlowLabel(
    {
      ...{ type: type as 'transfer', account_id: from, transfer_account_id: to },
      ...{ means_of_payment: '', forgives_person_id: forgives },
    } as never,
    NAMES
  )
const net = (transferCount: number) =>
  dayGroupNetLabel({ dailyNet: 0, hasIncomeOrExpense: false, transferCount }, 'EUR')
const LINES: readonly (() => string)[] = [
  () => dayGroupLabel(''),
  () => dayGroupLabel('2026-12-13'),
  () => dayGroupLabel('2026-12-12'),
  () => dayGroupLabel('2026-12-01'),
  () => dayGroupLabel('2025-12-01'),
  () => net(1),
  () => net(2),
  () => flow('transfer', 1, 2),
  () => flow('transfer', 1, null),
  () => flow('transfer', null, 2),
  () => flow('transfer', null, null),
  () => flow('expense', 1, null),
  () => flow('expense', null, null),
  () => flow('expense', null, null, 1),
]
const DAYS: readonly Scene[] = [
  [
    'the days and the accounts',
    {},
    () => draw(() => <For each={LINES}>{(say) => <p>{say()}</p>}</For>),
  ],
]

setTheStage({ now: new Date(2026, 11, 13, 12) })
afterEach(() => {
  queue.__resetEntryQueueForTest()
  setProfiles([])
})

describe('in English', () => {
  it.each([
    ['the bar of a selection', BAR],
    ['the filters', SHEET],
    ['the entries that wait', QUEUED],
  ] as const)('%s, at first and then', async (_, scenes) => {
    await play(scenes, scenes[0]![0])
    expect(words(document.body)).toMatchSnapshot()
  })
  it.each([
    ['the bar of a selection', BAR],
    ['the filters', SHEET],
    ['the entries that wait', QUEUED],
  ] as const)('%s, what else it says', async (_, scenes) => {
    expect(await whatElseIsSaid(scenes, () => words(document.body))).toMatchSnapshot()
  })
  it('the days, and where the money went', async () => {
    await play(DAYS, 'the days and the accounts')
    expect(words()).toMatchSnapshot()
  })
})

noPlainWordIsLeft(
  [...BAR, ...SHEET, ...QUEUED, ...DAYS],
  [
    ...['CAT-A', 'CAT-B', 'TAG-A', 'TAG-B', 'WHO-A', 'WHAT-A', 'PROFILE-A', REASON, 'tHE-REASON.'],
    ...ACCOUNTS.map(({ name }) => name),
  ]
)

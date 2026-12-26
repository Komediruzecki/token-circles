/**
 * The sheet of one account and the circles of all of them, in words: each sentence in English, and no
 * plain word left in the test language. What a press does is held by the tests beside this one. Invented
 * names and amounts.
 */
import { For } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildTransactionsApiQuery } from '../../../../../shared/transactionFilterUrl'
import {
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { ACCOUNT_TYPE_NAMES, accountTypeBadge } from '../../../core/accountTypes'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import AccountCircles from '../AccountCircles'
import AccountDetailDrawer from '../AccountDetailDrawer'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { AccountCirclesProps } from '../AccountCircles'
import type { RedesignedAccount } from '../AccountDetailDrawer'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

// ── The sheet of one account ─────────────────────────────────────────

const ENTRIES = `GET ${buildTransactionsApiQuery({ accountId: 7 }, 15)}`
const entry = (id: number, type: string, description: string, category_name: string | null) => ({
  ...{ id, type, description, category_name, account_id: 7, amount: 10, date: '2026-12-02' },
})
const sheet = (
  name: string,
  own: Partial<RedesignedAccount> = {},
  rows: Answer = [entry(1, 'expense', 'WHAT-A', 'CAT-A'), entry(2, 'income', '', null)]
): Scene => [
  name,
  { [ENTRIES]: rows },
  async () => {
    const profile = { id: 1, name: 'PROFILE-A', is_owner: true }
    setProfiles([profile] as never)
    setCurrentProfile(profile as never)
    const account = {
      ...{ id: 7, profile_id: 1, name: 'ACCOUNT-A', type: 'giro', balance: 800, currency: 'EUR' },
      ...own,
    }
    await draw(() => (
      <AccountDetailDrawer
        {...{ account, preloadedTransactions: [], waiting: null, onClose: () => {} }}
        {...{ onEdit: () => {}, onDelete: () => Promise.resolve() }}
        {...{ onOpenBalanceCheck: () => {}, onWaitingActed: () => {} }}
      />
    ))
    await settle()
  },
]
const SHEET: readonly Scene[] = [
  sheet('a current account'),
  sheet('checked, with an overdraft', {
    ...{ anchor_date: '2026-12-01', bank_name: 'BANK-A', credit_limit: 500, credit_rate: 12.9 },
  }),
  sheet('a card, since a day', { type: 'credit', starting_date: '2026-01-05', credit_limit: 900 }),
  sheet('a home', { type: 'property', name: 'HOME-A' }, []),
  sheet('of a kind this version does not know', { type: 'later' }),
  sheet('worked back from its first check', { works_back_from: '2026-11-03' }),
  sheet('a check to review', { flagged_anchors: 1 }),
  sheet('two checks to review', { flagged_anchors: 2 }),
  sheet('no entries yet', {}, []),
  sheet('its entries on their way', {}, 'waits'),
  sheet('its entries not read', {}, 'offline'),
]
const menu = SHEET[0]!
const asked: Scene = [
  'asked before it goes',
  menu[1],
  async () => {
    await menu[2]()
    await press('account-drawer-more')
    await press('account-delete-btn')
  },
]

// ── The circles ──────────────────────────────────────────────────────

const KINDS = ['giro', 'savings', 'ib', 'cash', 'credit', 'property', 'later']
const accounts = (count: number) =>
  KINDS.slice(0, count).map((type, at) => ({
    ...{
      id: at + 1,
      name: `ACCOUNT-${String(at + 1)}`,
      type,
      balance: type === 'credit' ? -40 : 900,
    },
  }))
const circles = (
  name: string,
  own: Omit<AccountCirclesProps, 'onSelect'>,
  over?: number
): Scene => [
  name,
  {},
  async () => {
    await draw(() => <AccountCircles {...own} onSelect={() => {}} />)
    if (over === undefined) return
    one(`[data-test-id="account-circle-node-${String(over)}"]`).dispatchEvent(
      new FocusEvent('focus')
    )
    await settle()
  },
]
const CIRCLES: readonly Scene[] = [
  circles('seven accounts', { accounts: accounts(7) }),
  circles('one account', { accounts: accounts(1) }),
  circles('two, of what is not all', { accounts: accounts(2), centerLabel: 'money' }),
  circles('one, of what is not all', { accounts: accounts(1), centerLabel: 'money' }),
  circles('over a card', { accounts: accounts(7) }, 5),
  circles('over one of a kind this version does not know', { accounts: accounts(7) }, 7),
  circles('no account', { accounts: [] }),
  circles('three, one without a balance', {
    accounts: accounts(3).map((one) => (one.id === 2 ? { ...one, balance: NaN } : one)),
  }),
]

// ── What a kind of account is called ─────────────────────────────────

const NAMES: Scene = [
  'the names of the kinds',
  {},
  () =>
    draw(() => (
      <>
        <For each={KINDS}>{(kind) => <p>{accountTypeBadge(kind)}</p>}</For>
        <For each={Object.keys(ACCOUNT_TYPE_NAMES)}>
          {(kind) => <p>{ACCOUNT_TYPE_NAMES[kind as 'giro']}</p>}
        </For>
      </>
    )),
]

setTheStage({ now: new Date(2026, 11, 13, 12) })
afterEach(() => {
  setCurrentProfile(null)
  setProfiles([])
})

const all = () => words(document.body)
describe('in English', () => {
  it.each([
    ['the sheet of an account', [...SHEET, asked]],
    ['the circles', CIRCLES],
  ] as const)('%s, at first and then', async (_, scenes) => {
    await play(scenes, scenes[0]![0])
    expect(all()).toMatchSnapshot()
  })
  it.each([
    ['the sheet of an account', [...SHEET, asked]],
    ['the circles', CIRCLES],
  ] as const)('%s, what else it says', async (_, scenes) => {
    expect(await whatElseIsSaid(scenes, all)).toMatchSnapshot()
  })
  it('the kinds of account', async () => {
    await play([NAMES], NAMES[0])
    expect(words()).toMatchSnapshot()
  })
})

noPlainWordIsLeft(
  [...SHEET, asked, ...CIRCLES, NAMES],
  [
    ...['PROFILE-A', 'ACCOUNT-A', 'HOME-A', 'BANK-A', 'WHAT-A', 'CAT-A'],
    ...accounts(7).map(({ name }) => name),
  ]
)

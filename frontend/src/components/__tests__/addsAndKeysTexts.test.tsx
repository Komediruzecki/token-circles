/**
 * The add button with its menu, the list of keys and the command bar, in words: each sentence in
 * English, and no plain word left in the test language. What a press adds is held by the add
 * button's own tests, and what the command bar saves by the quickEntry tests.
 */
import { createSignal } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
  click,
  draw,
  noPlainWordIsLeft,
  play,
  said,
  setTheStage,
  settle,
  strike,
  type,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { ADD_TRANSACTION, PAGE_ADDS } from '../../core/pageAdds'
import { registerPageAdds } from '../../core/pageAddsRegistry'
import { setSingleKeyShortcuts } from '../../core/singleKeySwitch'
import { CommandBar } from '../CommandBar'
import KeyboardShortcutsModal from '../KeyboardShortcutsModal'
import { OrbitAdd } from '../OrbitAdd/OrbitAdd'
import { addButtonHint } from '../OrbitAdd/orbitAddTour'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'
import type { PageWithAdds } from '../../core/pageAdds'
import type { QuickAccount, QuickCategory, QuickEntryList } from '../../core/quickEntryLists'
import type { PageName } from '../../types/models'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const PAGES = Object.keys(PAGE_ADDS) as PageWithAdds[]
const everyRun = (page: PageWithAdds) =>
  Object.fromEntries(PAGE_ADDS[page].map((add) => [add.id, () => {}]))

const button = (name: string, page: PageName, open: boolean): Scene => [
  name,
  {},
  async () => {
    if (PAGES.includes(page as PageWithAdds))
      registerPageAdds(page as PageWithAdds, everyRun(page as PageWithAdds))
    await draw(() => <OrbitAdd page={() => page} onAddTransaction={() => {}} />)
    if (open) await click('[data-test-id="orbit-add-btn"]')
  },
]
const keys = (name: string, on: boolean): Scene => [
  name,
  {},
  async () => {
    setSingleKeyShortcuts(on)
    await draw(() => <KeyboardShortcutsModal onClose={() => {}} />)
  },
]

type State = 'loading' | 'ready' | 'error'
const listOf = <T,>(items: T[], status: State, current: boolean): QuickEntryList<T> => {
  const [now] = createSignal(status)
  return {
    ...{ items: () => items, status: now, profileId: () => 1 },
    ...{ isCurrent: () => current, reload: () => {} },
  }
}
interface Bar {
  categories?: State
  /** The categories, the accounts are of another profile by the time it is saved. */
  stale?: 'categories' | 'accounts'
  phone?: boolean
  answers?: Readonly<Record<string, Answer>>
}
/** The command bar with `line` typed into it, and Enter pressed if `enter`. */
const bar = (
  name: string,
  line: string,
  enter = false,
  { categories = 'ready', stale, phone, answers = {} }: Bar = {}
): Scene => [
  name,
  answers,
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine] as never)
    setCurrentProfile(mine as never)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: Boolean(phone) && query.includes('max-width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const CATEGORIES = [
      { id: 11, name: 'CATEGORY-A', type: 'expense', kind: 'eating_out', color: '#70b0f1' },
      { id: 12, name: 'CATEGORY-B', type: 'income', color: '#22c55e' },
    ]
    const ACCOUNTS = [{ id: 41, name: 'ACCOUNT-A' }]
    await draw(() => (
      <CommandBar
        isOpen={() => true}
        onClose={() => {}}
        onSave={() => {}}
        categories={listOf(
          (categories === 'ready' ? CATEGORIES : []) as unknown as QuickCategory[],
          categories,
          stale !== 'categories'
        )}
        accounts={listOf(ACCOUNTS as unknown as QuickAccount[], 'ready', stale !== 'accounts')}
      />
    ))
    const field = '[role="dialog"] input:not([type])'
    if (line) await type(field, line)
    if (enter)
      document.body
        .querySelector(field)!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
  },
]

const SCENES: readonly Scene[] = [
  button('the button on a page without adds', 'dashboard', false),
  button('the button on a page with adds', 'accounts', false),
  ...PAGES.map((page) => button(`the menu on ${page}`, page, true)),
  keys('the keys', true),
  keys('the keys, the single ones off', false),
  bar('the bar, empty', ''),
  bar('the bar on a phone', '', false, { phone: true }),
  bar('an entry', 'coffee 4.50'),
  bar('income', 'salary 3000'),
  ...(['weekly', 'monthly', 'yearly'] as const).map((often) =>
    bar(`an entry that comes back ${often}`, `coffee 4.50 ${often}`)
  ),
  bar('its categories still being read', 'coffee 4.50', false, { categories: 'loading' }),
  bar('its categories not read', 'coffee 4.50', false, { categories: 'error' }),
  bar('added without an amount', 'coffee', true),
  bar('added without a category', '4.50', true),
  bar('added with its categories not read', 'coffee 4.50', true, { categories: 'error' }),
  bar('a category of another profile', 'coffee 4.50', true, { stale: 'categories' }),
  bar('an account of another profile', 'coffee 4.50', true, { stale: 'accounts' }),
  bar('refused without a word', 'coffee 4.50', true, {
    answers: { 'POST /api/transactions': { id: 1 } },
  }),
]

setTheStage({ now: new Date(2041, 2, 9, 12) })

describe('in English', () => {
  it.each(SCENES.map(([name]) => name))('%s', async (name) => {
    await play(SCENES, name)
    expect(words(await said())).toMatchSnapshot()
    strike()
  })
  it.each([
    'the button on a page without adds',
    'the button on a page with adds',
    'the menu on accounts',
    'an entry that comes back weekly',
  ])('what the pointer is told: %s', async (name) => {
    await play(SCENES, name)
    const told = [...document.body.querySelectorAll('[title]')]
    expect(told.map((element) => element.getAttribute('title'))).toMatchSnapshot()
  })
  it('what each add is called, and what a tour says about it', () => {
    expect(
      PAGES.map((page) => [
        PAGE_ADDS[page].map((add) => [add.label, add.thing]),
        addButtonHint(page),
      ])
    ).toMatchSnapshot()
    expect([ADD_TRANSACTION.label, ADD_TRANSACTION.thing, addButtonHint('dashboard')]).toEqual([
      'Add transaction',
      'Transaction',
      'Press the add button at the bottom right. It opens the quick entry.',
    ])
  })
})

noPlainWordIsLeft(SCENES, [
  ...['CATEGORY-A', 'CATEGORY-B', 'ACCOUNT-A', 'coffee', 'salary'],
  // The keys themselves, as they are printed on a keyboard.
  ...['Ctrl', 'Shift', 'Enter', 'Esc', 'esc', 'K', 'N', 'T'],
])

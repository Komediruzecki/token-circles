/**
 * Small parts that several pages draw: the menu of accounts, the gallery of icons, the entries without
 * a category, the tip on what a figure counts, the changelog's frame and the two menus of a month. Each
 * word in English, and no plain word left in the test language.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serverNowSays } from '../../__tests__/fakeServer'
import {
  choose,
  controls,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  stage,
  type,
  words,
} from '../../__tests__/scenes'
import { toasts } from '../../core/toastStore'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { Scene } from '../../__tests__/scenes'
import type { AutoCategorizeTransaction } from '../AutoCategorizeModal'
import type { DataScopeInfoProps } from '../DataScopeInfo'

/** The mappings the entries are matched with, or null while they are on their way. */
const held = vi.hoisted(() => ({ mappings: [] as unknown[] | null }))
vi.mock('../../core/api', async (importOriginal) => {
  const real = await importOriginal<{ api: object }>()
  return {
    ...real,
    api: {
      ...real.api,
      getCategoryMappings: () =>
        held.mappings === null ? new Promise(() => {}) : Promise.resolve(held.mappings),
    },
  }
})
vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)
vi.mock('../../../../CHANGELOG.md?raw', () => ({
  default: '## [9.9.9] - 2026-12-01\n\n### Fixed\n\n- THE-CHANGE\n\n## [9.9.8] - 2026-11-01\n',
}))

const account =
  (props: { invalid?: boolean } = {}) =>
  async () => {
    const { AccountSelect } = await import('../AccountSelect')
    await draw(() => (
      <AccountSelect
        accounts={() => [{ id: 1, name: 'Everyday' }]}
        value={() => ''}
        onChange={() => {}}
        invalid={() => props.invalid ?? false}
      />
    ))
  }
const NEW = '[data-test-id="account-select"]'
const NAME = '[data-test-id="account-select-name"]'
const makes = (name: string) => async () => {
  await account()()
  await choose(NEW, '__create-account__')
  await type(NAME, name)
  await press('account-select-submit')
}

const ENTRIES: readonly AutoCategorizeTransaction[] = [
  { id: 1, description: 'Bakery', type: 'expense' },
  { id: 2, description: 'Bakery', type: 'expense' },
  { id: 3, description: 'Kiosk', type: 'expense' },
]
const entries =
  (list: readonly AutoCategorizeTransaction[], act: () => Promise<unknown> = async () => {}) =>
  async () => {
    held.mappings = [{ id: 1, pattern: 'Bakery', category_id: 7, category_name: 'Food' }]
    const { AutoCategorizeModal } = await import('../AutoCategorizeModal')
    await draw(() => (
      <AutoCategorizeModal
        isOpen={() => true}
        onClose={() => {}}
        uncategorizedTransactions={() => [...list]}
        categories={() => [{ id: 7, name: 'Food', type: 'expense' }]}
        onApply={() => Promise.reject(new Error('no'))}
      />
    ))
    await act()
  }
const selectMatches = () => press('auto-cat-select-matches')
const applies = async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await selectMatches()
  await press('auto-cat-apply')
}

const LEFT_OUT: DataScopeSummary = {
  includeExcluded: false,
  excludedCategories: [
    { id: 10, name: 'Gifts', type: 'expense', income: 0, expense: 20, total: 20, count: 4 },
    { id: 11, name: 'Travel', type: 'expense', income: 0, expense: 5, total: 5, count: 1 },
  ],
  excludedIncome: 0,
  excludedExpense: 25,
  excludedCount: 5,
}
const scope = (props: Partial<DataScopeInfoProps>) => async () => {
  const { default: DataScopeInfo } = await import('../DataScopeInfo')
  await draw(() => <DataScopeInfo text="THE-TIP." testId="scope" {...props} />)
  await press('scope')
}
const toggles = { onToggleIncludeExcluded: () => {} }

const SCENES: readonly Scene[] = [
  ['the accounts', {}, account()],
  ['the accounts, one has to be chosen', {}, account({ invalid: true })],
  [
    'a new account',
    {},
    async () => {
      await account()()
      await choose(NEW, '__create-account__')
    },
  ],
  ['a new account without a name', {}, makes(' ')],
  ['a new account with a name there is', {}, makes('everyday')],
  ['a new account being made', { 'POST /api/accounts': 'waits' }, makes('Savings jar')],
  ['a new account the Worker refuses', { 'POST /api/accounts': 400 }, makes('Savings jar')],
  [
    'a new account that failed for a reason nobody foresaw',
    { 'POST /api/accounts': 'breaks' },
    makes('Savings jar'),
  ],
  ['a new account made', { 'POST /api/accounts': { id: 5 } }, makes('Savings jar')],
  [
    'the icons',
    {},
    async () => {
      const { default: IconPicker } = await import('../IconPicker')
      await draw(() => <IconPicker onPick={() => {}} onClose={() => {}} />)
      await type('[data-test-id="icon-picker-filter"]', 'zzzz')
    },
  ],
  ['no entry without a category', {}, entries([])],
  ['three entries without a category', {}, entries(ENTRIES)],
  ['one entry without a category, chosen', {}, entries(ENTRIES.slice(0, 1), selectMatches)],
  ['two of three chosen', {}, entries(ENTRIES, selectMatches)],
  ['two of three that did not save', {}, entries(ENTRIES, applies)],
  [
    'the tip on what is left out',
    {},
    scope({ scope: LEFT_OUT, profiles: ['Flat', 'Studio'], tagName: 'Holiday', ...toggles }),
  ],
  [
    'the tip on what is put back in',
    {},
    scope({ scope: { ...LEFT_OUT, includeExcluded: true }, metricKind: 'expense', ...toggles }),
  ],
  ['the tip on balances', {}, scope({ scope: LEFT_OUT, metricKind: 'balance' })],
  [
    'the changelog',
    {},
    async () => {
      const { default: ChangelogModal } = await import('../ChangelogModal')
      await draw(() => <ChangelogModal onClose={() => {}} />)
    },
  ],
  [
    'a month of a year',
    {},
    async () => {
      const { default: MonthMenus } = await import('../MonthMenus')
      await draw(() => (
        <MonthMenus
          control={{ id: 'born' } as never}
          value=""
          max="2026-12"
          yearsBack={1}
          onChange={() => {}}
          testId="born"
        />
      ))
    },
  ],
]

setTheStage({ now: new Date('2026-12-25T09:00:00') })
afterEach(() => {
  held.mappings = []
})

const plain = (texts: readonly string[]) => texts.map((text) => text.replaceAll('\u00a0', ' '))
const notices = () => toasts().map(({ type: kind, message }) => [kind, message])

describe('the menu of accounts, word for word', () => {
  const MENU = ['Choose account…', 'Everyday', 'New account…']
  const FORM = [
    'Account name',
    'Giro / Checking',
    'Savings',
    'Investment',
    'Cash',
    'Credit Card',
    ...['EUR', 'USD', 'GBP', 'JPY', 'CAD'],
    'Opening balance (optional)',
  ]

  it.each([
    ['the accounts', MENU],
    ['the accounts, one has to be chosen', [...MENU, 'Choose an account']],
    ['a new account', [...MENU, ...FORM, 'Create account', 'Cancel']],
    [
      'a new account without a name',
      [...MENU, ...FORM, 'Account name is required', 'Create account', 'Cancel'],
    ],
    [
      'a new account with a name there is',
      [
        ...MENU,
        ...FORM,
        'An account with this name already exists. Pick it from the list.',
        'Create account',
        'Cancel',
      ],
    ],
    ['a new account being made', [...MENU, ...FORM, 'Creating…', 'Cancel']],
    [
      'a new account the Worker refuses',
      [...MENU, ...FORM, "That didn't work. Try again.", 'Create account', 'Cancel'],
    ],
    [
      'a new account that failed for a reason nobody foresaw',
      [...MENU, ...FORM, 'Failed to create the account', 'Create account', 'Cancel'],
    ],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    expect(words()).toEqual(all)
  })

  it('a new account made', async () => {
    await play(SCENES, 'a new account made')
    expect(notices()).toEqual([['success', 'Account "Savings jar" created']])
    expect(words()).toEqual(MENU)
  })

  it('a new account made, its answer lost and the account not found again', async () => {
    serverNowSays({ 'POST /api/accounts': 'unread', 'GET /api/accounts': [] })
    await makes('Savings jar')()
    expect(notices()).toEqual([
      [
        'warning',
        'The account "Savings jar" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
      ],
    ])
  })

  it('saves the kind that was chosen, by its value and not by its name', async () => {
    const server = await import('../../core/apiFetch')
    const request = vi.spyOn(server, 'apiFetch')
    const TYPE = '[data-test-id="account-select-type"]'
    await account()()
    await choose(NEW, '__create-account__')
    const offered = [...(one(TYPE) as HTMLSelectElement).options].map((each) => each.value)
    expect(offered).toEqual(['giro', 'savings', 'ib', 'cash', 'credit'])
    await type(NAME, 'Savings jar')
    await choose(TYPE, 'ib')
    await press('account-select-submit')
    const [, sent] = request.mock.calls.find(([, init]) => init?.method === 'POST') ?? []
    request.mockRestore()
    expect(JSON.parse(sent?.body as string)).toMatchObject({
      name: 'Savings jar',
      type: 'ib',
    })
  })
})

describe('the gallery of icons, word for word', () => {
  it('with nothing that matches', async () => {
    const { PICKABLE_ICON_NAMES } = await import('../CategoryIcon')
    await play(SCENES, 'the icons')
    expect(words()).toEqual([
      'Choose an icon',
      'Choose an icon',
      'Close icon gallery',
      'Filter icons',
      'Filter icons',
      `No icon matches that. Clear the filter to see all ${PICKABLE_ICON_NAMES.length}.`,
    ])
  })
})

describe('entries without a category, word for word', () => {
  const HEAD = ['Auto Categorize', 'Close modal']

  it.each([
    [
      'no entry without a category',
      ['0 uncategorized', '0 selected', 'All transactions are categorized!', 'Cancel', 'Apply 0'],
    ],
    [
      'three entries without a category',
      [
        '3 uncategorized',
        '0 selected',
        'Select all 2 matches',
        ...['Bakery', 'Food', 'Use Food', '+'],
        ...['Bakery', 'Food', 'Use Food', '+'],
        ...['Kiosk', 'Pick a category…', 'Food', 'Pick a category first', '+'],
        'Cancel',
        'Apply 0',
      ],
    ],
    [
      'one entry without a category, chosen',
      [
        '1 uncategorized',
        '1 selected',
        'Select all 1 match',
        ...['Bakery', 'Food', 'Remove from selection'],
        'Cancel',
        'Apply 1',
      ],
    ],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    expect(words()).toEqual([...HEAD, ...all])
  })

  it('while the categories are on their way', async () => {
    const { AutoCategorizeModal } = await import('../AutoCategorizeModal')
    held.mappings = null
    await draw(() => (
      <AutoCategorizeModal
        isOpen={() => true}
        onClose={() => {}}
        uncategorizedTransactions={() => [...ENTRIES]}
        onApply={() => {}}
      />
    ))
    expect(words()).toContain('Loading category suggestions...')
  })

  it('says how many did not save', async () => {
    await play(SCENES, 'two of three that did not save')
    expect(notices()).toEqual([['error', "Couldn't categorize 2 of 2. Try again."]])
  })
})

describe('the tip on what a figure counts, word for word', () => {
  const label = () => one('[data-test-id="scope"]').getAttribute('aria-label')!
  const tip = () => plain(words(one('[data-test-id="data-scope-details"]')))

  it.each([
    [
      'the tip on what is left out',
      'THE-TIP. Profiles: Flat, Studio. Tag: Holiday. Excluded: Gifts (€20.00), Travel (€5.00).',
      [
        ...['Profiles:', 'Flat, Studio', 'Tag:', 'Holiday'],
        ...['Excluded:', 'Gifts (€20.00), Travel (€5.00)', '(€25.00 total)'],
        'Include excluded in this view',
      ],
    ],
    [
      'the tip on what is put back in',
      'THE-TIP. Showing excluded categories: Gifts (€20.00), Travel (€5.00).',
      [
        ...['Including excluded:', 'Gifts (€20.00), Travel (€5.00)', '(€25.00 total)'],
        'Hide excluded in this view',
      ],
    ],
    [
      'the tip on balances',
      'THE-TIP. Account balances always include all categories.',
      ['Account balances always include all transactions, including excluded categories.'],
    ],
  ])('%s', async (scene, name, all) => {
    await play(SCENES, scene)
    expect(plain([label()])).toEqual([name])
    expect(tip()).toEqual(all)
  })
})

describe('the changelog and the months, word for word', () => {
  it('the frame around the changelog', async () => {
    await play(SCENES, 'the changelog')
    expect(lines('h2, [data-latest] span')).toEqual(expect.arrayContaining(['Changelog', 'Latest']))
    expect(lines('[data-latest=""]')).toHaveLength(1)
    expect(controls()).toEqual(['Close changelog'])
  })

  it('a month of a year', async () => {
    await play(SCENES, 'a month of a year')
    const [month, year] = [...stage().querySelectorAll('select')]
    expect([month.getAttribute('aria-label'), month.options[0].textContent.trim()]).toEqual([
      'Month',
      'Month',
    ])
    expect([...year.options].map((each) => each.textContent.trim())).toEqual([
      'Year',
      '2026',
      '2025',
    ])
    expect(year.getAttribute('aria-label')).toBe('Year')
  })
})

// Names and texts of a person's own, the text the page hands the tip, and the changelog's.
noPlainWordIsLeft(SCENES, [
  'Everyday',
  'everyday',
  'Savings jar',
  'Bakery',
  'Kiosk',
  'Food',
  'Gifts',
  'Travel',
  'Flat, Studio',
  'Holiday',
  'THE-TIP.',
  'THE-CHANGE',
  'Fixed',
  'v9.9.9',
  'v9.9.8',
  ...['EUR', 'USD', 'GBP', 'JPY', 'CAD'],
])

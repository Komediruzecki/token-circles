/**
 * Setup, in every state its steps can be brought to (__tests__/scenes.tsx): the sentences that were put
 * together from pieces read as they did, and in the test language no plain word is left. The cards of the
 * statement step have a test of their own (firstImportTexts.test.tsx).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  byId,
  draw,
  noPlainWordIsLeft,
  one,
  play as playOf,
  press,
  setTheStage,
  settle,
  type,
  words,
} from '../../../__tests__/scenes'
import { SAVED_NOT_SHOWN } from '../../../core/afterLostAnswer.messages'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { confirmRequests } from '../../../core/confirmStore'
import { EXAMPLE_PROFILE_NAMES } from '../../../core/demoMode'
import {
  noteSetupImport,
  onboardingOpen,
  setOnboardingOwner,
  skipOnboarding,
  startOnboarding,
} from '../../../core/onboardingStore'
import { toasts } from '../../../core/toastStore'
import { doneLine } from '../doneLine'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type * as achievementsStore from '../../../core/achievementsStore'
import type * as storage from '../../../core/storage/idb'

const local = vi.hoisted(() => ({
  /** The ids the local database counts as examples, or null for one that cannot be read. */
  examples: [] as number[] | null,
  /** What the scan of the regular payments found and has ticked. */
  found: 0,
  /** Whether what was found is on its way to Bills, or the statements are being imported. */
  adding: false,
  importing: false,
  /** Where the import of the statements is, and how many files it holds. */
  import: 'empty',
  files: 0,
  /** Tells setup that an import went through. */
  imported: () => {},
}))

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
vi.mock('../../../core/storage/idb', async (original) => ({
  ...(await original<typeof storage>()),
  exampleProfileIds: () =>
    local.examples === null ? Promise.reject(new Error('no')) : Promise.resolve(local.examples),
}))
// Of other parts of the app, whose texts have not moved: the scan's own rows, and the next steps.
vi.mock('../../SubscriptionScan', () => ({
  SubscriptionScanPanel: (props: { emptyHint: string; expose: (scan: object) => void }) => {
    props.expose({
      found: () => local.found,
      chosenCount: () => local.found,
      submitting: () => local.adding,
      addSelected: () => Promise.resolve(local.found),
    })
    return <p>{props.emptyHint}</p>
  },
}))
vi.mock('../../GettingStarted', () => ({
  currentNextSteps: () => [{ id: 'loan-payoff' }],
  NextSteps: () => null,
}))
vi.mock('../setupBalances', () => ({
  workBackTypedBalances: () => Promise.reject(new Error('no')),
}))
// Done then counts what this visit made.
vi.mock('../../../core/achievementsStore', async (original) => ({
  ...(await original<typeof achievementsStore>()),
  refreshAchievements: () => Promise.reject(new Error('no')),
}))
// The import of the statements, in the state a scene wants; its cards are in firstImportTexts.test.tsx.
vi.mock('../FirstImport', () => ({
  FirstImportPanel: () => null,
  createFirstImport: (options: { onImported: (summary: object) => void }) => {
    local.imported = () => {
      options.onImported({ imported: 3, createdAccounts: [], statements: [] })
    }
    return {
      flow: {
        init: () => {},
        loadBankAccounts: () => Promise.resolve(),
        reloadBankRulesIfProfileChanged: () => {},
        loading: () => false,
        // The Import page's label, whose texts are the Import page's own (importAction.ts).
        importAction: () => ({ label: '…', disabled: false }),
      },
      state: () => local.import,
      stateOf: () => local.import,
      files: () => Array.from({ length: local.files }, () => ({})),
      setAside: () => [],
      importing: () => local.importing,
      importedInto: () => ['Everyday'],
      openPicker: () => {},
      clear: () => {},
    }
  },
}))

type Step = Parameters<typeof startOnboarding>[0]

const accounts = (...names: readonly string[]) => ({
  'GET /api/accounts': names.map((name, at) => ({
    id: at + 1,
    name,
    type: 'giro',
    currency: 'EUR',
  })),
})
const profile = (counts: object = {}) => ({
  'GET /api/profiles': [{ id: 1, name: 'Our flat', ...counts }],
})

async function open(step: Step) {
  setProfiles([{ id: 1, name: 'Our flat' }] as never)
  setCurrentProfile({ id: 1, name: 'Our flat' } as never)
  await show(step)
}

async function show(step: Step) {
  const { OnboardingWizard } = await import('../OnboardingWizard')
  startOnboarding(step)
  await draw(() => <OnboardingWizard selectProfiles={() => {}} />)
  await settle()
}

/** Setup over the demo's example profiles, of which the local database counts these as examples. */
async function openOver(names: readonly string[], examples: number[] | null) {
  localStorage.setItem('finance_storage_mode', 'serverless')
  local.examples = examples
  const profiles = names.map((name, at) => ({ id: at + 1, name }))
  setProfiles(profiles as never)
  setCurrentProfile(profiles[0] as never)
  await show('space')
}
const [low, mid] = EXAMPLE_PROFILE_NAMES

const at = (name: string, step: Step, answers: Readonly<Record<string, Answer>> = {}): Scene => [
  name,
  answers,
  () => open(step),
]
const leaving = (name: string, step: Step, before?: () => Promise<unknown>): Scene => [
  `leaving: ${name}`,
  profile(),
  async () => {
    await open(step)
    await before?.()
    await press('onboarding-skip')
  },
]

const SCENES: readonly Scene[] = [
  at('the space', 'space', profile()),
  at('the space of an account that holds something', 'space', profile({ account_count: 1 })),
  [
    'keeping the data in this browser',
    profile(),
    async () => {
      await open('space')
      await press('onboarding-local-only')
      await vi.waitFor(() => {
        expect(confirmRequests()).toHaveLength(1)
      })
      await settle()
    },
  ],
  ['over one example', {}, () => openOver([low], [1])],
  ['over two examples', {}, () => openOver([low, mid], [1, 2])],
  [
    'over two examples, to keep them',
    {},
    async () => {
      await openOver([low, mid], [1, 2])
      await press('onboarding-examples-keep')
      one('[data-test-id="onboarding-examples-keep"] input').click()
      await settle()
    },
  ],
  ['over an example and one of their own', {}, () => openOver([low, mid], [1])],
  ['over examples that cannot be told', {}, () => openOver([low, mid], null)],
  [
    'an example that will not go',
    {
      'POST /api/profiles': { id: 9, name: 'Our flat', created_at: '2026-11-19 12:00:00' },
      'DELETE /api/profiles/1': 500,
    },
    async () => {
      await openOver([low], [1])
      await type('[data-test-id="onboarding-profile-name"]', 'Our flat')
      await press('onboarding-next')
      await settle()
    },
  ],
  ...([500, 'offline', 'breaks'] as const).map((failure): Scene => [
    `the space not saved: ${failure}`,
    { ...profile(), 'PUT /api/settings': failure },
    async () => {
      await open('space')
      await press('onboarding-next')
    },
  ]),
  [
    'about the space',
    profile(),
    async () => {
      await open('space')
      await press('onboarding-next')
    },
  ],
  at('the first account', 'account', accounts()),
  at('one account already', 'account', accounts('Everyday')),
  at('two accounts already', 'account', accounts('Everyday', 'Savings pot')),
  ...([500, 'offline', 'breaks'] as const).map((failure): Scene => [
    `the account not created: ${failure}`,
    { ...accounts(), 'POST /api/accounts': failure },
    async () => {
      await open('account')
      await type('[data-test-id="onboarding-account-name"]', 'Everyday')
      await press('onboarding-account-create')
    },
  ]),
  [
    'the space, being saved',
    { ...profile(), 'PUT /api/settings': 'waits' },
    async () => {
      await open('space')
      await press('onboarding-next')
    },
  ],
  [
    'about the space, being saved',
    profile(),
    async () => {
      await open('space')
      await press('onboarding-next')
      serverNowSays({ 'PUT /api/settings': 'waits' })
      await press('onboarding-next')
    },
  ],
  [
    'about the space, not saved',
    profile(),
    async () => {
      await open('space')
      await press('onboarding-next')
      serverNowSays({ 'PUT /api/settings': 500 })
      await press('onboarding-next')
    },
  ],
  [
    'a space saved, its answer lost',
    { 'POST /api/profiles': 'unread', 'GET /api/profiles?counts=0': [] },
    async () => {
      await openOver([low], [1])
      await type('[data-test-id="onboarding-profile-name"]', 'Our flat')
      await press('onboarding-next')
      await settle()
    },
  ],
  [
    'examples that can no longer be told',
    { 'POST /api/profiles': { id: 9, name: 'Our flat', created_at: '2026-11-19 12:00:00' } },
    async () => {
      await openOver([low], [1])
      await type('[data-test-id="onboarding-profile-name"]', 'Our flat')
      local.examples = null
      await press('onboarding-next')
      await settle()
    },
  ],
  [
    'the account, being created',
    { ...accounts(), 'POST /api/accounts': 'waits' },
    async () => {
      await open('account')
      await type('[data-test-id="onboarding-account-name"]', 'Everyday')
      await press('onboarding-account-create')
    },
  ],
  [
    'a statement, being imported',
    {},
    async () => {
      Object.assign(local, { import: 'ready', files: 1, importing: true })
      await open('import')
    },
  ],
  [
    'two regular payments, being added',
    {},
    async () => {
      Object.assign(local, { found: 2, adding: true })
      await open('subscriptions')
    },
  ],
  [
    'skipping a typed account',
    accounts(),
    async () => {
      await open('account')
      await type('[data-test-id="onboarding-account-name"]', 'Everyday')
      await press('onboarding-account-skip')
    },
  ],
  ...(
    [
      ['empty', 0],
      ['reading', 1],
      ['ready', 1],
      ['failed', 1],
      ['unreadable', 1],
      ['nothing-new', 1],
    ] as const
  ).map(([state, files]): Scene => [
    `a statement: ${state}`,
    {},
    async () => {
      local.import = state
      local.files = files
      await open('import')
    },
  ]),
  ...[1, 2].map((files): Scene => [
    `skipping ${files} read`,
    {},
    async () => {
      local.import = 'ready'
      local.files = files
      await open('import')
      await press('onboarding-import-skip')
    },
  ]),
  [
    'the balance of the account not set after the statement',
    {},
    async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await open('import')
      local.imported()
      await settle()
    },
  ],
  at('no regular payments', 'subscriptions'),
  [
    'two regular payments',
    {},
    async () => {
      local.found = 2
      await open('subscriptions')
    },
  ],
  at('done, with nothing', 'done'),
  at('done, with one account', 'done', accounts('Everyday')),
  at('done, with two accounts', 'done', accounts('Everyday', 'Savings pot')),
  leaving('the space', 'space'),
  leaving('about the space', 'space', () => press('onboarding-next')),
  leaving('the account', 'account'),
  leaving('the statement', 'import'),
  leaving('the regular payments', 'subscriptions'),
  leaving('the regular payments, after an import', 'subscriptions', async () => {
    noteSetupImport({ imported: 3, createdAccounts: [], statements: [], into: ['Everyday'] })
  }),
]
const play = (name: string) => playOf(SCENES, name)

/** What a person wrote, what a currency, a key and a bank are called, and the app's own name. */
const THEIRS = [
  ...EXAMPLE_PROFILE_NAMES,
  ...['Our flat', 'Everyday', 'Savings pot', 'Token Circles'],
  ...['EUR', 'USD', 'GBP', 'JPY', 'CAD', 'Ctrl', 'K'],
]

beforeAll(async () => {
  await Promise.all([
    import('../OnboardingWizard'),
    import('../../ConfirmDialog'),
    import('../../../core/storage/idb'),
  ])
}, 120_000)
setTheStage({ now: new Date('2026-11-19T12:00:00Z') })
beforeEach(() => {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  Object.assign(local, {
    examples: [],
    found: 0,
    adding: false,
    importing: false,
    import: 'empty',
    files: 0,
  })
  setOnboardingOwner('account-5')
})
afterEach(() => {
  if (onboardingOpen()) skipOnboarding()
  setOnboardingOwner(null)
  setCurrentProfile(null)
  setProfiles([])
})

const said = (id: string) => byId(`onboarding-${id}`).textContent
/** What is asked now, with its two answers. */
const asked = () => {
  const { title, message, confirmText, cancelText } = confirmRequests()[0]
  return [title, message, confirmText, cancelText].flat().filter((part) => (part ?? null) !== null)
}

describe('the sentences with a count in them', () => {
  it.each([
    ['one account already', 'You have 1 account. Add another here, or skip.'],
    ['two accounts already', 'You have 2 accounts. Add another here, or skip.'],
  ])('%s', async (name, line) => {
    await play(name)
    expect(said('step-account')).toContain(line)
  })

  it('writes how far setup is and how many payments go on Bills', async () => {
    await play('two regular payments')
    expect(said('progress')).toBe('Step 3 of 3')
    expect(said('subs-add-continue')).toBe('Track 2 on Bills')
  })

  it.each([
    [{ accounts: 0, transactions: 0, bills: 0 }, 'Our flat is ready.'],
    [{ accounts: 1, transactions: 0, bills: 0 }, 'Our flat has 1 account.'],
    [{ accounts: 2, transactions: 1, bills: 0 }, 'Our flat has 2 accounts and 1 transaction.'],
    [
      { accounts: 1, transactions: 1234, bills: 1 },
      'Our flat has 1 account, 1,234 transactions and 1 regular payment tracked on Bills.',
    ],
    [
      { accounts: 0, transactions: 0, bills: 2 },
      'Our flat has 2 regular payments tracked on Bills.',
    ],
  ])('what the profile holds: %o', (holds, line) => {
    expect(doneLine('Our flat', holds)).toBe(line)
  })

  it('calls a profile without a name your space', async () => {
    await play('done, with nothing')
    expect(said('done-summary')).toBe('Our flat is ready.')
    setCurrentProfile(null)
    expect(said('done-summary')).toBe('Your space is ready.')
  })
})

describe('what is asked', () => {
  it.each([
    [
      'skipping a typed account',
      ['Leave this account out? What you typed is not saved.', 'Leave it out', 'Keep it'],
    ],
    [
      'skipping 1 read',
      [
        'Leave this statement out? Nothing from it is imported. The Import page can bring it in later.',
        'Leave it out',
        'Keep it',
      ],
    ],
    [
      'skipping 2 read',
      [
        'Leave these 2 statements out? Nothing from them is imported. The Import page can bring them in later.',
        'Leave them out',
        'Keep them',
      ],
    ],
    [
      'keeping the data in this browser',
      [
        'Keep your data in this browser only?',
        'Nothing syncs to the cloud, and Settings can switch back.',
        'Your account stays as it is and sends no first-week mails.',
        'Keep it here',
        'Cancel',
      ],
    ],
  ])('%s', async (name, words) => {
    await play(name)
    expect(asked()).toEqual(words)
  })

  it.each([
    [
      'the space',
      'Leave setup? Your space, your main account and a statement can all wait. Settings can run setup again.',
    ],
    [
      'about the space',
      'Leave setup? Your main account and a statement can wait. Settings can run setup again.',
    ],
    [
      'the account',
      'Leave setup? Your main account and a statement can wait. Settings can run setup again.',
    ],
    [
      'the statement',
      'Leave setup? Your statement can wait: the Import page takes one any time, and Settings can run setup again.',
    ],
    [
      'the regular payments',
      'Leave setup? Bills can scan your transactions for subscriptions any time, and Settings can run setup again.',
    ],
    [
      'the regular payments, after an import',
      'Leave setup? Your import is saved, and Bills can scan for subscriptions any time.',
    ],
  ])('leaving: %s', async (name, line) => {
    await play(`leaving: ${name}`)
    expect(asked()).toEqual([line, 'Leave setup', 'Stay'])
  })
})

describe('each step, its fields and its buttons', () => {
  const step = (n: number, ...rest: readonly string[]) => [
    ...['Token Circles setup', 'Back', `Step ${n} of 3`, 'Leave setup'],
    ...rest,
  ]
  const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CAD']
  const FIELDS = [
    ...['Account name', 'e.g. Main checking'],
    ...['Type', 'Giro / checking', 'Savings', 'Investment', 'Cash', 'Credit card'],
    ...['Balance today', '0.00', 'Account currency', ...CURRENCIES, 'Overdrawn'],
    'What your bank shows now. Entries you import here are worked back from it.',
  ]
  const STATEMENT = [
    'Bring in a statement',
    "Export a CSV or Excel file from your bank's app, then choose it here. More than one bank? Choose them all.",
  ]
  const SCAN_LATER = 'You can scan again later: Bills → Subscriptions → Scan.'

  it.each([
    [
      'the space',
      [
        ...['Token Circles setup', 'Token Circles', 'Step 1 of 3', 'Leave setup'],
        'Welcome to Token Circles',
        'Three steps: your space, your main account and a statement. Each one can wait.',
        ...['Profile name', 'It shows as a profile in the menu.'],
        ...['Base currency', ...CURRENCIES, 'Your accounts, totals and charts use it.'],
        ...['Keep my data in this browser only', 'Continue'],
      ],
    ],
    [
      'the first account',
      step(
        2,
        'Add your main account',
        'The one you pay from most. Add the rest from Accounts later.',
        ...FIELDS,
        ...['Skip', 'Add account']
      ),
    ],
    [
      'two accounts already',
      step(
        2,
        'Your accounts',
        'You have 2 accounts. Add another here, or skip.',
        ...['Everyday', 'EUR', 'Savings pot', 'EUR'],
        ...FIELDS,
        ...['Skip', 'Add account']
      ),
    ],
    ['a statement: empty', step(3, ...STATEMENT, 'Skip', 'Choose a file')],
    ['a statement: reading', step(3, ...STATEMENT, 'Skip', 'Reading…')],
    ['a statement: failed', step(3, ...STATEMENT, 'Skip', 'Try again')],
    ['a statement: unreadable', step(3, ...STATEMENT, 'Skip', 'Open in Import')],
    ['a statement: nothing-new', step(3, ...STATEMENT, 'Continue')],
    ['no regular payments', step(3, 'Regular payments', SCAN_LATER, 'Continue')],
    [
      'two regular payments',
      step(
        3,
        'Regular payments we spotted',
        'Tick the ones to track. They go under Bills, where you can change them.',
        SCAN_LATER,
        ...['Skip', 'Track 2 on Bills']
      ),
    ],
    [
      'done, with nothing',
      [
        ...['Token Circles setup', 'Token Circles', 'Your orbit is set', 'Our flat is ready.'],
        'Next steps',
        'Press + anywhere to add a transaction, and take a page tour any time from Tours in the navigation rail.',
        ...['Ctrl', 'K', 'Go to my dashboard'],
      ],
    ],
  ])('%s', async (name, texts) => {
    await play(name)
    expect(words()).toEqual(texts)
  })

  it.each([
    ['the space not saved: breaks', "Couldn't save your space. Try again."],
    ['the account not created: breaks', "Couldn't create the account. Try again."],
  ])('%s', async (name, line) => {
    await play(name)
    expect(words()).toContain(line)
  })
})

it.each([
  ['the space, being saved', 'Saving…'],
  ['about the space, being saved', 'Saving…'],
  ['the account, being created', 'Adding…'],
  ['a statement, being imported', 'Importing…'],
  ['two regular payments, being added', 'Adding…'],
])('says on the button what it is doing: %s', async (name, busy) => {
  await play(name)
  expect(one('footer button[aria-busy="true"]').textContent).toBe(busy)
})

it('keeps the kind of account chosen, not its name', async () => {
  await play('the first account')
  const kinds = [...byId('onboarding-account-type').querySelectorAll('option')]
  expect(kinds.map((kind) => kind.value)).toEqual(['giro', 'savings', 'ib', 'cash', 'credit'])
})

it('says that a space was saved whose answer never came', async () => {
  await play('a space saved, its answer lost')
  expect(words()).toContain(SAVED_NOT_SHOWN.space({ name: 'Our flat' }))
})

describe('the choice over the example profiles', () => {
  const buttons = () => ['remove', 'keep'].map((choice) => said(`examples-${choice}`))

  it.each([
    [
      'over one example',
      ['Remove it', 'Keep it'],
      `Deletes ${low} and everything in it: accounts, transactions, bills, budgets, people and balance checks.`,
    ],
    [
      'over two examples',
      ['Remove them', 'Keep them'],
      `Deletes ${low} and ${mid} and everything in them: accounts, transactions, bills, budgets, people and balance checks.`,
    ],
    [
      'over two examples, to keep them',
      ['Remove them', 'Keep them'],
      'They stay in the profile switcher, beside your new space.',
    ],
  ])('%s', async (name, words, note) => {
    await play(name)
    expect(buttons()).toEqual(words)
    expect(said('examples-note')).toBe(note)
  })

  it('asks what to do with them, and says when it cannot tell which they are', async () => {
    await play('over examples that cannot be told')
    const [question, note] = words(byId('onboarding-examples-choice'))
    expect(question).toBe('The example profiles')
    expect(note).toBe(said('examples-failed'))
    expect(note).toBe(
      "Setup couldn't check which profiles are examples, so it removes none. Reload to try again, or remove them later in Settings, under Data, in the Danger zone."
    )
  })

  it('says which profile stays as one of their own', async () => {
    await play('over an example and one of their own')
    expect(said('examples-kept')).toBe(
      `${mid} stays. Setup can't tell it from a profile you made, so it is kept as yours.`
    )
  })
})

it('names the screen about the space, and its way on', async () => {
  await play('about the space')
  expect(one('[data-test-id="onboarding-step-about"] h2').textContent).toBe('About this space')
  expect(said('next')).toBe('Continue')
})

it.each([
  [
    'about the space, not saved',
    "Your space is saved, but your answers didn't save. You can give them in Settings, under About this space.",
  ],
  [
    'an example that will not go',
    'Your space is saved, but the example profiles are still here. Remove them in Settings, under Data, in the Danger zone.',
  ],
  [
    'examples that can no longer be told',
    "Setup couldn't check which profiles are examples, so it removes none. Reload to try again, or remove them later in Settings, under Data, in the Danger zone.",
  ],
  [
    'the balance of the account not set after the statement',
    "Couldn't set your account's balance today. Accounts can set it.",
  ],
])('says in the corner: %s', async (name, line) => {
  await play(name)
  expect(toasts().map((toast) => toast.message)).toEqual([line])
})

it('draws the two keys of the tip as keys', async () => {
  await play('done, with nothing')
  expect(
    [...byId('onboarding-done-tip').querySelectorAll('kbd')].map((key) => key.outerHTML)
  ).toEqual(['<kbd>Ctrl</kbd>', '<kbd>K</kbd>'])
})

noPlainWordIsLeft(SCENES, THEIRS)

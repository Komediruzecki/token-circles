/**
 * The last cards Settings takes from other folders: the household, Danger Zone, the log and putting the
 * app on the Home Screen, and what a profile shared as Totals only or View only says instead of its
 * records. Each is brought to every state a person can bring it to (__tests__/scenes.tsx).
 *
 * What was put together from pieces reads as it did, and in the test language no plain word is left.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOTALS_ONLY_WRITE_REFUSAL, VIEW_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { NOT_MOVED_YET, serverSays } from '../../__tests__/fakeServer'
import {
  agree,
  choose,
  click,
  clipboard,
  draw,
  keep,
  lines,
  noPlainWordIsLeft,
  one,
  play as playOf,
  press,
  setTheStage,
  stage,
  type,
} from '../../__tests__/scenes'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { transactionDeleteLine } from '../../core/deleteDisclosure'
import { logger } from '../../core/logger'
import { toasts } from '../../core/toastStore'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'
import type { ExampleResetPreview, ExampleResetProfile } from '../../core/storage/idb'
import type { Profile } from '../../types/models'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)
const local = vi.hoisted(() => ({ preview: null as unknown }))
vi.mock('../../core/storage/idb', () => ({
  exampleResetPreview: async () => {
    if (local.preview === null) throw new Error('blocked')
    return local.preview
  },
}))
const browser = vi.hoisted(() => ({ offers: '', outcome: 'accepted' }))
vi.mock('@pwa-kit', () => ({
  canInstall: () => browser.offers === 'sheet',
  needsIosInstallHint: () => browser.offers === 'ios',
  needsAndroidInstallHint: () => browser.offers === 'android',
  promptInstall: async () => browser.outcome,
}))

const NOW = new Date('2026-11-19T12:00:00Z')

const cards = {
  household: () => import('../../components/HouseholdManager'),
  danger: () => import('../../components/DangerZone'),
  log: () => import('../../components/LogViewer'),
  install: () => import('../../components/InstallAppButton'),
  notice: () => import('../../components/HomeScreenNotice'),
  totals: () => import('../../components/TotalsOnlyPage'),
  gate: () => import('../../components/WriteGate'),
}

// ── The household ────────────────────────────────────────────────────

const PROFILES = [
  { id: 1, name: 'Flat', is_owner: 1, visibility: 'household_shared', household_id: 1 },
  { id: 2, name: 'Studio', is_owner: 1, visibility: 'private' },
  { id: 3, name: 'Cabin', is_owner: 0, visibility: 'household_view' },
]
const member = (user_id: number, role: string, more: object) => ({
  user_id,
  email: null,
  username: null,
  role,
  joined_at: '2026-11-01 10:00:00',
  is_self: false,
  ...more,
})
const HOUSEHOLDS = [
  {
    id: 1,
    name: 'Elm House',
    role: 'owner',
    members: [
      member(1, 'owner', { email: 'me@example.com', is_self: true }),
      member(2, 'admin', { username: 'robin' }),
      member(7, 'member', {}),
    ],
    pending_invites: [
      { id: 11, invited_email: 'kim@example.com', role: 'member', expires_at: '2026-12-01 10:00' },
    ],
    profiles: [],
  },
  {
    id: 2,
    name: 'Sea House',
    role: 'member',
    members: [member(1, 'member', { email: 'me@example.com', is_self: true })],
    pending_invites: [],
    profiles: [],
  },
]
const INCOMING = [
  {
    id: 21,
    household_name: 'Oak House',
    role: 'admin',
    invited_by_label: 'sam@example.com',
    expires_at: '2026-12-01 10:00',
  },
]
const group = (role: string, from: number, to: number) => ({
  transferGroupId: `${role}-${from}`,
  date: '2026-11-04',
  description: 'Rent share',
  role,
  amount: 40,
  currency: 'EUR',
  fromProfileId: from,
  fromProfileName: PROFILES[from - 1].name,
  toProfileId: to,
  toProfileName: PROFILES[to - 1].name,
})
const BALANCES = {
  balances: [{ debtorProfileName: 'Studio', creditorProfileName: 'Flat', amount: 120.5 }],
  groups: [group('borrowed', 1, 2), group('reimbursement', 2, 1), group('standard', 1, 3)],
}
const HOUSEHOLD = {
  'GET /api/households': HOUSEHOLDS,
  'GET /api/households/invites/incoming': INCOMING,
  'GET /api/transfers/balances': BALANCES,
  'GET /api/accounts': [
    { id: 10, profile_id: 1, name: 'Everyday', balance: 1000, currency: 'EUR' },
    { id: 20, profile_id: 2, name: 'Savings', balance: 200, currency: 'EUR' },
  ],
} as const

async function openHousehold(profiles: typeof PROFILES = PROFILES) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  const { default: HouseholdManager } = await cards.household()
  await draw(() => <HouseholdManager profiles={profiles} />)
}

/** A press that asks first: the question stays to be read, and the answer is yes. */
async function sure(selector: string, at = 0) {
  await click(selector, at)
  const question = keep('[role="alertdialog"]')
  await agree()
  question()
}
const ELM = '[data-test-id="household-box-1"]'

/** What can come of a request. */
const ANY: readonly Answer[] = [{}, 500, 'offline', 'lost', 'breaks']

/** One thing a person does with the household: done, refused, and without an answer where it says so. */
const each = (
  what: string,
  request: string,
  act: () => Promise<unknown>,
  answers: readonly Answer[] = [{}, 500]
): Scene[] =>
  answers.map((answer) => [
    `the household, ${what}: ${JSON.stringify(answer)}`,
    { ...HOUSEHOLD, [request]: answer },
    async () => {
      await openHousehold()
      await act()
    },
  ])
const transfer = async () => {
  await press('open-cross-transfer-btn')
  await type('[data-test-id="cross-transfer-amount"]', '40')
  await press('cross-transfer-submit')
}

const HOUSEHOLD_SCENES: readonly Scene[] = [
  ['the household', HOUSEHOLD, () => openHousehold()],
  ['the household of one profile', {}, () => openHousehold(PROFILES.slice(0, 1))],
  ['the household, all settled', {}, () => openHousehold()],
  ['the household, not loaded', { 'GET /api/transfers/balances': 500 }, () => openHousehold()],
  [
    'the household on an example profile',
    {},
    async () => {
      localStorage.setItem('finance_storage_mode', 'serverless')
      setCurrentProfile({ id: 1, name: 'Example Mid Income' } as Profile)
      const { default: HouseholdManager } = await cards.household()
      await draw(() => <HouseholdManager profiles={PROFILES.slice(0, 2)} />)
    },
  ],
  ...each('a new one', 'POST /api/households', async () => {
    await type('[data-test-id="household-create-name"]', 'Oak House')
    await press('household-create-submit')
  }),
  [
    'the household, a new one with a name that is taken',
    HOUSEHOLD,
    async () => {
      await openHousehold()
      await type('[data-test-id="household-create-name"]', 'elm house')
    },
  ],
  ...each(
    'an invite',
    'POST /api/households/1/invites',
    async () => {
      await type('[data-test-id="household-invite-email"]', 'kim@example.com')
      await press('household-invite-submit')
    },
    [{ email_sent: true }, {}, 500]
  ),
  ...each('an invite taken back', 'DELETE /api/households/1/invites/11', () =>
    sure('[data-test-id="household-revoke-invite-11"]')
  ),
  ...each('an invite accepted', 'POST /api/households/invites/21/accept', () =>
    press('household-incoming-accept-21')
  ),
  ...each('an invite declined', 'POST /api/households/invites/21/decline', () =>
    press('household-incoming-decline-21')
  ),
  ...each('left', 'DELETE /api/households/1/members/1', () => sure(`${ELM} button`, 0)),
  ...each('somebody removed', 'DELETE /api/households/1/members/2', () => sure(`${ELM} button`, 1)),
  ...each('a profile closed to it', 'PUT /api/profiles/1/visibility', () =>
    choose('[data-test-id="profile-visibility-1"] select', 'private')
  ),
  ...each('a transfer', 'POST /api/transfers/cross-profile', transfer, ANY),
  [
    'the household, a transfer with no amount',
    HOUSEHOLD,
    async () => {
      await openHousehold()
      await press('open-cross-transfer-btn')
      await press('cross-transfer-submit')
    },
  ],
  ...each(
    'a transfer reversed',
    'DELETE /api/transfers/cross-profile/borrowed-1',
    () => sure('[data-test-id="cross-transfer-history-row"] button'),
    ANY
  ),
]

// ── Danger Zone ──────────────────────────────────────────────────────

const example = (id: number, name: string, more: Partial<ExampleResetProfile> = {}) =>
  ({
    id,
    name,
    tier: 'mid',
    created_at: '2026-06-01T10:00:00Z',
    transaction_count: 2431,
    ...more,
  }) satisfies ExampleResetProfile
const [LOW, MID, HIGH] = [
  example(4, 'Example Low Income', { transaction_count: 1 }),
  example(5, 'Example Mid Income'),
  example(6, 'Example High Income', { created_at: null }),
]
const preview = (more: Partial<ExampleResetPreview>): ExampleResetPreview => ({
  examples: [],
  duplicates: [],
  own: [],
  restores: [],
  blocked: [],
  ...more,
})

const THREE = [
  { id: 1, name: 'Flat' },
  { id: 2, name: 'Studio' },
]

async function openDanger(profiles: { id: number; name: string }[] = THREE, mode = 'self-hosted') {
  localStorage.setItem('finance_storage_mode', mode)
  const { default: DangerZone } = await cards.danger()
  await draw(() => (
    <DangerZone profiles={profiles} onReset={async () => {}} onDeleteProfile={async () => {}} />
  ))
}

/** Opens the question of the entry at `at`, and says yes to it where `yes`. */
async function ask(at: number, yes = false) {
  await click('button', at)
  const question = keep()
  if (yes) await click('button', at + 1)
  question()
}

const RESEED = 4

/** Danger Zone in this browser alone, with the reseed's question open. */
async function reseed(what: ExampleResetPreview | null, profiles = [LOW, MID, HIGH], all = false) {
  local.preview = what
  await openDanger(profiles, 'serverless')
  await click('button', RESEED)
  if (all) await press('danger-reseed-scope-all')
}
const ALL_THREE = preview({ examples: [LOW, MID, HIGH], own: [{ id: 1, name: 'Flat' }] })
const TWICE = preview({
  examples: [LOW, MID, HIGH],
  duplicates: [HIGH],
  restores: ['Example Mid Income'],
  blocked: ['Example Low Income'],
})

const DANGER_SCENES: readonly Scene[] = [
  ['Danger Zone', {}, () => openDanger(undefined, 'serverless')],
  ['Danger Zone, the last profile', {}, () => openDanger(THREE.slice(0, 1))],
  ['Danger Zone with no profile', {}, () => openDanger([])],
  ...[
    ['all transactions', 'DELETE /api/transactions'],
    ['categories', 'DELETE /api/categories'],
    ["a profile's data", 'DELETE /api/profile/data'],
  ].flatMap(([what, request], at) =>
    ([...ANY, 'waits'] as const).map((answer): Scene => [
      `Danger Zone, ${what}: ${JSON.stringify(answer)}`,
      { [request]: answer },
      async () => {
        await openDanger()
        await ask(at, true)
      },
    ])
  ),
  [
    'Danger Zone, a profile',
    {},
    async () => {
      await openDanger()
      await ask(3)
    },
  ],
  [
    'Danger Zone, everything',
    {},
    async () => {
      await openDanger()
      await ask(4)
    },
  ],
  ['a reseed of one example', {}, () => reseed(ALL_THREE)],
  ['a reseed of all three', {}, () => reseed(ALL_THREE, undefined, true)],
  ['a reseed with a second copy', {}, () => reseed(TWICE, undefined, true)],
  [
    'a reseed with second copies',
    {},
    () =>
      reseed(
        preview({
          examples: [LOW, MID, HIGH],
          duplicates: [MID, HIGH],
          blocked: ['Example Mid Income', 'Example High Income'],
          own: [
            { id: 1, name: 'Flat' },
            { id: 2, name: 'Studio' },
          ],
        }),
        undefined,
        true
      ),
  ],
  ['a reseed from a profile of their own', {}, () => reseed(ALL_THREE, [example(1, 'Flat'), MID])],
  ['a reseed with nothing to do', {}, () => reseed(preview({}), [example(1, 'Flat')])],
  ['a reseed that cannot read the profiles', {}, () => reseed(null)],
  ...(
    [
      [{ reset: [1] }, false],
      [{ reset: [1] }, true],
      [{ reset: [] }, false],
      [500, false],
      ['breaks', false],
      ['waits', false],
    ] as const
  ).map(([answer, all]): Scene => [
    `a reseed of ${all ? 'all' : 'one'}, done: ${JSON.stringify(answer)}`,
    { 'POST /api/profiles/reseed-demo': answer },
    async () => {
      await reseed(ALL_THREE, undefined, all)
      await press('danger-reseed-confirm-button')
    },
  ]),
]

// ── The log ──────────────────────────────────────────────────────────

async function openLog(entries = true) {
  logger.clear()
  if (entries) {
    logger.error('LOG-A', { status: 500 }, 'Net')
    logger.error('LOG-B')
    logger.error('LOG-C')
  }
  const { LogViewer } = await cards.log()
  await draw(() => <LogViewer />)
}
const [REFRESH, EXPORT, COPY, CLEAR, DEBUG, ERRORS] = [0, 1, 2, 3, 4, 5]

const LOG_SCENES: readonly Scene[] = [
  ['the log, empty', {}, () => openLog(false)],
  [
    'the log, read again, with its errors alone, their details, and in debug mode',
    {},
    async () => {
      await openLog()
      await click('button', REFRESH)
      const whole = keep()
      await click('button', ERRORS)
      await click('button', 9)
      await click('button', DEBUG)
      whole()
    },
  ],
  [
    'the log, saved and cleared',
    {},
    async () => {
      await openLog()
      await click('button', EXPORT)
      await sure('button', CLEAR)
    },
  ],
  ...(['works', 'refused'] as const).map((how): Scene => [
    `the log, copied: ${how}`,
    {},
    async () => {
      await openLog()
      clipboard(how)
      await click('button', COPY)
    },
  ]),
]

// ── The Home Screen, and shared profiles ─────────────────────────────

async function openInstall(offers: string, onBackup?: () => void) {
  browser.offers = offers
  const { InstallAppButton } = await cards.install()
  await draw(() => <InstallAppButton onBackup={onBackup} />)
}
const profile = (id: number, name: string, more: Partial<Profile>) =>
  ({ id, name, ...more }) as Profile
const OWN = profile(1, 'Flat', { is_owner: true })
const shared = (visibility: string) => profile(3, 'Cabin', { is_owner: false, visibility })

function on(active: Profile | null) {
  setProfiles(active === null ? [OWN] : [OWN, active])
  setCurrentProfile(active)
}

const OTHER_SCENES: readonly Scene[] = [
  ...['accepted', 'unavailable'].map((outcome): Scene => [
    `an app to install: ${outcome}`,
    {},
    async () => {
      browser.outcome = outcome
      await openInstall('sheet')
      const offer = keep()
      one('button').click()
      keep()()
      await click('button')
      offer()
    },
  ]),
  ['an app to install on an iPhone', {}, () => openInstall('ios')],
  ['an app to install on an iPhone, with a backup', {}, () => openInstall('ios', () => {})],
  ['an app to install on Android', {}, () => openInstall('android')],
  [
    'the Home Screen notice',
    {},
    async () => {
      const { default: HomeScreenNotice } = await cards.notice()
      await draw(() => <HomeScreenNotice />)
    },
  ],
  ...[shared('household_summary'), null].map((active): Scene => [
    `a page of a profile shared as Totals only: ${active?.name ?? 'no name yet'}`,
    {},
    async () => {
      on(active)
      const { default: TotalsOnlyPage } = await cards.totals()
      await draw(() => <TotalsOnlyPage />)
    },
  ]),
  ...[shared('household_view'), null].map((active): Scene => [
    `a page of a profile shared as View only: ${active?.name ?? 'no name yet'}`,
    {},
    async () => {
      on(active)
      const { ReadOnlyPage, showReadOnlyNotice, ViewOnlyBanner } = await cards.gate()
      await draw(() => (
        <>
          <ViewOnlyBanner />
          <ReadOnlyPage what="WHAT-IT-IS" />
        </>
      ))
      showReadOnlyNotice()
    },
  ]),
]

const SCENES = [...HOUSEHOLD_SCENES, ...DANGER_SCENES, ...LOG_SCENES, ...OTHER_SCENES]
const play = (name: string) => playOf(SCENES, name)

/** What a person or the server wrote, and the names that are the same in every language. */
const THEIRS = [
  ...[LOW, MID, HIGH].map(({ name }) => name),
  ...PROFILES.map(({ name }) => name),
  ...HOUSEHOLDS.map(({ name }) => name),
  ...['Oak House', 'elm house', 'Everyday', 'Savings', 'Rent share', 'robin', 'WHAT-IT-IS'],
  ...['me@example.com', 'kim@example.com', 'sam@example.com', 'partner@example.com'],
  ...NOT_MOVED_YET,
  // The Worker's own words.
  VIEW_ONLY_REFUSAL,
  TOTALS_ONLY_WRITE_REFUSAL,
  // What the app wrote down, as it wrote it, and the device's own way to write an hour.
  ...['LOG-A', 'LOG-B', 'LOG-C', 'Net', '"status": 500', '"status":500'],
  ...['ERROR', 'AM', 'PM', NOW.toISOString()],
]

beforeAll(async () => {
  await Promise.all(Object.values(cards).map((load) => load()))
}, 120_000)

setTheStage({ now: NOW })
beforeEach(() => {
  for (const say of ['log', 'info', 'error', 'debug'] as const)
    vi.spyOn(console, say).mockImplementation(() => {})
  vi.stubGlobal('location', { hash: '', href: 'http://localhost/', reload: () => {} })
  setProfiles([])
  setCurrentProfile(null)
  browser.offers = ''
})

const messages = () => toasts().map(({ message }) => message)

describe('a sentence that was put together from pieces reads as it did', () => {
  it('names who owes whom, and who is in a household', async () => {
    await play('the household')
    expect(lines('[data-test-id="who-owes-whom-row"] span')).toContain('Studio owes Flat')
    expect(lines('[data-test-id="profile-visibility-1"] select:last-of-type option')).toEqual([
      'Private',
      'Totals only',
      'View only',
      'View and edit',
      'Elm House (with robin, User #7)',
      'Sea House (only you)',
    ])
    expect(stage().textContent).toContain('Invited by sam@example.com · Expires 1 Dec 2026')
    expect(lines(`${ELM} span`)).toEqual(
      expect.arrayContaining(['me@example.com (owner)', 'robin (admin)', 'User #7 (member)'])
    )
    expect(lines('[data-test-id="cross-transfer-history-row"] div div + div')).toEqual([
      '4 Nov 2026 · Borrowed · €40.00',
      '4 Nov 2026 · Reimbursement · €40.00',
      '4 Nov 2026 · Standard transfer · €40.00',
    ])
  })

  it('says a household name is taken', async () => {
    await play('the household, a new one with a name that is taken')
    expect(lines('[data-test-id="household-create-duplicate-error"]')).toEqual([
      'You already belong to a household named “elm house”. Choose a different name.',
    ])
  })

  it.each([
    ['the household, an invite accepted: 500', 'Could not accept invite'],
    ['the household, an invite declined: 500', 'Could not decline invite'],
    ['a reseed of one, done: {"reset":[1]}', 'Example Low Income has fresh sample data'],
    ['a reseed of all, done: {"reset":[1]}', 'The example profiles have fresh sample data'],
  ])('%s', async (scene, words) => {
    serverSays({})
    await play(scene)
    expect(messages()).toEqual([words])
  })

  const question = () => [
    ...lines('[data-test-id="danger-reseed-confirm"] [class*="danger-confirm-desc"]'),
    ...lines('[data-test-id="danger-reseed-confirm"] li'),
  ]
  it.each([
    [
      'a reseed of one example',
      [
        'Deletes everything in it and fills it with fresh sample data:',
        'Example Low Income, made 1 Jun 2026, 1 transaction',
        'Leaves Example Mid Income and Example High Income as they are.',
        'Keeps your own profiles as they are: Flat.',
        "This can't be undone.",
      ],
    ],
    [
      'a reseed of all three',
      [
        'Deletes everything in them and fills them with fresh sample data:',
        'Example Low Income, made 1 Jun 2026, 1 transaction',
        'Example Mid Income, made 1 Jun 2026, 2,431 transactions',
        'Example High Income, date not recorded, 2,431 transactions',
        'Keeps your own profiles as they are: Flat.',
        "This can't be undone.",
      ],
    ],
    [
      'a reseed with a second copy',
      [
        'Deletes everything in them and fills them with fresh sample data:',
        'Deletes this second copy of an example, with everything in it. Only "All example profiles" does this:',
        'Example Low Income, made 1 Jun 2026, 1 transaction',
        'Example Mid Income, made 1 Jun 2026, 2,431 transactions',
        'Example High Income, date not recorded, 2,431 transactions',
        'Brings back Example Mid Income.',
        'Example Low Income stays out: one of your profiles has that name.',
        'You have no profiles of your own yet, so nothing of yours is touched.',
        "This can't be undone.",
      ],
    ],
    [
      'a reseed with second copies',
      [
        'Deletes everything in it and fills it with fresh sample data:',
        'Deletes these second copies of an example, with everything in them. Only "All example profiles" does this:',
        'Example Low Income, made 1 Jun 2026, 1 transaction',
        'Example Mid Income, made 1 Jun 2026, 2,431 transactions',
        'Example High Income, date not recorded, 2,431 transactions',
        'Example Mid Income and Example High Income stay out: one of your profiles has that name.',
        'Keeps your own profiles as they are: Flat and Studio.',
        "This can't be undone.",
      ],
    ],
    [
      'a reseed with nothing to do',
      [
        '"Flat" is your own profile, so this reseeds the example profiles and keeps yours.',
        'There are no example profiles to reseed, and none can come back: your own profiles have their names. Nothing changes.',
      ],
    ],
  ])('says what is lost: %s', async (scene, words) => {
    await play(scene)
    expect(question()).toEqual(words)
  })

  it('says what each delete does, and that the last profile stays', async () => {
    await play('Danger Zone, the last profile')
    expect(
      lines('[class*="danger-zone-item-desc"]').map((line) => line.replace(/\s+/gu, ' '))
    ).toEqual([
      'Permanently delete every transaction in the profile Flat. The next import brings imported rows back. Budgets, categories and accounts stay.',
      'Remove your own categories and bring back the defaults for the profile Flat. Transactions will be preserved.',
      'Delete all transactions, budgets, loans, and categories for the profile Flat. The profile itself will be kept.',
      'Permanently delete the profile Flat and all its data. You will be switched to another profile if one exists. (Cannot delete the last remaining profile)',
      'Permanently delete all transactions, budgets, goals, loans, bills, housing expenses, and accounts across all profiles. This action cannot be undone.',
    ])
  })

  it('asks which examples to reseed', async () => {
    await play('a reseed of one example')
    expect(lines('label:has(input)')).toEqual(['Only Example Low Income', 'All example profiles'])
  })

  const LIFT = 'use Import again under Deleted rows your imports skip, on the Import page.'
  it.each([
    [1, 0, 'It was typed in the app, so nothing about it is kept.'],
    [3, 0, 'They were typed in the app, so nothing about them is kept.'],
    [1, 1, `The next import skips this row. To let it import again, ${LIFT}`],
    [3, 3, `The next import skips these 3 rows. To let them import again, ${LIFT}`],
    [3, 1, `The next import skips the imported one. To let it import again, ${LIFT}`],
    [3, 2, `The next import skips the 2 imported ones. To let them import again, ${LIFT}`],
  ])('of %i transactions to delete, %i imported', (count, imported, words) => {
    expect(transactionDeleteLine(count, imported)).toBe(words)
  })

  it.each([
    [
      'an iPhone',
      ['To install on iPhone or iPad, open the Share menu and choose Add to Home Screen.'],
    ],
    [
      'an iPhone, with a backup',
      [
        'Back up your data.',
        'Open the Share menu  and choose Add to Home Screen.',
        'Open Token Circles from the Home Screen and restore the backup in Settings, Data.',
      ],
    ],
    [
      'Android',
      [
        "To install on this device, open your browser's menu and choose Add to Home screen or Install app.",
      ],
    ],
  ])('says how to put the app on %s', async (where, words) => {
    await play(`an app to install on ${where}`)
    expect(lines('p, li > span:nth-child(2)')).toEqual(words)
  })

  it('counts the lines of the log', async () => {
    await play('the log, copied: works')
    expect(stage().textContent).toContain('Showing 3 of 3 logs')
  })

  it.each([
    ['Totals only: Cabin', 'Totals only for Cabin'],
    ['Totals only: no name yet', 'Totals only for this profile'],
    ['View only: Cabin', 'View only for Cabin'],
    ['View only: no name yet', 'View only for this profile'],
  ])('names the profile shared as %s', async (scene, words) => {
    await play(`a page of a profile shared as ${scene}`)
    expect(lines('h2')).toEqual([words])
  })
})

noPlainWordIsLeft(SCENES, THEIRS)

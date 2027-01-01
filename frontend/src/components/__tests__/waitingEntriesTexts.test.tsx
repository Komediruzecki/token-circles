/**
 * What waits on this device, and the example data: each sentence in English, and no plain word left in
 * the test language. What a press does is held by WaitingEntriesDialog.test.tsx and
 * ExampleDataBanner.refresh.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../shared/dateFormat'
import {
  byId,
  controls,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { confirmRequests } from '../../core/confirmStore'
import * as queue from '../../core/entryQueue'
import { toasts } from '../../core/toastStore'
import type { Scene } from '../../__tests__/scenes'

const storage = vi.hoisted(() => ({ stale: false, edits: [] as string[] }))
const line = vi.hoisted(() => ({ connection: 'online' }))
vi.mock('../../core/connectivity', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  connection: () => line.connection,
}))
vi.mock('../../core/storage/idb', () => ({
  exampleDataStale: async () => storage.stale,
  exampleEdits: async () => storage.edits,
  // Still at it: the page reloads once it is through.
  refreshExampleProfiles: () => new Promise(() => {}),
}))

const ACCOUNT = 'account-12'
const FLAT = { id: 1, name: 'Flat', is_owner: true }
const ATTIC = { id: 3, name: 'Attic', is_owner: true }
const STUDIO = { id: 2, name: 'Studio', is_owner: false, visibility: 'household_summary' }
const REASON = 'THE-REASON.'

const entry = (key: string, extra: object = {}) => ({
  key,
  profileId: 1,
  madeAt: Number(key),
  body: {
    description: 'Bakery',
    amount: 23.5,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: 7,
    currency: 'EUR',
    amount_local: 23.5,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    account_id: 3,
  },
  ...extra,
})

const waits = (
  name: string,
  entries: readonly ReturnType<typeof entry>[],
  {
    online = true,
    here = FLAT,
    act = async () => {},
  }: {
    online?: boolean
    here?: typeof FLAT | typeof ATTIC | typeof STUDIO
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  {},
  async () => {
    setProfiles([FLAT, ATTIC, STUDIO] as never)
    setCurrentProfile(here as never)
    line.connection = online ? 'online' : 'offline'
    for (const each of entries)
      localStorage.setItem(queue.entryItem(ACCOUNT, each.key), JSON.stringify(each))
    queue.setEntryQueueOwner(ACCOUNT)
    queue.openWaitingEntries()
    const { default: WaitingEntriesDialog } = await import('../WaitingEntriesDialog')
    await draw(() => <WaitingEntriesDialog />)
    await act()
  },
]
const REFUSED = entry('1', { refused: REASON })
const BLOCKED = entry('2', { refused: REASON, profileBlocked: true })
const fix = () => press('waiting-entry-fix')

const WAITS: readonly Scene[] = [
  waits('nothing', []),
  waits('one, online', [entry('1')]),
  waits('one, offline', [entry('1')], { online: false }),
  waits('two refused', [REFUSED, BLOCKED]),
  waits('one of a profile that is gone', [entry('1', { profileId: 9 })]),
  waits('one to drop', [entry('1')], { act: () => press('waiting-entry-drop') }),
  waits('one its profile refuses, to fix', [BLOCKED], { here: ATTIC, act: fix }),
  waits('one of a profile that is gone, to fix', [entry('1', { profileId: 9, refused: REASON })], {
    act: fix,
  }),
  waits('one to fix with nowhere to put it', [BLOCKED], { here: STUDIO, act: fix }),
]

const example = (
  name: string,
  variant: 'bar' | 'strip',
  {
    stale = false,
    edits = [],
    own = false,
    act = async () => {},
  }: {
    stale?: boolean
    edits?: string[]
    own?: boolean
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  {},
  async () => {
    storage.stale = stale
    storage.edits = edits
    const shown = { id: 5, name: 'Example Mid Income', is_owner: true }
    setCurrentProfile(shown as never)
    setProfiles((own ? [shown, { id: 6, name: 'Example Space' }] : [shown]) as never)
    const { ExampleDataBanner } = await import('../ExampleDataBanner')
    await draw(() => (
      <ExampleDataBanner
        selectProfiles={() => {}}
        serverMode={false}
        onSignIn={() => {}}
        variant={variant}
      />
    ))
    await act()
  },
]
const refresh = async () => {
  byId('example-data-refresh').click()
  await settle()
}
const EXAMPLES: readonly Scene[] = [
  example('the example', 'bar'),
  example('an older example', 'bar', { stale: true }),
  example('an older example, being refreshed', 'bar', { stale: true, act: refresh }),
  // The kinds of change come from the storage in the browser, which words them (exampleEdits).
  example('an older example that was changed, to refresh', 'bar', {
    stale: true,
    edits: ['A-CHANGE', 'B-CHANGE', 'C-CHANGE'],
    act: refresh,
  }),
  example('the example beside an own profile', 'bar', { own: true }),
  example('the example on a phone, beside an own profile', 'strip', {
    own: true,
    act: () => press('example-data-toggle'),
  }),
  example('the example on a phone', 'strip', { act: () => press('example-data-toggle') }),
  example('an older example on a phone', 'strip', {
    stale: true,
    act: () => press('example-data-toggle'),
  }),
]

const SCENES: readonly Scene[] = [...WAITS, ...EXAMPLES]
/** The question on the screen: its title, its paragraphs, and what yes and no say. */
const asked = () => {
  const [request] = confirmRequests()
  return [request.title, request.message, request.confirmText, request.cancelText]
}

setTheStage({ now: new Date('2026-12-25T09:00:00') })
beforeEach(() => {
  queue.__resetEntryQueueForTest()
})
afterEach(() => {
  queue.__resetEntryQueueForTest()
  setProfiles([])
  setCurrentProfile(null)
  line.connection = 'online'
  window.location.hash = ''
})

describe('entries that wait, word for word', () => {
  const status = () =>
    lines('[data-test-id="waiting-entry-status"]').map((each) => each.split(' · '))
  const lead = () => lines('[data-test-id="waiting-entries"] p')[0]

  it('nothing', async () => {
    await play(SCENES, 'nothing')
    expect(words()).toEqual([
      'Entries waiting',
      'Close',
      'Nothing is waiting. Every entry is in your account.',
    ])
  })

  it.each([
    ['one, online', 'Flat', 'Waiting to be sent'],
    ['one, offline', 'Flat', 'Waiting for a connection'],
    ['one of a profile that is gone', 'A profile you no longer have', 'Waiting to be sent'],
  ])('%s', async (scene, profile, why) => {
    await play(SCENES, scene)
    expect(lead()).toBe('They go to your account once Token Circles answers, oldest first.')
    expect(status()).toEqual([[profile, formatDate('2026-12-18'), why]])
    expect(controls()).toEqual(['Close', 'Drop'])
  })

  it('two refused', async () => {
    await play(SCENES, 'two refused')
    expect(lead()).toBe(
      "Fix or drop the ones Token Circles didn't take. The rest go to your account once it answers, oldest first."
    )
    expect(status()).toEqual([
      ['Flat', formatDate('2026-12-18'), 'Not saved: THE-REASON.'],
      ['Flat', formatDate('2026-12-18'), "Can't save it there: THE-REASON."],
    ])
    expect(controls()).toEqual(['Close', 'Fix', 'Drop', 'Fix', 'Drop'])
  })

  it.each([
    [
      'one to drop',
      [
        'Drop this entry?',
        'It never reached your account, so dropping it deletes it for good.',
        'Drop entry',
        'Keep it',
      ],
    ],
    [
      'one its profile refuses, to fix',
      [
        'Save it in another profile?',
        [
          "Flat can't take this entry any more.",
          'Save it in Attic instead? You pick its category and account there.',
        ],
        'Fix it in Attic',
        'Keep it waiting',
      ],
    ],
    [
      'one of a profile that is gone, to fix',
      [
        'Save it in another profile?',
        [
          "The profile it was made in can't take this entry any more.",
          'Save it in Flat instead? You pick its category and account there.',
        ],
        'Fix it in Flat',
        'Keep it waiting',
      ],
    ],
  ])('what is asked: %s', async (scene, question) => {
    await play(SCENES, scene)
    expect(asked()).toEqual(question)
  })

  it('one to fix with nowhere to put it', async () => {
    await play(SCENES, 'one to fix with nowhere to put it')
    expect(confirmRequests()).toEqual([])
    expect(toasts().map(({ type, message }) => [type, message])).toEqual([
      ['warning', 'Open a profile you can add entries to, then fix this one there.'],
    ])
  })
})

describe('the example data, word for word', () => {
  it.each([
    [
      'the example beside an own profile',
      [
        'Showing example data.',
        'Create a free account to get started.',
        'Sign in',
        'Create account',
      ],
    ],
    [
      'the example on a phone, beside an own profile',
      [
        'Example data',
        'Example data',
        'This is example data, made up so you can try every page. Create an account to start on your own.',
        'Create account',
        'Sign in',
      ],
    ],
    [
      'the example',
      ['Showing example data.', 'Sign in', 'Create account', 'Start with no account'],
    ],
    [
      'an older example',
      [
        'Showing example data.',
        'Newer example data is ready.',
        'Sign in',
        'Refresh example data',
        'Create account',
        'Start with no account',
      ],
    ],
    [
      'an older example, being refreshed',
      [
        'Showing example data.',
        'Newer example data is ready.',
        'Sign in',
        'Refreshing…',
        'Create account',
        'Start with no account',
      ],
    ],
    [
      'the example on a phone',
      [
        'Example data',
        'Example data',
        'This is example data, made up so you can try every page.',
        'Start with no account',
        'Create account',
        'Sign in',
      ],
    ],
    [
      'an older example on a phone',
      [
        'Example data, newer data ready',
        'Example data',
        'This is example data, made up so you can try every page.',
        'Newer example data is ready.',
        'Refresh example data',
        'Start with no account',
        'Create account',
        'Sign in',
      ],
    ],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    expect(words(one('[data-test-id="example-data-banner"]'))).toEqual(all)
  })

  it('asks before a changed example starts over, and names what goes', async () => {
    await play(SCENES, 'an older example that was changed, to refresh')
    expect(asked().slice(0, 3)).toEqual([
      'Refresh the example data?',
      [
        'The three example profiles start over with fresh data, dated to today. Your changes to them go too: A-CHANGE, B-CHANGE and C-CHANGE.',
        'Your own profiles stay as they are.',
      ],
      'Refresh',
    ])
  })
})

// What the person typed, the Worker's own words, and the names of the kinds above.
noPlainWordIsLeft(SCENES, [
  'Flat',
  'Attic',
  'Studio',
  'Bakery',
  'EUR',
  REASON,
  'Example Mid Income',
  'A-CHANGE',
  'B-CHANGE',
  'C-CHANGE',
])

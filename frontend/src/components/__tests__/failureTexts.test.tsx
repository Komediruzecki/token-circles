/**
 * What the app says about itself: while it starts, when a request, a page or a card failed, when a
 * part of it broke, when the connection went, and while a new version takes over. Each is brought to
 * every state (__tests__/scenes.tsx), and in the test language no plain word is left in any.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GENERIC_ERROR } from '../../../../shared/genericError'
import {
  byId,
  clipboard,
  draw,
  holdTime,
  later,
  lines,
  noPlainWordIsLeft,
  play as playOf,
  press,
  pressButton,
  setTheStage,
  settle,
  stage,
} from '../../__tests__/scenes'
import {
  ApiError,
  networkError,
  RequestTimeoutError,
  statusMessage,
  STORAGE_RELEASED_EVENT,
  WriteUnconfirmedError,
} from '../../core/apiError'
import { displayVersion } from '../../core/appVersion'
import {
  __resetConnectivityForTest,
  __setConnectivityForTest,
  installConnectivity,
  noteServerTrouble,
} from '../../core/connectivity'
import { __setCrashCauseSeamsForTest } from '../../core/crashCause'
import { __resetEntryQueueForTest, entryItem, setEntryQueueOwner } from '../../core/entryQueue'
import { cardFailure, describeFailure, failureFollowUp } from '../../core/loadFailure'
import {
  announceConnectionReleased,
  announceUpgradeBlocked,
} from '../../core/storage/connectionNotices'
import { StorageBlockedError } from '../../core/storage/storageTrouble'
import { addToast, removeToast, toasts } from '../../core/toastStore'
import { resetUpdateReloadForTests, startUpdateReload } from '../../core/updateReload'
import { trackWrite } from '../../core/writesInFlight'
import ConnectionNotice from '../ConnectionNotice'
import { CRASH_STUCK_AFTER_MS, ErrorBoundary } from '../ErrorBoundary'
import { RailFailed } from '../OrbitRail/RailFailed'
import { resetRailStateForTests, setRailPinned } from '../OrbitRail/railState'
import {
  BootFailure,
  OrbitBootScreen,
  OrbitSpinner,
  ReleasedNotice,
  STILL_LOADING_MS,
} from '../OrbitSpinner'
import PageFailure from '../PageFailure'
import ToastContainer from '../ToastContainer'
import UpdatingOverlay from '../UpdatingOverlay'
import { WidgetFailure } from '../WidgetBoundary'
import type { Scene } from '../../__tests__/scenes'
import type * as appVersion from '../../core/appVersion'
import type { NoticeContext } from '../ConnectionNotice'

const kit = vi.hoisted(() => ({ reload: (): Promise<unknown> => Promise.resolve() }))
vi.mock('@pwa-kit', async (original) => ({
  ...(await original<object>()),
  reloadToLatest: async () => kit.reload(),
}))
const server = vi.hoisted(() => ({ version: null as string | null }))
vi.mock('../../core/appVersion', async (original) => ({
  ...(await original<typeof appVersion>()),
  serverVersion: () => server.version,
}))

const NOW = new Date('2026-11-19T12:00:00Z')
const never = () => new Promise<never>(() => {})

// ── A failure, and every place that says one ─────────────────────────

const waitFor = (seconds: number) =>
  Object.assign(new ApiError(429, 'ITS-WORDS'), { retryAfter: seconds })
const wentOffline = () => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
  return networkError()
}
const FAILURES: readonly (readonly [name: string, error: () => unknown])[] = [
  ['no connection', wentOffline],
  ['no answer', () => networkError()],
  ['no answer in time', () => new RequestTimeoutError()],
  ['a change nobody confirmed', () => new WriteUnconfirmedError()],
  ['a change nobody confirmed, that counts once', () => new WriteUnconfirmedError(undefined, true)],
  ['a wait of 42 seconds', () => waitFor(42)],
  ['a wait of 10 minutes', () => waitFor(600)],
  ...[400, 401, 403, 404, 409, 413, 500, 503].map(
    (status) => [`status ${status}`, () => new ApiError(status, 'ITS-WORDS')] as const
  ),
  ...(['blocked', 'released', 'stalled', 'unfinished'] as const).map(
    (reason) =>
      [`the data on this device: ${reason}`, () => new StorageBlockedError(reason)] as const
  ),
  ['an answer that is no JSON', () => new SyntaxError('ITS-WORDS')],
  ['a bug', () => new TypeError('ITS-WORDS')],
]

const FAILURE_SCENES = FAILURES.map(([name, make]): Scene => [
  `${name}, wherever it is said`,
  {},
  async () => {
    const error = make()
    await draw(() => (
      <>
        <PageFailure error={error} onRetry={() => {}} />
        <WidgetFailure id="card" title="THE-CARD" error={error} onRetry={() => {}} />
        <BootFailure
          error={error}
          onRetry={() => {}}
          onSignOut={() => {}}
          onOpenAnyway={() => {}}
        />
        <p>{failureFollowUp(describeFailure(error))}</p>
        <p>{cardFailure(error)}</p>
        <p>{error instanceof ApiError ? error.message : ''}</p>
        <p>{error instanceof ApiError ? statusMessage(error.status) : ''}</p>
      </>
    ))
  },
])

// ── Starting ─────────────────────────────────────────────────────────

const START_SCENES: readonly Scene[] = [
  ['a spinner', {}, () => draw(() => <OrbitSpinner />)],
  ...[undefined, 'WHAT-IT-WAITS-FOR'].map((waiting): Scene => [
    `the boot screen, slow, waiting for ${waiting}`,
    {},
    async () => {
      holdTime()
      await draw(() => <OrbitBootScreen waiting={waiting} />)
      await later(STILL_LOADING_MS)
    },
  ]),
  [
    'the boot screen, at an upgrade',
    {},
    () => draw(() => <OrbitBootScreen now waiting="THE-UPGRADE" />),
  ],
  [
    'the boot screen, trying again after a wait',
    {},
    async () => {
      holdTime()
      await draw(() => <BootFailure error={waitFor(2)} onRetry={() => {}} />)
      await later(2000)
    },
  ],
  ...['reset', 'upgrade'].map((detail): Scene => [
    `the data taken by another tab: ${detail}`,
    {},
    async () => {
      await draw(() => <ReleasedNotice />)
      window.dispatchEvent(new CustomEvent(STORAGE_RELEASED_EVENT, { detail, cancelable: true }))
    },
  ]),
  ...(['upgrade', 'reset', 'examples'] as const).map((why): Scene => [
    `a notice from another tab: ${why}`,
    {},
    async () => {
      await draw(() => <ToastContainer />)
      announceConnectionReleased(why)
    },
  ]),
  [
    'an upgrade another tab holds up',
    {},
    async () => {
      await draw(() => <ToastContainer />)
      announceUpgradeBlocked()
    },
  ],
]

// ── A part that broke ────────────────────────────────────────────────

const GONE = 'Failed to fetch dynamically imported module: https://x.test/assets/Page-a1.js'

/** The app with a part in it that throws, once the origin has answered for its file. */
async function crash(error: Error, file: number | 'nothing' | 'waits' = 404, online = true) {
  connected({ online, answers: online && file !== 'nothing' })
  __setCrashCauseSeamsForTest({
    online: () => online,
    head: () =>
      file === 'waits'
        ? never()
        : typeof file === 'number'
          ? Promise.resolve(new Response(null, { status: file }))
          : Promise.reject(new TypeError('Failed to fetch')),
  })
  const Breaks = () => {
    throw error
  }
  await draw(() => (
    <ErrorBoundary>
      <Breaks />
    </ErrorBoundary>
  ))
}
const bug = () => new Error('ITS-WORDS')
const lostPart = () => new TypeError(GONE)
/** The report is for the person who reads it on GitHub, so it is in English. */
const withoutTheReport = () => {
  byId('crash-details').remove()
}

const CRASH_SCENES: readonly Scene[] = [
  ['a bug', {}, () => crash(bug())],
  ['a request that threw', {}, () => crash(networkError())],
  ['a part that is not here, being asked about', {}, () => crash(lostPart(), 'waits')],
  ['a part that is not here, offline', {}, () => crash(lostPart(), 'nothing', false)],
  ['a part that is not here, and no answer', {}, () => crash(lostPart(), 'nothing')],
  ['a part a new version replaced', {}, () => crash(lostPart(), 404)],
  ['a part that is there after all', {}, () => crash(lostPart(), 200)],
  [
    'a crash, reloading, and still here after a while',
    {},
    async () => {
      holdTime()
      await crash(bug())
      let reloaded = () => {}
      kit.reload = () => new Promise<void>((done) => (reloaded = done))
      await press('crash-reload')
      const reloading = byId('crash-modal').cloneNode(true)
      reloaded()
      await settle()
      await later(CRASH_STUCK_AFTER_MS)
      stage().append(reloading)
    },
  ],
  [
    'a crash, clearing the cache',
    {},
    async () => {
      await crash(bug())
      vi.stubGlobal('caches', { keys: never })
      await press('crash-clear-cache')
    },
  ],
  ...(['works', 'refused'] as const).map((how): Scene => [
    `a crash, its details copied: ${how}`,
    {},
    async () => {
      await crash(bug())
      clipboard(how)
      await press('crash-copy-details')
      if (how === 'works') await press('crash-details-toggle')
      withoutTheReport()
    },
  ]),
  ...(['open', 'rail', 'captioned'] as const).flatMap((rail) =>
    [true, false].map((online): Scene => [
      `the menu that did not load: ${rail}, ${online ? 'online' : 'offline'}`,
      {},
      async () => {
        connected({ online, answers: online })
        kit.reload = never
        if (rail === 'captioned') {
          vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === '(max-width: 1023px)',
            addEventListener: () => {},
            removeEventListener: () => {},
          }))
        } else setRailPinned(rail === 'open')
        await draw(() => <RailFailed />)
        await pressButton('[data-test-id="rail-failed"]')
      },
    ])
  ),
]

// ── The connection, and a new version ────────────────────────────────

const connection = { online: true, answers: true }

function connected(next: typeof connection) {
  Object.assign(connection, next)
  window.dispatchEvent(new Event(next.online ? 'online' : 'offline'))
}

async function notice(where: NoticeContext, state: Partial<typeof connection> | 'failing') {
  await draw(() => <ConnectionNotice where={where} />)
  if (state === 'failing') noteServerTrouble(true)
  else connected({ online: true, answers: true, ...state })
  await settle()
}

function hold(...refused: (string | undefined)[]) {
  refused.forEach((why, at) => {
    const key = `k-${at}`
    const entry = {
      key,
      profileId: 1,
      madeAt: at,
      body: { description: 'Market run', amount: 5, date: '2026-12-18', currency: 'EUR' },
      ...(why === undefined ? {} : { refused: why }),
    }
    localStorage.setItem(entryItem('account-12', key), JSON.stringify(entry))
  })
  setEntryQueueOwner('account-12')
}
const update = (online: boolean) => {
  startUpdateReload({
    online: () => online,
    reloadToLatest: never,
    plainReload: () => {},
    whenOnline: never,
  })
}

const CONNECTION_SCENES: readonly Scene[] = [
  ...(['account', 'sign-in', 'device'] as const).flatMap((where) =>
    ([{ online: false }, { answers: false }, 'failing'] as const).map((state): Scene => [
      `the connection line for ${where}: ${JSON.stringify(state)}`,
      {},
      () => notice(where, state),
    ])
  ),
  [
    'the connection line, back online',
    {},
    async () => {
      await notice('account', { online: false })
      connected({ online: true, answers: true })
    },
  ],
  [
    'the connection line, a change still on its way',
    {},
    async () => {
      const write = trackWrite()
      settled.push(write.done)
      write.slowNow()
      await notice('account', {})
    },
  ],
  ...[[undefined], ['no'], [undefined, 'no'], [undefined, 'no', 'no']].map((entries): Scene => [
    `the connection line, with ${entries.length} waiting and ${entries.filter(Boolean).length} refused`,
    {},
    async () => {
      hold(...entries)
      await notice('account', {})
    },
  ]),
  ...[null, '9.9.9'].flatMap((version) =>
    ([0, 5000, 'offline', 'stuck'] as const).map((state): Scene => [
      `the update to ${version ?? 'a version it does not know'}: ${state}`,
      {},
      async () => {
        holdTime()
        server.version = version
        await draw(() => <UpdatingOverlay />)
        update(state !== 'offline')
        await later(state === 'stuck' ? 20_000 : state === 'offline' ? 0 : state)
      },
    ])
  ),
  [
    'a notice in its corner',
    {},
    async () => {
      await draw(() => <ToastContainer />)
      addToast('THE-NOTICE', 'info')
    },
  ],
]

const SCENES = [...FAILURE_SCENES, ...START_SCENES, ...CRASH_SCENES, ...CONNECTION_SCENES]
const play = (name: string) => playOf(SCENES, name)

/** What another part says, and the names that are the same in every language. */
const THEIRS = [
  'Token Circles',
  displayVersion(),
  ...['ITS-WORDS', 'THE-CARD', 'WHAT-IT-WAITS-FOR', 'THE-UPGRADE', 'THE-NOTICE'],
]

const settled: (() => void)[] = []

setTheStage({ now: NOW })
beforeEach(() => {
  for (const say of ['log', 'info', 'error', 'debug'] as const)
    vi.spyOn(console, say).mockImplementation(() => {})
  kit.reload = never
  server.version = null
  sessionStorage.clear()
  __resetConnectivityForTest()
  Object.assign(connection, { online: true, answers: true })
  __setConnectivityForTest({
    online: () => connection.online,
    probe: async () => connection.answers,
  })
  installConnectivity()
})
afterEach(() => {
  for (const done of settled.splice(0)) done()
  for (const toast of toasts()) removeToast(toast.id)
  __setCrashCauseSeamsForTest({})
  __resetConnectivityForTest()
  __resetEntryQueueForTest()
  resetRailStateForTests()
  resetUpdateReloadForTests()
})

describe('a sentence that was put together from pieces reads as it did', () => {
  it.each([
    ['account', 'offline', "You're offline. Connect to the internet to reach your account."],
    ['sign-in', 'offline', "You're offline. Connect to the internet to sign in."],
    ['device', 'offline', "You're offline. Your data on this device still works."],
    [
      'account',
      'unreachable',
      "Can't reach Token Circles. Check your connection to reach your account.",
    ],
    ['sign-in', 'unreachable', "Can't reach Token Circles. Check your connection to sign in."],
    ['device', 'unreachable', "Can't reach Token Circles. Your data on this device still works."],
  ] as const)('the connection line for %s: %s', async (where, state, words) => {
    await notice(where, state === 'offline' ? { online: false } : { answers: false })
    expect(lines('[data-test-id="connection-notice"]')).toEqual([words])
  })

  it.each([
    [[undefined], '1 entry waiting'],
    [[undefined, undefined], '2 entries waiting'],
    [[undefined, 'no'], '2 entries waiting, 1 needs a fix'],
    [['no', 'no', undefined], '3 entries waiting, 2 need a fix'],
  ])('the entries that wait: %j', async (entries, words) => {
    hold(...entries)
    await notice('account', {})
    expect(lines('[data-test-id="entries-waiting"]')).toEqual([words])
  })

  it('the version, beside the link to report a crash', async () => {
    await play('a bug')
    expect(stage().textContent).toContain(`Version: ${displayVersion()} · Report on GitHub`)
  })

  it.each([
    [42, 'Too many requests just now. Try again in 42 seconds.'],
    [90, 'Too many requests just now. Try again in 90 seconds.'],
    [91, 'Too many requests just now. Try again in about 2 minutes.'],
    [600, 'Too many requests just now. Try again in about 10 minutes.'],
  ])('a wait of %i seconds', (seconds, words) => {
    expect(describeFailure(waitFor(seconds)).message).toBe(words)
  })

  it('the wait on the boot screen, counting down', async () => {
    holdTime()
    await draw(() => <BootFailure error={waitFor(2)} onRetry={() => {}} />)
    const said = () => lines('[data-test-id="boot-failure"] p')
    expect(said()).toEqual([
      'Token Circles asked to wait. Trying again in 2 seconds.',
      'Token Circles asked to wait. It tries again by itself in 2 seconds.',
    ])
    await later(1000)
    expect(said()[0]).toBe('Token Circles asked to wait. Trying again in 1 second.')
  })

  it.each([
    [
      '9.9.9',
      'Switching to v9.9.9. This takes a few seconds.',
      "Token Circles needs a connection to fetch v9.9.9. It carries on by itself once you're back online.",
      'Close every Token Circles tab or the installed app, then open it again. It starts on v9.9.9.',
    ],
    [
      null,
      'Switching to the new version. This takes a few seconds.',
      "Token Circles needs a connection to fetch the new version. It carries on by itself once you're back online.",
      'Close every Token Circles tab or the installed app, then open it again. It starts on the new version.',
    ],
  ])('the update to %s', async (version, switching, offline, stuck) => {
    holdTime()
    server.version = version
    await draw(() => <UpdatingOverlay />)
    update(true)
    expect(lines('#update-progress-detail')).toEqual([switching])
    await later(20_000)
    expect(lines('#update-failed-detail')).toEqual([stuck])
    resetUpdateReloadForTests()
    update(false)
    expect(lines('#update-failed-detail')).toEqual([offline])
  })
})

it('counts one second as one', () => {
  expect(describeFailure(waitFor(1)).message).toBe(
    'Too many requests just now. Try again in 1 second.'
  )
})

it('says for a failure of its own what the server says for one', () => {
  expect(statusMessage(500)).toBe(GENERIC_ERROR)
})

noPlainWordIsLeft(SCENES, THEIRS)

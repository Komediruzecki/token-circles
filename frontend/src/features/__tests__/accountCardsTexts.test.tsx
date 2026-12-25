/**
 * The cards Settings takes from other folders: the second step of signing in, passkeys, devices, API
 * tokens, the plans, deleting the account, contacting support. Each is brought to every state a person
 * can bring it to, with the questions and messages on the way.
 *
 * What was put together from pieces reads as it did. And in the test language no plain word is left:
 * one written into the page would stay English in every language (__tests__/unmovedTexts.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GENERIC_ERROR } from '../../../../shared/genericError'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../../core/language'
import { removeToast, toasts } from '../../core/toastStore'
import type { Component, JSX } from 'solid-js'

/** What the server answers, by method and path: a body, a refusal's status, or no answer at all. */
type Answer = object | number | 'offline'
const server = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }))

const answer = (method: string, url: string): Response => {
  const said = server.answers[`${method} ${url}`] as Answer | undefined
  if (said === 'offline') throw new TypeError('Failed to fetch')
  const [body, status] = typeof said === 'number' ? [{}, said] : [said ?? {}, 200]
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

vi.mock('../../core/apiFetch', () => ({
  API_ORIGIN: 'https://api.example.test',
  apiFetch: vi.fn(async (url: string, init?: RequestInit) => answer(init?.method ?? 'GET', url)),
}))
vi.mock('../../core/passkeyNudge', () => ({
  consumePasskeyNudge: () => true,
  passkeysSupported: () => true,
}))

const NOW = new Date('2026-11-19T12:00:00Z')

const DEVICES = [
  ['Chrome on Linux', 'google', '2026-11-19 11:59:30', true],
  ['Safari on iPhone', 'email', '2026-11-19 11:59:00', false],
  ['Firefox on Windows', 'passkey', '2026-11-19 11:30:00', false],
  ['Safari on iPad', 'password', '2026-11-19 11:00:00', false],
  ['Chrome on Android', 'password', '2026-11-19 09:00:00', false],
  ['Edge on Windows', 'password', '2026-11-18 12:00:00', false],
  ['Safari on Mac', 'password', '2026-11-16 12:00:00', false],
  ['Opera on Linux', 'password', '2026-10-01 12:00:00', false],
  ['Samsung on Android', 'password', 'no date', false],
].map(([device, provider, last_seen_at, current], id) => ({
  id: `device-${id}`,
  device,
  provider,
  last_seen_at,
  current,
  ip: '203.0.113.7',
}))

const token = (id: number, more: object) => ({
  id: `token-${id}`,
  hint: `1a2b3c4${id}`,
  scopes: ['read', 'write', 'import'],
  default_profile_id: 1,
  created_at: '2026-11-01 10:00:00',
  last_used_at: null,
  expires_at: null,
  revoked_at: null,
  ...more,
})
const TOKENS = [
  token(1, { name: 'Laptop' }),
  token(2, { name: 'Phone', last_used_at: '2026-11-12 10:00:00', default_profile_id: null }),
  token(3, { name: 'Old', revoked_at: '2026-11-02 10:00:00', default_profile_id: 9 }),
]

const plan = (id: string, name: string, price: number, limit: number | null, has = true) => ({
  id,
  name,
  monthlyPriceUsd: price,
  annualPriceUsd: price * 10,
  limits: {
    profiles: limit,
    remindersPerMonth: limit === null ? null : limit * 100,
    receiptsPerProfile: limit === null ? null : limit * 1000,
    receiptMaxMb: 5,
    apiTokens: limit,
  },
  features: {
    cloudSync: has,
    emailReminders: has,
    receipts: has,
    advancedReports: has,
    apiAccess: has,
    automatedImports: has,
    prioritySupport: has,
  },
})
const PLANS = {
  plans: [
    plan('free', 'Free', 0, 1, false),
    plan('basic', 'Basic', 3, 1),
    plan('advanced', 'Advanced', 6, 5),
    plan('ultimate', 'Ultimate', 10, null),
  ],
  notices: { beta: 'BETA-NOTE', fairUse: 'FAIR-NOTE' },
}

let host: HTMLDivElement
let disposals: (() => void)[] = []
const files: Blob[] = []
/** The language each request past apiFetch named, null for none. */
const asked: (string | null)[] = []

const cards = {
  twofa: () => import('../../components/TwofaSettings'),
  passkeys: () => import('../../components/PasskeySettings'),
  devices: () => import('../../components/SignedInDevices'),
  deletion: () => import('../../components/AccountDeletion'),
  tokens: () => import('../ApiAccess'),
  support: () => import('../../components/SupportContact'),
  legal: () => import('../../components/LegalLinks'),
  resend: async () => ({
    default: (await import('../../components/ResendVerification')).ResendVerification,
  }),
  nudge: () => import('../../components/PasskeyNudge'),
  profile: () => import('../../components/ProfileModal'),
}

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((done) => setTimeout(done, 0))
}

/** The language the page changes to once a card is drawn, null to stay in the one it opened in. */
let turnsTo: 'en-XA' | null = null

async function draw(card: () => JSX.Element) {
  const { default: ConfirmDialog } = await import('../../components/ConfirmDialog')
  disposals.push(
    render(card, host),
    render(() => <ConfirmDialog />, host)
  )
  await settle()
  if (turnsTo === null) return
  for (const toast of toasts()) removeToast(toast.id)
  await openLanguage(turnsTo)
}

async function open(name: keyof typeof cards) {
  const { default: Card } = (await cards[name]()) as {
    default: Component<{ onClose: () => void; onSuccess: () => void }>
  }
  await draw(() => <Card onClose={() => {}} onSuccess={() => {}} />)
}

interface PlansAt {
  on?: string
  interval?: 'monthly' | 'annual' | null
  comped?: boolean
  busy?: string | null
  configured?: boolean
}

async function openPlans(at: PlansAt = {}) {
  const { default: BillingPlans } = await import('../../components/BillingPlans')
  await draw(() => (
    <BillingPlans
      currentPlan={() => at.on ?? 'free'}
      currentInterval={() => at.interval ?? null}
      comped={() => at.comped ?? false}
      configured={() => at.configured ?? true}
      availablePlans={() => ['basic', 'advanced']}
      busyKey={() => at.busy ?? null}
      onUpgrade={() => {}}
      onManage={() => {}}
    />
  ))
}

const one = (selector: string) => document.body.querySelector<HTMLElement>(selector)!
const byId = (id: string) => one(`[data-test-id="${id}"]`)

async function press(id: string, at = 0) {
  document.body.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)[at].click()
  await settle()
}

async function pressButton(selector: string, at = 0) {
  document.body.querySelectorAll<HTMLElement>(`${selector} button`)[at].click()
  await settle()
}

async function type(selector: string, value: string) {
  const field = one(selector) as HTMLInputElement
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}
/** Answers the question on the screen with yes: a red one takes no tap at once, but a key it does. */
const agree = () => press('confirm-accept')

/** Everything a scene has said: what is on the page, with each tip opened, and every message. */
async function said(): Promise<HTMLElement> {
  for (const tip of document.body.querySelectorAll<HTMLElement>('[data-test-id$="-info"]')) {
    tip.click()
    await settle()
    host.append(document.querySelector('[role="tooltip"]')!.cloneNode(true))
  }
  for (const { message } of toasts())
    host.append(Object.assign(document.createElement('p'), { textContent: message }))
  for (const file of files)
    host.append(Object.assign(document.createElement('pre'), { textContent: await file.text() }))
  return document.body
}

const passkey = (create: () => Promise<unknown>) => {
  Object.defineProperty(window.navigator, 'credentials', { configurable: true, value: { create } })
}
const made = async () => ({
  rawId: new ArrayBuffer(4),
  response: { clientDataJSON: new ArrayBuffer(4), attestationObject: new ArrayBuffer(4) },
})
const clipboard = (how: 'works' | 'refused') => {
  const answers = how === 'works' ? async () => '' : () => Promise.reject(new Error('no'))
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: answers, readText: answers },
  })
}

const SETUP = { secret: 'GEZDGNBV', otpauthUri: 'otpauth://totp/x' }
const CODES = { recoveryCodes: ['AAAA1-BBBB1', 'AAAA2-BBBB2'] }
const enroll = async () => {
  await open('twofa')
  await press('twofa-enable-btn')
}
const enable = async () => {
  await enroll()
  await type('[data-test-id="twofa-enroll-code"]', '123456')
  await press('twofa-enroll-confirm')
}
const typeSupport = async () => {
  await open('support')
  await pressButton('')
  await type('input[type="email"]', 'me@example.com')
  await type('textarea', 'It does not open.')
  one('button[type="submit"]').click()
  await settle()
}

type Scene = readonly [name: string, answers: Record<string, Answer>, act: () => Promise<unknown>]
const SCENES: readonly Scene[] = [
  [
    'two-step sign-in, off',
    { 'GET /api/auth/2fa/status': { enabled: false } },
    () => open('twofa'),
  ],
  [
    'two-step sign-in, its code pasted from an empty clipboard',
    { 'GET /api/auth/2fa/status': { enabled: false }, 'POST /api/auth/2fa/setup': SETUP },
    async () => {
      await enroll()
      await press('twofa-enroll-paste')
    },
  ],
  [
    'two-step sign-in, turned on',
    {
      'GET /api/auth/2fa/status': { enabled: false },
      'POST /api/auth/2fa/setup': SETUP,
      'POST /api/auth/2fa/enable': CODES,
    },
    async () => {
      await enable()
      await press('twofa-copy-codes')
      await press('twofa-download-codes')
    },
  ],
  [
    'two-step sign-in, a clipboard that refuses',
    {
      'GET /api/auth/2fa/status': { enabled: false },
      'POST /api/auth/2fa/setup': SETUP,
      'POST /api/auth/2fa/enable': CODES,
    },
    async () => {
      clipboard('refused')
      await enroll()
      await press('twofa-enroll-paste')
      const note = one('[role="status"]').cloneNode(true)
      await type('[data-test-id="twofa-enroll-code"]', '123456')
      await press('twofa-enroll-confirm')
      await press('twofa-copy-codes')
      host.append(note)
    },
  ],
  [
    'two-step sign-in, turned on with its codes lost',
    { 'GET /api/auth/2fa/status': { enabled: false }, 'POST /api/auth/2fa/setup': SETUP },
    enable,
  ],
  ...([500, 'offline', {}] as const).map((failure): Scene => [
    `two-step sign-in, a start that fails: ${JSON.stringify(failure)}`,
    { 'GET /api/auth/2fa/status': { enabled: false }, 'POST /api/auth/2fa/setup': failure },
    enroll,
  ]),
  ...[0, 1, 5].map((left): Scene => [
    `two-step sign-in, on with ${left} codes, and turned off`,
    { 'GET /api/auth/2fa/status': { enabled: true, recoveryCodesLeft: left } },
    async () => {
      await open('twofa')
      const before = host.cloneNode(true)
      await press('twofa-disable-btn')
      const question = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      host.append(before, question)
    },
  ]),
  ...([500, 'offline'] as const).map((failure): Scene => [
    `two-step sign-in, not turned off: ${failure}`,
    {
      'GET /api/auth/2fa/status': { enabled: true, recoveryCodesLeft: 5 },
      'POST /api/auth/2fa/disable': failure,
    },
    async () => {
      await open('twofa')
      await press('twofa-disable-btn')
      await agree()
    },
  ]),
  [
    'passkeys, one added and one removed',
    {
      'GET /api/auth/passkeys': {
        passkeys: [
          { id: 1, name: 'Work laptop', backed_up: 1 },
          { id: 2, name: null, backed_up: 0 },
        ],
      },
      'POST /api/auth/passkeys/register/options': { challenge: 'Y2g' },
      'DELETE /api/auth/passkeys/2': 'offline',
    },
    async () => {
      await open('passkeys')
      await press('passkey-add')
      await press('passkey-delete', 1)
      const question = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      host.append(question)
    },
  ],
  ...(
    [
      ['the server refuses', { 'POST /api/auth/passkeys/register/options': 500 }, made],
      ['no connection', { 'POST /api/auth/passkeys/register/options': 'offline' }, made],
      ['an answer that broke', {}, made],
      ['no passkey', { 'POST /api/auth/passkeys/register/options': { challenge: 'Y2g' } }, null],
      [
        'a device that can not',
        { 'POST /api/auth/passkeys/register/options': { challenge: 'Y2g' } },
        1,
      ],
      [
        'one the server refuses',
        {
          'POST /api/auth/passkeys/register/options': { challenge: 'Y2g' },
          'POST /api/auth/passkeys/register/verify': 500,
        },
        made,
      ],
    ] as const
  ).map(([why, answers, create]): Scene => [
    `passkeys, not added: ${why}`,
    { 'GET /api/auth/passkeys': { passkeys: [] }, ...answers },
    async () => {
      passkey(create === 1 ? () => Promise.reject(new Error('no')) : (create ?? (async () => null)))
      await open('passkeys')
      await press('passkey-add')
    },
  ]),
  [
    'devices, and signing out of one',
    { 'GET /api/auth/sessions': { sessions: DEVICES } },
    async () => {
      await open('devices')
      const before = host.cloneNode(true)
      await press('device-signout', 1)
      const question = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      host.append(before, question)
    },
  ],
  [
    'devices, signing out that fails',
    {
      'GET /api/auth/sessions': { sessions: DEVICES },
      'DELETE /api/auth/sessions/device-0': 500,
      'POST /api/auth/logout-all': 'offline',
    },
    async () => {
      await open('devices')
      await press('device-signout', 0)
      const here = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      await press('settings-logout-all')
      const everywhere = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      host.append(here, everywhere)
    },
  ],
  ['devices, none to show', {}, () => open('devices')],
  ['devices, not loaded', { 'GET /api/auth/sessions': 500 }, () => open('devices')],
  ['deleting the account', {}, () => open('deletion')],
  [
    'deleting the account, which fails',
    { 'DELETE /api/account': 500 },
    async () => {
      await open('deletion')
      await pressButton('')
      await type('input', 'delete')
      await pressButton('', 1)
    },
  ],
  [
    'API tokens, one made and one revoked',
    {
      'GET /api/profiles': [{ id: 1, name: 'Our flat' }],
      'GET /api/account/api-tokens': { tokens: TOKENS },
      'POST /api/account/api-tokens': { id: 'new', secret: 'tc_pat_SECRET', hint: '9z9z9z9z' },
    },
    async () => {
      await open('tokens')
      const before = host.cloneNode(true)
      await type('#api-token-name', 'Tablet')
      await pressButton('[data-test-id="api-token-create"]', 1)
      const reveal = byId('api-token-reveal').cloneNode(true)
      await pressButton('[data-test-id="api-token-reveal"]')
      const copied = byId('api-token-reveal').cloneNode(true)
      await press('api-token-ack')
      await pressButton('[data-test-id="api-token-list"]')
      const question = one('[role="alertdialog"]').cloneNode(true)
      await agree()
      host.append(before, reveal, copied, question)
    },
  ],
  [
    'API tokens, a secret that was lost and a copy that is refused',
    { 'POST /api/account/api-tokens': { id: 'new' } },
    async () => {
      clipboard('refused')
      await open('tokens')
      await type('#api-token-name', 'Tablet')
      await pressButton('[data-test-id="api-token-create"]', 1)
      server.answers['POST /api/account/api-tokens'] = { id: 'new', secret: 'tc_pat_SECRET' }
      await type('#api-token-name', 'Tablet')
      await pressButton('[data-test-id="api-token-create"]', 1)
      await pressButton('[data-test-id="api-token-reveal"]')
    },
  ],
  [
    'API tokens, not loaded, not made, not revoked',
    {
      'GET /api/profiles': 500,
      'GET /api/account/api-tokens': { tokens: TOKENS },
      'POST /api/account/api-tokens': 500,
      'DELETE /api/account/api-tokens/token-1': 500,
    },
    async () => {
      await open('tokens')
      await type('#api-token-name', 'Tablet')
      await pressButton('[data-test-id="api-token-create"]', 1)
      await pressButton('[data-test-id="api-token-list"]')
      await agree()
      const listed = host.cloneNode(true)
      server.answers['GET /api/account/api-tokens'] = 500
      await open('tokens')
      host.append(listed)
    },
  ],
  ...(
    [
      [{}, 'monthly'],
      [{}, 'annual'],
      [{ on: 'basic', interval: 'monthly' }, 'monthly'],
      [{ on: 'basic', interval: 'monthly' }, 'annual'],
      [{ on: 'basic', interval: 'monthly', busy: 'basic' }, 'annual'],
      [{ on: 'basic', interval: 'monthly', busy: 'advanced' }, 'monthly'],
      [{ on: 'advanced', interval: 'annual', busy: 'manage' }, 'monthly'],
      [{ on: 'free', busy: 'advanced' }, 'monthly'],
      [{ on: 'advanced', comped: true }, 'monthly'],
      [{ configured: false }, 'monthly'],
    ] as const
  ).map(([at, interval]): Scene => [
    `the plans, ${JSON.stringify(at)}, ${interval}`,
    { 'GET /api/plans': PLANS },
    async () => {
      await openPlans(at)
      await pressButton('', interval === 'annual' ? 1 : 0)
    },
  ]),
  ['the plans, not loaded', { 'GET /api/plans': 500 }, () => openPlans()],
  ['contact support, sent', { 'POST /api/support/contact': { ticketId: 'TC-1' } }, typeSupport],
  ['contact support, not sent', { 'POST /api/support/contact': 500 }, typeSupport],
  ['the legal links', {}, () => open('legal')],
  ['the link to confirm an address', {}, () => open('resend')],
  [
    'the offer of a passkey, taken',
    {
      'GET /api/auth/passkeys': { passkeys: [] },
      'POST /api/auth/passkeys/register/options': { challenge: 'Y2g' },
    },
    async () => {
      await open('nudge')
      const offer = host.cloneNode(true)
      await press('passkey-nudge-add')
      host.append(offer)
    },
  ],
  ['a new profile', {}, () => open('profile')],
]

/** What a person or the server wrote, and the names that are the same in every language. */
const THEIRS = [
  ...DEVICES.map(({ device }) => String(device)),
  ...TOKENS.map((one) => (one as unknown as { name: string }).name),
  ...PLANS.plans.map(({ name }) => name),
  ...Object.values(PLANS.notices),
  ...Object.values(SETUP),
  ...CODES.recoveryCodes,
  'Work laptop',
  'Our flat',
  'Tablet',
  'TC-1',
  'you@example.com',
  // The server's own words.
  GENERIC_ERROR,
  // The word a person types to delete the account: the server knows this one.
  'delete',
  // A token as code writes it, and what a client is set up with.
  ...TOKENS.map(({ hint }) => `tc_pat_${hint}`),
  'https://api.example.test/mcp',
  'Authorization: Bearer tc_pat_SECRET',
  'tc_pat_SECRET',
]

beforeAll(async () => {
  await Promise.all(Object.values(cards).map((load) => load()))
}, 120_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(new Headers(init?.headers).get('X-Language'))
    return answer(init?.method ?? 'GET', url.replace(/^https?:\/\/[^/]+/u, ''))
  })
  passkey(made)
  clipboard('works')
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  files.length = 0
  asked.length = 0
  URL.createObjectURL = (file) => {
    files.push(file as Blob)
    return 'blob:test'
  }
  URL.revokeObjectURL = () => {}
  for (const toast of toasts()) removeToast(toast.id)
  turnsTo = null
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  for (const dispose of disposals) dispose()
  disposals = []
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  await openLanguage('en')
})

/** A scene of SCENES, played in English. */
async function play(name: string) {
  const [, answers, act] = SCENES.find((scene) => scene[0] === name)!
  server.answers = { ...answers }
  await act()
}
const lines = (selector: string) =>
  [...host.querySelectorAll(selector)].map((line) => line.textContent!.trim())

describe('a sentence that was put together from pieces reads as it did', () => {
  it.each([
    [0, '0 recovery codes remain.'],
    [1, '1 recovery code remains.'],
    [5, '5 recovery codes remain.'],
  ])('with %i recovery codes left', async (left, words) => {
    server.answers = { 'GET /api/auth/2fa/status': { enabled: true, recoveryCodesLeft: left } }
    await open('twofa')
    expect(host.textContent).toContain(`Signing in asks for an authenticator code. ${words}`)
  })

  it('around the link that opens the authenticator', async () => {
    await play('two-step sign-in, its code pasted from an empty clipboard')
    expect(byId('twofa-otpauth').closest('p')!.textContent).toBe(
      'On this device, open it directly, or enter this key manually:'
    )
    expect(byId('twofa-otpauth').textContent).toBe('open it directly')
  })

  it('around the recovery codes, on the page and in their file', async () => {
    await play('two-step sign-in, turned on')
    expect(host.textContent).toContain(
      'Two-factor authentication is on. Save these recovery codes somewhere safe. Each signs you in once if you lose the authenticator, and they will not be shown again.'
    )
    expect(await files[0].text()).toBe(
      'Token Circles recovery codes\nEach code signs you in once.\n\nAAAA1-BBBB1\nAAAA2-BBBB2\n'
    )
  })

  it('beside a passkey', async () => {
    server.answers = {
      'GET /api/auth/passkeys': {
        passkeys: [
          { id: 1, name: 'Work laptop', backed_up: 1 },
          { id: 2, name: null, backed_up: 0 },
        ],
      },
    }
    await open('passkeys')
    expect(lines('[data-test-id="passkey-row"]')).toEqual([
      'Work laptop · syncedRemove',
      'Unnamed passkey · this device onlyRemove',
    ])
  })

  it('beside a device', async () => {
    server.answers = { 'GET /api/auth/sessions': { sessions: DEVICES } }
    await open('devices')
    expect(lines('[data-test-id="device-row"]')).toEqual([
      'Chrome on LinuxThis deviceGoogle account · 203.0.113.7 · last active just nowSign out',
      'Safari on iPhoneEmail code · 203.0.113.7 · last active 1 minute agoSign out',
      'Firefox on WindowsPasskey · 203.0.113.7 · last active 30 minutes agoSign out',
      'Safari on iPad203.0.113.7 · last active 1 hour agoSign out',
      'Chrome on Android203.0.113.7 · last active 3 hours agoSign out',
      'Edge on Windows203.0.113.7 · last active 1 day agoSign out',
      'Safari on Mac203.0.113.7 · last active 3 days agoSign out',
      'Opera on Linux203.0.113.7 · last active 1 Oct 2026Sign out',
      'Samsung on Android203.0.113.7 · last active unknownSign out',
    ])
  })

  it('beside a token', async () => {
    server.answers = { 'GET /api/profiles': [], 'GET /api/account/api-tokens': { tokens: TOKENS } }
    await open('tokens')
    const list = byId('api-token-list').textContent
    expect(list).toContain('Created 1 Nov 2026 · Last used 12 Nov 2026')
    expect(list).toContain('Created 1 Nov 2026 · Never used')
  })

  it('on the cards of the plans', async () => {
    server.answers = { 'GET /api/plans': PLANS }
    await openPlans({ on: 'basic', interval: 'monthly' })
    expect(lines('[data-plan-card] svg + span')).toEqual([
      '1 profile',
      'Cloud sync',
      'Email reminders (100/mo)',
      'Receipt storage (1,000)',
      'Uploads up to 5 MB',
      'Advanced reports (tax & P&L)',
      'API & MCP access (1 token)',
      'Automated imports on a schedule',
      'Priority support (reply in 1-3 working days)',
      '5 profiles',
      'Email reminders (500/mo)',
      'Receipt storage (5,000)',
      'API & MCP access (5 tokens)',
      'Unlimited profiles',
      'Unlimited email reminders',
      'Unlimited receipt storage',
      'API & MCP access (unlimited tokens)',
    ])
    for (const words of [
      'Everything in Free, plus',
      'Everything in Basic, plus',
      'Everything in Advanced, plus',
      '€3/mo',
    ])
      expect(host.textContent).toContain(words)
  })
})

describe('in another language, no plain word is left', () => {
  it.each(SCENES)('%s', async (_name, answers, act) => {
    server.answers = { ...answers }
    await openLanguage('en-XA')
    await act()
    expect(unmovedTexts(await said(), THEIRS)).toEqual([])
  })

  it.each(SCENES)('%s, changed while it was open', async (_name, answers, act) => {
    server.answers = { ...answers }
    turnsTo = 'en-XA'
    await act()
    expect(unmovedTexts(await said(), THEIRS)).toEqual([])
  })
})

describe('a request past apiFetch', () => {
  it.each([
    ['the plans', openPlans],
    ['a message to support', typeSupport],
  ])('names the language of the page: %s', async (_name, act) => {
    server.answers = { 'GET /api/plans': PLANS }
    await openLanguage('en-XA')
    await act()
    expect(asked).toEqual(['en-XA'])
  })
})

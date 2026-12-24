/**
 * Settings reads its texts through the layer (settings/*.messages.ts). What it says about an account
 * depends on what the account has, its plan, a date, how many tokens, and each of those is a sentence
 * of its own: they read as they did when the page put them together from pieces. And drawn in the test
 * language, no word of a section is left outside the brackets.
 *
 * The parts Settings takes from other folders have not moved yet, so they are left out here.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { CURRENCY_OPTIONS } from '../../core/currencies'
import { openLanguage } from '../../core/language'
import { setSettingsTab } from '../../core/settingsStore'
import { removeToast, toasts } from '../../core/toastStore'
import type * as appVersion from '../../core/appVersion'

vi.mock('../../components/AccountDeletion', () => ({ default: () => null }))
vi.mock('../../components/BillingPlans', () => ({ default: () => null }))
vi.mock('../../components/DangerZone', () => ({ default: () => null }))
vi.mock('../../components/HouseholdManager', () => ({ default: () => null }))
vi.mock('../../components/LegalLinks', () => ({ default: () => null }))
vi.mock('../../components/PasskeySettings', () => ({ default: () => null }))
vi.mock('../../components/SignedInDevices', () => ({ default: () => null }))
vi.mock('../../components/SupportContact', () => ({ default: () => null }))
vi.mock('../../components/TwofaSettings', () => ({ default: () => null }))
vi.mock('../../components/guidance/AboutThisSpace', () => ({ AboutThisSpace: () => null }))
vi.mock('../ApiAccess', () => ({ default: () => null }))
vi.mock('../WeekOneMails', () => ({ default: () => null }))

const server = vi.hoisted(() => ({
  billing: {} as Record<string, unknown>,
  notifications: {} as Record<string, unknown>,
  tokens: 0,
  /** The version the server runs, once it has a newer one than this page. */
  newer: null as string | null,
  /** What an export answers: its status, and how many receipt files it had to leave out. */
  exports: { status: 200, skipped: 0 },
}))

vi.mock('../../core/appVersion', async (original) => ({
  ...(await original<typeof appVersion>()),
  updateAvailable: () => server.newer !== null,
  serverVersion: () => server.newer,
}))

vi.mock('../../core/apiFetch', () => ({
  apiFetch: vi.fn(async (url: string) => {
    const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      })
    if (url === '/api/auth/me')
      return reply({ email: 'me@example.com', auth_provider: 'google', has_password: 1 })
    if (url === '/api/billing/status') return reply(server.billing)
    if (url === '/api/notifications/settings') return reply(server.notifications)
    if (url === '/api/account/api-tokens')
      return reply({ tokens: Array.from({ length: server.tokens }, (_, id) => ({ id })) })
    if (url.startsWith('/api/export'))
      return reply({}, server.exports.status, {
        'X-Backup-Skipped-Receipts': String(server.exports.skipped),
      })
    if (url === '/api/profiles')
      return reply([
        { id: 1, name: 'Our flat' },
        { id: 2, name: 'Workshop' },
      ])
    if (url === '/api/analytics/distinct-years') return reply({ years: ['2026'] })
    return reply({})
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../Settings')
}, 120_000)

beforeEach(() => {
  server.billing = { plan: 'basic', status: 'active' }
  server.notifications = { email: 'me@example.com', pendingEmail: null, emailNotifications: true }
  server.tokens = 0
  server.newer = null
  server.exports = { status: 200, skipped: 0 }
  for (const toast of toasts()) removeToast(toast.id)
  localStorage.clear()
  // Plan & billing and API access keep themselves in the address.
  history.replaceState(null, '', '#settings')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1,2]')
  Element.prototype.scrollIntoView = () => {}
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  await openLanguage('en')
})

const byId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const button = (words: string) =>
  [...host.querySelectorAll('button')].find((one) => one.textContent?.trim() === words)
const lastToast = () => toasts().at(-1)?.message
/** The plain words of a message: none, in the test language. */
const looseIn = (message: string) =>
  unmovedTexts(Object.assign(document.createElement('p'), { textContent: message }))
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((done) => setTimeout(done, 0))
}

type Tab = Parameters<typeof setSettingsTab>[0]

/** Settings on a tab, and on the view a row of it opens. */
async function open(tab: Tab, mode: 'self-hosted' | 'serverless' = 'self-hosted', row?: string) {
  localStorage.setItem('finance_storage_mode', mode)
  setSettingsTab(tab)
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  await settle()
  if (row) {
    byId(row)!.click()
    await settle()
  }
}

describe('what Settings says about the plan', () => {
  it.each([
    [{ plan: 'free' }, "You're on the Free plan."],
    [
      { plan: 'basic', status: 'active', interval: 'monthly', renews_at: '2026-11-04T10:00:00Z' },
      "You're on the Basic plan, billed monthly. It renews on 4 Nov 2026.",
    ],
    [
      { plan: 'advanced', status: 'active', interval: 'annual' },
      "You're on the Advanced plan, billed annually.",
    ],
    [
      { plan: 'ultimate', status: 'active', renews_at: '2026-11-04T10:00:00Z' },
      "You're on the Ultimate plan. It renews on 4 Nov 2026.",
    ],
    [
      { plan: 'premium', status: 'comped', renews_at: '2026-11-04T10:00:00Z' },
      "You're on the Advanced plan, granted until 4 Nov 2026. No payment method is attached.",
    ],
    [
      { plan: 'basic', status: 'comped' },
      "You're on the Basic plan, granted. No payment method is attached.",
    ],
    [
      {
        plan: 'advanced',
        status: 'active',
        cancel_at_period_end: true,
        renews_at: '2026-11-04T10:00:00Z',
      },
      'Your Advanced plan is canceled. You keep access until 4 Nov 2026, then move to Free.',
    ],
    [
      { plan: 'ultimate', status: 'past_due', renews_at: '2026-11-04T10:00:00Z' },
      'Your Ultimate plan payment is past due. Update your card to keep access.',
    ],
  ])('%o', async (billing, line) => {
    server.billing = billing
    await open('account', 'self-hosted', 'settings-row-billing')
    expect(byId('settings-billing-status')!.textContent).toBe(line)
  })

  it('when the address has to be confirmed first', async () => {
    server.billing = { plan: 'free', email_verification_required: true }
    await open('account', 'self-hosted', 'settings-row-billing')
    const notice = host.querySelector('[data-testid="billing-verify-email-notice"]')!
    expect(notice.textContent).toContain(
      'Confirm your email address before subscribing. Receipts, renewal notices and the way back into your account all go there.'
    )
  })

  it.each([
    ['en', "Couldn't open the billing portal. Try again."],
    ['en-XA', null],
  ] as const)('when the billing portal does not open, in %s', async (language, words) => {
    server.billing = { plan: 'basic', status: 'active' }
    await open('account', 'self-hosted', 'settings-row-billing')
    await openLanguage(language)
    host.querySelector<HTMLElement>('[data-testid="billing-manage-link"]')!.click()
    await settle()
    if (words !== null) expect(lastToast()).toBe(words)
    expect(looseIn(lastToast()!)).toEqual(language === 'en' ? [words] : [])
  })
})

describe('a sentence with a button or a name in it', () => {
  it('says which plan has email alerts, around the button that shows the plans', async () => {
    server.billing = { plan: 'free' }
    await open('general')
    expect(button('See plans')!.closest('p')!.textContent).toBe(
      'Email alerts are a Premium feature. See plans to enable budget alerts and spending reports.'
    )
  })

  it('says where the mails go, with the address in bold', async () => {
    await open('general')
    const line = byId('settings-reminders-address')!
    expect(line.textContent).toBe('Mails go to me@example.comChange')
    expect(line.querySelector('strong')!.textContent).toBe('me@example.com')
  })
})

describe('what Settings, About says', () => {
  it('about a version that is newer than the one on the screen', async () => {
    server.newer = '9.9.9'
    await open('about')
    expect(host.textContent).toContain(
      'v0.0.0-test (testsha). v9.9.9 is available and loads on your next navigation.'
    )
  })
})

describe('what Settings, Data says', () => {
  it.each([
    [0, 'No tokens'],
    [1, '1 token'],
    [3, '3 tokens'],
  ])('with %i API tokens', async (tokens, words) => {
    server.tokens = tokens
    await open('data')
    expect(byId('settings-row-api')!.textContent).toContain(words)
  })

  it.each([
    [1, 'without 1 receipt file whose'],
    [2, 'without 2 receipt files whose'],
  ])('about a backup that had to leave out %i receipts', async (skipped, words) => {
    server.exports = { status: 200, skipped }
    await open('data')
    button('Export full backup (JSON)')!.click()
    await settle()
    expect(lastToast()).toBe(
      `Backup saved, ${words} stored image could not be read. Everything else is included.`
    )
  })

  it.each(['Transactions', 'Categories', 'Budgets', 'Accounts', 'Loans', 'Recurring'])(
    'about an export of %s that failed',
    async (kind) => {
      server.exports = { status: 500, skipped: 0 }
      await open('data')
      button(`${kind} (CSV)`)!.click()
      await settle()
      expect(lastToast()).toBe(`Failed to export ${kind.toLowerCase()}`)
    }
  )

  it.each([
    ['serverless', 'Switch to Local Mode', 'browser storage'],
    ['self-hosted', 'Switch to Server Mode', 'cloud storage'],
  ] as const)('about a switch to %s without the data', async (target, words, there) => {
    // The page reloads after it, which jsdom cannot.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await open('data', target === 'serverless' ? 'self-hosted' : 'serverless')
    const select = host.querySelector<HTMLSelectElement>('[data-tour="settings-storage"] select')!
    select.value = target
    select.dispatchEvent(new Event('change', { bubbles: true }))
    button(words)!.click()
    await settle()
    expect(toasts().map((toast) => toast.message)).toContain(
      `Database switched to ${there} successfully.`
    )
  })

  it('about restoring a backup, and in local-first how long the browser keeps the data', async () => {
    const said = async (mode: 'self-hosted' | 'serverless') => {
      await open('data', mode)
      byId('settings-backup-info')!.click()
      const words = document.querySelector('[role="tooltip"]')!.textContent
      dispose?.()
      return words
    }
    const restoring =
      'A backup holds every profile. Restoring one replaces every profile in the current storage location.'
    expect(await said('self-hosted')).toBe(restoring)
    expect(await said('serverless')).toMatch(
      new RegExp(`^${restoring} Browsers may clear a site's data`)
    )
  })
})

describe('what Settings, Data, PDF reports says', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('about a year that is not over, in English and in the test language', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 19) })
    await open('data')
    const type = [...host.querySelectorAll('select')].find((one) => one.value === 'monthly')!
    type.value = 'annual'
    type.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(byId('report-so-far')!.textContent).toBe('2026 so far: January to November.')
    await openLanguage('en-XA')
    expect(unmovedTexts(byId('report-so-far')!)).toEqual([])
  })
})

describe('Settings in another language', () => {
  const theirs = [
    'me@example.com',
    'Our flat',
    'Workshop',
    'CSV',
    'JSON',
    'v0.0.0-test (testsha)',
    ...CURRENCY_OPTIONS.map((currency) => currency.code),
  ]

  it.each([
    ['general', 'self-hosted', undefined],
    ['account', 'self-hosted', undefined],
    ['account', 'self-hosted', 'settings-row-billing'],
    ['household', 'self-hosted', undefined],
    ['household', 'serverless', undefined],
    ['data', 'self-hosted', undefined],
    ['data', 'self-hosted', 'settings-row-api'],
    ['data', 'serverless', undefined],
    ['about', 'self-hosted', undefined],
  ] as const)('%s, %s, %s: reads every text through the layer', async (tab, mode, row) => {
    await open(tab, mode, row)
    expect(unmovedTexts(host, theirs).length).toBeGreaterThan(5)
    await openLanguage('en-XA')
    expect(unmovedTexts(host, theirs)).toEqual([])
  })
})

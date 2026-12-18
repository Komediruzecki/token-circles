/**
 * The Accounts page that ships (accountsRedesign/AccountsRedesign.tsx) in cloud mode, where each
 * account's type arrives as the Worker stored it.
 *
 * A row older versions saved still says `checking` or `retirement`. The badge's word read it as the
 * type that replaced it, but its colour, the card's icon and the constellation read it raw, so a
 * `retirement` account said "ib" in the plain grey with the plain icon, and "Account" on the map.
 * Every one of them now reads the type through core/accountTypes.ts.
 *
 * On this page the type's word is in the account's detail drawer, its icon on the account's row,
 * and its colour and label on the account circles' legend.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'

const row = (id: number, name: string, type: string) => ({
  id,
  name,
  type,
  balance: 1000 - id * 100,
  currency: 'EUR',
  bank_name: '',
  starting_balance: 0,
  profile_id: 1,
})

const serverAccounts = [
  row(1, 'Brokerage', 'ib'),
  row(2, 'Pension', 'retirement'),
  row(3, 'Everyday', 'giro'),
  row(4, 'Old current', 'checking'),
  row(5, 'Sock drawer', 'sock_drawer'),
  row(6, 'Visa', 'credit'),
]

// The Accounts page reads the profile list through the read it shares with App
// (core/profileList.ts).
vi.mock('../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
  freshProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
}))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(async (path: string) => {
    if (path === '/api/accounts') return serverAccounts.map((a) => ({ ...a }))
    if (path === '/api/profiles') return [{ id: 1, name: 'Me' }]
    return []
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('accounts')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const drawer = () => host.querySelector<HTMLElement>('[data-test-id="account-detail-drawer"]')

/** The word the account's drawer gives its type (no bank, so the type alone). */
async function wordOf(name: string): Promise<string | null | undefined> {
  Array.from(host.querySelectorAll<HTMLButtonElement>('[data-test-id="account-name"]'))
    .find((b) => b.textContent === name)!
    .click()
  const word = await vi.waitFor(() => {
    expect(drawer()?.querySelector('#account-drawer-title')?.textContent).toBe(name)
    return drawer()!.querySelector('[data-test-id="drawer-account-meta"]')?.textContent
  })
  drawer()!.querySelector<HTMLButtonElement>('[data-test-id="account-drawer-close"]')!.click()
  await vi.waitFor(() => {
    expect(drawer()).toBeNull()
  })
  return word
}

/** What the page shows of each account's type: the word, the row's icon, the legend's colour and label. */
async function shownTypes() {
  const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
  dispose = render(() => <AccountsRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBe(6)
  })
  const legend = host.querySelector<HTMLElement>('[data-test-id="account-circles-legend"]')!
  const shown: Record<
    string,
    { word: unknown; icon: unknown; label: unknown; color: string | undefined }
  > = {}
  for (const card of Array.from(
    host.querySelectorAll<HTMLElement>('[data-test-id="account-card"]')
  )) {
    const name = card.querySelector('[data-test-id="account-name"]')!.textContent!
    const item = Array.from(legend.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(name)
    )!
    shown[name] = {
      word: await wordOf(name),
      icon: card.querySelector('[data-test-id="account-icon"] path')!.getAttribute('d'),
      label: item.querySelector('[data-test-id="constellation-type"]')?.textContent,
      color: item.querySelector<HTMLElement>('span[style]')?.style.background,
    }
  }
  return shown
}

describe('the Accounts page shows a stored type as the app reads it', () => {
  it('shows a type v4 renamed as the type that replaced it: word, colour and icon', async () => {
    const shown = await shownTypes()
    expect(shown.Pension).toEqual(shown.Brokerage)
    expect(shown['Old current']).toEqual(shown.Everyday)
    expect(shown.Brokerage.word).toBe('Investment / Brokerage')
    expect(shown.Everyday.word).toBe('Giro / Checking')
    expect(shown.Everyday.color).toBe('var(--primary)')
  })

  it('shows a type this build does not have as a plain account', async () => {
    const shown = await shownTypes()
    expect(shown['Sock drawer'].word).toBe('Other account')
    for (const known of ['Brokerage', 'Everyday', 'Visa']) {
      expect(shown['Sock drawer'].color).not.toBe(shown[known]!.color)
      expect(shown['Sock drawer'].icon).not.toBe(shown[known]!.icon)
    }
  })

  it('shows a credit card as a type of its own: word, colour and icon', async () => {
    const shown = await shownTypes()
    expect(shown.Visa.word).toBe('Credit Card')
    expect(shown.Visa.color).not.toBe(shown.Everyday.color)
    expect(shown.Visa.color).not.toBe(shown['Sock drawer'].color)
    expect(shown.Visa.icon).not.toBe(shown['Sock drawer'].icon)
  })

  it("names the type in the account circles' legend the same way", async () => {
    const shown = await shownTypes()
    expect(shown.Pension.label).toBe('Investment')
    expect(shown['Old current'].label).toBe('Checking')
    // The page that ships says "Other account" here too, where the old map said "Account".
    expect(shown['Sock drawer'].label).toBe('Other account')
    expect(shown.Visa.label).toBe('Credit Card')
  })
})

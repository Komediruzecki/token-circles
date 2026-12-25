/**
 * The Accounts dialog on the page that ships (accountsRedesign/AccountsRedesign.tsx), run against
 * the real local-first router on fake-indexeddb. An edit opens from the account's detail drawer.
 *
 * It answered every refused save with "Failed to create account" or "Failed to update account",
 * with nothing in the dialog marked. A base currency other than the one this browser asks for is
 * a 409 whose sentence says what to do about it (Settings), and the dialog dropped it for those
 * words. A balance it could not read was a toast too.
 *
 * Now the dialog checks the values with the rules both runtimes run (shared/accountSchema.ts),
 * marks the field in its own words, and puts the 409's sentence in the dialog's notice. An edit
 * checks only what it changes, so an account saved under older rules can still be edited.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_MESSAGES as M } from '../../../../shared/accountSchema'
import { asked, choicesOf, give, saidOf, shownOf, type } from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { localToday } from '../../utils/period'

const EVERYDAY = 1
const LONG_NAME = 'Joint account '.repeat(8).trim()
const CONFLICT =
  'Account balances use USD. Change the base currency in Settings before adding financial data.'

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../accountsRedesign/AccountsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('accounts', {
    id: EVERYDAY,
    profile_id: 1,
    name: 'Everyday',
    type: 'giro',
    bank_name: 'Credit Union',
    currency: 'EUR',
    balance: 920,
    starting_balance: 1000,
    starting_date: '2026-01-01',
    notes: '',
  } as never)
  for (const toast of toasts()) removeToast(toast.id)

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
  vi.restoreAllMocks()
})

async function mountPage(): Promise<void> {
  const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
  dispose = render(() => <AccountsRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBeGreaterThan(0)
  })
}

const dialog = () =>
  host.querySelector<HTMLElement>(
    '[data-test-id="add-account-modal"], [data-test-id="edit-account-modal"]'
  )

async function openAdd(): Promise<void> {
  pageAdds('accounts')
    .find((a) => a.testId === 'add-account-btn')!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

const drawer = () => host.querySelector<HTMLElement>('[data-test-id="account-detail-drawer"]')

/** Open the account's detail drawer, as a person does by picking it in the list. */
async function openDrawer(name: string): Promise<HTMLElement> {
  const button = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[data-test-id="account-name"]')
  ).find((b) => b.textContent === name)
  if (!button) throw new Error(`no account "${name}"`)
  button.click()
  return vi.waitFor(() => {
    expect(drawer()?.querySelector('#account-drawer-title')?.textContent).toBe(name)
    return drawer()!
  })
}

async function openEdit(name: string): Promise<void> {
  const opened = await openDrawer(name)
  opened.querySelector<HTMLButtonElement>('[data-test-id="account-edit-btn"]')!.click()
  await vi.waitFor(() => {
    expect(field('Account name').value).toBe(name)
  })
}

/** The control that asks for `text`, as a person finds it. */
const field = (text: string) => asked(dialog()!, text) as HTMLInputElement

/** The same for what is asked only once its button under the questions is pressed. */
function more(text: string): HTMLInputElement {
  const chip = Array.from(dialog()!.querySelectorAll<HTMLButtonElement>('button')).find(
    (button) =>
      button.dataset.testId?.startsWith('line-add-') === true && button.textContent === text
  )
  chip?.click()
  return field(text)
}
/** What is asked only on demand: the words on the buttons under the questions. */
const onDemand = () =>
  Array.from(dialog()!.querySelectorAll('[data-test-id^="line-add-"]')).map((b) => b.textContent)
const TYPES = [
  { value: 'giro', label: 'Giro / checking' },
  { value: 'savings', label: 'Savings' },
  { value: 'ib', label: 'Investment / brokerage' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit', label: 'Credit card' },
  { value: 'property', label: 'Property' },
]

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

/** What the "i" beside a field's label says. */
const explained = (testId: string) =>
  dialog()?.querySelector(`[data-test-id="${testId}"]`)?.getAttribute('aria-label') ?? null

const notice = () => dialog()?.querySelector('[role="alert"]')?.textContent ?? ''
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function accounts(): Promise<Row[]> {
  return (await (await getDB()).getAll('accounts')) as Row[]
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('adding an account', () => {
  it('marks a blank name in its own words, focuses it, and sends nothing', async () => {
    await mountPage()
    await openAdd()

    submit()
    await settle()

    expect(field('Account name').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Account name'))).toBe(M.name)
    expect(document.activeElement).toBe(field('Account name'))
    expect(await accounts()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('marks a balance it cannot read, under that balance', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Wallet')
    type(field('Balance'), '12,3,4')

    submit()
    await settle()

    expect(saidOf(field('Balance'))).toBe(M.balance)
    expect(document.activeElement).toBe(field('Balance'))
    expect(await accounts()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })

  it('asks for the balance once, stores it as both, a comma for the cents, says so, and closes', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Holiday fund')
    expect(() => field('Starting balance')).toThrow()
    type(field('Balance'), '1250,50')

    submit()

    await vi.waitFor(async () => {
      expect((await accounts()).find((a) => a.name === 'Holiday fund')).toMatchObject({
        type: 'giro',
        starting_balance: 1250.5,
        balance: 1250.5,
        currency: 'EUR',
      })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "Holiday fund" to your accounts.'])
    expect(failureToasts()).toEqual([])
  })

  it('says why a different base currency is refused, in the dialog', async () => {
    await (await getDB()).put('settings', { key: 'currency', value: 'USD' })
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Dollars')

    submit()

    await vi.waitFor(() => {
      expect(notice()).toBe(CONFLICT)
    })
    expect(dialog()).not.toBeNull()
    expect((await accounts()).map((a) => a.name)).toEqual(['Everyday'])
    expect(failureToasts()).toEqual([])
  })
})

describe('editing an account', () => {
  it('saves a new name, and names it in the toast', async () => {
    await mountPage()
    await openEdit('Everyday')
    type(field('Account name'), 'Main')

    submit()

    await vi.waitFor(async () => {
      expect((await (await getDB()).get('accounts', EVERYDAY)) as Row).toMatchObject({
        name: 'Main',
        balance: 920,
        starting_balance: 1000,
      })
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Saved your changes to "Main".'])
  })

  it('gives the focus back to the account it was opened from, under its new name', async () => {
    await mountPage()
    const name = host.querySelector<HTMLElement>('[data-test-id="account-name"]')!
    name.focus()
    await openEdit('Everyday')
    type(field('Account name'), 'Main')
    submit()
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
      expect(name.textContent).toBe('Main')
    })
    expect(document.activeElement).toBe(name)
  })

  it('marks a name the edit blanks, and a current balance it cannot read', async () => {
    await mountPage()
    await openEdit('Everyday')
    type(field('Account name'), ' ')
    type(field('Current balance'), 'abc')

    submit()
    await settle()

    expect(saidOf(field('Account name'))).toBe(M.name)
    expect(saidOf(field('Current balance'))).toContain(M.balance)
    expect(((await (await getDB()).get('accounts', EVERYDAY)) as Row).name).toBe('Everyday')
    expect(failureToasts()).toEqual([])
  })

  it('saves an account kept under older rules, checking only what changed', async () => {
    const db = await getDB()
    await db.put('accounts', { ...(await db.get('accounts', EVERYDAY)), name: LONG_NAME })
    await mountPage()
    await openEdit(LONG_NAME)
    type(field('Bank'), 'Savings Bank')

    submit()

    await vi.waitFor(async () => {
      expect((await db.get('accounts', EVERYDAY)) as Row).toMatchObject({
        name: LONG_NAME,
        bank_name: 'Savings Bank',
      })
    })
    expect(failureToasts()).toEqual([])
  })

  it('says why a different base currency is refused, in the dialog', async () => {
    // This account and the profile are in USD; this browser asks for EUR.
    const db = await getDB()
    await db.put('settings', { key: 'currency', value: 'USD' })
    await db.put('accounts', { ...(await db.get('accounts', EVERYDAY)), currency: 'USD' })
    await mountPage()
    await openEdit('Everyday')
    type(field('Account name'), 'Main')

    submit()

    await vi.waitFor(() => {
      expect(notice()).toBe(CONFLICT)
    })
    expect(dialog()).not.toBeNull()
    expect(((await db.get('accounts', EVERYDAY)) as Row).name).toBe('Everyday')
    expect(failureToasts()).toEqual([])
  })
})

describe('an account of a type this build does not know', () => {
  // A later build, or an API client, can store a type this one does not have. The page shows it as
  // a plain account, and an edit sends the type back as it is, so a rollback changes nothing.
  it('shows as a plain account, and an edit keeps its type', async () => {
    const db = await getDB()
    await db.put('accounts', { ...(await db.get('accounts', EVERYDAY)), type: 'sock_drawer' })
    await mountPage()
    // The page names the type in the account's drawer, after its bank.
    const opened = await openDrawer('Everyday')
    expect(opened.querySelector('[data-test-id="drawer-account-meta"]')?.textContent).toBe(
      'Credit Union · Other account'
    )

    await openEdit('Everyday')
    type(field('Account name'), 'Sock drawer')
    submit()

    await vi.waitFor(async () => {
      expect((await db.get('accounts', EVERYDAY)) as Row).toMatchObject({
        name: 'Sock drawer',
        type: 'sock_drawer',
      })
    })
    expect(failureToasts()).toEqual([])
  })

  it('opens the edit with its type shown as a plain account', async () => {
    const db = await getDB()
    await db.put('accounts', { ...(await db.get('accounts', EVERYDAY)), type: 'sock_drawer' })
    await mountPage()

    await openEdit('Everyday')

    const kind = field('Account type')
    expect(kind.dataset.value).toBe('sock_drawer')
    expect(shownOf(kind)).toBe('Other account')
    expect(choicesOf(kind)).toEqual([{ value: 'sock_drawer', label: 'Other account' }, ...TYPES])
    // Once it is another type, it cannot be made the unknown one again.
    give(kind, 'savings')
    expect(choicesOf(field('Account type'))).toEqual(TYPES)
  })

  it('offers no plain account for an account of a type it has', async () => {
    await mountPage()
    await openEdit('Everyday')

    expect(field('Account type').dataset.value).toBe('giro')
    expect(choicesOf(field('Account type'))).toEqual(TYPES)
  })
})

describe('a credit card and an overdraft', () => {
  it('shows a credit card by its name and an icon of its own, apart from cash', async () => {
    const db = await getDB()
    const everyday = (await db.get('accounts', EVERYDAY)) as Row
    await db.put('accounts', { ...everyday, id: 2, name: 'Visa', type: 'credit', balance: -350 })
    await db.put('accounts', { ...everyday, id: 3, name: 'Wallet', type: 'cash', balance: 40 })
    await mountPage()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="account-card"]')).toHaveLength(3)
    })
    const card = (name: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="account-card"]')).find(
        (c) => c.querySelector('[data-test-id="account-name"]')?.textContent === name
      )!
    const icon = (name: string) =>
      card(name).querySelector('[data-test-id="account-icon"] path')?.getAttribute('d')
    expect(new Set([icon('Visa'), icon('Wallet'), icon('Everyday')]).size).toBe(3)
    const opened = await openDrawer('Visa')
    expect(opened.querySelector('[data-test-id="drawer-account-meta"]')?.textContent).toBe(
      'Credit Union · Credit card'
    )
  })

  it("opens a credit card's edit on Credit card, not as a plain account", async () => {
    const db = await getDB()
    await db.put('accounts', { ...(await db.get('accounts', EVERYDAY)), type: 'credit' })
    await mountPage()

    await openEdit('Everyday')

    expect(field('Account type').dataset.value).toBe('credit')
    expect(shownOf(field('Account type'))).toBe('Credit card')
    expect(choicesOf(field('Account type'))).toEqual(TYPES)
  })

  it('asks for a limit and a rate of a credit card, and stores them with what is owed', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Visa')
    give(field('Account type'), 'credit')
    expect(onDemand()).toEqual(['Bank', 'Starting date', 'Credit limit', 'Interest rate'])
    expect(explained('account-balance-info')).toBe(
      "Money you owe on the card is a balance below zero, like -350. What's on the account today, or on the starting date if you give one. Balances are in EUR, the currency chosen in Settings."
    )

    type(more('Credit limit'), '2000')
    expect(explained('account-credit-limit-info')).toBeNull()
    type(more('Interest rate'), '15,9')
    expect(explained('account-credit-rate-info')).toBe(
      'The yearly rate the card charges on money you owe.'
    )
    type(field('Balance'), '-350')
    // Read back as it was understood, with its unit after it.
    expect(field('Interest rate').value).toBe('15.9')
    submit()

    await vi.waitFor(async () => {
      expect((await accounts()).find((row) => row.name === 'Visa')).toMatchObject({
        type: 'credit',
        credit_limit: 2000,
        credit_rate: 15.9,
        balance: -350,
      })
    })
    expect(failureToasts()).toEqual([])
  })

  it('puts what is owed on a card below zero with a press, for the keys that have no minus', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Visa')
    const owed = () =>
      dialog()!.querySelector<HTMLButtonElement>('[data-test-id="account-form-balance-below"]')
    expect(owed()).toBeNull()
    give(field('Account type'), 'credit')
    expect(owed()!.textContent).toBe('Owed')
    expect(owed()!.getAttribute('aria-pressed')).toBe('false')

    // First the digits: it says what they mean as they stand.
    type(field('Balance'), '350,5')
    expect(saidOf(field('Balance'))).toBe(
      'That is money the bank owes you. If you owe it, press "Owed".'
    )
    owed()!.focus()
    owed()!.click()
    expect(owed()!.getAttribute('aria-pressed')).toBe('true')
    expect(field('Balance').value).toBe('-350.50')
    expect(saidOf(field('Balance'))).toBe('')
    owed()!.click()
    expect(field('Balance').value).toBe('350.50')

    // Or the press first, and the digits after the minus it leaves.
    type(field('Balance'), '')
    owed()!.click()
    expect(document.activeElement).toBe(field('Balance'))
    expect(field('Balance').value).toBe('-')
    expect(owed()!.getAttribute('aria-pressed')).toBe('true')
    type(field('Balance'), '-350')
    submit()
    await vi.waitFor(async () => {
      expect((await accounts()).find((row) => row.name === 'Visa')).toMatchObject({
        balance: -350,
        starting_balance: -350,
      })
    })
  })

  it("calls a Giro account's limit its overdraft, and sends neither for a savings account", async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Pot')
    expect(onDemand()).toEqual(['Bank', 'Starting date', 'Overdraft limit', 'Interest rate'])
    const overdrawn = () =>
      dialog()!.querySelector('[data-test-id="account-form-balance-below"]')?.textContent
    expect(overdrawn()).toBeUndefined()
    type(more('Overdraft limit'), '500')
    expect(overdrawn()).toBe('Overdrawn')
    expect(explained('account-credit-limit-info')).toBe(
      "How far below zero the bank lets this account go. Leave it blank if there's no overdraft."
    )
    more('Interest rate')
    expect(explained('account-credit-rate-info')).toBe(
      'The yearly rate the bank charges while the account is below zero.'
    )

    give(field('Account type'), 'savings')
    expect(() => field('Overdraft limit')).toThrow()
    expect(() => field('Interest rate')).toThrow()
    expect(onDemand()).toEqual(['Bank', 'Starting date'])
    submit()

    await vi.waitFor(async () => {
      expect((await accounts()).find((row) => row.name === 'Pot')).toMatchObject({
        type: 'savings',
        credit_limit: null,
        credit_rate: null,
      })
    })
    expect(failureToasts()).toEqual([])
  })

  it('opens an overdraft with its limit and rate, and making it savings takes both away', async () => {
    const db = await getDB()
    await db.put('accounts', {
      ...(await db.get('accounts', EVERYDAY)),
      credit_limit: 500,
      credit_rate: 9.5,
    })
    await mountPage()
    await openEdit('Everyday')
    expect(field('Overdraft limit').value).toBe('500')
    expect(field('Interest rate').value).toBe('9.5')

    give(field('Account type'), 'savings')
    submit()

    await vi.waitFor(async () => {
      expect((await db.get('accounts', EVERYDAY)) as Row).toMatchObject({
        type: 'savings',
        credit_limit: null,
        credit_rate: null,
      })
    })
    expect(failureToasts()).toEqual([])
  })

  it('marks a rate it cannot read, under the rate, and sends nothing', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Visa')
    give(field('Account type'), 'credit')
    type(more('Interest rate'), 'high')
    submit()
    await settle()

    expect(field('Interest rate').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Interest rate'))).toContain(M.creditRate)
    expect(await accounts()).toHaveLength(1)
    expect(failureToasts()).toEqual([])
  })
})

describe('a property', () => {
  const value = (testId: string) =>
    dialog()!.querySelector<HTMLInputElement>(`[data-test-id="${testId}"]`)

  it('is its worth on a day, today unless told otherwise, and keeps the amount typed before', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Home')
    type(field('Balance'), '230000')
    give(field('Account type'), 'property')

    expect(() => field('Balance')).toThrow()
    expect(field('Worth').value).toBe('230,000')
    expect(field('Valued on').dataset.value).toBe(localToday())
    // No bank, no limit, no rate.
    expect(onDemand()).toEqual([])
    submit()

    await vi.waitFor(async () => {
      expect((await accounts()).find((row) => row.name === 'Home')).toMatchObject({
        type: 'property',
        balance: 230000,
        starting_balance: 230000,
        starting_date: localToday(),
      })
    })
  })

  it('goes back to a balance with the same amount', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Pot')
    give(field('Account type'), 'property')
    type(field('Worth'), '900')
    give(field('Account type'), 'cash')
    expect(value('account-form-worth')).toBeNull()
    expect(field('Balance').value).toBe('900')
  })

  it('without its worth is refused under it', async () => {
    await mountPage()
    await openAdd()
    type(field('Account name'), 'Home')
    give(field('Account type'), 'property')
    submit()
    await settle()
    expect(saidOf(field('Worth'))).toBe(M.worth)
    expect(await accounts()).toHaveLength(1)
  })

  it('says with a switch whether it counts in net worth, and changes its value elsewhere', async () => {
    const db = await getDB()
    await db.put('accounts', {
      ...(await db.get('accounts', EVERYDAY)),
      name: 'Home',
      type: 'property',
      bank_name: '',
      balance: 230000,
      in_net_worth: 1,
    })
    await mountPage()
    await openEdit('Home')
    for (const text of ['Worth', 'Valued on', 'Current balance'])
      expect(() => field(text)).toThrow()
    const counts = field('Counts in net worth')
    expect(counts.getAttribute('aria-checked')).toBe('true')
    counts.click()
    submit()
    await vi.waitFor(async () => {
      expect((await db.get('accounts', EVERYDAY)) as Row).toMatchObject({
        in_net_worth: 0,
        balance: 230000,
      })
    })
  })
})

describe('an account a type v4 renamed', () => {
  // The Worker hands the Accounts page the stored type as it is, so a row older versions saved
  // reaches the form as `checking` or `retirement`. The form opens it as the type that replaced
  // it, and the edit's check reads the two as the same type, so an untouched save writes nothing.
  it('opens as the type that replaced it', async () => {
    const { createAccountForm } = await import('../accountForm')
    const opened = (type: string) =>
      createRoot((dispose) => {
        const form = createAccountForm({ onSaved: () => {} })
        form.open({ id: 7, name: 'Old', type, balance: 0 })
        const value = form.values.type
        dispose()
        return value
      })

    expect(opened('checking')).toBe('giro')
    expect(opened('retirement')).toBe('ib')
    expect(opened('investment')).toBe('ib')
    expect(opened('sock_drawer')).toBe('sock_drawer')
    expect(opened('savings')).toBe('savings')
  })
})

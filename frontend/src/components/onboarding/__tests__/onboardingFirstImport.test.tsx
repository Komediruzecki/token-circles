/**
 * Setup's statement step (FirstImport.tsx), run against the real local-first router on
 * fake-indexeddb.
 *
 * The step used to embed the Import page's whole flow: its tabs, the rules editor, the column
 * mapping and the preview table. Now a statement from a bank the app reads goes in with one tap,
 * into the account setup just made or a new one named for the bank. Any other file gets a way out
 * (setup finishes and the Import page opens with it) or is left behind.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import {
  getOnboardingStatus,
  goToOnboardingStep,
  onboardingOpen,
  onboardingStep,
  resumeOnboarding,
  setOnboardingOwner,
  setupWaiting,
  skipOnboarding,
  startOnboarding,
} from '../../../core/onboardingStore'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import { handedImportFile, takeHandedImportFile } from '../../../features/import/importHandoff'

type Row = Record<string, unknown>

/** A Revolut export, hand-typed: seven transactions between 14 April and 1 July. */
const REVOLUT_HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'
const REVOLUT_ROWS = [
  'CARD_PAYMENT,Current,2026-04-14 10:00:00,2026-04-14 10:00:00,Netflix,-13.99,0,EUR,COMPLETED,1000.00',
  'CARD_PAYMENT,Current,2026-05-14 10:00:00,2026-05-14 10:00:00,Netflix,-13.99,0,EUR,COMPLETED,986.01',
  'CARD_PAYMENT,Current,2026-06-14 10:00:00,2026-06-14 10:00:00,Netflix,-13.99,0,EUR,COMPLETED,972.02',
  'CARD_PAYMENT,Current,2026-06-01 09:00:00,2026-06-01 09:00:00,Spotify P0FF8B1C34,-11.99,0,EUR,COMPLETED,960.03',
  'CARD_PAYMENT,Current,2026-07-01 09:00:00,2026-07-01 09:00:00,Spotify P0FF8B1C34,-11.99,0,EUR,COMPLETED,948.04',
  'CARD_PAYMENT,Current,2026-06-20 12:00:00,2026-06-20 12:00:00,Konzum Zagreb,-45.20,0,EUR,COMPLETED,902.84',
  'TOPUP,Current,2026-06-02 08:00:00,2026-06-02 08:00:00,Payroll June,2000.00,0,EUR,COMPLETED,2902.84',
]
const revolut = (rows = REVOLUT_ROWS) => `${[REVOLUT_HEADER, ...rows].join('\n')}\n`

/** A table no bank adapter recognises. */
const UNKNOWN_TABLE = 'When,What,How much\n2026-06-01,Groceries,-10.00\n2026-06-02,Bus,-2.50\n'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../OnboardingWizard'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setOnboardingOwner('local')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const toast of toasts()) removeToast(toast.id)
  setProfiles([{ id: 1, name: 'Personal' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
  takeHandedImportFile()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  if (onboardingOpen()) skipOnboarding()
  setOnboardingOwner(null)
  setCurrentProfile(null)
  takeHandedImportFile()
  window.location.hash = ''
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
const waitLong = { timeout: 15_000 }

async function openAt(step: 'account' | 'import' | 'subscriptions'): Promise<void> {
  startOnboarding(step)
  const { OnboardingWizard } = await import('../OnboardingWizard')
  dispose = render(() => <OnboardingWizard selectProfiles={() => {}} />, host)
  await settle()
}

/** A fresh wizard, as setup run again opens one: nothing from the last visit. */
async function reopenAt(step: 'import'): Promise<void> {
  dispose?.()
  host.replaceChildren()
  await openAt(step)
}

const byTestId = (id: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

/** Choose `text` as the file `name`, as the system's picker hands one over. */
function choose(name: string, text: string): File {
  const file = new File([text], name, { type: 'text/csv' })
  const input = byTestId('onboarding-import-input') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return file
}

const fileState = () => byTestId('onboarding-import-file')?.getAttribute('data-state') ?? null

async function readUntil(state: string): Promise<void> {
  await vi.waitFor(() => {
    expect(fileState()).toBe(state)
  }, waitLong)
  // Ready: the import's button has counted the rows it adds.
  if (state === 'ready') await counted()
}

/** The footer's import button once its count is in. */
async function counted(): Promise<void> {
  await vi.waitFor(() => {
    const button = byTestId('onboarding-import-selected') as HTMLButtonElement | null
    expect(button?.disabled).toBe(false)
  }, waitLong)
}

/** Tap the footer's import button once it has counted the new rows. */
async function tapImport(): Promise<void> {
  await counted()
  byTestId('onboarding-import-selected')!.click()
}

const options = () =>
  [...(byTestId('onboarding-import-target') as HTMLSelectElement).options].map((o) => ({
    text: o.textContent,
    selected: o.selected,
  }))

const transactions = async () => (await (await getDB()).getAll('transactions')) as Row[]
const accounts = async () => (await (await getDB()).getAll('accounts')) as Row[]

/** The step's footer: its primary action and, where the step can wait, Skip. */
const footer = () =>
  [...host.querySelectorAll<HTMLButtonElement>('footer button')].map((b) => ({
    id: b.getAttribute('data-test-id'),
    text: b.textContent?.trim(),
  }))

describe('a statement from a bank the app reads', () => {
  it('starts at the picker, and names the banks it reads', async () => {
    await openAt('import')

    expect(byTestId('onboarding-import-pick')?.textContent).toContain('Choose a statement')
    const banks = byTestId('onboarding-import-banks')?.textContent ?? ''
    expect(banks).toMatch(/^Reads exports from .*Revolut.* and .+\./)
    expect(banks).toContain('Any other file goes to the Import page, where you match its columns.')
    expect(footer()).toEqual([
      { id: 'onboarding-import-skip', text: 'Skip' },
      { id: 'onboarding-import-choose', text: 'Choose a file' },
    ])
  })

  it('goes into a new account named for the bank, and imports in one tap', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    expect(byTestId('onboarding-import-meta')?.textContent).toBe('Revolut · 7 new transactions')
    // Each date in one piece: a narrow card wraps between them, never inside one.
    expect(byTestId('onboarding-import-dates')?.textContent).toMatch(
      /^14\u00a0Apr(\u00a02026)? to 1\u00a0Jul(\u00a02026)?$/
    )
    const [target] = options()
    expect(options()).toHaveLength(1)
    expect(target).toEqual({ text: expect.stringMatching(/^New account: Revolut/), selected: true })
    await counted()
    expect(footer()).toEqual([
      { id: 'onboarding-import-skip', text: 'Skip' },
      { id: 'onboarding-import-selected', text: 'Import 7 new rows' },
    ])

    await tapImport()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    const made = await accounts()
    expect(made.map((a) => `New account: ${String(a.name)}`)).toEqual([target.text])
    const stored = await transactions()
    expect(stored).toHaveLength(7)
    expect(new Set(stored.map((t) => t.account_id))).toEqual(new Set([made[0].id]))
  })

  it('goes into the account setup just made', async () => {
    await openAt('account')
    const name = byTestId('onboarding-account-name') as HTMLInputElement
    name.focus()
    name.value = 'Main checking'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    byTestId('onboarding-account-create')!.click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    }, waitLong)

    choose('revolut.csv', revolut())
    await readUntil('ready')

    expect(options().find((o) => o.selected)?.text).toBe('Main checking')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect((await accounts()).map((a) => a.name)).toEqual(['Main checking'])
    expect(await transactions()).toHaveLength(7)
  })

  it('reopened at this step, goes into the account the profile has, not a new one', async () => {
    // Setup left at the statement (to go and export it) reopens here, with nothing made on this
    // visit; so does setup run again over a profile that has an account.
    const db = await getDB()
    const main = (await db.add('accounts', {
      name: 'Main Checking',
      type: 'giro',
      currency: 'EUR',
      balance: 1500,
      profile_id: 1,
    })) as number
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    expect(options().find((o) => o.selected)?.text).toBe('Main Checking')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect((await accounts()).map((a) => a.name)).toEqual(['Main Checking'])
    const stored = await transactions()
    expect(stored).toHaveLength(7)
    expect(new Set(stored.map((t) => t.account_id))).toEqual(new Set([main]))
  })

  it("reopened with several accounts, picks the newest in the statement's currency", async () => {
    const db = await getDB()
    for (const [name, currency] of [
      ['Old euros', 'EUR'],
      ['New euros', 'EUR'],
      ['Dollars', 'USD'],
    ]) {
      await db.add('accounts', { name, type: 'giro', currency, balance: 100, profile_id: 1 })
    }
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    // The newest account is in dollars; the statement is in euros.
    expect(options().find((o) => o.selected)?.text).toBe('New euros')
    // Listed by name, as both runtimes list accounts (shared/householdOrder.ts).
    expect(options().map((o) => o.text)).toEqual([
      'Dollars',
      'New euros',
      'Old euros',
      expect.stringMatching(/^New account: Revolut/),
    ])
  })

  it('reopened with accounts only in another currency, a statement goes into a new account', async () => {
    const db = await getDB()
    await db.add('accounts', {
      name: 'Dollars',
      type: 'giro',
      currency: 'USD',
      balance: 100,
      profile_id: 1,
    })
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    // The statement is in euros; the only account keeps dollars.
    expect(options().find((o) => o.selected)?.text).toMatch(/^New account: Revolut/)
  })

  it('counts a row the statement repeats once, as the import does', async () => {
    await openAt('import')
    // The last row twice, to the second: the statement's own repeat, left out of the import.
    choose('revolut.csv', revolut([...REVOLUT_ROWS, REVOLUT_ROWS[6]]))
    await readUntil('ready')

    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent).toBe('Import 7 new rows')
    // Its own repeat: no earlier file holds it, so the card does not say one does.
    expect(byTestId('onboarding-import-repeats')).toBeNull()
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect(await transactions()).toHaveLength(7)
  })

  it('counts only what is new when part of the statement is here already', async () => {
    await openAt('import')
    choose('revolut.csv', revolut(REVOLUT_ROWS.slice(0, 3)))
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    await reopenAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    expect(byTestId('onboarding-import-meta')?.textContent).toBe('Revolut · 4 new transactions')
    expect(host.textContent).toContain(
      '3 transactions in it are here already and stay as they are.'
    )
    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent).toBe('Import 4 new rows')
  })

  it('says when nothing in it is new, and Continue goes on to Done', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    // A setup that has brought nothing in yet: after a reload, its import is the profile's, not
    // this run's (within one run it counts, and Continue goes on to its subscriptions).
    setOnboardingOwner(null)
    setOnboardingOwner('local')
    await reopenAt('import')
    choose('revolut.csv', revolut())
    await readUntil('nothing-new')

    expect(byTestId('onboarding-import-nothing-new')?.textContent).toBe(
      'Nothing new: every transaction in it is here already.'
    )
    expect(footer()).toEqual([{ id: 'onboarding-next', text: 'Continue' }])
    byTestId('onboarding-next')!.click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('done')
    })
    expect(await transactions()).toHaveLength(7)
  })

  it('asks before Skip drops a statement ready to import, and stays when told to keep it', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    byTestId('onboarding-import-skip')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests().map((r) => [r.message, r.confirmText, r.cancelText])).toEqual([
        [
          'Leave this statement out? Nothing from it is imported. The Import page can bring it in later.',
          'Leave it out',
          'Keep it',
        ],
      ])
    })
    resolveConfirm(confirmRequests()[0].id, false)
    await settle()
    expect(onboardingStep()).toBe('import')
    expect(fileState()).toBe('ready')

    byTestId('onboarding-import-skip')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0].id, true)
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('done')
    })
    expect(await transactions()).toEqual([])
  })

  it('forgets the file on Remove, back to the picker', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    byTestId('onboarding-import-remove')!.click()
    await settle()

    expect(byTestId('onboarding-import-file')).toBeNull()
    expect(byTestId('onboarding-import-pick')).not.toBeNull()
    expect(footer().map((b) => b.id)).toEqual([
      'onboarding-import-skip',
      'onboarding-import-choose',
    ])
  })
})

describe('a file the step cannot import', () => {
  it('says it does not know the bank, and Open in Import leaves setup waiting there with the file', async () => {
    await openAt('import')
    const file = choose('export.csv', UNKNOWN_TABLE)
    await readUntil('unreadable')

    expect(byTestId('onboarding-import-problem')?.textContent).toBe(
      "We don't recognise the bank in this file. The Import page reads it once you match its columns."
    )
    expect(footer()).toEqual([
      { id: 'onboarding-import-skip', text: 'Skip' },
      { id: 'onboarding-import-open', text: 'Open in Import' },
    ])

    byTestId('onboarding-import-open')!.click()

    // Closed, with nothing decided: setup waits for the way back (maff, 19 Nov).
    expect(onboardingOpen()).toBe(false)
    expect(getOnboardingStatus('local')).toBeNull()
    expect(setupWaiting()).toBe(true)
    expect(window.location.hash).toBe('#import')
    // File Upload reads any table, and goes on to matching its columns.
    expect(handedImportFile()).toEqual({ file, tab: 'file-upload', typed: [] })
    expect(await transactions()).toEqual([])

    // Back to setup, with nothing imported on the way: the statement step again.
    await expect(resumeOnboarding()).resolves.toBe('opened')
    expect(onboardingStep()).toBe('import')
  })

  it('after a statement it imported, Open in Import comes back to the subscriptions', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    // Back to the statement, and a second file setup cannot read.
    goToOnboardingStep('import')
    await settle()
    byTestId('onboarding-import-another')!.click()
    await settle()
    choose('export.csv', UNKNOWN_TABLE)
    await readUntil('unreadable')

    byTestId('onboarding-import-open')!.click()
    await expect(resumeOnboarding()).resolves.toBe('opened')

    expect(onboardingStep()).toBe('subscriptions')
  })

  it('hands a bank statement with no transactions in it to Bank Imports', async () => {
    await openAt('import')
    const file = choose('revolut.csv', revolut([]))
    await readUntil('unreadable')

    expect(byTestId('onboarding-import-problem')?.textContent).toBe(
      "We couldn't read any transactions in this file. The Import page shows what's in it."
    )
    byTestId('onboarding-import-open')!.click()

    expect(handedImportFile()).toEqual({ file, tab: 'bank-imports', typed: [] })
  })

  it('goes on without it: Skip asks nothing, hands nothing over, and goes to Done', async () => {
    await openAt('import')
    choose('export.csv', UNKNOWN_TABLE)
    await readUntil('unreadable')

    byTestId('onboarding-import-skip')!.click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('done')
    })
    expect(confirmRequests()).toEqual([])
    expect(handedImportFile()).toBeNull()
    expect(onboardingOpen()).toBe(true)
  })
})

describe('back on the step after an import', () => {
  it('shows what went in, and Continue goes on to the subscriptions it made possible', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    goToOnboardingStep('import')
    await settle()

    expect(fileState()).toBe('imported')
    expect(byTestId('onboarding-import-done')?.textContent).toMatch(
      /^Imported 7 transactions into .+\.$/
    )
    expect(byTestId('onboarding-import-another')).not.toBeNull()
    byTestId('onboarding-next')!.click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    })
  })
})

/**
 * A YNAB Register file (Export Plan's download), hand-typed: two accounts, a starting balance
 * each, a pay cheque, groceries and one transfer written as YNAB writes it, a row per account.
 * Every name and amount is made up. Three transactions come out: the transfer imports once.
 */
const registerRow = (
  account: string,
  date: string,
  payee: string,
  [group, category]: [string, string],
  memo: string,
  outflow: string,
  inflow: string
) =>
  [
    account,
    '',
    date,
    payee,
    group ? `${group}: ${category}` : '',
    group,
    category,
    memo,
    outflow,
    inflow,
    'Cleared',
  ]
    .map((c) => `"${c}"`)
    .join(',')
const TO_ASSIGN: [string, string] = ['Inflow', 'Ready to Assign']
const REGISTER = [
  '"Account","Flag","Date","Payee","Category Group/Category","Category Group","Category","Memo","Outflow","Inflow","Cleared"',
  registerRow(
    'Test Checking',
    '01/02/2026',
    'Starting Balance',
    TO_ASSIGN,
    '',
    '$0.00',
    '$1,250.00'
  ),
  registerRow(
    'Test Savings',
    '01/02/2026',
    'Starting Balance',
    TO_ASSIGN,
    '',
    '$0.00',
    '$3,000.00'
  ),
  registerRow(
    'Test Checking',
    '01/05/2026',
    'Example Employer',
    TO_ASSIGN,
    'Pay',
    '$0.00',
    '$2,400.00'
  ),
  registerRow(
    'Test Checking',
    '01/14/2026',
    'Corner Grocer',
    ['Everyday', 'Groceries'],
    '',
    '$54.20',
    '$0.00'
  ),
  registerRow(
    'Test Checking',
    '01/20/2026',
    'Transfer : Test Savings',
    ['', ''],
    'Top-up',
    '$200.00',
    '$0.00'
  ),
  registerRow(
    'Test Savings',
    '01/20/2026',
    'Transfer : Test Checking',
    ['', ''],
    'Top-up',
    '$0.00',
    '$200.00'
  ),
].join('\n')
const REGISTER_NAME = 'Test Plan as of 2026-01-31 Register.csv'

/** A later export of the same plan: Test Checking opens at 1,500.00, Test Savings at nothing. */
const LATER_REGISTER = [
  REGISTER.split('\n')[0],
  registerRow(
    'Test Checking',
    '01/13/2026',
    'Starting Balance',
    TO_ASSIGN,
    '',
    '$0.00',
    '$1,500.00'
  ),
  registerRow(
    'Test Checking',
    '01/15/2026',
    'Example Employer',
    TO_ASSIGN,
    'Pay',
    '$0.00',
    '$100.00'
  ),
  registerRow(
    'Test Savings',
    '01/16/2026',
    'Example Bank',
    TO_ASSIGN,
    'Interest',
    '$0.00',
    '$5.00'
  ),
].join('\n')

describe('a YNAB Register file', () => {
  it('says on the picker which YNAB file to bring', async () => {
    await openAt('import')

    expect(byTestId('onboarding-import-ynab')?.textContent).toBe(
      "Moving from YNAB? Choose the Register file from its Export Plan download here. Each row goes to its own account, transfers stay transfers, and YNAB's starting balances go to accounts that are new or still empty."
    )
  })

  it('sends each row to the account it names, with no account to choose', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER)
    await readUntil('ready')

    expect(byTestId('onboarding-import-meta')?.textContent).toBe('YNAB · 3 new transactions')
    expect(byTestId('onboarding-import-target')).toBeNull()
    expect(byTestId('onboarding-import-accounts')?.textContent).toBe(
      'Each row goes to its own account: Test Checking and Test Savings.'
    )
    // Neither starts below zero: no question about what they are.
    expect(byTestId('onboarding-import-types')).toBeNull()
    await counted()
    expect(footer()).toEqual([
      { id: 'onboarding-import-skip', text: 'Skip' },
      { id: 'onboarding-import-selected', text: 'Import 3 new rows' },
    ])
  })

  it('makes only the accounts the file names, and says where the rows went', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER)
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    // No account for the file itself: no "YNAB" beside the two it names.
    const made = await accounts()
    expect(made.map((a) => a.name).sort()).toEqual(['Test Checking', 'Test Savings'])
    expect(await transactions()).toHaveLength(3)

    goToOnboardingStep('import')
    await settle()
    expect(byTestId('onboarding-import-done')?.textContent).toBe(
      'Imported 3 transactions into Test Checking and Test Savings.'
    )
  })

  it('leaves the account setup just made out of it', async () => {
    await openAt('account')
    const name = byTestId('onboarding-account-name') as HTMLInputElement
    name.focus()
    name.value = 'Main checking'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    byTestId('onboarding-account-create')!.click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    }, waitLong)

    choose(REGISTER_NAME, REGISTER)
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    const made = await accounts()
    expect(made.map((a) => a.name).sort()).toEqual([
      'Main checking',
      'Test Checking',
      'Test Savings',
    ])
    const main = made.find((a) => a.name === 'Main checking')!
    expect((await transactions()).filter((t) => t.account_id === main.id)).toEqual([])

    goToOnboardingStep('import')
    await settle()
    expect(byTestId('onboarding-import-done')?.textContent).toBe(
      'Imported 3 transactions into Test Checking and Test Savings.'
    )
  })

  it('forgets the starting balances with the file: the next one opens its accounts on its own', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER)
    await readUntil('ready')
    // Removed, and another export chosen. The step shows no starting balance to check.
    byTestId('onboarding-import-remove')!.click()
    await settle()
    choose('Test Plan as of 2026-02-28 Register.csv', LATER_REGISTER)
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    const opened = Object.fromEntries(
      (await accounts()).map((a) => [a.name as string, [a.starting_balance, a.balance]])
    )
    expect(opened).toEqual({ 'Test Checking': [1500, 1600], 'Test Savings': [0, 5] })
  })
})

/**
 * The same plan with a card YNAB tracks: it starts 640.00 below zero, and a purchase goes on it.
 * As a current account it read as a 640.00 overdraft, expensive debt that held Solid ground back
 * (3 Nov review A4).
 */
const REGISTER_WITH_CARD = [
  REGISTER,
  registerRow('Test Card', '01/02/2026', 'Starting Balance', TO_ASSIGN, '', '$640.00', '$0.00'),
  registerRow(
    'Test Card',
    '01/16/2026',
    'Corner Grocer',
    ['Everyday', 'Groceries'],
    '',
    '$32.10',
    '$0.00'
  ),
].join('\n')

/** The type each account was made as, by name. */
const typesByName = async () =>
  Object.fromEntries((await accounts()).map((a) => [a.name as string, a.type as string]))

/** The question about the accounts that start below zero: each row's name and its choice. */
const typeRows = () =>
  [...(byTestId('onboarding-import-types')?.querySelectorAll<HTMLLabelElement>('label') ?? [])].map(
    (row) => {
      const select = row.querySelector('select')!
      return {
        name: row.querySelector('[data-test-id="onboarding-import-type-name"]')?.textContent,
        chosen: select.value,
        options: [...select.options].map((o) => o.textContent),
      }
    }
  )

describe('a YNAB Register file with an account that starts below zero', () => {
  it('asks what it is, with Credit card chosen, and makes it one', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER_WITH_CARD)
    await readUntil('ready')

    expect(byTestId('onboarding-import-types-lead')?.textContent).toBe(
      'Starts below zero, as a card often does. What kind of account is it?'
    )
    // The Import page's own choices; the accounts that start above zero are not asked about.
    expect(typeRows()).toEqual([
      {
        name: 'Test Card',
        chosen: 'credit',
        options: ['Giro', 'Savings', 'Investment', 'Cash', 'Credit card'],
      },
    ])
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect(await typesByName()).toEqual({
      'Test Card': 'credit',
      'Test Checking': 'giro',
      'Test Savings': 'giro',
    })
  })

  it('makes it what the person chose instead', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER_WITH_CARD)
    await readUntil('ready')
    const select = byTestId('onboarding-import-types')!.querySelector('select')!
    select.value = 'giro'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(typeRows()[0].chosen).toBe('giro')

    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect((await typesByName())['Test Card']).toBe('giro')
  })

  it('says it of each, when more than one does', async () => {
    const withLoan = [
      REGISTER_WITH_CARD,
      registerRow(
        'Car Loan',
        '01/02/2026',
        'Starting Balance',
        TO_ASSIGN,
        '',
        '$9,800.00',
        '$0.00'
      ),
    ].join('\n')
    await openAt('import')
    choose(REGISTER_NAME, withLoan)
    await readUntil('ready')
    expect(byTestId('onboarding-import-types-lead')?.textContent).toBe(
      'These start below zero, as cards often do. What kind of account is each?'
    )
    expect(typeRows().map((row) => [row.name, row.chosen])).toEqual([
      ['Test Card', 'credit'],
      ['Car Loan', 'credit'],
    ])
  })

  it('asks nothing of an account the profile already has, which keeps its type', async () => {
    const db = await getDB()
    await db.add('accounts', {
      name: 'Test Card',
      type: 'giro',
      currency: 'USD',
      balance: 0,
      profile_id: 1,
    })
    await openAt('import')
    choose(REGISTER_NAME, REGISTER_WITH_CARD)
    await readUntil('ready')
    expect(byTestId('onboarding-import-types')).toBeNull()
  })

  it('forgets the choice with the file: another file starts from Credit card again', async () => {
    await openAt('import')
    choose(REGISTER_NAME, REGISTER_WITH_CARD)
    await readUntil('ready')
    const select = byTestId('onboarding-import-types')!.querySelector('select')!
    select.value = 'cash'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    // Removed, and chosen again.
    byTestId('onboarding-import-remove')!.click()
    await settle()
    choose(REGISTER_NAME, REGISTER_WITH_CARD)
    await readUntil('ready')
    expect(typeRows()[0].chosen).toBe('credit')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect((await typesByName())['Test Card']).toBe('credit')
  })
})

describe('leaving setup at its subscriptions', () => {
  /** What Close asks there; then Stay. */
  const closeAsks = async (): Promise<string> => {
    byTestId('onboarding-skip')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    const [{ id, message }] = confirmRequests()
    resolveConfirm(id, false)
    await settle()
    return typeof message === 'string' ? message : message.join(' ')
  }

  it('after a statement went in on this visit, says the import is kept', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)

    expect(await closeAsks()).toBe(
      'Leave setup? Your import is saved, and Bills can scan for subscriptions any time.'
    )
    expect(onboardingStep()).toBe('subscriptions')
  })

  it('reopened there with nothing imported on this visit, claims no import', async () => {
    await openAt('subscriptions')

    expect(await closeAsks()).toBe(
      'Leave setup? Bills can scan your transactions for subscriptions any time, and Settings can run setup again.'
    )
    expect(onboardingStep()).toBe('subscriptions')
  })
})

describe('the balance setup was given (review M2)', () => {
  /** Setup's account step, with a name and what was typed as the balance. */
  async function makeAccount(balance: string): Promise<void> {
    await openAt('account')
    for (const [id, value] of [
      ['onboarding-account-name', 'Main checking'],
      ['onboarding-account-balance', balance],
    ] as const) {
      const input = byTestId(id) as HTMLInputElement
      input.focus()
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    byTestId('onboarding-account-create')!.click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    }, waitLong)
  }

  async function importStatement(): Promise<void> {
    choose('revolut.csv', revolut())
    await readUntil('ready')
    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
  }

  it('is what the account reads today once a statement is in, the statement worked back from it', async () => {
    await makeAccount('1240.50')
    await importStatement()
    // The statement nets +1,888.85, all of it dated before today.
    await vi.waitFor(async () => {
      const [main] = await accounts()
      expect(main.balance).toBeCloseTo(1240.5, 6)
      expect(main.starting_balance).toBeCloseTo(1240.5 - 1888.85, 6)
    }, waitLong)
    expect(await transactions()).toHaveLength(7)
  })

  it('holds across a reload between the account and the statement', async () => {
    // Off to the bank to export the statement, and back: setup reopens at the statement.
    await makeAccount('1240.50')
    await reopenAt('import')
    await importStatement()
    await vi.waitFor(async () => {
      const [main] = await accounts()
      expect(main.balance).toBeCloseTo(1240.5, 6)
    }, waitLong)
  })

  it('goes with a file handed to the Import page, for its import to work back from', async () => {
    await makeAccount('1240.50')
    const [main] = await accounts()
    const file = choose('export.csv', UNKNOWN_TABLE)
    await readUntil('unreadable')
    byTestId('onboarding-import-open')!.click()

    expect(handedImportFile()?.typed).toEqual([
      { id: main.id, figure: 1240.5, asOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    ])
    expect(handedImportFile()?.file).toBe(file)
    // Setup waits, and keeps its own copy for the statements still to come; leaving it forgets it.
    expect(localStorage.getItem('finance_setup_balances')).not.toBeNull()
    skipOnboarding()
    expect(localStorage.getItem('finance_setup_balances')).toBeNull()
  })

  it('is forgotten once setup is left, so a later import adds up as it comes', async () => {
    await makeAccount('1240.50')
    skipOnboarding()
    expect(localStorage.getItem('finance_setup_balances')).toBeNull()
  })

  it('left blank, says nothing about the bank, and the statement adds up from zero', async () => {
    await makeAccount('')
    await importStatement()
    await settle()
    await settle()
    const [main] = await accounts()
    expect(main.balance).toBeCloseTo(1888.85, 6)
    expect(main.starting_balance ?? 0).toBeCloseTo(0, 6)
  })
})

/**
 * Several statements at once (maff, 19 Nov): the picker took one file, and the step had no way to
 * add another. An N26 export, hand-typed with made-up payees and amounts: three transactions.
 */
const N26 = [
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"',
  '2026-06-03,2026-06-03,Example Bakery,,Presentment,,Main Account,-4.20,,,',
  '2026-06-09,2026-06-09,Example Gym,,Presentment,,Main Account,-29.00,,,',
  '2026-06-15,2026-06-15,Example Employer,,Credit Transfer,Salary June,Main Account,1800.00,,,',
].join('\n')

/** Choose several files at once, as the system's picker hands them over. */
function chooseMany(files: readonly [string, string][]): File[] {
  const picked = files.map(([name, text]) => new File([text], name, { type: 'text/csv' }))
  const input = byTestId('onboarding-import-input') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: picked, configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return picked
}

/** Each file's card: its name, where it is, and what its meta line says. */
const cards = () =>
  [...host.querySelectorAll<HTMLElement>('[data-test-id="onboarding-import-file"]')].map(
    (card) => ({
      file: card.getAttribute('data-file'),
      state: card.getAttribute('data-state'),
      meta: card.querySelector('[data-test-id="onboarding-import-meta"]')?.textContent ?? null,
    })
  )

const cardOf = (name: string): HTMLElement =>
  host.querySelector<HTMLElement>(`[data-test-id="onboarding-import-file"][data-file="${name}"]`)!

/** The account a card's "Goes into" has chosen, as it reads. */
const targetOf = (name: string) => {
  const select = cardOf(name).querySelector<HTMLSelectElement>(
    '[data-test-id="onboarding-import-target"]'
  )
  return select ? select.options[select.selectedIndex]?.textContent : null
}

async function allRead(): Promise<void> {
  await vi.waitFor(() => {
    const states = cards().map((card) => card.state)
    expect(states.length).toBeGreaterThan(0)
    expect(states).not.toContain('reading')
  }, waitLong)
}

describe('several statements at once', () => {
  it('takes several files from the picker', async () => {
    await openAt('import')
    expect((byTestId('onboarding-import-input') as HTMLInputElement).multiple).toBe(true)
  })

  it('reads each on a card of its own, and imports them all in one tap', async () => {
    await openAt('import')
    chooseMany([
      ['revolut.csv', revolut()],
      ['n26.csv', N26],
    ])
    await allRead()

    expect(cards()).toEqual([
      { file: 'revolut.csv', state: 'ready', meta: 'Revolut · 7 new transactions' },
      { file: 'n26.csv', state: 'ready', meta: 'N26 · 3 new transactions' },
    ])
    expect(targetOf('revolut.csv')).toBe('New account: Revolut EUR')
    expect(targetOf('n26.csv')).toBe('New account: N26 EUR')
    await counted()
    expect(footer()).toEqual([
      { id: 'onboarding-import-skip', text: 'Skip' },
      { id: 'onboarding-import-selected', text: 'Import 10 new rows' },
    ])

    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    const made = await accounts()
    expect(made.map((a) => a.name).sort()).toEqual(['N26 EUR', 'Revolut EUR'])
    const stored = await transactions()
    expect(stored).toHaveLength(10)
    const idOf = (name: string) => made.find((a) => a.name === name)!.id
    expect(stored.filter((t) => t.account_id === idOf('Revolut EUR'))).toHaveLength(7)
    expect(stored.filter((t) => t.account_id === idOf('N26 EUR'))).toHaveLength(3)

    goToOnboardingStep('import')
    await settle()
    expect(byTestId('onboarding-import-done')?.textContent).toBe(
      'Imported 10 transactions into Revolut EUR and N26 EUR.'
    )
  })

  it('imports a transaction two overlapping statements of one account both hold once', async () => {
    await openAt('import')
    chooseMany([
      ['revolut-april-june.csv', revolut(REVOLUT_ROWS.slice(0, 5))],
      ['revolut-june-july.csv', revolut(REVOLUT_ROWS.slice(3))],
    ])
    await allRead()

    expect(cards().map((card) => card.meta)).toEqual([
      'Revolut · 5 new transactions',
      'Revolut · 2 new transactions',
    ])
    expect(targetOf('revolut-june-july.csv')).toBe(targetOf('revolut-april-june.csv'))
    expect(
      cardOf('revolut-june-july.csv').querySelector('[data-test-id="onboarding-import-repeats"]')
        ?.textContent
    ).toBe('2 transactions in it are in an earlier file too, and go in once.')
    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent?.trim()).toBe('Import 7 new rows')

    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    expect(await transactions()).toHaveLength(7)
  })

  it('Add another file opens the picker again, and the file it brings joins the others', async () => {
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')
    const input = byTestId('onboarding-import-input') as HTMLInputElement
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined)

    byTestId('onboarding-import-add')!.click()
    expect(opened).toHaveBeenCalledOnce()
    choose('n26.csv', N26)
    await allRead()

    expect(cards().map((card) => card.file)).toEqual(['revolut.csv', 'n26.csv'])
    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent?.trim()).toBe('Import 10 new rows')
  })

  it('takes several files dropped on the step', async () => {
    await openAt('import')
    const dropped = [
      new File([revolut()], 'revolut.csv', { type: 'text/csv' }),
      new File([N26], 'n26.csv', { type: 'text/csv' }),
    ]
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: dropped } })
    byTestId('onboarding-import-pick')!.dispatchEvent(drop)
    await allRead()

    expect(cards().map((card) => card.state)).toEqual(['ready', 'ready'])
    expect(drop.defaultPrevented).toBe(true)
  })

  it('Remove takes one file out, and the rest are counted again without it', async () => {
    await openAt('import')
    chooseMany([
      ['revolut.csv', revolut()],
      ['n26.csv', N26],
    ])
    await allRead()

    cardOf('revolut.csv')
      .querySelector<HTMLButtonElement>('[data-test-id="onboarding-import-remove"]')!
      .click()
    await allRead()

    expect(cards()).toEqual([{ file: 'n26.csv', state: 'ready', meta: 'N26 · 3 new transactions' }])
    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent?.trim()).toBe('Import 3 new rows')
  })

  it('sets aside a file it cannot read, imports the rest, and then offers Import for it', async () => {
    await openAt('import')
    const [, unknown] = chooseMany([
      ['revolut.csv', revolut()],
      ['export.csv', UNKNOWN_TABLE],
    ])
    await allRead()

    expect(cards().map((card) => card.state)).toEqual(['ready', 'unreadable'])
    expect(cardOf('export.csv').textContent).toContain("We don't recognise the bank in this file.")
    // Nothing goes to Import while the statement beside it waits to be imported.
    expect(byTestId('onboarding-import-open-file')).toBeNull()
    await counted()
    expect(byTestId('onboarding-import-selected')?.textContent?.trim()).toBe('Import 7 new rows')

    await tapImport()
    await vi.waitFor(() => {
      expect(byTestId('onboarding-import-done')).not.toBeNull()
    }, waitLong)
    // It stays on the step, for the file set aside.
    expect(onboardingStep()).toBe('import')
    expect(await transactions()).toHaveLength(7)
    const open = byTestId('onboarding-import-open-file')!
    expect(open.textContent).toBe('Open export.csv in Import')

    open.click()
    expect(setupWaiting()).toBe(true)
    expect(handedImportFile()).toEqual({ file: unknown, tab: 'file-upload', typed: [] })
    await expect(resumeOnboarding()).resolves.toBe('opened')
    expect(onboardingStep()).toBe('subscriptions')
  })

  it("keeps a YNAB Register file's rows in the accounts it names, beside a bank statement", async () => {
    await openAt('import')
    chooseMany([
      [REGISTER_NAME, REGISTER],
      ['revolut.csv', revolut()],
    ])
    await allRead()

    expect(cardOf(REGISTER_NAME).textContent).toContain(
      'Each row goes to its own account: Test Checking and Test Savings.'
    )
    expect(targetOf(REGISTER_NAME)).toBeNull()
    expect(targetOf('revolut.csv')).toBe('New account: Revolut EUR')

    await tapImport()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('subscriptions')
    }, waitLong)
    const made = await accounts()
    expect(made.map((a) => a.name).sort()).toEqual(['Revolut EUR', 'Test Checking', 'Test Savings'])
    expect(await transactions()).toHaveLength(10)
  })
})

/**
 * Where each file goes by default (maff's screenshot: a Revolut statement read "Goes into:
 * Erste"). An account of that bank when there is one; the main account for the first bank; a new
 * account named for the bank for every other one, and for any bank the main account is not.
 */
describe('the account each file goes into', () => {
  const account = async (name: string, extra: Row = {}) =>
    (await (
      await getDB()
    ).add('accounts', {
      name,
      type: 'giro',
      currency: 'EUR',
      balance: 0,
      profile_id: 1,
      ...extra,
    })) as number

  it('is never an account named for another bank', async () => {
    await account('Erste')
    await openAt('import')
    choose('revolut.csv', revolut())
    await readUntil('ready')

    expect(targetOf('revolut.csv')).toBe('New account: Revolut EUR')
  })

  it("is the bank's own account when the profile has one", async () => {
    await account('Main checking')
    await account('N26 Joint')
    await openAt('import')
    chooseMany([
      ['revolut.csv', revolut()],
      ['n26.csv', N26],
    ])
    await allRead()

    expect(targetOf('revolut.csv')).toBe('Main checking')
    expect(targetOf('n26.csv')).toBe('N26 Joint')
  })

  it('is the main account for the first bank, and a new account for the next', async () => {
    await account('Main checking')
    await openAt('import')
    chooseMany([
      ['revolut.csv', revolut()],
      ['n26.csv', N26],
    ])
    await allRead()

    expect(targetOf('revolut.csv')).toBe('Main checking')
    expect(targetOf('n26.csv')).toBe('New account: N26 EUR')
  })
})

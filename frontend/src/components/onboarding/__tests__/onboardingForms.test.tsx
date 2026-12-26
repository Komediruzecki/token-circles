/**
 * The onboarding wizard's space step (its name screen, then About this space), "Add your main
 * account" and subscriptions steps, run against the real local-first router on fake-indexeddb.
 *
 * Both forms used to toast a caught error's own words with nothing marked, and a blank name kept
 * the button disabled without saying why. Now each checks by the rules both runtimes run and marks
 * the field in their words; a refusal from the runtime is marked at its field, or said in the
 * step's notice when no field is the reason. The subscriptions step's action used to move on
 * whether or not anything was added.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_MESSAGES } from '../../../../../shared/accountSchema'
import { BILL_MESSAGES } from '../../../../../shared/billSchema'
import { profileNameTaken } from '../../../../../shared/profileSchema'
import { PROFILE_MESSAGES } from '../../../../../shared/profileSchema.messages'
import { getProfiles, setCurrentProfile, setProfiles } from '../../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { onboardingStep, skipOnboarding, startOnboarding } from '../../../core/onboardingStore'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'

type Row = Record<string, unknown>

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
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const toast of toasts()) removeToast(toast.id)
  setProfiles([
    { id: 1, name: 'Personal' },
    { id: 2, name: 'Household' },
  ] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  skipOnboarding()
  setCurrentProfile(null)
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function openAt(step: 'space' | 'account' | 'subscriptions'): Promise<void> {
  startOnboarding(step)
  const { OnboardingWizard } = await import('../OnboardingWizard')
  dispose = render(() => <OnboardingWizard selectProfiles={() => {}} />, host)
  await settle()
}

const byTestId = (id: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

function type(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

const nameField = () => byTestId('onboarding-profile-name') as HTMLInputElement
const NAME_HINT = 'It shows as a profile in the menu.'
const continueButton = () => byTestId('onboarding-next') as HTMLButtonElement
const aboutScreen = () => byTestId('onboarding-step-about')

/** The space step's second screen: its name screen is continued past, as it was left. */
async function openAbout(): Promise<void> {
  await openAt('space')
  continueButton().click()
  await vi.waitFor(() => {
    expect(aboutScreen()).not.toBeNull()
  })
}

async function storedProfile(id: number): Promise<Row | undefined> {
  return (await (await getDB()).get('profiles', id)) as Row | undefined
}

describe('naming your space', () => {
  // Review M20: setup says "space", the word it was given; the field, the default name and the
  // menu say "profile". The field's hint says once how the two meet.
  it('says under the name that the space shows as a profile in the menu', async () => {
    await openAt('space')
    expect(byTestId('onboarding-step-space')?.textContent).toContain('your space')
    expect(host.querySelector(`label[for="${nameField().id}"]`)?.textContent).toBe('Profile name')
    expect(describedBy(nameField())).toBe(NAME_HINT)
  })

  it("marks a blank name in the rules' words, focuses it, and stays on the step", async () => {
    await openAt('space')
    type(nameField(), '  ')

    continueButton().click()
    await settle()

    expect(nameField().getAttribute('aria-invalid')).toBe('true')
    // The message first, then the field's hint (Field.tsx).
    expect(describedBy(nameField())).toBe(`${PROFILE_MESSAGES.name} | ${NAME_HINT}`)
    expect(document.activeElement).toBe(nameField())
    expect(onboardingStep()).toBe('space')
    expect(aboutScreen()).toBeNull()
    expect((await storedProfile(1))?.name).toBe('Personal')
    expect(failureToasts()).toEqual([])
  })

  it("marks a name another profile has, in the runtime's words", async () => {
    await openAt('space')
    type(nameField(), 'household')

    continueButton().click()

    await vi.waitFor(() => {
      expect(describedBy(nameField())).toBe(`${profileNameTaken('Household').name} | ${NAME_HINT}`)
    })
    expect(nameField().getAttribute('aria-invalid')).toBe('true')
    expect(onboardingStep()).toBe('space')
    expect((await storedProfile(1))?.name).toBe('Personal')
    expect(failureToasts()).toEqual([])
  })

  it('keeps the currency chosen while the name is edited, saves both, and asks about the space next', async () => {
    await openAt('space')
    type(byTestId('onboarding-currency') as HTMLSelectElement, 'GBP')
    type(nameField(), 'Our money')

    continueButton().click()

    await vi.waitFor(() => {
      expect(aboutScreen()).not.toBeNull()
    })
    // Still the space step: About this space is its second screen, and step 1 of 3.
    expect(onboardingStep()).toBe('space')
    expect(byTestId('onboarding-progress')?.textContent).toBe('Step 1 of 3')
    expect(localStorage.getItem('localCurrency')).toBe('GBP')
    expect((await storedProfile(1))?.name).toBe('Our money')
    expect(getProfiles().find((p) => p.id === 1)?.name).toBe('Our money')
    expect(failureToasts()).toEqual([])

    continueButton().click()
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('account')
    })
  })

  it('goes back from About this space to the name, as it was saved', async () => {
    await openAt('space')
    type(nameField(), 'Our money')
    continueButton().click()
    await vi.waitFor(() => {
      expect(aboutScreen()).not.toBeNull()
    })

    byTestId('onboarding-back')!.click()
    await settle()

    expect(aboutScreen()).toBeNull()
    expect(nameField().value).toBe('Our money')
    // The name screen is where setup starts: nothing to go back to.
    expect(byTestId('onboarding-back')).toBeNull()
  })
})

describe('asking where you live and who the space covers', () => {
  const chip = (id: string) => byTestId(`onboarding-space-${id}`) as HTMLLabelElement
  const radio = (id: string) => chip(id).querySelector('input') as HTMLInputElement

  async function stored(key = 'guidance:1'): Promise<unknown> {
    const row = (await (await getDB()).get('settings', key)) as { value?: string } | undefined
    return row?.value === undefined ? undefined : JSON.parse(row.value)
  }

  it('asks both questions as guidance.md writes them, and says they are optional', async () => {
    await openAbout()
    const legends = [...host.querySelectorAll('legend')].map((l) => l.textContent)
    expect(legends).toEqual([
      'Where do you live?',
      'Who does this space cover?',
      'Adults',
      'Children',
    ])
    // The screen's lead says why it asks, so the line under the region question is left out.
    expect(byTestId('onboarding-space-region')?.textContent).not.toContain(
      'We compare your numbers with official statistics for that place.'
    )
    const labels = (prefix: string) =>
      [...host.querySelectorAll<HTMLElement>(`[data-test-id^="onboarding-space-${prefix}-"]`)]
        .filter((el) => el.tagName === 'LABEL')
        .map((el) => el.textContent)
    expect(labels('region')).toEqual([
      'Germany',
      'Croatia',
      'Another EU country',
      'United Kingdom',
      'United States',
      'Somewhere else',
    ])
    // "3+" fits a phone's row; the radio is still named "3 or more".
    expect(labels('adults')).toEqual(['1', '2', '3+'])
    expect(labels('children')).toEqual(['0', '1', '2', '3+'])
    expect(radio('adults-3').getAttribute('aria-label')).toBe('3 or more')
    expect(radio('children-3').getAttribute('aria-label')).toBe('3 or more')
    expect(radio('adults-2').hasAttribute('aria-label')).toBe(false)
    expect(byTestId('onboarding-space-questions-lead')?.textContent).toBe(
      'Both are optional. They pick the official figures we compare your numbers with.'
    )
  })

  it('saves the answers chosen with the space, and moves on', async () => {
    await openAbout()
    chip('region-HR').click()
    chip('adults-2').click()
    chip('children-1').click()
    expect(radio('region-HR').checked).toBe(true)

    continueButton().click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('account')
    })
    expect(await stored()).toEqual({ region: 'HR', adults: 2, children: 1 })
    expect(failureToasts()).toEqual([])
  })

  it('counts a region left unanswered as skipped, and the household as not asked', async () => {
    await openAbout()
    continueButton().click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('account')
    })
    expect(await stored()).toEqual({ region: 'skipped' })
  })

  it('shows the answers the record holds, and keeps what it does not change', async () => {
    const record = { region: 'DE', children: 0, tenure: 'own_outright' }
    await (await getDB()).put('settings', { key: 'guidance:1', value: JSON.stringify(record) })
    await openAbout()
    await vi.waitFor(() => {
      expect(radio('region-DE').checked).toBe(true)
    })
    expect(radio('children-0').checked).toBe(true)

    chip('adults-3').click()
    continueButton().click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('account')
    })
    expect(await stored()).toEqual({ ...record, adults: 3 })
  })

  it('never puts skipped over a region only a newer build reads', async () => {
    await (await getDB()).put('settings', { key: 'guidance:1', value: '{"region":"AT"}' })
    await openAbout()
    continueButton().click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('account')
    })
    expect(await stored()).toEqual({ region: 'AT' })
  })
})

describe('creating your first account', () => {
  const field = (id: string) => byTestId(id) as HTMLInputElement
  const create = () => byTestId('onboarding-account-create') as HTMLButtonElement
  const accounts = async () => (await (await getDB()).getAll('accounts')) as Row[]

  it('marks a blank name and a balance that is not a number, and creates nothing', async () => {
    await openAt('account')
    type(field('onboarding-account-balance'), 'lots')

    create().click()
    await settle()

    const name = field('onboarding-account-name')
    expect(describedBy(name)).toBe(ACCOUNT_MESSAGES.name)
    expect(describedBy(field('onboarding-account-balance'))).toBe(
      `${ACCOUNT_MESSAGES.balance} | What your bank shows now. Entries you import here are worked back from it.`
    )
    expect(document.activeElement).toBe(name)
    expect(await accounts()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('puts a balance below zero with a button, in the word of its type, and refuses a lone minus', async () => {
    await openAt('account')
    const balance = field('onboarding-account-balance')
    const CARD_HINT = 'That is money the bank owes you. If you owe it, press "Owed".'
    const SETUP_HINT = 'What your bank shows now. Entries you import here are worked back from it.'
    type(field('onboarding-account-name'), 'Example card')
    const below = () =>
      host.querySelector<HTMLButtonElement>('[data-test-id="onboarding-account-balance-below"]')
    expect(below()!.textContent).toBe('Overdrawn')

    // On giro, a positive balance keeps the setup hint and never shows the card hint.
    type(balance, '240')
    expect(describedBy(balance)).toBe(SETUP_HINT)
    expect(host.textContent).not.toContain(CARD_HINT)

    type(field('onboarding-account-type'), 'credit')
    expect(below()!.textContent).toBe('Owed')
    // On a credit card, a positive balance replaces the hint with the card-ahead hint tied to it.
    expect(describedBy(balance)).toBe(CARD_HINT)

    // Pressing Owed with nothing typed enters "-" and refuses on submit.
    type(balance, '')
    below()!.focus()
    below()!.click()
    expect(balance.value).toBe('-')
    expect(document.activeElement).toBe(balance)
    create().click()
    await settle()
    expect(balance.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(balance)).toContain(ACCOUNT_MESSAGES.balance)
    expect(await accounts()).toEqual([])

    // Typing 240 on a card shows the card-ahead hint, and pressing Owed turns it to -240 and
    // restores the regular setup hint.
    type(balance, '240')
    expect(describedBy(balance)).toBe(CARD_HINT)
    below()!.click()
    expect(balance.value).toBe('-240')
    expect(below()!.getAttribute('aria-pressed')).toBe('true')
    expect(describedBy(balance)).toBe(SETUP_HINT)

    create().click()

    await vi.waitFor(async () => {
      expect(await accounts()).toEqual([
        expect.objectContaining({
          name: 'Example card',
          type: 'credit',
          balance: -240,
          starting_balance: -240,
        }),
      ])
    })
  })

  it('creates one with a comma for the cents and moves on to the statement, with no toast', async () => {
    await openAt('account')
    type(field('onboarding-account-name'), 'Main Checking')
    type(field('onboarding-account-balance'), '1234,56')

    create().click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    })
    expect(await accounts()).toEqual([
      expect.objectContaining({ name: 'Main Checking', balance: 1234.56, currency: 'EUR' }),
    ])
    // The next screen is the answer: a toast there sat over the header's Back and Close.
    expect(successToasts()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('adds the account on Enter in a field, as the footer button does', async () => {
    await openAt('account')
    type(field('onboarding-account-name'), 'Main Checking')

    field('onboarding-account-name').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    )

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    })
    expect(await accounts()).toEqual([expect.objectContaining({ name: 'Main Checking' })])
  })

  it('skips straight on when nothing was typed', async () => {
    await openAt('account')

    byTestId('onboarding-account-skip')!.click()
    await settle()

    expect(confirmRequests()).toEqual([])
    expect(onboardingStep()).toBe('import')
    expect(await accounts()).toEqual([])
  })

  it('asks before Skip drops what was typed, and stays when told to keep it', async () => {
    await openAt('account')
    type(field('onboarding-account-name'), 'Main Checking')

    byTestId('onboarding-account-skip')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests().map((r) => r.message)).toEqual([
        'Leave this account out? What you typed is not saved.',
      ])
    })
    resolveConfirm(confirmRequests()[0].id, false)
    await settle()
    expect(onboardingStep()).toBe('account')
    expect(field('onboarding-account-name').value).toBe('Main Checking')

    byTestId('onboarding-account-skip')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0].id, true)
    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('import')
    })
    expect(await accounts()).toEqual([])
  })

  it('says in the notice why an account in another currency was refused', async () => {
    await openAt('account')
    type(field('onboarding-account-name'), 'Travel')
    type(byTestId('onboarding-account-currency') as HTMLSelectElement, 'USD')

    create().click()

    await vi.waitFor(() => {
      expect(byTestId('onboarding-account-notice')?.textContent).toMatch(/Account balances use EUR/)
    })
    expect(await accounts()).toEqual([])
    expect(failureToasts()).toEqual([])
  })
})

describe('adding the subscriptions the scan found', () => {
  /** A charge `days` ago, as the transactions store keeps one. */
  const charge = (id: number, description: string, amount: number, days: number) => ({
    id,
    profile_id: 1,
    description,
    amount,
    type: 'expense',
    currency: 'EUR',
    amount_local: amount,
    date: new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10),
    created_at: '2026-01-01T00:00:00.000Z',
  })

  it('marks a refused price and stays on the step instead of moving on', async () => {
    const db = await getDB()
    let id = 1
    for (const days of [95, 65, 35, 5]) {
      await db.add('transactions', charge(id++, 'NETFLIX.COM AMSTERDAM', 13.99, days) as never)
      await db.add('transactions', charge(id++, 'Spotify P0FF8B1C34', 10.99, days) as never)
    }
    await openAt('subscriptions')
    const addContinue = () => byTestId('onboarding-subs-add-continue') as HTMLButtonElement | null
    await vi.waitFor(() => {
      expect(addContinue()?.textContent).toBe('Track 2 on Bills')
    })
    const netflixPrice = host.querySelector<HTMLInputElement>(
      '[data-name="Netflix"] [data-test-id="sub-scan-price"]'
    )!
    type(netflixPrice, '0')

    addContinue()!.click()
    await settle()

    expect(describedBy(netflixPrice)).toBe(BILL_MESSAGES.amountPositive)
    expect(onboardingStep()).toBe('subscriptions')
    expect(await db.getAll('bills')).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('tracks the ticked ones with no toast and no Rescan, and moves on to Done', async () => {
    const db = await getDB()
    let id = 1
    for (const days of [95, 65, 35, 5]) {
      await db.add('transactions', charge(id++, 'NETFLIX.COM AMSTERDAM', 13.99, days) as never)
      await db.add('transactions', charge(id++, 'Spotify P0FF8B1C34', 10.99, days) as never)
    }
    await openAt('subscriptions')
    const addContinue = () => byTestId('onboarding-subs-add-continue') as HTMLButtonElement | null
    await vi.waitFor(() => {
      expect(addContinue()?.textContent).toBe('Track 2 on Bills')
    })
    // Review M13: the step lists rent and phone bills too, so it is not headed "Subscriptions".
    expect(
      byTestId('onboarding-step-subscriptions')?.querySelector('h2')?.textContent?.trim()
    ).toBe('Regular payments we spotted')
    // The wizard scans once, after its import: no Rescan, and its own Add is the footer's.
    expect(byTestId('sub-scan-rescan')).toBeNull()
    expect(byTestId('sub-scan-add-btn')).toBeNull()

    addContinue()!.click()

    await vi.waitFor(() => {
      expect(onboardingStep()).toBe('done')
    })
    expect(((await db.getAll('bills')) as Row[]).map((b) => b.name).sort()).toEqual([
      'Netflix',
      'Spotify',
    ])
    expect(successToasts()).toEqual([])
    // The step's evaluation counts the profile's 8 charges as well as the 2 bills.
    await vi.waitFor(() => {
      expect(byTestId('onboarding-done-summary')?.textContent).toBe(
        'Personal has 8 transactions and 2 regular payments tracked on Bills.'
      )
    })
  })

  // Both listen for Escape on the document, the setup first: it asked "Leave setup?" over a find's
  // menu that was only being shut.
  it("shuts a find's menu on Escape, and asks to leave only once none is open", async () => {
    const db = await getDB()
    let id = 1
    for (const days of [95, 65, 35, 5]) {
      await db.add('transactions', charge(id++, 'NETFLIX.COM AMSTERDAM', 13.99, days) as never)
    }
    await openAt('subscriptions')
    const more = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[data-test-id="sub-scan-more"]')
      expect(found).not.toBeNull()
      return found!
    })
    // jsdom lays nothing out, so what is drawn has no box; the menu's is asked for.
    const boxes = vi
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{}] as unknown as DOMRectList)
    const escape = () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    more.click()
    expect(document.querySelector('[data-test-id="sub-scan-menu"]')).not.toBeNull()
    escape()
    await settle()
    expect(document.querySelector('[data-test-id="sub-scan-menu"]')).toBeNull()
    expect(confirmRequests()).toEqual([])

    escape()
    await settle()
    expect(confirmRequests()).toHaveLength(1)
    boxes.mockRestore()
    resolveConfirm(confirmRequests()[0].id, false)
  })

  it('does not say it spotted payments when the scan found none', async () => {
    const db = await getDB()
    // Two charges that do not repeat: the scan has transactions to read and finds no pattern.
    await db.add('transactions', charge(1, 'Example Hardware Store', 42.1, 40) as never)
    await db.add('transactions', charge(2, 'Example Bakery', 6.4, 3) as never)
    await openAt('subscriptions')
    await vi.waitFor(() => {
      expect(byTestId('sub-scan-empty')).not.toBeNull()
    })
    const step = byTestId('onboarding-step-subscriptions')!
    // Review of the setup captures: "Regular payments we spotted" and "Tick the ones to track"
    // sat over "No known subscriptions found".
    expect(step.querySelector('h2')?.textContent?.trim()).toBe('Regular payments')
    expect(step.textContent).not.toContain('Tick the ones to track')
  })
})

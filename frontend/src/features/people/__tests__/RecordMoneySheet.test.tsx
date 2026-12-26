/**
 * Record money (RecordMoneySheet.tsx): what happened is one choice, the likeliest first, and it fills in
 * the amount, the currency, the account and the description until somebody types over them. Each choice is
 * saved the way the ledger reads it (shared/peopleLedger.ts). Invented people and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { CurrencyOpenBalance } from '../../../../../shared/peopleLedger'
import type * as ApiModule from '../../../core/api'

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, showToast: vi.fn() }
})

import { choicesOf, give, saidOf, type, valueOf } from '../../../components/lineForm/testing'
import { api, showToast } from '../../../core/api'
import { localToday } from '../../../utils/period'
import RecordMoneySheet from '../RecordMoneySheet'

const ACCOUNTS = [
  { id: 10, profile_id: 1, name: 'Checking', type: 'giro', balance: 900, currency: 'EUR' },
  { id: 11, profile_id: 1, name: 'Travel', type: 'giro', balance: 50, currency: 'USD' },
]
const CATEGORIES = [
  { id: 20, profile_id: 1, name: 'Lent out', type: 'expense', holds_loans: true },
  { id: 21, profile_id: 1, name: 'Paid back', type: 'income', holds_loans: true },
  { id: 30, profile_id: 1, name: 'Gifts', type: 'expense', holds_loans: false },
]
const open = (currency: string, amount: number): CurrencyOpenBalance => ({
  currency,
  open: amount,
  open_local: amount,
})

let dispose: (() => void) | undefined
let closed: Mock<() => void>
let create: ReturnType<typeof vi.fn>

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const at = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="record-${id}"]`)!
const kinds = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-test-id^="record-kind-"]'))
const chosen = () => kinds().filter((kind) => kind.getAttribute('aria-checked') === 'true')
/** Puts a question on the line that waits under it. */
const ask = (name: string) => {
  document.querySelector<HTMLElement>(`[data-test-id="line-add-${name}"]`)!.click()
}
const isAsked = (name: string) =>
  document.querySelector(`[data-test-id="line-add-${name}"]`) === null
const put = (id: string, value: string) => {
  give(at(id), value)
}
/** Who it is with, and what is open. */
const who = () => at('person').textContent
const save = async () => {
  at('save-btn').click()
  await settle()
}
/** What it would record now, with what is not on the line put there first. */
const filled = () => {
  if (!isAsked('currency')) ask('currency')
  if (!isAsked('description')) ask('description')
  return {
    amount: valueOf(at('amount-input')),
    currency: valueOf(at('currency-input')),
    account: valueOf(at('account-select')),
    description: valueOf(at('desc-input')),
  }
}

function draw(balances: CurrencyOpenBalance[], accounts = ACCOUNTS) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <RecordMoneySheet
        person={{ id: 1, name: 'Ana', balances }}
        accounts={accounts as never}
        categories={CATEGORIES as never}
        onClose={closed}
      />
    ),
    host
  )
}

beforeEach(() => {
  localStorage.clear()
  closed = vi.fn<() => void>()
  create = vi.fn().mockResolvedValue({ id: 900 })
  vi.spyOn(api, 'createTransaction').mockImplementation(create as never)
})
afterEach(() => {
  dispose?.()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('what happened', () => {
  it.each([
    [
      'they owe you',
      [open('EUR', 50)],
      ['They repaid you', 'You lent', 'You borrowed', 'You repaid them'],
    ],
    [
      'you owe them',
      [open('EUR', -50)],
      ['You repaid them', 'You borrowed', 'You lent', 'They repaid you'],
    ],
    ['nothing is open, so nothing can be repaid', [], ['You lent', 'You borrowed']],
  ])('is one choice, the likeliest first and chosen: %s', (_name, balances, says) => {
    draw(balances)
    expect(kinds().map((kind) => kind.textContent)).toEqual(says)
    expect(chosen().map((kind) => kind.textContent)).toEqual([says[0]])
    expect(kinds()[0]!.closest('[role="radiogroup"]')!.getAttribute('aria-label')).toBe(
      'What happened'
    )
  })

  it('starts on what settles the largest balance, in its currency and on an account in it', () => {
    draw([open('USD', 80), open('EUR', -20)])
    expect(filled()).toEqual({
      amount: '80',
      currency: 'USD',
      account: '11',
      description: 'Repayment from Ana',
    })
    expect(who()).toBe('AnaOwes you $80.00')
  })

  it('fills in what fits each choice', () => {
    draw([open('USD', 80), open('EUR', -20)])
    at('kind-you-repaid').click()
    expect(filled()).toEqual({
      amount: '20',
      currency: 'EUR',
      account: '10',
      description: 'Repayment to Ana',
    })
    at('kind-lent').click()
    expect(filled()).toMatchObject({ amount: '', description: 'Loan to Ana' })
    at('kind-borrowed').click()
    expect(filled()).toMatchObject({ amount: '', description: 'Borrowed from Ana' })
  })

  it('keeps what somebody typed, whatever they choose after', () => {
    draw([open('EUR', 50)])
    put('amount-input', '12.50')
    ask('description')
    put('desc-input', 'Half of the tent')
    at('kind-you-repaid').click()
    at('kind-lent').click()
    at('kind-they-repaid').click()
    expect(filled()).toMatchObject({ amount: '12.50', description: 'Half of the tent' })
  })

  it('keeps a currency somebody picked, and suggests what is open in it', () => {
    draw([open('EUR', 50), open('USD', 80)])
    ask('currency')
    put('currency-input', 'USD')
    expect(filled()).toMatchObject({ amount: '80', currency: 'USD' })
    expect(who()).toBe('AnaOwes you $80.00')

    at('kind-lent').click()
    at('kind-they-repaid').click()
    expect(filled()).toMatchObject({ amount: '80', currency: 'USD' })

    // Nothing is open in yen: there is nothing to say or to suggest.
    put('currency-input', 'JPY')
    expect(filled().amount).toBe('')
    expect(who()).toBe('Ana')
  })

  it('follows an account to its currency', () => {
    draw([open('EUR', 50)])
    put('account-select', '11')
    expect(filled()).toMatchObject({ account: '11', currency: 'USD' })
  })

  it('asks for the currency only when it is not the one of the account', () => {
    draw([open('EUR', 50)])
    expect(isAsked('currency')).toBe(false)
    dispose!()

    // They owe you dollars and no account has any.
    draw([open('USD', 50)], [ACCOUNTS[0]!])
    expect(valueOf(at('currency-input'))).toBe('USD')
    dispose!()

    // Dollars from a dollar account are nothing to ask about, whatever the profile counts in.
    draw([open('USD', 50)])
    expect(valueOf(at('account-select'))).toBe('11')
    expect(isAsked('currency')).toBe(false)
    expect(at('amount-input').closest('[data-line]')!.textContent).toContain('$')
  })

  it('reads a day as one that has been', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T09:00:00') })
    draw([open('EUR', 50)])
    type(at('date-input'), '28')
    expect(valueOf(at('date-input'))).toBe('2026-11-28')
    vi.useRealTimers()
  })
})

describe('the currency', () => {
  it('is a list with the base currency first, then those in use', () => {
    localStorage.setItem('localCurrency', 'CHF')
    draw([open('RSD', 900)])
    const options = choicesOf(at('currency-input'))
    expect(options.slice(0, 4).map((option) => option.value)).toEqual(['CHF', 'RSD', 'EUR', 'USD'])
    expect(options[0]!.label).toBe('CHF - Swiss Franc')
    // Every other currency is there too, as each could be typed before.
    expect(options.map((option) => option.value)).toEqual(expect.arrayContaining(['HUF', 'THB']))
  })
})

describe('saving', () => {
  it.each([
    ['lent', 'expense', 'lent', 20, 'Loan to Ana', { beneficiary: 'Ana', payor: '' }],
    ['borrowed', 'income', 'borrowed', 21, 'Borrowed from Ana', { beneficiary: '', payor: 'Ana' }],
    [
      'they-repaid',
      'income',
      'repaid',
      21,
      'Repayment from Ana',
      { beneficiary: '', payor: 'Ana' },
    ],
    ['you-repaid', 'expense', 'repaid', 20, 'Repayment to Ana', { beneficiary: 'Ana', payor: '' }],
  ])('%s is saved as %s, %s', async (kind, type, loan_role, category_id, description, who) => {
    draw([open('EUR', 50)])
    at(`kind-${kind}`).click()
    put('amount-input', '25')
    await save()

    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith({
      ...{ type, loan_role, category_id, description, ...who },
      ...{ amount: 25, currency: 'EUR', date: localToday(), account_id: 10, person_id: 1 },
    })
    expect(closed).toHaveBeenCalledTimes(1)
    expect(showToast).toHaveBeenCalledWith(
      loan_role === 'repaid' ? 'Recorded repayment with Ana.' : 'Recorded loan row with Ana.',
      'success'
    )
  })

  it('keeps the worth in the base currency of an amount in another', async () => {
    draw([open('USD', 100)])
    await save()
    const sent = create.mock.calls[0]![0] as Record<string, number>
    expect(sent).toMatchObject({ amount: 100, currency: 'USD', account_id: 11 })
    expect(sent.amount_local).toBeGreaterThan(0)
    expect(sent.exchange_rate).toBeCloseTo(sent.amount_local! / 100, 4)
  })

  it('names an entry after what happened when its description is emptied', async () => {
    draw([open('EUR', 50)])
    ask('description')
    put('desc-input', '  ')
    await save()
    expect(create.mock.calls[0]![0]).toMatchObject({ description: 'Repayment from Ana' })
  })

  it.each([
    ['amount-input', '0', 'Enter an amount greater than 0.'],
    ['date-input', '', 'Enter a date.'],
    ['date-input', '32 dec', 'Enter a real date, written like 2026-03-31.'],
  ])('says what is missing at its field, and sends nothing: %s', async (id, value, says) => {
    draw([open('EUR', 50)])
    put(id, value)
    const field = at(id)
    // A press on Save takes the focus from it.
    field.blur()
    await save()

    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field)
    expect(saidOf(field)).toBe(says)
    expect(create).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
  })

  it('stays open with everything typed when it is refused', async () => {
    create.mockRejectedValue(new Error('offline'))
    draw([open('EUR', 50)])
    put('amount-input', '12')
    ask('description')
    put('desc-input', 'Half of the tent')
    await save()

    expect(at('form-notice').textContent).toContain("Couldn't save this entry. Try again.")
    expect(filled()).toMatchObject({ amount: '12', description: 'Half of the tent' })
    expect(closed).not.toHaveBeenCalled()
    expect(showToast).not.toHaveBeenCalled()
  })
})

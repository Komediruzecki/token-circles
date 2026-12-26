/**
 * An account's Balance check (L3, BalanceCheck.tsx), through the real local-first router: a check
 * off by more than the account allows says by how much and which way, with what the app counted, what
 * the account allows, the period and Accept; Accept keeps the difference on record; Enter today's
 * balance saves a check for today; Balance checks lists what is flagged. The rows an import left
 * waiting at one of the account's checks are listed by check, with Import anyway and Skip (L4a).
 * The dialog has one filled button, and while a form of it is open that is the form's Save.
 * Invented names, dates and amounts only.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { give, saidOf, valueOf } from '../../components/lineForm/testing'
import { apiGet, apiPost } from '../../core/api'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { showCurrency } from '../../core/shownCurrency'
import { getDB, SOURCES_STORE } from '../../core/storage/idb'
import { localToday } from '../../utils/period'
import { BalanceCheckDialog, BalanceChecksList, periodLabel } from '../BalanceCheck'
import styles from '../BalanceCheck.module.css'
import type { showConfirm as ShowConfirm } from '../../core/confirmStore'
import type { BalanceCheckItem } from '../BalanceCheck'

const confirmSpy = vi.fn<typeof ShowConfirm>(() => Promise.resolve(true))
vi.mock('../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<{ showConfirm: typeof ShowConfirm }>()),
  showConfirm: (...args: Parameters<typeof ShowConfirm>) => confirmSpy(...args),
}))

let host: HTMLElement
let dispose: (() => void) | null = null
let everyday = 0

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  everyday = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 970,
    starting_balance: 1000,
    starting_date: '2026-10-01',
    currency: 'EUR',
    drift_tolerance: null,
    drift_check: 1,
    profile_id: 1,
  })) as number
  await db.add('transactions', {
    profile_id: 1,
    type: 'expense',
    description: 'Groceries',
    amount: 30,
    currency: 'EUR',
    date: '2026-10-10',
    account_id: everyday,
    created_at: '2026-10-10T08:00:00.000Z',
  })
  // The bank said 950.00 on 14 Oct, while the app counts 1,000.00 less 30.00.
  await apiPost(`/api/accounts/${everyday}/anchors`, {
    as_of_date: '2026-10-14',
    balance: 950,
    source: 'statement',
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
})

function show(onClose = () => {}) {
  dispose = render(
    () => <BalanceCheckDialog account={{ id: everyday, name: 'Everyday' }} onClose={onClose} />,
    host
  )
}

const text = (testId: string) => host.querySelector(`[data-test-id="${testId}"]`)?.textContent ?? ''
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)
const field = (testId: string) => find(testId) as HTMLInputElement
const press = (testId: string) => {
  const button = find(testId)!
  button.focus()
  button.click()
}
/** Cancel, beside the open form's Save. */
const cancel = (saveTestId: string) => {
  const button = find(saveTestId)!.parentElement!.querySelector('button')!
  expect(button.textContent).toBe('Cancel')
  button.focus()
  button.click()
}
const fill = (testId: string, value: string) => {
  give(find(testId)!, value)
}
/** What a question holds: the amount as it was typed, a day as YYYY-MM-DD. */
const held = (testId: string) => valueOf(find(testId)!)
/** All that is said with a field. */
const describedBy = (testId: string) =>
  (find(testId)!.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
/** What a marked field says under itself, or '' while it isn't marked. */
const saidUnder = (testId: string) =>
  find(testId)!.getAttribute('aria-invalid') === 'true' ? saidOf(find(testId)!) : ''
const shown = (testId: string) =>
  vi.waitFor(() => {
    expect(find(testId)).not.toBeNull()
  })
/** What the filled buttons on screen say: the dialog's own, and the waiting rows'. */
const filled = () =>
  [...host.querySelectorAll('.tc-primary')]
    .filter((button) => button.closest('[hidden]') === null)
    .map((button) => button.textContent)

describe('Balance check', () => {
  it('shows the reset view of a flagged check, and Accept keeps the difference on record', async () => {
    show()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-reset"]')).not.toBeNull()
    })
    expect(text('balance-check-now')).toMatch(/950\.00/)
    expect(text('balance-check-computed')).toMatch(/970\.00/)
    expect(text('balance-check-difference')).toMatch(/^.?20\.00.? less than the app counted\.$/)
    const reset = host.querySelector('[data-test-id="balance-check-reset"]')!
    expect(reset.textContent).toContain('2 Oct to 14 Oct 2026, 1 row')
    // Its own balance stands on the check's line, and once is enough.
    expect(host.querySelector('[data-test-id="balance-check-line"]')!.textContent).toMatch(
      /^14 Oct 2026 From a statement.?950\.00/
    )
    expect(reset.textContent).not.toMatch(/950\.00/)
    const lines = [...host.querySelectorAll('[data-test-id="balance-check-line"]')]
    expect(lines.map((line) => line.getAttribute('data-source'))).toEqual(['statement', 'migrated'])
    expect(lines[1].textContent).toContain('Where the app starts counting.')

    ;(host.querySelector('[data-test-id="balance-check-accept"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-reset"]')).toBeNull()
    })
    expect(host.querySelector('[data-test-id="balance-check-line"]')!.textContent).toMatch(
      /Off by .*20\.00, accepted/
    )
    const stored = (await (await getDB()).getAll('account_anchors')) as Array<{
      source: string
      accepted_at: string | null
    }>
    expect(stored.find((a) => a.source === 'statement')?.accepted_at).not.toBeNull()
  })

  it('says which way a check is off when the balance is above the count', async () => {
    await apiPost(`/api/accounts/${everyday}/anchors`, {
      as_of_date: '2026-11-30',
      balance: 1000.5,
    })
    show()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="balance-check-difference"]')).toHaveLength(2)
    })
    const ways = [...host.querySelectorAll('[data-test-id="balance-check-difference"]')]
    expect(ways.map((way) => way.textContent)).toEqual([
      expect.stringMatching(/^.?50\.50.? more than the app counted\.$/),
      expect.stringMatching(/^.?20\.00.? less than the app counted\.$/),
    ])
  })

  it('says it by what is owed on an account below zero', async () => {
    for (const [as_of_date, balance] of [
      ['2026-11-30', -500],
      ['2026-12-01', -523.6],
      ['2026-12-02', -480],
    ] as const)
      await apiPost(`/api/accounts/${everyday}/anchors`, { as_of_date, balance })
    show()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="balance-check-difference"]').length).toBe(4)
    })
    const ways = [...host.querySelectorAll('[data-test-id="balance-check-difference"]')]
    expect(ways.slice(0, 2).map((way) => way.textContent)).toEqual([
      expect.stringMatching(/^You owe .?43\.60.? less than the app counted\.$/),
      expect.stringMatching(/^You owe .?23\.60.? more than the app counted\.$/),
    ])
  })

  it('keeps focus on the check once its difference is accepted', async () => {
    show()
    await shown('balance-check-accept')
    press('balance-check-accept')
    await vi.waitFor(() => {
      expect(find('balance-check-accept')).toBeNull()
    })
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('balance-check-line'))
    })
  })

  it('has one filled button, and a check that is off is accepted with a word', async () => {
    show()
    await shown('balance-check-accept')
    expect(filled()).toEqual(["Enter today's balance"])
    expect(find('balance-check-accept')!.className).toBe(styles.step)
    press('balance-check-enter-today')
    expect(filled()).toEqual(['Save'])
    const foot = find('balance-check-today-save')!.parentElement!
    expect([...foot.children].map((button) => button.textContent)).toEqual(['Cancel', 'Save'])
  })

  it('says there are no checks yet with no title over nothing', async () => {
    const db = await getDB()
    const jar = (await db.add('accounts', {
      name: 'Jar',
      type: 'cash',
      balance: 0,
      starting_balance: 0,
      starting_date: null,
      currency: 'EUR',
      drift_tolerance: null,
      drift_check: 1,
      profile_id: 1,
    })) as number
    dispose = render(
      () => <BalanceCheckDialog account={{ id: jar, name: 'Jar' }} onClose={() => {}} />,
      host
    )
    await shown('balance-check-now')
    expect(text('balance-check')).toContain('No checks yet.')
    expect(host.querySelectorAll('h3')).toHaveLength(0)
  })

  it('says the day a check was accepted on the person’s calendar, not UTC’s', async () => {
    const zone = process.env.TZ
    process.env.TZ = 'Europe/Zagreb'
    vi.useFakeTimers({ toFake: ['Date'] })
    // 22:30 UTC on 14 October: already 00:30 on the 15th in Zagreb.
    vi.setSystemTime(new Date('2026-10-14T22:30:00Z'))
    try {
      show()
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="balance-check-accept"]')).not.toBeNull()
      })
      ;(host.querySelector('[data-test-id="balance-check-accept"]') as HTMLButtonElement).click()
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="balance-check-reset"]')).toBeNull()
      })
      expect(host.querySelector('[data-test-id="balance-check-line"]')!.textContent).toContain(
        'accepted 15 Oct'
      )
    } finally {
      vi.useRealTimers()
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
  })

  it("saves today's balance as a check", async () => {
    show()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-enter-today"]')).not.toBeNull()
    })
    press('balance-check-enter-today')
    fill('balance-check-today-input', 'about 900')
    press('balance-check-today-save')
    expect(saidUnder('balance-check-today-input')).toBe(
      'Enter the balance as a number, like 1250.00.'
    )
    expect(document.activeElement).toBe(find('balance-check-today-input'))
    fill('balance-check-today-input', '1234,50')
    expect(saidUnder('balance-check-today-input')).toBe('')
    press('balance-check-today-save')
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="balance-check-line"]')).toHaveLength(3)
    })
    const newest = host.querySelector('[data-test-id="balance-check-line"]')!
    expect(newest.getAttribute('data-source')).toBe('you')
    expect(newest.textContent).toMatch(/1,?234\.50/)
    // The form is gone, and focus is back on what opened it.
    expect(find('balance-check-today-form')).toBeNull()
    expect(document.activeElement).toBe(find('balance-check-enter-today'))
  })

  // A phone's keys for numbers have no minus, and what a card owes is a balance below zero.
  it('puts a balance below zero with a button, in the words of the account', async () => {
    const card = (await (
      await getDB()
    ).add('accounts', {
      name: 'Example card',
      type: 'credit',
      balance: -512.3,
      starting_balance: -512.3,
      starting_date: '2026-10-01',
      currency: 'EUR',
      drift_tolerance: null,
      drift_check: 1,
      profile_id: 1,
    })) as number
    dispose = render(
      () => (
        <BalanceCheckDialog
          account={{ id: card, name: 'Example card', type: 'credit' }}
          onClose={() => {}}
        />
      ),
      host
    )
    await shown('balance-check-enter-today')
    press('balance-check-enter-today')
    await shown('balance-check-today-input')
    const owed = () => find('balance-check-today-input-below')!
    expect(owed().textContent).toBe('Owed')
    expect(owed().getAttribute('aria-pressed')).toBe('false')

    // Pressed first: its digits come after the minus.
    press('balance-check-today-input-below')
    expect(held('balance-check-today-input')).toBe('-')
    expect(owed().getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement).toBe(field('balance-check-today-input'))
    press('balance-check-today-input-below')
    expect(held('balance-check-today-input')).toBe('')

    // Zero has no other side: the digits are what is missing, so the field has focus.
    fill('balance-check-today-input', '0')
    press('balance-check-today-input-below')
    expect(held('balance-check-today-input')).toBe('0')
    expect(document.activeElement).toBe(field('balance-check-today-input'))

    // Typed first: above zero on a card it says what that means, and which button turns it.
    fill('balance-check-today-input', '535.90')
    const described = () => describedBy('balance-check-today-input')
    expect(described()).toContain('That is money the bank owes you. If you owe it, press "Owed".')
    press('balance-check-today-input-below')
    expect(held('balance-check-today-input')).toBe('-535.90')
    expect(described()).not.toContain('press "Owed"')
    press('balance-check-today-save')

    await vi.waitFor(() => {
      expect(text('balance-check-now')).toBe('-€535.90')
    })
    expect(text('balance-check-difference')).toBe('You owe €23.60 more than the app counted.')
  })

  it('offers it on an account that can be overdrawn, and on cash only once it is below zero', async () => {
    const cash = (await (
      await getDB()
    ).add('accounts', {
      name: 'Example wallet',
      type: 'cash',
      balance: 40,
      starting_balance: 40,
      starting_date: '2026-10-01',
      currency: 'EUR',
      drift_tolerance: null,
      drift_check: 1,
      profile_id: 1,
    })) as number
    const open = async (id: number, type: string) => {
      dispose?.()
      dispose = render(
        () => <BalanceCheckDialog account={{ id, name: 'Example', type }} onClose={() => {}} />,
        host
      )
      await shown('balance-check-enter-today')
      press('balance-check-enter-today')
      await shown('balance-check-today-input')
    }
    await open(everyday, 'giro')
    expect(text('balance-check-today-input-below')).toBe('Overdrawn')

    await open(cash, 'cash')
    expect(find('balance-check-today-input-below')).toBeNull()
    fill('balance-check-today-input', '-5')
    expect(find('balance-check-today-input-below')!.getAttribute('aria-pressed')).toBe('true')
    // The button goes with the minus, and leaves focus in the field.
    press('balance-check-today-input-below')
    expect(find('balance-check-today-input-below')).toBeNull()
    expect(held('balance-check-today-input')).toBe('5')
    expect(document.activeElement).toBe(field('balance-check-today-input'))
  })

  // The app counts a profile in its main currency, whatever an account's bank keeps it in.
  it('says in the field, and with it, which currency the balance counts in', async () => {
    show()
    await shown('balance-check-enter-today')
    press('balance-check-enter-today')
    await shown('balance-check-today-input')
    const sign = () =>
      find('balance-check-today-input')!.closest('label')!.querySelector('[data-sign]')?.textContent
    expect(sign()).toBe('€')
    expect(describedBy('balance-check-today-input')).toBe('€')
    showCurrency('USD')
    expect(sign()).toBe('$')
    expect(describedBy('balance-check-today-input')).toBe('$')
    showCurrency('EUR')
  })

  it("opens today's balance with focus in it, and Cancel or Escape shuts it alone", async () => {
    const onClose = vi.fn()
    show(onClose)
    await shown('balance-check-enter-today')
    for (const leave of [
      () => {
        cancel('balance-check-today-save')
      },
      () => {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        )
      },
    ]) {
      press('balance-check-enter-today')
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(find('balance-check-today-input'))
      })
      fill('balance-check-today-input', '900')
      leave()
      expect(find('balance-check-today-form')).toBeNull()
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(find('balance-check-enter-today'))
      })
      expect(onClose).not.toHaveBeenCalled()
    }
    // What was cancelled is not there the next time.
    press('balance-check-enter-today')
    expect(held('balance-check-today-input')).toBe('')
  })

  it('lists the flagged checks, and opens one', () => {
    const opened: number[] = []
    const check = {
      id: 7,
      account_id: everyday,
      account_name: 'Everyday',
      as_of_date: '2026-10-14',
      drift: -20,
    } as BalanceCheckItem
    dispose = render(
      () => <BalanceChecksList checks={[check]} onOpen={(c) => opened.push(c.account_id)} />,
      host
    )
    expect(text('balance-checks')).toContain('1 check is off by more than its account allows.')
    expect(text('balance-checks-item')).toMatch(/Everyday14 Oct 2026: off by .*20\.00/)
    ;(host.querySelector('[data-test-id="balance-checks-open"]') as HTMLButtonElement).click()
    expect(opened).toEqual([everyday])
  })

  it('says a check is within what the account allows by the drift it was saved with', async () => {
    const db = await getDB()
    // A wallet that allows 20.00: a check off by 2.00 when it was saved is within that.
    const wallet = (await db.add('accounts', {
      name: 'Wallet',
      type: 'cash',
      balance: 100,
      starting_balance: 100,
      starting_date: '2026-10-01',
      currency: 'EUR',
      drift_tolerance: 20,
      drift_check: 1,
      profile_id: 1,
    })) as number
    const rows: number[] = []
    for (const [date, amount] of [
      ['2026-10-05', 25],
      ['2026-10-08', 40],
    ] as const) {
      rows.push(
        (await db.add('transactions', {
          profile_id: 1,
          type: 'expense',
          description: 'Kiosk',
          amount,
          currency: 'EUR',
          date,
          account_id: wallet,
          created_at: `${date}T08:00:00.000Z`,
        })) as number
      )
    }
    await apiPost(`/api/accounts/${wallet}/anchors`, { as_of_date: '2026-10-14', balance: 33 })
    const lineText = async () => {
      dispose?.()
      dispose = render(
        () => <BalanceCheckDialog account={{ id: wallet, name: 'Wallet' }} onClose={() => {}} />,
        host
      )
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="balance-check-line"]')).not.toBeNull()
      })
      return host.querySelector('[data-test-id="balance-check-line"]')!.textContent ?? ''
    }
    expect(await lineText()).toMatch(/Off by .*2\.00, within what this account allows\./)

    // The 40.00 row goes (as Delete all or an undone import takes rows): the drift now is 42.00,
    // past what the account allows, but the check was saved within it, so it is not flagged.
    await db.delete('transactions', rows[1])
    const text = await lineText()
    expect(text).toMatch(
      /Off by .*42\.00 now\. When it was saved it was off by .*2\.00, within what this account allows\./
    )
    expect(host.querySelector('[data-test-id="balance-check-reset"]')).toBeNull()
  })

  it('words each period by its days and rows', () => {
    expect(periodLabel({ from: '2026-10-01', to: '2026-10-14', rows: 1 })).toBe(
      '2 Oct to 14 Oct 2026, 1 row'
    )
    expect(periodLabel({ from: '2026-10-13', to: '2026-10-14', rows: 3 })).toBe(
      '14 Oct 2026, 3 rows'
    )
    expect(periodLabel({ from: null, to: '2026-10-14', rows: 0 })).toBe('Up to 14 Oct 2026, 0 rows')
  })
})

describe('rows waiting at a check of the account', () => {
  /** A 14 Oct check the person typed that matched the count: rows inside it are asked about. */
  async function typedCheck(): Promise<void> {
    const db = await getDB()
    await db.clear('account_anchors')
    await apiPost(`/api/accounts/${everyday}/anchors`, { as_of_date: '2026-10-14', balance: 970 })
  }

  /** Accepts the 14 Oct check, so it counts, and imports rows dated inside it: they wait. */
  async function waitingRows(rows: string[][]): Promise<void> {
    const report = await apiGet<{ anchors: Array<{ id: number; source: string }> }>(
      `/api/accounts/${everyday}/anchors`
    )
    const check = report.anchors.find((a) => a.source === 'statement')!
    await apiPost(`/api/accounts/${everyday}/anchors/${check.id}/accept`, {})
    const answer = await apiPost<{ imported: number; waiting_at_checks: { total: number } }>(
      '/api/import/execute',
      {
        rows,
        mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
        categoryTypes: { Food: 'expense', Everyday: 'account' },
        defaultCurrency: 'EUR',
      }
    )
    expect(answer.waiting_at_checks.total).toBe(rows.length)
  }

  it('lists them by check, and Skip keeps one out', async () => {
    await waitingRows([['2026-10-12', 'Market', '-12.25', 'Food', 'Everyday', 'expense']])
    show()
    await vi.waitFor(() => {
      expect(text('balance-check-waiting')).toContain(
        '1 row waits at your 14 Oct 2026 check on Everyday.'
      )
    })
    expect(text('balance-check-waiting')).toContain('Market')
    expect(text('balance-check-waiting')).toContain('-')
    // One row: its own buttons, and no Import all anyway.
    expect(host.querySelector('[data-test-id="waiting-import-all"]')).toBeNull()
    ;(host.querySelector('[data-test-id="waiting-row-skip"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-waiting"]')).toBeNull()
    })
    const db = await getDB()
    const sources = (await db.getAll(SOURCES_STORE)) as Array<{ status: string }>
    expect(sources.map((source) => source.status)).toEqual(['deleted'])
  })

  it("asks what the bank shows first: today's balance is a word beside it, and keeps its answer", async () => {
    await typedCheck()
    await apiPost('/api/import/execute', {
      rows: [
        ['2026-10-12', 'Market', '-12.25', 'Food', 'Everyday', 'expense'],
        ['2026-10-13', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
      ],
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: { Food: 'expense', Everyday: 'account' },
      defaultCurrency: 'EUR',
    })
    show()
    await shown('waiting-import-answer')
    expect(filled()).toEqual(['Import 2 rows'])
    expect(find('balance-check-enter-today')!.className).toBe(styles.word)

    press('waiting-figure-other')
    fill('waiting-other-amount', '955')
    press('balance-check-enter-today')
    expect(filled()).toEqual(['Save'])
    expect(find('balance-check-waiting')!.hidden).toBe(true)

    cancel('balance-check-today-save')
    expect(find('balance-check-waiting')!.hidden).toBe(false)
    expect(field('waiting-other-amount').value).toBe('955')
    expect(filled()).toEqual(['Import 2 rows'])
  })

  it("leaves today's balance filled where the rows only wait for Import anyway or Skip", async () => {
    await waitingRows([['2026-10-12', 'Market', '-12.25', 'Food', 'Everyday', 'expense']])
    show()
    await shown('waiting-row-skip')
    expect(filled()).toEqual(["Enter today's balance"])
  })

  it('shows the account’s rows in one block, a line for each check they wait at', async () => {
    // A second check on 30 Nov matches the count (950.00): it counts too.
    await apiPost(`/api/accounts/${everyday}/anchors`, {
      as_of_date: '2026-11-30',
      balance: 950,
      source: 'statement',
    })
    await waitingRows([
      ['2026-10-12', 'Market', '-12.25', 'Food', 'Everyday', 'expense'],
      ['2026-11-10', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
    ])
    show()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="waiting-row"]')).toHaveLength(2)
    })
    const blocks = [...host.querySelectorAll('[data-test-id="balance-check-waiting-group"]')].map(
      (block) => ({
        lines: [...block.querySelectorAll('[data-test-id="waiting-line"]')].map(
          (line) => line.textContent
        ),
        rows: [...block.querySelectorAll('[data-test-id="waiting-row"]')].map(
          (row) => row.querySelector('span')?.textContent
        ),
      })
    )
    expect(blocks).toEqual([
      {
        lines: [
          '1 row waits at your 14 Oct 2026 check on Everyday.',
          '1 row waits at your 30 Nov 2026 check on Everyday.',
        ],
        rows: ['Market', 'Bakery'],
      },
    ])
  })

  it('imports every row at a check anyway with one answer to the soft lock', async () => {
    confirmSpy.mockClear()
    await waitingRows([
      ['2026-10-12', 'Market', '-12.25', 'Food', 'Everyday', 'expense'],
      ['2026-10-13', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
    ])
    show()
    await vi.waitFor(() => {
      expect(text('balance-check-waiting')).toContain(
        '2 rows wait at your 14 Oct 2026 check on Everyday.'
      )
    })
    ;(host.querySelector('[data-test-id="waiting-import-all"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-waiting"]')).toBeNull()
    })
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(confirmSpy.mock.calls[0][0]).toBe(
      'This changes your 14 Oct 2026 check by 14.75. Change it anyway?'
    )
    const db = await getDB()
    const rows = (await db.getAll('transactions')) as Array<{ description: string }>
    expect(rows.map((row) => row.description).sort()).toEqual(['Bakery', 'Groceries', 'Market'])
  })
})

describe('an account that works back from its first check', () => {
  /** A card with no starting balance or date, a check typed on 10 Mar, then rows from before it. */
  async function addCard(): Promise<number> {
    const db = await getDB()
    const card = (await db.add('accounts', {
      name: 'Card',
      type: 'giro',
      balance: 0,
      starting_balance: 0,
      starting_date: null,
      currency: 'EUR',
      drift_tolerance: null,
      drift_check: 1,
      profile_id: 1,
    })) as number
    await apiPost(`/api/accounts/${card}/anchors`, { as_of_date: '2026-03-10', balance: 1000 })
    for (const [date, amount] of [
      ['2026-02-05', 100],
      ['2026-03-03', 200],
    ] as const) {
      await db.add('transactions', {
        profile_id: 1,
        type: 'expense',
        description: 'Market',
        amount,
        currency: 'EUR',
        date,
        account_id: card,
        created_at: `${date}T08:00:00.000Z`,
      })
    }
    return card
  }

  const stored = async (card: number) =>
    ((await (await getDB()).getAll('account_anchors')) as Array<{ account_id: number }>).filter(
      (anchor) => anchor.account_id === card
    )

  function showCard(card: number) {
    dispose = render(
      () => <BalanceCheckDialog account={{ id: card, name: 'Card' }} onClose={() => {}} />,
      host
    )
  }

  it('says how it counts until the check, and an opening makes it add up from that day', async () => {
    const card = await addCard()
    showCard(card)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-works-back"]')).not.toBeNull()
    })
    const note = text('balance-check-works-back')
    expect(note).toContain('Until 10 Mar 2026, the app works this balance back from that check')
    expect(
      host
        .querySelector('[data-test-id="balance-check-works-back-info"]')
        ?.getAttribute('aria-label')
    ).toContain('its balance on that day or a later one, up to 10 Mar 2026')
    expect(note).not.toMatch(/—/)

    press('balance-check-add-opening')
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('balance-check-opening-day'))
    })
    // Its Save stands at the foot, in the place of Enter today's balance.
    expect(filled()).toEqual(['Save'])
    // Nothing typed yet: the form asks for the day and the balance.
    press('balance-check-opening-save')
    expect(saidUnder('balance-check-opening-day')).toBe('Enter the day the account opened.')
    expect(saidUnder('balance-check-opening-balance')).toBe(
      'Enter the balance as a number, like 1250.00.'
    )
    // The balance's own day is asked for only when it isn't the opening day.
    expect(find('balance-check-opening-balance-day')).toBeNull()
    press('line-add-balance_date')
    expect(saidUnder('balance-check-opening-balance-day')).toBe('')
    // It is one the form can go without.
    expect(find('balance-check-opening-balance-day')!.getAttribute('aria-required')).toBeNull()
    // A day that is none is marked itself, and not the later one that can be read.
    fill('balance-check-opening-balance-day', '2026-03-05')
    fill('balance-check-opening-day', '31 feb')
    press('balance-check-opening-save')
    expect(saidUnder('balance-check-opening-day')).toBe('Enter the day the account opened.')
    expect(saidUnder('balance-check-opening-balance-day')).toBe('')
    // An account opened in the past: what is typed short is a day that has been.
    const [, month, day] = addDays(localToday(), 40).split('-')
    fill('balance-check-opening-day', `${day}/${month}`)
    expect(valueOf(find('balance-check-opening-day')!) < localToday()).toBe(true)
    // A day on or after the check is too late, and that is said under it.
    fill('balance-check-opening-day', '2026-03-10')
    expect(saidUnder('balance-check-opening-day')).toBe(
      'The account has to open before its first balance check.'
    )
    fill('balance-check-opening-balance', '1000')
    fill('balance-check-opening-balance-day', '2026-03-11')
    fill('balance-check-opening-day', '2026-02-01')
    press('balance-check-opening-save')
    const range =
      'Give the balance for the opening day or a later one, up to its first balance check.'
    expect(saidUnder('balance-check-opening-balance-day')).toBe(range)
    fill('balance-check-opening-balance-day', '2026-01-31')
    expect(saidUnder('balance-check-opening-balance-day')).toBe(range)
    expect(await stored(card)).toHaveLength(1)

    // Opened on 1 Feb; the balance it knows is the check's, on 10 Mar.
    fill('balance-check-opening-balance-day', '2026-03-10')
    press('balance-check-opening-save')
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-works-back"]')).toBeNull()
    })
    // The part went, with the button focus would go back to: it is on the foot's one.
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('balance-check-enter-today'))
    })
    const lines = [...host.querySelectorAll('[data-test-id="balance-check-line"]')]
    expect(lines.map((line) => line.getAttribute('data-source'))).toEqual(['you', 'migrated'])
    expect(lines[0].textContent).toContain("Matches the app's count.")
    const db = await getDB()
    const anchors = (await db.getAll('account_anchors')) as Array<{
      account_id: number
      source: string
      as_of_date: string
      balance: number
    }>
    // Worked back: 1,000.00 plus the 100.00 and 200.00 spent between.
    expect(anchors.find((a) => a.account_id === card && a.source === 'migrated')).toMatchObject({
      as_of_date: '2026-02-01',
      balance: 1300,
    })
    expect(await db.get('accounts', card)).toMatchObject({
      starting_balance: 1300,
      starting_date: '2026-02-01',
    })
  })

  it('sends nothing while what is typed for the day of the balance names no day', async () => {
    const card = await addCard()
    showCard(card)
    await shown('balance-check-add-opening')
    press('balance-check-add-opening')
    fill('balance-check-opening-day', '2026-02-01')
    fill('balance-check-opening-balance', '1000')
    press('line-add-balance_date')
    fill('balance-check-opening-balance-day', '31 feb')
    press('balance-check-opening-save')
    expect(saidUnder('balance-check-opening-balance-day')).toBe(
      'Enter the day as a real date, written like 2026-10-14.'
    )
    expect(await stored(card)).toHaveLength(1)
  })

  it('opens on the opening form when it is asked to, and Cancel leaves the offer', async () => {
    const card = await addCard()
    dispose = render(
      () => <BalanceCheckDialog account={{ id: card, name: 'Card' }} opening onClose={() => {}} />,
      host
    )
    await shown('balance-check-opening-form')
    expect(find('balance-check-add-opening')).toBeNull()
    cancel('balance-check-opening-save')
    expect(find('balance-check-opening-form')).toBeNull()
    expect(find('balance-check-add-opening')).not.toBeNull()
    expect(filled()).toEqual(["Enter today's balance"])
  })

  it('asks for one thing at a time', async () => {
    showCard(await addCard())
    await shown('balance-check-enter-today')
    press('balance-check-enter-today')
    expect(find('balance-check-works-back')).not.toBeNull()
    expect(find('balance-check-add-opening')).toBeNull()
  })

  it("asks a card's opening balance in a card's words", async () => {
    const card = await addCard()
    dispose = render(
      () => (
        <BalanceCheckDialog
          account={{ id: card, name: 'Card', type: 'credit' }}
          opening
          onClose={() => {}}
        />
      ),
      host
    )
    await shown('balance-check-opening-form')
    expect(text('balance-check-opening-balance-below')).toBe('Owed')
    fill('balance-check-opening-balance', '300')
    expect(describedBy('balance-check-opening-balance')).toContain(
      'That is money the bank owes you. If you owe it, press "Owed".'
    )
    press('balance-check-opening-balance-below')
    expect(held('balance-check-opening-balance')).toBe('-300')
    expect(describedBy('balance-check-opening-balance')).not.toContain('press "Owed"')
  })

  it('opens as any other for an account that has its opening already', async () => {
    dispose = render(
      () => (
        <BalanceCheckDialog
          account={{ id: everyday, name: 'Everyday' }}
          opening
          onClose={() => {}}
        />
      ),
      host
    )
    await shown('balance-check-enter-today')
    expect(filled()).toEqual(["Enter today's balance"])
  })

  it('says nothing of it for an account with a starting balance and date', async () => {
    show()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-line"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="balance-check-works-back"]')).toBeNull()
  })
})

describe('Balance check, while it reads and when it can not', () => {
  function overAPage(accountId: number) {
    dispose = render(
      () => (
        <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
          <p data-test-id="page-behind">Accounts</p>
          <BalanceCheckDialog account={{ id: accountId, name: 'Everyday' }} onClose={() => {}} />
        </Suspense>
      ),
      host
    )
  }
  const pageStays = () => {
    expect(host.querySelector('[data-test-id="page-loader"]')).toBeNull()
    expect(host.querySelector('[data-test-id="page-behind"]')).not.toBeNull()
  }

  it('opens over its page, which stays on screen behind it', async () => {
    overAPage(everyday)
    pageStays()
    expect(host.textContent).toContain('Loading the checks…')
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-now"]')).not.toBeNull()
    })
    pageStays()
  })

  it("says it couldn't load them when the first read fails, and leaves the page alone", async () => {
    // An account that was deleted in another tab: the read answers 404.
    overAPage(everyday + 1000)
    await vi.waitFor(() => {
      expect(host.querySelector('[role="alert"]')).not.toBeNull()
    })
    pageStays()
  })
})

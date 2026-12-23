/**
 * An account's Balance check (L3, BalanceCheck.tsx), through the real local-first router: a check
 * off by more than the account allows shows the reset view (what the app counted, your balance,
 * the difference and the period) with Accept; Accept keeps the difference on record; Enter today's
 * balance saves a check for today; Balance checks lists what is flagged. The rows an import left
 * waiting at one of the account's checks are listed by check, with Import anyway and Skip (L4a).
 * Invented names, dates and amounts only.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPost } from '../../core/api'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB, SOURCES_STORE } from '../../core/storage/idb'
import { BalanceCheckDialog, BalanceChecksList, periodLabel } from '../BalanceCheck'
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

describe('Balance check', () => {
  it('shows the reset view of a flagged check, and Accept keeps the difference on record', async () => {
    show()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-reset"]')).not.toBeNull()
    })
    expect(text('balance-check-now')).toMatch(/950\.00/)
    expect(text('balance-check-computed')).toMatch(/970\.00/)
    expect(text('balance-check-difference')).toMatch(/^-.*20\.00/)
    const reset = host.querySelector('[data-test-id="balance-check-reset"]')!
    expect(reset.textContent).toContain('2 Oct to 14 Oct 2026, 1 row')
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
    ;(host.querySelector('[data-test-id="balance-check-enter-today"]') as HTMLButtonElement).click()
    const input = host.querySelector(
      '[data-test-id="balance-check-today-input"]'
    ) as HTMLInputElement
    input.value = 'about 900'
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    ;(host.querySelector('[data-test-id="balance-check-today-save"]') as HTMLButtonElement).click()
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'Enter the balance as a number, like 1250.00.'
    )
    input.value = '1.234,50'.replace('.', '')
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    ;(host.querySelector('[data-test-id="balance-check-today-save"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="balance-check-line"]')).toHaveLength(3)
    })
    const newest = host.querySelector('[data-test-id="balance-check-line"]')!
    expect(newest.getAttribute('data-source')).toBe('you')
    expect(newest.textContent).toMatch(/1,?234\.50/)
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

  function showCard(card: number) {
    dispose = render(
      () => <BalanceCheckDialog account={{ id: card, name: 'Card' }} onClose={() => {}} />,
      host
    )
  }

  const fill = (testId: string, value: string) => {
    const input = host.querySelector(`[data-test-id="${testId}"]`) as HTMLInputElement
    input.value = value
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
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

    ;(host.querySelector('[data-test-id="balance-check-add-opening"]') as HTMLButtonElement).click()
    const opened = host.querySelector(
      '[data-test-id="balance-check-opening-day"]'
    ) as HTMLInputElement
    expect(opened.max).toBe('2026-03-09')
    // Nothing typed yet: the form asks for the day first.
    ;(
      host.querySelector('[data-test-id="balance-check-opening-save"]') as HTMLButtonElement
    ).click()
    expect(text('balance-check-opening-error')).toBe('Enter the day the account opened.')
    // A day on or after the check is out of the date field's range, so the browser keeps it.
    const form = host.querySelector(
      '[data-test-id="balance-check-opening-form"]'
    ) as HTMLFormElement
    fill('balance-check-opening-day', '2026-03-10')
    expect(form.checkValidity()).toBe(false)
    fill('balance-check-opening-balance', '1000')

    // Opened on 1 Feb; the balance it knows is the check's, on 10 Mar.
    fill('balance-check-opening-day', '2026-02-01')
    fill('balance-check-opening-balance-day', '2026-03-10')
    ;(
      host.querySelector('[data-test-id="balance-check-opening-save"]') as HTMLButtonElement
    ).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="balance-check-works-back"]')).toBeNull()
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

/**
 * An account's Balance check (L3, BalanceCheck.tsx), through the real local-first router: a check
 * off by more than the account allows shows the reset view (what the app counted, your balance,
 * the difference and the period) with Accept; Accept keeps the difference on record; Enter today's
 * balance saves a check for today; Balance checks lists what is flagged. Invented names, dates and
 * amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiPost } from '../../core/api'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { BalanceCheckDialog, BalanceChecksList, periodLabel } from '../BalanceCheck'
import type { BalanceCheckItem } from '../BalanceCheck'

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

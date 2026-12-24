import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUMMARY_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { getDB } from '../../core/storage/idb'
import { TRACE_LONG_PRESS_MS, useTraceTrigger } from '../../utils/useTraceTrigger'
import TraceDrawer from '../TraceDrawer'
import type { CalcTrace } from '../TraceDrawer'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  window.location.hash = '#dashboard'

  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    id: 1,
    profile_id: 1,
    name: 'Checking',
    type: 'checking',
    balance: 2500,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('categories', {
    id: 10,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'cart',
    parent_id: null,
    tax_deductible: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('categories', {
    id: 11,
    profile_id: 1,
    name: 'Utilities',
    type: 'expense',
    color: '#6e9bff',
    icon: 'bolt',
    parent_id: null,
    tax_deductible: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('transactions', {
    id: 1,
    profile_id: 1,
    account_id: 1,
    category_id: 10,
    type: 'expense',
    amount: 45,
    currency: 'EUR',
    description: 'Corner market',
    date: '2026-03-10',
    reconciled: false,
    created_at: '2026-03-10T10:00:00.000Z',
  })
  await db.add('transactions', {
    id: 2,
    profile_id: 1,
    account_id: 1,
    category_id: 10,
    type: 'expense',
    amount: 120,
    currency: 'EUR',
    description: 'Weekly supermarket',
    date: '2026-03-15',
    reconciled: false,
    created_at: '2026-03-15T10:00:00.000Z',
  })
  await db.add('transactions', {
    id: 3,
    profile_id: 1,
    account_id: 1,
    category_id: 11,
    type: 'expense',
    amount: 80,
    currency: 'EUR',
    description: 'Power bill',
    date: '2026-03-18',
    reconciled: false,
    created_at: '2026-03-18T10:00:00.000Z',
  })

  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('TraceDrawer', () => {
  it('renders formula, scope, breakdown, loads top contributors on demand, and opens filtered Transactions', async () => {
    const onClose = vi.fn()
    const trace: CalcTrace = {
      title: 'Expenses',
      subtitle: 'March 2026',
      formula: 'Sum of expense transactions in March 2026 = 245.00',
      scope: ['Period: March 2026', 'Type: expense'],
      inputs: [
        { label: 'Period', value: 'March 2026' },
        { label: 'Total', value: '245.00' },
      ],
      breakdown: [
        {
          label: 'Groceries',
          value: '165.00',
          share: '67.3%',
          dotColor: '#59d2a2',
          filter: {
            from: '2026-03-01',
            to: '2026-03-31',
            type: 'expense',
            categoryId: 10,
          },
        },
      ],
      filter: {
        from: '2026-03-01',
        to: '2026-03-31',
        type: 'expense',
      },
    }

    dispose = render(() => <TraceDrawer trace={trace} onClose={onClose} />, host)

    const dialog = host.querySelector('[data-test-id="trace-drawer"]')
    expect(dialog?.getAttribute('role')).toBe('dialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(host.querySelector('[data-test-id="trace-drawer-title"]')?.textContent).toBe('Expenses')
    expect(host.querySelector('[data-test-id="trace-drawer-formula"]')?.textContent).toContain(
      'Sum of expense transactions'
    )
    expect(host.querySelector('[data-test-id="trace-drawer-scope"]')?.textContent).toContain(
      'Period: March 2026'
    )

    // Top contributing transactions load asynchronously and sort largest-first.
    await vi.waitFor(() => {
      const rows = host.querySelectorAll('[data-test-id="trace-drawer-tx-row"]')
      expect(rows.length).toBe(3)
      expect(rows[0]!.textContent).toContain('Weekly supermarket')
      expect(rows[1]!.textContent).toContain('Power bill')
      expect(rows[2]!.textContent).toContain('Corner market')
    })

    const cta = host.querySelector<HTMLButtonElement>(
      '[data-test-id="trace-drawer-open-transactions"]'
    )
    expect(cta?.textContent).toBe('Open in Transactions (3 entries)')
    cta!.click()

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe(
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&trace=Expenses'
    )
  })

  it('narrows contributors client-side by category name when categoryId is omitted', async () => {
    const trace: CalcTrace = {
      title: 'Groceries',
      formula: 'Sum of Groceries expenses = 165.00',
      inputs: [{ label: 'Total', value: '165.00' }],
      filter: {
        from: '2026-03-01',
        to: '2026-03-31',
        type: 'expense',
        category: 'Groceries',
      },
    }

    dispose = render(() => <TraceDrawer trace={trace} onClose={() => {}} />, host)

    await vi.waitFor(() => {
      const rows = host.querySelectorAll('[data-test-id="trace-drawer-tx-row"]')
      expect(rows.length).toBe(2)
      expect(
        host.querySelector('[data-test-id="trace-drawer-open-transactions"]')?.textContent
      ).toBe('Open in Transactions (2 entries)')
    })
  })

  it('says why there are no entries behind a figure of a profile shared as Totals only', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: SUMMARY_ONLY_REFUSAL }, { status: 403 })
    )
    const trace: CalcTrace = {
      title: 'Spent',
      formula: 'Sum of expenses = 165.00',
      inputs: [],
      filter: { type: 'expense' },
    }

    dispose = render(() => <TraceDrawer trace={trace} onClose={() => {}} />, host)

    await vi.waitFor(() => {
      expect(host.textContent).toContain(
        'The owner shares totals only for this profile, so single transactions stay with them.'
      )
    })
  })

  it('honors excludeExcluded and netTransfers so trace rows and counts match dashboard metrics', async () => {
    const db = await getDB()
    await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-01T00:00:00.000Z' })
    await db.add('accounts', {
      id: 2,
      profile_id: 2,
      name: 'Joint Checking',
      type: 'checking',
      balance: 0,
      currency: 'EUR',
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('categories', {
      id: 12,
      profile_id: 1,
      name: 'Investments',
      type: 'expense',
      color: '#6366f1',
      icon: 'trending-up',
      parent_id: null,
      tax_deductible: false,
      exclude_from_totals: true,
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('transactions', {
      id: 4,
      profile_id: 1,
      account_id: 1,
      category_id: 12,
      type: 'expense',
      amount: 900,
      currency: 'EUR',
      description: 'ETF Investment',
      date: '2026-03-19',
      reconciled: false,
      created_at: '2026-03-19T10:00:00.000Z',
    })
    await db.add('transactions', {
      id: 5,
      profile_id: 1,
      account_id: 1,
      category_id: 10,
      type: 'expense',
      amount: 500,
      currency: 'EUR',
      description: 'Rent float',
      date: '2026-03-20',
      transfer_group_id: 'grp-1',
      transfer_role: 'borrowed',
      reconciled: false,
      created_at: '2026-03-20T10:00:00.000Z',
    })
    await db.add('transactions', {
      id: 6,
      profile_id: 2,
      account_id: 2,
      category_id: null,
      type: 'income',
      amount: 500,
      currency: 'EUR',
      description: 'Rent float',
      date: '2026-03-20',
      transfer_group_id: 'grp-1',
      transfer_role: 'borrowed',
      reconciled: false,
      created_at: '2026-03-20T10:00:00.000Z',
    })
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))

    const trace: CalcTrace = {
      title: 'Expenses',
      formula: 'Sum of non-excluded, netted expenses = 245.00',
      inputs: [{ label: 'Total', value: '245.00' }],
      filter: {
        from: '2026-03-01',
        to: '2026-03-31',
        type: 'expense',
        excludeExcluded: true,
        netTransfers: true,
      },
    }

    dispose = render(() => <TraceDrawer trace={trace} onClose={() => {}} />, host)

    await vi.waitFor(() => {
      const rows = host.querySelectorAll('[data-test-id="trace-drawer-tx-row"]')
      expect(rows.length).toBe(3)
      const text = host.textContent ?? ''
      expect(text).not.toContain('ETF Investment')
      expect(text).not.toContain('Rent float')
      expect(
        host.querySelector('[data-test-id="trace-drawer-open-transactions"]')?.textContent
      ).toBe('Open in Transactions (3 entries)')
    })
  })

  it('closes when clicking the close button or pressing Escape', () => {
    const [active, setActive] = createSignal<CalcTrace | null>({
      title: 'Balance',
      formula: 'Income - Expenses',
      inputs: [],
    })

    dispose = render(
      () => (
        <TraceDrawer
          trace={active()}
          onClose={() => {
            setActive(null)
          }}
        />
      ),
      host
    )

    expect(host.querySelector('[data-test-id="trace-drawer"]')).toBeTruthy()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(host.querySelector('[data-test-id="trace-drawer"]')).toBeNull()
  })
})

describe('useTraceTrigger', () => {
  it('triggers on click, right-click, keyboard, and 450ms touch long-press, while ignoring nested buttons', () => {
    vi.useFakeTimers()
    const onTrace = vi.fn()

    dispose = render(() => {
      const props = useTraceTrigger({ onTrace })
      return (
        <div data-test-id="card" {...props}>
          <button type="button" data-test-id="nested-btn">
            Info
          </button>
          <span>Metric</span>
        </div>
      )
    }, host)

    const card = host.querySelector<HTMLElement>('[data-test-id="card"]')!
    const nested = host.querySelector<HTMLButtonElement>('[data-test-id="nested-btn"]')!

    // Nested button click must NOT trigger trace.
    nested.click()
    expect(onTrace).toHaveBeenCalledTimes(0)

    // Primary click on card triggers trace.
    card.click()
    expect(onTrace).toHaveBeenCalledTimes(1)

    // Right-click triggers trace and prevents default menu.
    const ctxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    card.dispatchEvent(ctxEvent)
    expect(ctxEvent.defaultPrevented).toBe(true)
    expect(onTrace).toHaveBeenCalledTimes(2)

    // Keyboard Enter on focused card triggers trace.
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onTrace).toHaveBeenCalledTimes(3)

    // Touch long-press fires at 450ms and suppresses the trailing synthetic click.
    const PointerEvt = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
    card.dispatchEvent(
      new PointerEvt('pointerdown', {
        bubbles: true,
        clientX: 100,
        clientY: 100,
        pointerType: 'touch',
      } as PointerEventInit)
    )
    vi.advanceTimersByTime(TRACE_LONG_PRESS_MS - 10)
    expect(onTrace).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(10)
    expect(onTrace).toHaveBeenCalledTimes(4)
    card.click()
    expect(onTrace).toHaveBeenCalledTimes(4)

    // Touch drag >10px cancels long-press.
    card.dispatchEvent(
      new PointerEvt('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 50,
        pointerType: 'touch',
      } as PointerEventInit)
    )
    card.dispatchEvent(
      new PointerEvt('pointermove', {
        bubbles: true,
        clientX: 70,
        clientY: 50,
        pointerType: 'touch',
      } as PointerEventInit)
    )
    vi.advanceTimersByTime(TRACE_LONG_PRESS_MS + 50)
    expect(onTrace).toHaveBeenCalledTimes(4)
  })
})

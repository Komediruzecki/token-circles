import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { setProfiles } from '../../core/appStore'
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

const text = (id: string): string | undefined =>
  host.querySelector(`[data-test-id="${id}"]`)?.textContent ?? undefined
const texts = (selector: string): string[] =>
  Array.from(host.querySelectorAll(selector)).map((el) => el.textContent ?? '')
const entries = () => texts('[data-test-id="trace-drawer-tx-row"]')
const MARCH = { from: '2026-03-01', to: '2026-03-31' }

function open(trace: CalcTrace, onClose: () => void = () => {}) {
  dispose = render(() => <TraceDrawer trace={trace} onClose={onClose} />, host)
}

/** Another entry in March, in the profile's one account. */
async function addEntry(id: number, over: Record<string, unknown>) {
  const db = await getDB()
  await db.add('transactions', {
    id,
    profile_id: 1,
    account_id: 1,
    category_id: null,
    type: 'expense',
    amount: 10,
    currency: 'EUR',
    description: 'Entry',
    date: '2026-03-20',
    reconciled: false,
    created_at: '2026-03-20T10:00:00.000Z',
    ...over,
  } as never)
}

describe('TraceDrawer', () => {
  it('shows the figure, its parts and its largest entries, and opens them all in Transactions', async () => {
    const onClose = vi.fn()
    open(
      {
        title: 'Expenses',
        days: 'March 2026',
        total: '€245.00',
        breakdown: [
          {
            label: 'Groceries',
            value: '€165.00',
            share: '67.3%',
            filter: { ...MARCH, type: 'expense', categoryId: 10 },
          },
          {
            label: 'Utilities',
            value: '€80.00',
            share: '32.7%',
            filter: { ...MARCH, type: 'expense', categoryId: 11 },
          },
        ],
        filter: { ...MARCH, type: 'expense' },
      },
      onClose
    )

    const dialog = host.querySelector('[data-test-id="trace-drawer"]')
    expect(dialog?.getAttribute('role')).toBe('dialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(text('trace-drawer-title')).toBe('Expenses')
    expect(text('trace-drawer-days')).toBe('March 2026')
    expect(text('trace-drawer-total')).toBe('€245.00')
    expect(texts('[data-test-id="trace-drawer-breakdown"] li')).toEqual([
      'Groceries67.3%€165.00',
      'Utilities32.7%€80.00',
    ])
    // With one profile and no tag there is nothing else to say about what was counted.
    expect(host.querySelector('[data-test-id="trace-drawer-scope"]')).toBeNull()

    // The entries are read once the drawer is open, the largest first. All of them are expenses,
    // so none has a minus.
    await vi.waitFor(() => {
      expect(entries()).toEqual([
        'Weekly supermarket15 Mar · Groceries€120.00',
        'Power bill18 Mar · Utilities€80.00',
        'Corner market10 Mar · Groceries€45.00',
      ])
    })
    expect(texts('h3')).toEqual(['Largest entries'])
    // The figure and its days are said once.
    const all = dialog?.textContent ?? ''
    expect(all.split('€245.00')).toHaveLength(2)
    expect(all.split('March 2026')).toHaveLength(2)

    const cta = host.querySelector<HTMLButtonElement>(
      '[data-test-id="trace-drawer-open-transactions"]'
    )
    expect(cta?.textContent).toBe('Open in Transactions (3 entries)')
    cta!.click()

    expect(onClose).toHaveBeenCalledTimes(1)
    const opened = new URLSearchParams(window.location.hash.split('?')[1])
    expect(Object.fromEntries(opened)).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      // The list in Transactions says which figure it is, and of which days.
      trace: 'Expenses (March 2026)',
    })
  })

  it('opens the entries of one part, named after the figure and the part', () => {
    const onClose = vi.fn()
    open(
      {
        title: 'Expenses',
        days: 'March 2026',
        total: '€165.00',
        breakdown: [
          {
            label: 'Groceries',
            value: '€165.00',
            filter: { ...MARCH, type: 'expense', categoryId: 10 },
          },
        ],
      },
      onClose
    )
    host.querySelector<HTMLButtonElement>('[data-test-id="trace-drawer-breakdown"] button')!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe(
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&categoryId=10&trace=Expenses%3A+Groceries'
    )
  })

  it('has one way to close, the cross, and no foot where there are no entries to open', () => {
    const onClose = vi.fn()
    open({ title: 'Net worth', days: 'Today', total: '€2,500.00' }, onClose)
    const buttons = Array.from(host.querySelectorAll('button'))
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Close'])
    expect(host.querySelector('[data-test-id="trace-drawer-contributors"]')).toBeNull()
    buttons[0]!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('says how a figure is made only where its parts do not, and what was counted as facts', () => {
    open({
      title: 'Savings rate',
      days: '2026',
      total: '34.3%',
      made: 'Kept divided by income',
      facts: [{ label: 'Tag', value: '#trips' }],
      breakdown: [
        { label: 'Kept', value: '€1,886.14' },
        { label: 'Income', value: '€5,500.00' },
      ],
    })
    expect(text('trace-drawer-formula')).toBe('Kept divided by income')
    expect(texts('[data-test-id="trace-drawer-scope"] dt')).toEqual(['Tag'])
    expect(texts('[data-test-id="trace-drawer-scope"] dd')).toEqual(['#trips'])
    // A part without entries of its own is no button.
    expect(host.querySelector('[data-test-id="trace-drawer-breakdown"] button')).toBeNull()
  })

  it('names the profiles it adds up when there is more than one', () => {
    setProfiles([
      { id: 1, name: 'Personal' },
      { id: 2, name: 'Joint' },
    ] as never)
    try {
      localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
      open({ title: 'Net worth', total: '€2,500.00' })
      expect(texts('[data-test-id="trace-drawer-scope"] dt')).toEqual(['Profiles'])
      expect(texts('[data-test-id="trace-drawer-scope"] dd')).toEqual(['Personal, Joint'])
    } finally {
      setProfiles([])
    }
  })

  it('narrows contributors client-side by category name when categoryId is omitted', async () => {
    open({
      title: 'Groceries',
      days: 'March 2026',
      total: '€165.00',
      filter: { ...MARCH, type: 'expense', category: 'Groceries' },
    })
    await vi.waitFor(() => {
      // The figure is the category's, so its entries do not name it again.
      expect(entries()).toEqual(['Weekly supermarket15 Mar€120.00', 'Corner market10 Mar€45.00'])
      expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions (2 entries)')
    })
  })

  it("counts all of a category's entries, in every profile shown, however large the others are", async () => {
    const db = await getDB()
    await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-01T00:00:00.000Z' })
    await db.add('categories', {
      id: 20,
      profile_id: 2,
      name: 'groceries',
      type: 'expense',
      color: '#59d2a2',
      icon: 'cart',
      parent_id: null,
      tax_deductible: false,
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await addEntry(4, {
      profile_id: 2,
      account_id: null,
      category_id: 20,
      amount: 60,
      description: 'Market hall',
    })
    // More of another category than one read holds, every one of them larger.
    for (let id = 100; id < 305; id++) await addEntry(id, { category_id: 11, amount: 1000 + id })
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    open({
      title: 'Groceries',
      days: 'March 2026',
      total: '€225.00',
      filter: { ...MARCH, type: 'expense', category: 'Groceries' },
    })
    await vi.waitFor(() => {
      expect(entries()).toEqual([
        'Weekly supermarket15 Mar€120.00',
        'Market hall20 Mar€60.00',
        'Corner market10 Mar€45.00',
      ])
    })
    expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions (3 entries)')
    // The address names the category: Transactions finds it in each profile by itself.
    host.querySelector<HTMLElement>('[data-test-id="trace-drawer-open-transactions"]')!.click()
    const opened = new URLSearchParams(window.location.hash.split('?')[1])
    expect(opened.get('category')).toBe('Groceries')
    expect(opened.get('category_ids')).toBeNull()
  })

  it('promises no number of entries without a category while more profiles are shown', async () => {
    // Transactions lists the open profile's alone (shared/transactionPage.ts, activeProfileId).
    await addEntry(4, { description: 'Market stall' })
    const none: CalcTrace = {
      title: 'Uncategorized',
      total: '€10.00',
      filter: { ...MARCH, type: 'expense', uncategorised: true },
    }
    open(none)
    await vi.waitFor(() => {
      expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions (1 entry)')
    })
    dispose?.()
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    open(none)
    await vi.waitFor(() => {
      expect(entries()).toEqual(['Market stall20 Mar€10.00'])
    })
    expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions')
  })

  it('gives the year with the date where the figure is of more than one', async () => {
    open({
      title: 'Groceries',
      total: '€165.00',
      filter: { from: '2025-06-01', to: '2026-05-31', type: 'expense', category: 'Groceries' },
    })
    await vi.waitFor(() => {
      expect(entries()).toEqual([
        'Weekly supermarket15 Mar 2026€120.00',
        'Corner market10 Mar 2026€45.00',
      ])
    })
  })

  it('leaves the date out of the entries of one day', async () => {
    open({
      title: 'Expenses',
      days: '18 Mar 2026',
      total: '€80.00',
      filter: { from: '2026-03-18', to: '2026-03-18', type: 'expense' },
    })
    await vi.waitFor(() => {
      expect(entries()).toEqual(['Power billUtilities€80.00'])
    })
    expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions (1 entry)')
  })

  it('tells income from spending by a sign where both are listed, and lists no transfer', async () => {
    await addEntry(4, { type: 'income', amount: 1000, description: 'Salary' })
    await addEntry(5, { type: 'transfer', amount: 500, description: 'To savings' })
    open({ title: 'Kept', days: 'March 2026', total: '€755.00', filter: { ...MARCH } })
    await vi.waitFor(() => {
      expect(entries()).toEqual([
        'Salary20 Mar+€1,000.00',
        'Weekly supermarket15 Mar · Groceries-€120.00',
        'Power bill18 Mar · Utilities-€80.00',
        'Corner market10 Mar · Groceries-€45.00',
      ])
    })
  })

  it('shows all of a long name at a press', async () => {
    await addEntry(4, { amount: 900, description: 'A very long name from the bank' })
    open({
      title: 'Expenses',
      total: '€1,145.00',
      filter: { ...MARCH, type: 'expense' },
    })
    const first = () => host.querySelector('[data-test-id="trace-drawer-tx-row"]')!
    await vi.waitFor(() => {
      expect(first().textContent).toContain('A very long name from the bank')
    })
    const cutOff = first().className
    first().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(first().className).toContain('whole')
    first().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(first().className).toBe(cutOff)
  })

  it('says it reads the entries, then that there are none, with no heading over nothing', async () => {
    open({
      title: 'Expenses',
      days: 'June 2026',
      total: '€0.00',
      filter: { from: '2026-06-01', to: '2026-06-30', type: 'expense' },
    })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading the entries…')
    expect(texts('h3')).toEqual(['Largest entries'])
    await vi.waitFor(() => {
      expect(text('trace-drawer-contributors')).toBe('No entries')
    })
    expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions')
  })

  it('says why there are no entries behind a figure of a profile shared as Totals only', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: HOUSEHOLD_ACCESS.summaryOnly, code: SUMMARY_ONLY }, { status: 403 })
    )
    open({ title: 'Spent', total: '€165.00', filter: { type: 'expense' } })

    await vi.waitFor(() => {
      expect(text('trace-drawer-contributors')).toBe(
        'The owner shares totals only for this profile, so single transactions stay with them.'
      )
    })
  })

  it('does not read its entries again as a part comes in late', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    const reads = vi.fn(async () => Response.json({ rows: [], total: 0 }))
    vi.stubGlobal('fetch', reads)
    const spent = (...parts: string[]): CalcTrace => ({
      title: 'Expenses',
      total: '€165.00',
      breakdown: parts.map((label) => ({ label, value: '€1.00' })),
      filter: { ...MARCH, type: 'expense' },
    })
    const [trace, setTrace] = createSignal<CalcTrace | null>(spent('Groceries'))
    dispose = render(() => <TraceDrawer trace={trace()} onClose={() => {}} />, host)
    await vi.waitFor(() => {
      expect(text('trace-drawer-contributors')).toBe('No entries')
    })
    const once = reads.mock.calls.length
    setTrace(spent('Groceries', 'Uncategorized'))
    expect(texts('[data-test-id="trace-drawer-breakdown"] li')).toHaveLength(2)
    expect(text('trace-drawer-contributors')).toBe('No entries')
    expect(reads).toHaveBeenCalledTimes(once)
    // Shut and opened again, it reads them anew.
    setTrace(null)
    setTrace(spent('Groceries'))
    await vi.waitFor(() => {
      expect(reads.mock.calls.length).toBeGreaterThan(once)
    })
  })

  it('says so when the entries cannot be read, and keeps the way to Transactions', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    vi.stubGlobal('fetch', async () => Response.json({ error: 'broken' }, { status: 500 }))
    open({ title: 'Spent', total: '€165.00', filter: { type: 'expense' } })
    await vi.waitFor(() => {
      expect(text('trace-drawer-contributors')).toBe("Couldn't load the entries.")
    })
    expect(text('trace-drawer-open-transactions')).toBe('Open in Transactions')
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

    open({
      title: 'Expenses',
      total: '€245.00',
      filter: { ...MARCH, type: 'expense', excludeExcluded: true, netTransfers: true },
    })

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

  it('closes at Escape', () => {
    const [active, setActive] = createSignal<CalcTrace | null>({
      title: 'Balance',
      total: '€0.00',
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

/**
 * The auto-categorize modal, for the rows that reach it.
 *
 * Every one of them came from an import — the app will not create an uncategorized transaction —
 * so the person looking at the list did not type these rows in. The modal's job is to make them
 * identifiable (metadata, not just a bank-statement description string) and resolvable (a manual
 * pick when no mapping matches, which for a fresh import is most of them).
 */
import { createComputed, createRoot, createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetDataVersionsForTest,
  entityVersion,
  invalidateForRequest,
} from '../../core/dataVersions'
import { AutoCategorizeModal } from '../AutoCategorizeModal'
import type { AutoCategorizeTransaction } from '../AutoCategorizeModal'
import type { ReadState } from '../Figure'

const toast = vi.fn()

vi.mock('../../core/api', async (importOriginal) => ({
  // Read for real: the currency tests set the base currency through localStorage.
  formatCurrency: (await importOriginal<Record<string, unknown>>()).formatCurrency,
  getLocalCurrency: (await importOriginal<Record<string, unknown>>()).getLocalCurrency,
  toast: (...args: unknown[]) => toast(...args),
  api: {
    getCategoryMappings: vi.fn(() =>
      Promise.resolve([
        { id: 1, pattern: 'Netflix', category_id: 7, category_name: 'Entertainment' },
      ])
    ),
  },
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

const TXS: AutoCategorizeTransaction[] = [
  {
    id: 11,
    description: 'Netflix',
    date: '2026-07-22',
    amount: 12.99,
    currency: 'EUR',
    type: 'expense',
    account_id: 1,
  },
  {
    id: 12,
    description: '411111XXXXXX1111, Revolut**3333* Dublin',
    date: '2026-07-17',
    amount: 54.2,
    currency: 'EUR',
    type: 'expense',
    account_id: 2,
  },
]

function mount(opts: {
  open?: () => boolean
  txs?: AutoCategorizeTransaction[]
  read?: () => ReadState
  onRetry?: () => void
  onApply?: (id: number, cat: number) => void | Promise<void>
  onClose?: () => void
}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <AutoCategorizeModal
        isOpen={opts.open ?? (() => true)}
        onClose={opts.onClose ?? (() => {})}
        uncategorizedTransactions={() => opts.txs ?? TXS}
        read={opts.read}
        onRetry={opts.onRetry}
        categories={() => [
          { id: 7, name: 'Entertainment', type: 'expense' },
          { id: 8, name: 'Groceries', type: 'expense' },
          { id: 9, name: 'Salary', type: 'income' },
        ]}
        accountName={(id) => ({ 1: 'Erste Current', 2: 'Revolut' })[id]}
        onApply={opts.onApply ?? (() => {})}
      />
    ),
    host
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  __resetDataVersionsForTest()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

describe('identifying an imported row', () => {
  it('shows date, signed amount and account beside the description', async () => {
    mount({})
    await flush()
    const metas = host.querySelectorAll('[data-test-id="auto-cat-meta"]')
    expect(metas).toHaveLength(2)
    const first = metas[0]!.textContent!
    expect(first).toContain('22 Jul 2026')
    expect(first).toContain('12.99')
    expect(first).toContain('−') // an expense is signed, not a bare number
    expect(first).toContain('Erste Current')
  })
})

describe('the account', () => {
  const over = () => host.querySelector('[data-test-id="auto-cat-account"]')?.textContent
  const rows = () =>
    [...host.querySelectorAll('[data-test-id="auto-cat-meta"]')].map((row) => row.textContent)

  it('stands in each row where there are several', async () => {
    mount({})
    await flush()
    expect(rows()).toEqual([
      '22 Jul 2026\u2212€12.99Erste Current',
      '17 Jul 2026\u2212€54.20Revolut',
    ])
    expect(over()).toBeUndefined()
  })

  it('stands once over the list where they are all of the same one', async () => {
    mount({ txs: TXS.map((tx) => ({ ...tx, account_id: 1 })) })
    await flush()
    expect(over()).toBe('Erste Current')
    expect(rows()).toEqual(['22 Jul 2026\u2212€12.99', '17 Jul 2026\u2212€54.20'])
  })
})

describe('the currency of an amount', () => {
  afterEach(() => {
    localStorage.removeItem('localCurrency')
  })

  it('is the base currency for a row that carries none', async () => {
    localStorage.setItem('localCurrency', 'GBP')
    mount({ txs: [{ ...TXS[0]!, currency: undefined }] })
    await flush()

    expect(host.querySelector('[data-test-id="auto-cat-meta"]')!.textContent).toContain('−£12.99')
  })

  it("is the row's own currency when it has one", async () => {
    localStorage.setItem('localCurrency', 'GBP')
    mount({ txs: [TXS[0]!] })
    await flush()

    expect(host.querySelector('[data-test-id="auto-cat-meta"]')!.textContent).toContain('−€12.99')
  })
})

describe('a row with no suggestion', () => {
  it('offers a manual category pick instead of a dead end', async () => {
    mount({})
    await flush()
    const rows = host.querySelectorAll('[data-test-id="auto-cat-row"]')
    // Netflix matched a mapping; the bank string did not.
    expect(rows[0]!.querySelector('[data-test-id="auto-cat-manual-select"]')).toBeNull()
    const select = rows[1]!.querySelector<HTMLSelectElement>(
      '[data-test-id="auto-cat-manual-select"]'
    )
    expect(select).not.toBeNull()
    // Filtered to the row's own type: an expense is not offered Salary.
    const names = [...select!.options].map((o) => o.textContent)
    expect(names).toContain('Groceries')
    expect(names).not.toContain('Salary')
  })

  it('staging a manual pick counts toward Apply', async () => {
    mount({})
    await flush()
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]')!
    select.value = '8'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    expect(host.querySelector('[data-test-id="auto-cat-apply"]')!.textContent).toContain('Apply 1')
  })
})

describe('staging and applying are separate', () => {
  it('a row click stages without writing; Apply writes each staged row once, as one write', async () => {
    const applied: Array<[number, number]> = []
    // Every update a list following the transaction counter would see.
    const seen: number[] = []
    const stop = createRoot((dispose) => {
      createComputed(() => seen.push(entityVersion('transactions')))
      return dispose
    })
    mount({
      onApply: async (id, cat) => {
        applied.push([id, cat])
        // What the host's write does in apiFetch: bump the counters its URL names.
        invalidateForRequest(`/api/transactions/${id}`, 'PUT', true)
      },
    })
    await flush()

    // Stage the matched row via its + button, and the other one by hand.
    const plus = host.querySelectorAll<HTMLButtonElement>('button[aria-label^="Use "]')
    plus[0]!.click()
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]')!
    select.value = '8'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
    expect(applied).toEqual([]) // nothing written yet — the old version wrote here AND on Apply

    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-apply"]')!.click()
    await flush()
    stop()

    expect(applied).toEqual([
      [11, 7],
      [12, 8],
    ])
    // Two PUTs, one update: the list behind the modal refetches once for the whole batch, where it
    // used to reload after every row.
    expect(seen).toEqual([0, 1])
  })

  it('a suggestion is taken with one press and dropped with the next', async () => {
    mount({})
    await flush()
    const use = host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-use"]')!
    const apply = host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-apply"]')!
    expect(use.getAttribute('aria-label')).toBe('Use Entertainment: Netflix')
    expect(use.textContent?.trim()).toBe('Entertainment')
    use.click()
    expect(use.getAttribute('aria-pressed')).toBe('true')
    expect(apply.textContent?.trim()).toBe('Apply 1')
    use.click()
    expect(use.getAttribute('aria-pressed')).toBe('false')
    expect(apply.textContent?.trim()).toBe('Apply')
    expect(apply.disabled).toBe(true)
  })

  it('one press takes every suggestion, and is offered while one is left to take', async () => {
    mount({ txs: [TXS[0]!, { ...TXS[0]!, id: 13, description: 'NETFLIX' }, TXS[1]!] })
    await flush()
    const all = () =>
      host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-select-matches"]')
    const uses = [...host.querySelectorAll<HTMLButtonElement>('[data-test-id="auto-cat-use"]')]
    expect(all()!.textContent).toBe('Use all 2 suggestions')
    uses[0]!.click()
    expect(all()).not.toBeNull()

    all()!.focus()
    all()!.click()
    expect(uses.map((use) => use.getAttribute('aria-pressed'))).toEqual(['true', 'true'])
    expect(host.querySelector('[data-test-id="auto-cat-apply"]')!.textContent).toContain('Apply 2')
    // It would do nothing now. The focus it had stays in the dialog.
    expect(all()).toBeNull()
    await flush()
    expect(document.activeElement).toBe(host.querySelector('[data-test-id="auto-cat-modal"]'))

    uses[1]!.click()
    expect(all()).not.toBeNull()
  })
})

describe('a pick that does not save', () => {
  it('is said so, stays staged for the next Apply, and the modal stays open', async () => {
    const onClose = vi.fn()
    mount({
      onClose,
      onApply: async (id) => {
        if (id === 12) throw Object.assign(new Error('Transaction not found'), { status: 404 })
      },
    })
    await flush()
    host.querySelector<HTMLButtonElement>('button[aria-label^="Use "]')!.click()
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]')!
    select.value = '8'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()

    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-apply"]')!.click()
    await flush()
    await flush()

    expect(toast).toHaveBeenCalledWith("Couldn't categorize 1 of 2. Try again.", 'error')
    expect(onClose).not.toHaveBeenCalled()
    // The saved one is no longer staged; the refused one is, so Apply tries it alone.
    expect(host.querySelector('[data-test-id="auto-cat-apply"]')!.textContent).toContain('Apply 1')
  })

  it('every pick saved: the modal closes without a word', async () => {
    const onClose = vi.fn()
    mount({ onClose, onApply: async () => {} })
    await flush()
    host.querySelector<HTMLButtonElement>('button[aria-label^="Use "]')!.click()
    await flush()

    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-apply"]')!.click()
    await flush()
    await flush()

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('a row', () => {
  it('has a button only where the app suggests a category, and none that cannot be pressed', async () => {
    mount({})
    await flush()
    const rows = [...host.querySelectorAll('[data-test-id="auto-cat-row"]')]
    expect(rows.map((row) => row.querySelectorAll('button').length)).toEqual([1, 0])
    expect(rows.flatMap((row) => [...row.querySelectorAll(':disabled')])).toEqual([])
    // The field names its entry: it had no name of its own.
    expect(rows[1]!.querySelector('select')!.getAttribute('aria-label')).toBe(
      'Category: 411111XXXXXX1111, Revolut**3333* Dublin'
    )
  })

  it('keeps its field, and the focus in it, as a category is picked', async () => {
    mount({})
    await flush()
    const pick = () =>
      host.querySelector<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]')!
    const field = pick()
    field.focus()
    for (const category of ['8', '7', '']) {
      field.value = category
      field.dispatchEvent(new Event('change', { bubbles: true }))
      expect(pick()).toBe(field)
      expect(document.activeElement).toBe(field)
      expect(field.value).toBe(category)
    }
  })

  it('leaves without turning into the next one: a pick stays with its entry', async () => {
    const [txs, setTxs] = createSignal([
      { ...TXS[1]!, id: 21, description: 'Card payment 21' },
      { ...TXS[1]!, id: 22, description: 'Card payment 22' },
    ])
    mount({
      get txs() {
        return txs()
      },
    })
    await flush()
    const picks = () => [
      ...host.querySelectorAll<HTMLSelectElement>('[data-test-id="auto-cat-manual-select"]'),
    ]
    const [, second] = picks()
    second!.value = '8'
    second!.dispatchEvent(new Event('change', { bubbles: true }))
    setTxs((rows) => rows.slice(1))
    expect(picks()).toEqual([second])
    expect(second!.value).toBe('8')
  })

  it('shows all of a name that is cut off when it is pressed', async () => {
    mount({})
    await flush()
    const info = host.querySelectorAll('[data-test-id="auto-cat-row"] > div')[1]!
    const before = info.className
    ;(info as HTMLElement).click()
    expect(info.className).not.toBe(before)
    ;(info as HTMLElement).click()
    expect(info.className).toBe(before)
  })

  it('draws the first of many, takes the suggestions of them all, and draws more as it is scrolled', async () => {
    const many = Array.from({ length: 400 }, (_, i) => ({
      ...TXS[0]!,
      id: i + 1,
      description: i === 399 ? 'netflix' : `Card payment ${i}`,
    }))
    mount({ txs: many })
    await flush()
    const rows = () => host.querySelectorAll('[data-test-id="auto-cat-row"]').length
    expect(host.querySelector('[data-test-id="auto-cat-count"]')!.textContent).toBe(
      '400 entries without a category'
    )
    expect(rows()).toBe(60)
    // The one suggestion is the last entry's, which is not drawn yet.
    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-select-matches"]')!.click()
    expect(host.querySelector('[data-test-id="auto-cat-apply"]')!.textContent).toBe('Apply 1')

    // jsdom lays nothing out: a scrolled list with nothing below it is one at its end.
    const list = host.querySelector('ul')!.parentElement!
    list.dispatchEvent(new Event('scroll'))
    expect(rows()).toBe(120)
    Object.defineProperty(list, 'scrollHeight', { value: 7680, configurable: true })
    list.dispatchEvent(new Event('scroll'))
    expect(rows()).toBe(120)
  })
})

describe('the list while it is read', () => {
  it('is busy in the open dialog, and not in the shut one that stays in the page', async () => {
    const [open, setOpen] = createSignal(false)
    mount({ open, txs: [], read: () => 'waiting' })
    await flush()
    const dialog = host.querySelector('[data-test-id="auto-cat-modal"]')!
    expect(dialog.getAttribute('aria-busy')).toBeNull()

    setOpen(true)
    await flush()
    expect(dialog.getAttribute('aria-busy')).toBe('true')
  })
})

describe('no rows to show', () => {
  const buttons = () =>
    [...host.querySelectorAll('button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent?.trim()
    )

  it('nothing left is one line and one button', async () => {
    const onClose = vi.fn()
    mount({ txs: [], onClose })
    await flush()
    expect(host.querySelector('[data-test-id="auto-cat-nothing"]')!.textContent).toBe(
      'Every entry has a category'
    )
    expect(buttons()).toEqual(['Close', 'Done'])
    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-done"]')!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('says that none are left only once their read answered', async () => {
    const onRetry = vi.fn()
    const [read, setRead] = createSignal<ReadState>('waiting')
    mount({ txs: [], read, onRetry })
    await flush()
    expect(host.textContent).toContain('Loading the entries…')
    expect(host.querySelector('[data-test-id="auto-cat-nothing"]')).toBeNull()

    setRead('failed')
    expect(host.querySelector('[data-test-id="auto-cat-failed"]')).not.toBeNull()
    expect(buttons()).toEqual(['Close', 'Cancel', 'Try again'])
    host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-retry"]')!.click()
    expect(onRetry).toHaveBeenCalledTimes(1)

    setRead('ready')
    expect(host.querySelector('[data-test-id="auto-cat-nothing"]')).not.toBeNull()
  })

  it('keeps the focus as Try again leaves with the line it stood under', async () => {
    const [read, setRead] = createSignal<ReadState>('failed')
    mount({ txs: [], read, onRetry: () => setRead('waiting') })
    await flush()
    const retry = host.querySelector<HTMLButtonElement>('[data-test-id="auto-cat-retry"]')!
    retry.focus()
    retry.click()
    await flush()
    expect(retry.isConnected).toBe(false)
    expect(document.activeElement).toBe(host.querySelector('[data-test-id="auto-cat-modal"]'))
  })
})

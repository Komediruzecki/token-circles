/**
 * A transaction delete says what it leaves behind, in the dialog that confirms it: an imported row
 * keeps a record, so the next import skips it and Import again on the Import page lets it back in;
 * a row typed in the app keeps nothing. Driven through the real page, the dialog's own arguments
 * read back. Every name and amount is invented.
 *
 * Ported from the legacy features/Transactions.tsx to the shipped page
 * (features/transactionsRedesign): a single row is deleted from its detail drawer's Delete
 * (TransactionDetailDrawer), a selection from the bulk bar's Delete (BulkBar).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { transactionDeleteLine } from '../../core/deleteDisclosure'
import { setPeriod } from '../../core/periodStore'
import type { ConfirmOptions } from '../../core/confirmStore'
import type { Transaction } from '../../types/models'

const tx = (id: number, description: string, importId: string | null): Transaction =>
  ({
    id,
    profile_id: 1,
    description,
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date: `2026-04-0${id}`,
    account_id: null,
    transfer_account_id: null,
    category_id: null,
    category_name: null,
    category_color: null,
    reconciled: false,
    tags: [],
    import_id: importId,
  }) as unknown as Transaction

let serverTransactions: Transaction[] = []

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  api: new Proxy(
    {
      getTransactions: vi.fn(async () => serverTransactions),
      getCategories: vi.fn(async () => []),
      getTags: vi.fn(async () => []),
      getAccounts: vi.fn(async () => []),
      deleteTransaction: vi.fn(async () => ({ ok: true })),
      bulkDeleteTransactions: vi.fn(async () => ({ ok: true })),
    } as Record<string, unknown>,
    // Anything else the page and its children read (people, recurring rules) is an empty list.
    { get: (target, name: string) => target[name] ?? (async () => []) }
  ),
  apiPut: vi.fn(async () => ({ ok: true })),
}))

// Cancel every dialog: only what it says is under test.
vi.mock('../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showConfirm: vi.fn(async (_message: string, _options?: ConfirmOptions) => false),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  serverTransactions = [tx(1, 'Bakery', 'batch-april'), tx(2, 'Window cleaner', null)]
  vi.mocked(showConfirm).mockClear()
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
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  host?.remove()
  vi.unstubAllGlobals()
})

async function mountTransactions() {
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await flush()
  await flush()
  return host
}

const rowByDescription = (root: HTMLElement, description: string) =>
  Array.from(root.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')).find(
    (r) =>
      r
        .querySelector('[data-test-id="transactions-cell-description"]')
        ?.textContent?.includes(description) ?? false
  )

function tick(row: HTMLElement) {
  const box = row.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  box.checked = true
  box.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Opens the row's detail drawer, from its description, and presses its Delete. */
async function deleteFromDrawer(root: HTMLElement, description: string) {
  rowByDescription(root, description)!
    .querySelector<HTMLButtonElement>('[data-test-id="transactions-cell-description"] button')!
    .click()
  await flush()
  root.querySelector<HTMLButtonElement>('[data-test-id="tx-drawer-more"]')!.click()
  root.querySelector<HTMLButtonElement>('[data-test-id="tx-delete-btn"]')!.click()
  await flush()
}

const lastConfirm = () => {
  const call = vi.mocked(showConfirm).mock.calls.at(-1)
  return { message: call?.[0], title: call?.[1]?.title }
}

describe('the delete dialog says what a delete leaves behind', () => {
  it('an imported row: the next import skips it, and where to let it in again', async () => {
    const root = await mountTransactions()
    await deleteFromDrawer(root, 'Bakery')
    expect(lastConfirm()).toEqual({
      title: 'Delete transaction "Bakery"?',
      message:
        'The next import skips this row. To let it import again, use Import again under Deleted rows your imports skip, on the Import page.',
    })
  })

  it('a row typed in the app: nothing about it is kept', async () => {
    const root = await mountTransactions()
    await deleteFromDrawer(root, 'Window cleaner')
    expect(lastConfirm()).toEqual({
      title: 'Delete transaction "Window cleaner"?',
      message: 'It was typed in the app, so nothing about it is kept.',
    })
  })

  it('a selection: counts the imported rows the next import skips', async () => {
    const root = await mountTransactions()
    tick(rowByDescription(root, 'Bakery')!)
    tick(rowByDescription(root, 'Window cleaner')!)
    await flush()
    Array.from(root.querySelectorAll<HTMLButtonElement>('[data-test-id="bulk-action-bar"] button'))
      .find((b) => b.textContent?.trim() === 'Delete')!
      .click()
    await flush()
    expect(lastConfirm()).toEqual({
      title: 'Delete 2 selected transactions?',
      message: transactionDeleteLine(2, 1),
    })
    expect(transactionDeleteLine(2, 1)).toBe(
      'The next import skips the imported one. To let it import again, use Import again under Deleted rows your imports skip, on the Import page.'
    )
  })
})

describe('transactionDeleteLine', () => {
  it.each([
    [1, 1, 'The next import skips this row.'],
    [1, 0, 'It was typed in the app, so nothing about it is kept.'],
    [3, 3, 'The next import skips these 3 rows.'],
    [3, 2, 'The next import skips the 2 imported ones.'],
    [3, 0, 'They were typed in the app, so nothing about them is kept.'],
  ])('%i rows, %i imported', (count, imported, starts) => {
    const line = transactionDeleteLine(count, imported)
    expect(line.startsWith(starts)).toBe(true)
    expect(line.includes('Import again under Deleted rows your imports skip')).toBe(imported > 0)
    expect(line).not.toMatch(/—/)
  })
})

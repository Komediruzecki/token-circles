/**
 * The transaction list follows every write that changes it, from any page and on resume, and
 * refetches exactly once per write, its own writes included. The page is the one that ships
 * (TransactionsRedesign), with its detail drawer, bulk bar and recurring strip.
 *
 * It once tracked the profile alone. A transaction written anywhere else (a bill marked paid, a
 * recurring rule added to transactions, an import or its undo, a quick-add from the command bar)
 * did not reach the list until a profile switch or a browser reload, and resume revalidation
 * (#573), which rides the entity counters, never reached it at all.
 *
 * The list now reads the counters of everything its endpoint returns: the rows, and the category,
 * receipt and tags joined onto each row (GET /api/transactions, and the local handler that mirrors
 * it). Every mocked write below does what apiFetch does for it (bump the counters its real URL
 * names), so a manual reload left behind shows up as a third read, and a write the list does not
 * follow as a missing second one.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '../../core/api'
import { ApiError, lostAnswer } from '../../core/apiError'
import { setCurrentProfile, setPage } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import {
  __resetDataVersionsForTest,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
} from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import type { ConfirmOptions } from '../../core/confirmStore'
import type { Transaction } from '../../types/models'

const row = (id: number, description: string, extra: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    profile_id: 1,
    description,
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date: `2026-09-${String((id % 28) + 1).padStart(2, '0')}`,
    account_id: 1,
    transfer_account_id: null,
    category_id: 1,
    category_name: 'Groceries',
    category_color: '#22c55e',
    receipt_id: null,
    receipt_name: null,
    reconciled: false,
    tags: [],
    ...extra,
  }) as unknown as Transaction

/** Two categorized rows (one with a receipt) and two imported rows nobody has categorized yet. */
const BASE_ROWS = [
  row(1, 'Coffee', { receipt_id: 3, receipt_name: 'till.png' }),
  row(2, 'Books'),
  row(3, 'Card payment 0417', { category_id: null, category_name: null }),
  row(4, 'Card payment 0418', { category_id: null, category_name: null }),
]

/** The server's rows. Mutable, so a write made elsewhere is visible to the next read. */
let serverRows: Transaction[] = []
/** The server's tags, mutable like its rows. */
const BASE_TAGS = [
  { id: 5, name: 'Holiday', color: '#f97316' },
  { id: 6, name: 'Work', color: '#3b82f6' },
]
/** `profile_id` is there only when the local store lists them: the Worker's list leaves it out. */
let serverTags: Array<{ id: number; name: string; color: string; profile_id?: number }> =
  BASE_TAGS.map((t) => ({ ...t }))
/**
 * GET /api/transactions/:id/tags: the tags a row carries as stored. An auto-apply tag rule tags a
 * new row as it is created, in both runtimes, so a row can carry tags the form never showed.
 */
const readTransactionTags = vi.fn(
  async (_transactionId: number): Promise<Array<{ id: number; name: string; color: string }>> => []
)
/** How many times the page asked for its list. */
let listReads = 0
/** While set, each read waits to be answered by hand, in whatever order a test chooses. */
let holdAnswers = false
let heldAnswers: Array<(rows: Transaction[]) => void> = []

function readList(): Promise<Transaction[]> {
  listReads += 1
  if (holdAnswers) return new Promise((resolve) => heldAnswers.push(resolve))
  // Fresh objects on every read, as a real response would be.
  return Promise.resolve(serverRows.map((r) => ({ ...r })))
}

const RECEIPT = {
  id: 3,
  transaction_id: 1,
  original_name: 'till.png',
  file_type: 'image/png',
  file_size: 2048,
  uploaded_at: '2026-09-01T10:00:00Z',
}

const RULE = {
  id: 1,
  description: 'Rent',
  amount: 500,
  type: 'expense',
  frequency: 'monthly',
  day_of_month: 1,
  next_date: '2026-10-01',
  category_id: null,
  account_id: null,
  transfer_account_id: null,
  notes: null,
}

/** What apiFetch does after every successful write: bump the counters its URL names. */
const wrote = (url: string, method: string) => {
  invalidateForRequest(url, method, true)
}

/** Every write the page can make, each bumping exactly what the real request bumps. */
const writes = {
  createTransaction: vi.fn(async (_data: unknown) => {
    wrote('/api/transactions', 'POST')
    return { id: 99 }
  }),
  updateTransaction: vi.fn(async (id: number, _data: unknown, _options?: unknown) => {
    wrote(`/api/transactions/${id}`, 'PUT')
  }),
  deleteTransaction: vi.fn(async (id: number, _options?: unknown) => {
    wrote(`/api/transactions/${id}`, 'DELETE')
  }),
  markTransactionsAsLoan: vi.fn(async (data: { ids: number[] }): Promise<unknown> => {
    wrote('/api/transactions/mark-loan', 'POST')
    return { ok: true, updated: data.ids.length, person_id: 1, person_name: 'Pia' }
  }),
  bulkDeleteTransactions: vi.fn(async (_ids: number[], _options?: unknown) => {
    wrote('/api/transactions/bulk', 'PUT')
  }),
  /** `apiPut`, which the bulk category and type changes call with the full URL. */
  apiPut: vi.fn(async (url: string, _body: unknown) => {
    wrote(url, 'PUT')
    return { ok: true }
  }),
  bulkTagTransactions: vi.fn(async (tagId: number, _ids: number[], _mode: string) => {
    wrote(`/api/tags/${tagId}/transactions`, 'POST')
    return { added: 1 }
  }),
  createTag: vi.fn(async (name: string, color?: string) => {
    const tag = { id: 7, name, color: color ?? '#6e9bff' }
    // Stored before the bump, as the server commits before it answers: the refetch the bump
    // sends has to find the new tag.
    serverTags = [...serverTags, tag]
    wrote('/api/tags', 'POST')
    return tag
  }),
  /** Replaces the row's whole tag set (PUT /api/transactions/:id/tags, in both runtimes). */
  setTransactionTags: vi.fn(async (transactionId: number, _tagIds: number[]) => {
    wrote(`/api/transactions/${transactionId}/tags`, 'PUT')
    return { ok: true }
  }),
  uploadReceipt: vi.fn(async (_transactionId: number, _file: File) => {
    wrote('/api/receipts/upload', 'POST')
    return RECEIPT
  }),
  deleteReceipt: vi.fn(async (id: number) => {
    wrote(`/api/receipts/${id}`, 'DELETE')
  }),
  reconcileByIds: vi.fn(async (_ids: number[]) => {
    wrote('/api/transactions/reconcile-batch', 'PUT')
    return { message: 'Reconciled', updated: 1 }
  }),
  reconcileByDateRange: vi.fn(async (_from: string, _to: string) => {
    wrote('/api/transactions/reconcile/bulk', 'POST')
    return { message: 'Reconciled', count: 2 }
  }),
  populateRecurring: vi.fn(async (id: number) => {
    wrote(`/api/recurring/${id}/populate`, 'POST')
    return { ok: true }
  }),
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const reads: Record<string, (...args: never[]) => unknown> = {
    getTransactions: () => readList(),
    getCategories: async () => [
      { id: 1, name: 'Groceries', type: 'expense', color: '#22c55e', profile_id: 1 },
    ],
    getAccounts: async () => [{ id: 1, name: 'Cash', type: 'cash', profile_id: 1 }],
    getTags: async () => serverTags.map((t) => ({ ...t })),
    getTransactionTags: (id: number) => readTransactionTags(id),
    getRecurring: async () => [RULE],
    getCategoryMappings: async () => [],
    getTransactionEssentials: async () => [
      { id: 1, date: '2026-03-10', reconciled: false },
      { id: 2, date: '2026-03-11', reconciled: false },
    ],
    getReceipt: async () => RECEIPT,
    getReceiptFile: async () => new Blob(['receipt'], { type: 'image/png' }),
    getPeople: async () => ({
      people: [
        { id: 1, name: 'Pia' },
        { id: 2, name: 'Ben' },
      ],
    }),
  }
  return {
    ...original,
    toast: vi.fn(),
    // The open-reviews banner reads through apiGet; no review is open.
    apiGet: async () => ({ items: [] }),
    apiPut: (url: string, body: unknown) => writes.apiPut(url, body),
    // Anything else the page's children ask the typed client for gets an empty list.
    api: new Proxy(reads, {
      get: (target, name: string) =>
        target[name] ?? (writes as Record<string, unknown>)[name] ?? (async () => []),
    }),
  }
})

// The confirm dialog runs the caller's work inside it; a failure keeps it open, which to the
// caller reads as the dialog not having confirmed.
vi.mock('../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showConfirm: vi.fn(async (_message: string | readonly string[], options?: ConfirmOptions) => {
    try {
      await options?.onConfirm?.(() => {})
    } catch {
      return false
    }
    return true
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
/** A refetch settles over more than one turn; three flushes covers one landing. */
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading the page module is the slow part of a mount. Done once up front, so a loaded machine
// cannot push the first test past its timeout: a mount that outlives its test keeps counting
// reads into the next one.
beforeAll(async () => {
  await import('../transactionsRedesign/TransactionsRedesign')
}, 120_000)

beforeEach(() => {
  localStorage.setItem('currentProfileId', '1')
  setOrbitAddFailed(true)
  __resetDataVersionsForTest()
  serverRows = BASE_ROWS.map((r) => ({ ...r }))
  serverTags = BASE_TAGS.map((t) => ({ ...t }))
  vi.mocked(toast).mockClear()
  listReads = 0
  holdAnswers = false
  heldAnswers = []
  for (const write of Object.values(writes)) write.mockClear()
  readTransactionTags.mockClear()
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
  // jsdom has no object URLs; the receipt previews make them. Nothing else in this file needs the
  // real ones, so the stand-ins are left in place.
  URL.createObjectURL = () => 'blob:receipt'
  URL.revokeObjectURL = () => {}
  // No date bound, so the rows' dates cannot filter them out from under a test.
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  setOrbitAddFailed(false)
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
})

/** Mount the page as the visible one: every loader on it is gated on visibility. */
async function mountTransactions() {
  setPage('transactions')
  const { default: Transactions } = await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <Transactions />, host)
  await settle()
  expect(listReads, 'the list loads once on mount').toBe(1)
}

function byTestId(testId: string, within: ParentNode = host): HTMLElement {
  const found = within.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)
  expect(found, `nothing has data-test-id="${testId}"`).not.toBeNull()
  return found!
}

const inputById = (testId: string) => byTestId(testId) as HTMLInputElement
const selectById = (testId: string) => byTestId(testId) as HTMLSelectElement

/** The button whose text starts with `label`, optionally within one part of the page. */
function button(label: string, within: ParentNode = host): HTMLButtonElement {
  const found = Array.from(within.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').trim().startsWith(label)
  )
  expect(found, `no button reads "${label}"`).toBeDefined()
  return found!
}

const rows = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]'))

const rowFor = (description: string) =>
  rows().find((r) =>
    r
      .querySelector('[data-test-id="transactions-cell-description"]')
      ?.textContent?.includes(description)
  )

function rowButton(description: string, ariaLabel: string): HTMLButtonElement {
  const found = rowFor(description)?.querySelector<HTMLButtonElement>(
    `button[aria-label="${ariaLabel}"]`
  )
  expect(found, `no "${ariaLabel}" button on the ${description} row`).toBeTruthy()
  return found!
}

function tick(description: string) {
  const box = rowFor(description)!.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  box.checked = true
  box.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Presses an item of the menu of the bar for selected entries, which is drawn on the body. */
const fromBulkMenu = (item: string) => {
  for (const id of ['bulk-more', item])
    document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!.click()
}

const selectionCount = () =>
  host
    .querySelector('[data-test-id="bulk-action-bar"]')
    ?.querySelector('span')
    ?.textContent?.trim() ?? null

function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  field.focus()
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Pick an option the way a browser reports it: an input event, then a change event. */
function choose(select: HTMLSelectElement, value: string) {
  select.value = value
  select.dispatchEvent(new Event('input', { bubbles: true }))
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

const drawerIsOpen = () => host.querySelector('[data-test-id="tx-detail-drawer"]') !== null

/** Open the add drawer and fill what saving requires; the account is preselected. */
async function fillNewTransaction(description: string) {
  byTestId('add-transaction-btn').click()
  await flush()
  typeInto(inputById('tx-description'), description)
  typeInto(inputById('tx-amount'), '4.20')
  choose(selectById('tx-category'), '1')
  await flush()
}

/** Open a row's detail drawer, which edits a row of the active profile. */
async function openEditor(description: string) {
  rowFor(description)!.click()
  await settle()
  expect(drawerIsOpen(), `the ${description} drawer opened`).toBe(true)
}

async function save() {
  byTestId('tx-save-btn').click()
  await settle()
}

/** Delete the row from its drawer: Delete in the drawer's menu, then the confirmation. */
async function deleteRow(description: string) {
  await openEditor(description)
  byTestId('tx-drawer-more').click()
  byTestId('tx-delete-btn').click()
  await settle()
}

describe('the list follows writes made anywhere else', () => {
  it.each(['transactions', 'categories', 'receipts', 'tags'])(
    'refetches once when %s is written elsewhere',
    async (tag) => {
      await mountTransactions()

      invalidateEntity(tag)
      await settle()

      expect(listReads).toBe(2)
    }
  )

  // The flows the list missed, by the request each one really makes. The import bumps both
  // `transactions` and `categories`, which the list follows, so it also proves one write is one
  // refetch however many followed counters it moves.
  it.each([
    { flow: 'a bill marked paid', url: '/api/bills/1/mark-paid', method: 'POST' },
    {
      flow: 'a recurring rule added to transactions',
      url: '/api/recurring/1/populate',
      method: 'POST',
    },
    { flow: 'an import', url: '/api/import/execute', method: 'POST' },
    { flow: 'an import undone', url: '/api/import-logs/7', method: 'DELETE' },
    { flow: 'a quick-add from the command bar', url: '/api/transactions', method: 'POST' },
    { flow: 'a category deleted', url: '/api/categories/1', method: 'DELETE' },
    { flow: 'a tag renamed', url: '/api/tags/5', method: 'PUT' },
  ])('refetches once for $flow', async ({ url, method }) => {
    await mountTransactions()

    invalidateForRequest(url, method, true)
    await settle()

    expect(listReads).toBe(2)
  })

  it('shows the row a bill marked paid on the Bills page created', async () => {
    await mountTransactions()
    expect(rowFor('Electricity')).toBeUndefined()

    serverRows = [...serverRows, row(7, 'Electricity')]
    invalidateForRequest('/api/bills/1/mark-paid', 'POST', true)
    await settle()

    expect(rowFor('Electricity')).toBeDefined()
  })

  it('refetches once when the app resumes', async () => {
    await mountTransactions()

    // Resume revalidation (core/dataRevalidation.ts) bumps every counter that is tracked.
    invalidateAllEntities()
    await settle()

    expect(listReads).toBe(2)
  })

  it('defers while the page is hidden, and refetches once on the next show', async () => {
    await mountTransactions()
    setPage('dashboard')
    await flush()

    invalidateForRequest('/api/bills/1/mark-paid', 'POST', true)
    invalidateForRequest('/api/import/execute', 'POST', true)
    invalidateAllEntities()
    await settle()
    expect(listReads).toBe(1)

    setPage('transactions')
    await settle()
    expect(listReads).toBe(2)
  })
})

describe("the page's own writes refetch the list once, through the counter they bump", () => {
  it('saving a new transaction', async () => {
    await mountTransactions()
    await fillNewTransaction('Bakery')

    await save()

    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
  })

  it('saving an edit', async () => {
    await mountTransactions()
    await openEditor('Books')

    await save()

    expect(writes.updateTransaction).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
  })

  it('saving with a receipt attached: two requests, one refetch', async () => {
    await mountTransactions()
    await fillNewTransaction('Bakery')
    const file = new File(['receipt'], 'bakery.png', { type: 'image/png' })
    const picker = host.querySelector<HTMLInputElement>('#tx-drawer-receipt-file')!
    Object.defineProperty(picker, 'files', { value: [file], configurable: true })
    picker.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()

    await save()

    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(writes.uploadReceipt).toHaveBeenCalledWith(99, file)
    expect(listReads).toBe(2)
  })

  it('deleting a row', async () => {
    await mountTransactions()

    await deleteRow('Books')

    expect(writes.deleteTransaction).toHaveBeenCalledWith(2)
    expect(listReads).toBe(2)
  })

  it('deleting the selection', async () => {
    await mountTransactions()
    tick('Coffee')
    tick('Books')
    await flush()

    fromBulkMenu('bulk-delete-btn')
    await settle()

    expect(writes.bulkDeleteTransactions).toHaveBeenCalledWith([1, 2])
    expect(listReads).toBe(2)
  })

  it.each([
    ['', '', 'Marked 2 rows as loan rows.'],
    ['2', '', 'Marked 2 rows as loan rows for Ben.'],
    ['__new__', 'Cleo', 'Marked 2 rows as loan rows for Cleo.'],
  ])(
    'marking the selection as loans, the answer lost (person "%s%s")',
    async (person, typed, says) => {
      await mountTransactions()
      writes.markTransactionsAsLoan.mockImplementationOnce(async () => {
        wrote('/api/transactions/mark-loan', 'POST')
        return lostAnswer()
      })
      tick('Coffee')
      tick('Books')
      await flush()

      byTestId('bulk-mark-loan-btn').click()
      await flush()
      const select = selectById('bulk-loan-person-select')
      select.value = person
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await flush()
      if (typed) {
        const name = byTestId('bulk-loan-person-input') as HTMLInputElement
        name.value = typed
        name.dispatchEvent(new Event('input', { bubbles: true }))
        await flush()
      }
      byTestId('bulk-loan-apply').click()
      await settle()

      expect(vi.mocked(toast).mock.calls).toEqual([[says, 'success']])
      expect(listReads).toBe(2)
    }
  )

  it('changing the category of the selection', async () => {
    await mountTransactions()
    tick('Card payment 0417')
    await flush()

    byTestId('bulk-category-btn')!.click()
    await flush()
    const modal = byTestId('bulk-category-modal')
    choose(modal.querySelector('select')!, '1')
    button('Apply', modal).click()
    await settle()

    expect(writes.apiPut).toHaveBeenCalledTimes(1)
    expect(writes.apiPut).toHaveBeenCalledWith('/api/transactions/bulk', {
      ids: [3],
      action: 'update',
      data: { category_id: 1 },
    })
    expect(listReads).toBe(2)
  })

  it('changing the type of the selection', async () => {
    await mountTransactions()
    tick('Books')
    await flush()

    fromBulkMenu('bulk-type-btn')
    await flush()
    const modal = byTestId('bulk-type-modal')
    choose(modal.querySelector('select')!, 'income')
    button('Apply', modal).click()
    await settle()

    expect(writes.apiPut).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
  })

  it('tagging the selection with two tags: two requests, one refetch', async () => {
    await mountTransactions()
    tick('Books')
    await flush()

    byTestId('bulk-tag-btn').click()
    await flush()
    button('Holiday', byTestId('bulk-tag-chips')).click()
    button('Work', byTestId('bulk-tag-chips')).click()
    byTestId('bulk-tag-apply').click()
    await settle()

    expect(writes.bulkTagTransactions).toHaveBeenCalledTimes(2)
    expect(listReads).toBe(2)
  })

  it('reconciling the selection', async () => {
    await mountTransactions()
    tick('Books')
    await flush()

    fromBulkMenu('bulk-reconcile-btn')
    await settle()

    expect(writes.reconcileByIds).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
  })

  it('reconciling everything', async () => {
    await mountTransactions()

    byTestId('tx-tools').click()
    byTestId('tx-reconcile-all', document).click()
    await settle()

    expect(writes.reconcileByDateRange).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
  })

  it('deleting a receipt from the receipt viewer', async () => {
    await mountTransactions()
    rowButton('Coffee', 'View receipt').click()
    await settle()

    byTestId('receipt-delete', byTestId('receipt-modal')).click()
    await settle()

    expect(writes.deleteReceipt).toHaveBeenCalledWith(3)
    expect(listReads).toBe(2)
  })

  it('removing a receipt in the detail drawer', async () => {
    await mountTransactions()
    await openEditor('Coffee')

    byTestId('tx-receipt-remove').click()
    await settle()

    expect(writes.deleteReceipt).toHaveBeenCalledWith(3)
    expect(listReads).toBe(2)
  })

  it('applying auto-categorize picks to two rows: two requests, one refetch', async () => {
    await mountTransactions()
    byTestId('tx-tools').click()
    byTestId('auto-categorize-btn', document).click()
    await settle()
    const picks = host.querySelectorAll<HTMLSelectElement>(
      '[data-test-id="auto-cat-manual-select"]'
    )
    expect(picks).toHaveLength(2)
    for (const pick of picks) choose(pick, '1')
    await flush()

    byTestId('auto-cat-apply').click()
    await settle()

    expect(writes.updateTransaction).toHaveBeenCalledTimes(2)
    expect(listReads).toBe(2)
  })

  it('adding a recurring rule to transactions', async () => {
    await mountTransactions()
    byTestId('recurring-strip').querySelector<HTMLButtonElement>('button[aria-expanded]')!.click()
    await settle()

    host.querySelector<HTMLButtonElement>('button[aria-label="Add Rent to transactions"]')!.click()
    await settle()

    expect(writes.populateRecurring).toHaveBeenCalledWith(1)
    expect(listReads).toBe(2)
  })
})

describe('a failed write resyncs the list itself, because it bumps nothing', () => {
  const refused = (status: number) => Object.assign(new Error('Refused'), { status })

  it('a row delete the server refused', async () => {
    await mountTransactions()
    writes.deleteTransaction.mockRejectedValueOnce(refused(500))

    await deleteRow('Books')

    expect(writes.deleteTransaction).toHaveBeenCalledTimes(1)
    expect(listReads).toBe(2)
    expect(rowFor('Books'), 'the refused row is still listed').toBeDefined()
  })

  it('a bulk delete that failed part-way', async () => {
    await mountTransactions()
    writes.bulkDeleteTransactions.mockRejectedValueOnce(refused(500))
    tick('Coffee')
    tick('Books')
    await flush()

    fromBulkMenu('bulk-delete-btn')
    await settle()

    expect(listReads).toBe(2)
  })

  it('an edit refused because the row changed under it', async () => {
    await mountTransactions()
    await openEditor('Books')
    writes.updateTransaction.mockRejectedValueOnce(refused(409))

    await save()

    expect(listReads).toBe(2)
  })
})

describe('a refetch keeps what the user is doing', () => {
  it('keeps every row already loaded, the next page included', async () => {
    // A screen tall enough to want the second page at once: 60 rows load as 50, then 10.
    vi.stubGlobal('innerHeight', 4000)
    serverRows = Array.from({ length: 60 }, (_, i) => row(100 + i, `Payment ${i + 1}`))
    await mountTransactions()
    await vi.waitFor(() => {
      expect(rows()).toHaveLength(60)
    })

    serverRows = [...serverRows, row(200, 'Late payment')]
    invalidateEntity('transactions')
    await settle()

    expect(listReads).toBe(2)
    // The refetch reads the whole loaded stretch again, in one answer: none of it is lost.
    expect(rows()).toHaveLength(61)
    expect(rowFor('Late payment')).toBeDefined()
  })

  it('keeps the selection', async () => {
    await mountTransactions()
    tick('Coffee')
    tick('Books')
    await flush()
    expect(selectionCount()).toBe('2 selected')

    serverRows = [...serverRows, row(8, 'Cinema')]
    invalidateEntity('transactions')
    await settle()

    expect(listReads).toBe(2)
    expect(rowFor('Cinema')).toBeDefined()
    expect(selectionCount()).toBe('2 selected')
    expect(
      rowFor('Books')!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked
    ).toBe(true)
  })

  it('keeps an open edit drawer, and what was typed into it', async () => {
    await mountTransactions()
    await openEditor('Books')
    typeInto(inputById('tx-description'), 'Books for the course')

    serverRows = [...serverRows, row(8, 'Cinema')]
    invalidateEntity('transactions')
    await settle()

    expect(listReads).toBe(2)
    expect(rowFor('Cinema')).toBeDefined()
    expect(drawerIsOpen()).toBe(true)
    expect(byTestId('tx-save-btn').textContent?.trim()).toBe('Save changes')
    expect(inputById('tx-description').value).toBe('Books for the course')
    expect(selectById('tx-category').value).toBe('1')
    expect(selectById('tx-account').value).toBe('1')
  })

  it('asks again for a write made while a refetch was out, one request at a time', async () => {
    await mountTransactions()
    holdAnswers = true

    // Two writes in quick succession: the second lands while the first refetch is still out.
    invalidateEntity('transactions')
    invalidateEntity('transactions')
    await flush()
    // The second refetch waits its turn instead of racing the first.
    expect(listReads).toBe(2)

    // The first answer was read before the second write; the second refetch follows it.
    heldAnswers[0]!(BASE_ROWS)
    await settle()
    expect(listReads).toBe(3)
    heldAnswers[1]!([...BASE_ROWS, row(8, 'Cinema')])
    await settle()

    expect(rowFor('Cinema')).toBeDefined()
  })
})

describe("the drawer's tags are the transaction's, not the list filter's", () => {
  const HOLIDAY = { id: 5, name: 'Holiday', color: '#f97316' }
  const WORK = { id: 6, name: 'Work', color: '#3b82f6' }

  const tagBooks = (tags: Array<{ id: number; name: string; color: string }>) => {
    serverRows = serverRows.map((r) => (r.description === 'Books' ? { ...r, tags } : r))
  }

  /** The tags the open drawer will save, read off its chips. */
  const formTags = () =>
    Array.from(host.querySelectorAll('[data-test-id="tx-tag-chip"]')).map((chip) =>
      chip.textContent?.trim()
    )

  /** Type a tag name into the drawer and press Enter. */
  async function enterTag(name: string) {
    const input = inputById('tx-tag-new-input')
    typeInto(input, name)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
  }

  /** Add a tag the drawer offers, by its one-click button. */
  async function addOffered(name: string) {
    byTestId('tx-tag-options')
      .querySelector<HTMLButtonElement>(`button[aria-label="Add tag ${name}"]`)!
      .click()
    await flush()
  }

  it('creating a tag in the drawer leaves the list behind it unfiltered', async () => {
    await mountTransactions()
    await fillNewTransaction('Train ticket')
    await enterTag('Commute')

    expect(writes.createTag).toHaveBeenCalledTimes(1)
    expect(rows(), 'every row is still listed behind the drawer').toHaveLength(4)
    expect(formTags()).toEqual(['Commute'])
    expect(inputById('tx-tag-new-input').value).toBe('')
  })

  it('a held-down Enter creates the tag once', async () => {
    await mountTransactions()
    await fillNewTransaction('Train ticket')
    const input = inputById('tx-tag-new-input')
    typeInto(input, 'Commute')
    // Key repeat: the second Enter arrives while the create the first one sent is still out.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()

    expect(writes.createTag).toHaveBeenCalledTimes(1)
    expect(formTags()).toEqual(['Commute'])
  })

  it('saving attaches a tag created in the drawer to the new transaction, as one write', async () => {
    await mountTransactions()
    await fillNewTransaction('Train ticket')
    await enterTag('Commute')
    // Creating the tag is a write of its own; the list follows tags, so it refetched for it.
    expect(listReads).toBe(2)

    await save()

    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(writes.setTransactionTags).toHaveBeenCalledTimes(1)
    expect(writes.setTransactionTags).toHaveBeenCalledWith(99, [7])
    expect(listReads, 'the save and its tags refetch once, together').toBe(3)
    expect(drawerIsOpen()).toBe(false)
  })

  it('picks an existing tag, by its chip or by typing its name, without creating one', async () => {
    await mountTransactions()
    await fillNewTransaction('Train ticket')

    await addOffered('Work')
    await enterTag('holiday')

    expect(writes.createTag).not.toHaveBeenCalled()
    expect(formTags()).toEqual(['Work', 'Holiday'])
    // Both are on the transaction now, so neither is still offered.
    expect(host.querySelector('[data-test-id="tx-tag-options"]')).toBeNull()

    await save()
    expect(writes.setTransactionTags).toHaveBeenCalledWith(99, [6, 5])
  })

  it('editing a tagged row shows its tags, and saving them untouched sends no tag request', async () => {
    tagBooks([HOLIDAY])
    await mountTransactions()
    await openEditor('Books')

    expect(formTags()).toEqual(['Holiday'])

    await save()
    expect(writes.updateTransaction).toHaveBeenCalledTimes(1)
    expect(writes.setTransactionTags).not.toHaveBeenCalled()
    expect(listReads).toBe(2)
  })

  /** Click the remove button on the drawer's chip for `name`. */
  function removeTag(name: string) {
    const remove = host.querySelector<HTMLButtonElement>(
      `[data-test-id="tx-tag-chip"] button[aria-label="Remove tag ${name}"]`
    )
    expect(remove, `the ${name} chip has a remove button`).not.toBeNull()
    remove!.click()
  }

  it('removing a tag from an edited row detaches it on save', async () => {
    tagBooks([HOLIDAY, WORK])
    await mountTransactions()
    await openEditor('Books')

    expect(formTags()).toEqual(['Holiday', 'Work'])
    removeTag('Holiday')
    await flush()
    expect(formTags()).toEqual(['Work'])

    await save()
    expect(writes.setTransactionTags).toHaveBeenCalledWith(2, [6])
    expect(listReads, 'the edit and its tags refetch once, together').toBe(2)
  })

  it('duplicating a tagged row gives the copy the same tags', async () => {
    tagBooks([HOLIDAY])
    await mountTransactions()
    await openEditor('Books')
    byTestId('tx-drawer-more').click()
    byTestId('tx-duplicate-btn').click()
    await settle()

    expect(formTags()).toEqual(['Holiday'])

    await save()
    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(writes.setTransactionTags).toHaveBeenCalledWith(99, [5])
  })

  it('a tag request that fails keeps the saved transaction, closes the drawer, and says so', async () => {
    writes.setTransactionTags.mockRejectedValueOnce(new Error('Tag request failed'))
    await mountTransactions()
    await fillNewTransaction('Train ticket')
    await enterTag('Commute')

    await save()

    // Leaving the drawer open would invite a second Save, and that would create the row twice.
    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(drawerIsOpen()).toBe(false)
    expect(vi.mocked(toast)).toHaveBeenCalledWith(expect.stringMatching(/tags/i), 'warning')
    expect(listReads, 'what did save still reaches the list').toBe(3)
  })

  it('a tag renamed elsewhere renames its chip, and keeps what the drawer has picked', async () => {
    tagBooks([HOLIDAY])
    await mountTransactions()
    await openEditor('Books')
    await addOffered('Work')

    serverTags = serverTags.map((t) => (t.id === 5 ? { ...t, name: 'Vacation' } : t))
    invalidateForRequest('/api/tags/5', 'PUT', true)
    await settle()

    expect(formTags()).toEqual(['Vacation', 'Work'])
  })

  it('removing every tag from an edited row clears them on save', async () => {
    tagBooks([HOLIDAY])
    await mountTransactions()
    await openEditor('Books')

    removeTag('Holiday')
    await flush()
    expect(formTags()).toEqual([])

    await save()
    // The set replaces the row's, so an empty one is how the last tag comes off.
    expect(writes.setTransactionTags).toHaveBeenCalledWith(2, [])
    expect(listReads).toBe(2)
  })

  it('swapping a tag for another on an edited row saves the new set', async () => {
    tagBooks([HOLIDAY])
    await mountTransactions()
    await openEditor('Books')

    // As many tags after as before: only which ones changed.
    removeTag('Holiday')
    await flush()
    await addOffered('Work')
    expect(formTags()).toEqual(['Work'])

    await save()
    expect(writes.setTransactionTags).toHaveBeenCalledWith(2, [6])
    // The drawer showed the row's tags, so its set is the whole set: nothing to read first.
    expect(readTransactionTags).not.toHaveBeenCalled()
  })

  it('a tag the server will not create attaches nothing, and keeps what was typed', async () => {
    writes.createTag.mockRejectedValueOnce(new Error('Tag already exists'))
    await mountTransactions()
    await fillNewTransaction('Train ticket')

    await enterTag('Commute')

    expect(formTags()).toEqual([])
    expect(inputById('tx-tag-new-input').value).toBe('Commute')
    // Not the runtime's answer (a plain Error), so the fallback: an ApiError says its own words.
    expect(vi.mocked(toast)).toHaveBeenCalledWith("Couldn't create the tag. Try again.", 'error')

    // Nothing is left stuck: Enter again tries again, and this time the tag is made and attached.
    inputById('tx-tag-new-input').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await settle()
    expect(writes.createTag).toHaveBeenCalledTimes(2)
    expect(formTags()).toEqual(['Commute'])
  })

  it('what is typed while a new tag is being made stays in the box', async () => {
    let answer = () => {}
    writes.createTag.mockImplementationOnce(
      (name: string, color?: string) =>
        new Promise((resolve) => {
          answer = () => {
            const tag = { id: 7, name, color: color ?? '#6e9bff' }
            serverTags = [...serverTags, tag]
            wrote('/api/tags', 'POST')
            resolve(tag)
          }
        })
    )
    await mountTransactions()
    await fillNewTransaction('Train ticket')
    const input = inputById('tx-tag-new-input')
    typeInto(input, 'Commute')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flush()

    // The next tag is on its way into the box while the first is still being created.
    typeInto(input, 'Trai')
    answer()
    await settle()

    expect(formTags()).toEqual(['Commute'])
    expect(inputById('tx-tag-new-input').value).toBe('Trai')
    expect(document.activeElement).toBe(inputById('tx-tag-new-input'))
  })

  it("a new row keeps the tags an auto-apply rule gave it, and gets the drawer's on top", async () => {
    // The rule tagged the row as the server created it, so the drawer never showed that tag.
    readTransactionTags.mockResolvedValueOnce([{ id: 8, name: 'Groceries', color: '#22c55e' }])
    await mountTransactions()
    await fillNewTransaction('Coffee beans')
    await addOffered('Work')

    await save()

    expect(readTransactionTags).toHaveBeenCalledWith(99)
    expect(writes.setTransactionTags).toHaveBeenCalledTimes(1)
    const [id, tagIds] = writes.setTransactionTags.mock.calls[0]!
    expect(id).toBe(99)
    expect([...tagIds].sort((a, b) => a - b)).toEqual([6, 8])
    expect(listReads, 'the save and its tags refetch once, together').toBe(2)
  })

  it("a new row whose stored tags cannot be read keeps them, and the page says its tags weren't saved", async () => {
    readTransactionTags.mockRejectedValueOnce(new Error('Network down'))
    await mountTransactions()
    await fillNewTransaction('Coffee beans')
    await addOffered('Work')

    await save()

    // Replacing the set without knowing it could take off what a rule put on, so nothing is sent.
    expect(writes.setTransactionTags).not.toHaveBeenCalled()
    expect(writes.createTransaction).toHaveBeenCalledTimes(1)
    expect(drawerIsOpen()).toBe(false)
    expect(vi.mocked(toast)).toHaveBeenCalledWith(expect.stringMatching(/tags/i), 'warning')
  })

  /** The tags the drawer offers to add in one click. */
  const offeredTags = () =>
    Array.from(byTestId('tx-tag-options').querySelectorAll('button')).map((b) =>
      b.textContent?.trim()
    )

  it("offers only the active profile's tags, and a name only another profile has makes a new one", async () => {
    // A list holding another profile's tag: the local store's did in household view before it
    // was scoped, and one loaded before a profile switch does until it reloads. The row is
    // written to the active profile, and neither runtime attaches another profile's tag to it.
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' })
    serverTags = [
      { id: 5, name: 'Holiday', color: '#f97316', profile_id: 1 },
      { id: 9, name: 'Garden', color: '#84cc16', profile_id: 2 },
    ]
    await mountTransactions()
    await fillNewTransaction('Seeds')

    expect(offeredTags()).toEqual(['Holiday'])

    await enterTag('garden')
    expect(writes.createTag).toHaveBeenCalledWith('garden', expect.any(String))
    expect(formTags()).toEqual(['garden'])

    await save()
    expect(writes.setTransactionTags).toHaveBeenCalledWith(99, [7])
  })

  it("offers only the active profile's tags while the profile record is still loading", async () => {
    // The record (currentProfile) comes in with the profile list, but the active profile is known
    // before it: the id every write goes out as (currentProfileId, 1 when unset).
    serverTags = [
      { id: 5, name: 'Holiday', color: '#f97316', profile_id: 1 },
      { id: 9, name: 'Garden', color: '#84cc16', profile_id: 2 },
    ]
    await mountTransactions()
    await fillNewTransaction('Seeds')

    expect(offeredTags()).toEqual(['Holiday'])
  })

  it("offers and matches the Worker's tags, which carry no owner, with the profile known", async () => {
    // Cloud mode: the Worker lists the active profile's tags alone, and leaves the owner out.
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' })
    await mountTransactions()
    await fillNewTransaction('Seeds')

    expect(offeredTags()).toEqual(['Holiday', 'Work'])
    await enterTag('work')
    expect(writes.createTag).not.toHaveBeenCalled()
    expect(formTags()).toEqual(['Work'])
  })
})

describe("the filter bar and the bulk-tag modal offer the active profile's tags", () => {
  // A list holding another profile's tag, as the local store's did in household view before it
  // was scoped, and as one loaded before a profile switch does until it reloads. Neither picker
  // can use that tag: both runtimes refuse it for a bulk write, and the page can select only the
  // active profile's rows.
  beforeEach(() => {
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' })
    serverTags = [
      { id: 5, name: 'Holiday', color: '#f97316', profile_id: 1 },
      { id: 9, name: 'Garden', color: '#84cc16', profile_id: 2 },
    ]
  })

  it("the filter bar lists only the active profile's tags", async () => {
    await mountTransactions()
    byTestId('filter-tag', byTestId('filter-bar')).click()
    await settle()

    // The dropdown's list opens in a portal on the document body.
    const listed = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-test-id="filter-tag-popover"] [role="option"]:not([data-test-id="filter-tag-option-all"])'
      )
    ).map((o) => o.dataset.optionLabel)
    expect(listed).toEqual(['Holiday'])
    byTestId('filter-tag', byTestId('filter-bar')).click()
    await flush()
  })

  it("the bulk-tag modal lists only the active profile's tags", async () => {
    await mountTransactions()
    tick('Coffee')
    await settle()
    byTestId('bulk-tag-btn').click()
    await settle()

    const chips = Array.from(byTestId('bulk-tag-chips').querySelectorAll('button')).map((b) =>
      b.textContent?.trim()
    )
    expect(chips).toEqual(['Holiday'])
  })
})

describe('a change inside a checked period asks first', () => {
  const QUESTION = 'This changes your 14 Oct 2026 check by 25.00. Change it anyway?'
  const CHECK_TITLE = 'Change a checked period?'
  /** What both runtimes answer for a row dated on or before a balance check. */
  const checkRefusal = () =>
    Object.assign(new ApiError(409, QUESTION), { code: 'anchor_check_changes' })
  /**
   * The checked-period question is answered no; every other dialog (the drawer's Delete
   * confirmation, the bulk delete with its work) is answered yes, as usual.
   */
  const answerNo = () => {
    vi.mocked(showConfirm).mockImplementation(async (_message, options) => {
      if (options?.title === CHECK_TITLE) return false
      try {
        await options?.onConfirm?.(() => {})
      } catch {
        return false
      }
      return true
    })
  }
  let defaultConfirm: typeof showConfirm | undefined

  beforeEach(() => {
    defaultConfirm = vi.mocked(showConfirm).getMockImplementation()
    vi.mocked(showConfirm).mockClear()
  })

  afterEach(() => {
    if (defaultConfirm) vi.mocked(showConfirm).mockImplementation(defaultConfirm)
  })

  it('a yes deletes the row, sending the confirmation', async () => {
    await mountTransactions()
    writes.deleteTransaction.mockRejectedValueOnce(checkRefusal())

    await deleteRow('Books')

    expect(showConfirm).toHaveBeenCalledWith(QUESTION, {
      title: CHECK_TITLE,
      confirmText: 'Change it anyway',
      cancelText: 'Keep my check',
    })
    expect(writes.deleteTransaction.mock.calls).toEqual([[2], [2, { confirmCheckChange: true }]])
    expect(listReads).toBe(2)
  })

  it('a no keeps the row and sends nothing more', async () => {
    await mountTransactions()
    writes.deleteTransaction.mockRejectedValueOnce(checkRefusal())
    answerNo()

    await deleteRow('Books')

    expect(writes.deleteTransaction.mock.calls).toEqual([[2]])
    expect(rowFor('Books')).toBeDefined()
    expect(listReads).toBe(1)
  })

  it('a yes deletes the selection, sending the confirmation', async () => {
    await mountTransactions()
    writes.bulkDeleteTransactions.mockRejectedValueOnce(checkRefusal())
    tick('Coffee')
    tick('Books')
    await flush()

    fromBulkMenu('bulk-delete-btn')
    await settle()

    expect(writes.bulkDeleteTransactions.mock.calls).toEqual([
      [[1, 2]],
      [[1, 2], { confirmCheckChange: true }],
    ])
  })

  it('a yes saves the edit, sending the confirmation', async () => {
    await mountTransactions()
    await openEditor('Books')
    writes.updateTransaction.mockRejectedValueOnce(checkRefusal())

    await save()

    const [first, second] = writes.updateTransaction.mock.calls
    expect(first).toHaveLength(2)
    expect(second).toEqual([2, first![1], { confirmCheckChange: true }])
  })

  it('a no leaves the edit unsaved and says so', async () => {
    await mountTransactions()
    await openEditor('Books')
    writes.updateTransaction.mockRejectedValueOnce(checkRefusal())
    answerNo()

    await save()

    expect(writes.updateTransaction).toHaveBeenCalledTimes(1)
    expect(drawerIsOpen(), 'the drawer stays open with the edit in it').toBe(true)
    const alerts = [...host.querySelectorAll('[role="alert"]')].map(
      ({ textContent }) => textContent
    )
    expect(alerts).toContain('Not saved. Your balance check stays as it was.')
  })
})

/**
 * A saved transaction's sheet: what is done once in a while is behind the three dots, its foot holds one
 * button, and Reconciled and Receipt are plain rows. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
import { showConfirm } from '../../../core/confirmStore'
import { transactionValues } from '../../transactionForm'
import TransactionDetailDrawer from '../TransactionDetailDrawer'
import type { Receipt, Transaction } from '../../../types/models'
import type { TransactionFormValues } from '../../transactionForm'
import type { TransactionDetailDrawerProps } from '../TransactionDetailDrawer'

vi.mock('../../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showConfirm: vi.fn(async () => true),
}))

const INCOME = {
  id: 7,
  profile_id: 1,
  type: 'income',
  description: 'Sold bicycle',
  amount: 140,
  amount_local: 140,
  exchange_rate: 1,
  currency: 'EUR',
  date: '2026-12-10',
  category_id: 30,
  account_id: 10,
  transfer_account_id: null,
  beneficiary: '',
  payor: '',
  notes: '',
  means_of_payment: '',
  person_id: null,
  loan_role: null,
  tags: [],
} as unknown as Transaction

const PDF = { id: 3, original_name: 'invoice-0091.pdf', file_type: 'application/pdf' } as Receipt

const disposers: (() => void)[] = []
afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.mocked(showConfirm).mockClear()
})

const q = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const said = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''

function mountSheet(given: Partial<TransactionDetailDrawerProps> = {}) {
  const txForm = createForm<TransactionFormValues>({
    initial: transactionValues(INCOME),
    check: () => ({}),
    send: async () => {},
    saved: () => {},
    failure: 'Failed',
  })
  const calls = {
    onDelete: vi.fn(async () => {}),
    onDuplicate: vi.fn(),
    onRemoveReceipt: vi.fn(async () => {}),
    onViewReceipt: vi.fn(),
  }
  const props: TransactionDetailDrawerProps = {
    mode: 'edit',
    transaction: INCOME,
    readOnlyReason: null,
    txForm,
    filteredCategories: [],
    categoriesRead: 'ready',
    onRetryCategories: vi.fn(),
    people: [],
    formAccounts: [{ id: 10, name: 'Checking', type: 'giro' }],
    accountsAreIn: true,
    accountsFailed: false,
    onRetryAccounts: vi.fn(),
    onCreateCashAccount: vi.fn(async () => {}),
    ownTags: [],
    formTags: [],
    onAddTag: vi.fn(),
    onRemoveTag: vi.fn(),
    onAddTagByName: vi.fn(async () => {}),
    reconciled: false,
    onToggleReconciled: vi.fn(),
    existingReceipt: null,
    selectedFile: null,
    receiptPreviewUrl: null,
    onReceiptFileSelect: vi.fn(),
    showMore: false,
    onToggleMore: vi.fn(),
    onChooseType: vi.fn(),
    onClose: vi.fn(),
    ...calls,
    ...given,
  }
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <TransactionDetailDrawer {...props} />, host))
  return calls
}

describe("a saved transaction's sheet", () => {
  it('holds one button at its foot, and the rest behind the three dots', async () => {
    const calls = mountSheet()
    const foot = q('tx-save-btn')!.parentElement!
    expect([...foot.querySelectorAll('button')].map(said)).toEqual(['Save changes'])

    expect(q('tx-delete-btn')).toBeNull()
    q('tx-drawer-more')!.click()
    expect(said(q('tx-drawer-more')!)).toBe('More actions for Sold bicycle')
    expect([...document.querySelectorAll('[role="menuitem"]')].map(said)).toEqual([
      'Duplicate',
      'Delete',
    ])
    q('tx-duplicate-btn')!.click()
    expect(calls.onDuplicate).toHaveBeenCalledWith(INCOME)
  })

  it('asks before it deletes, and deletes only on a yes', async () => {
    const calls = mountSheet()
    vi.mocked(showConfirm).mockResolvedValueOnce(false)
    q('tx-drawer-more')!.click()
    q('tx-delete-btn')!.click()
    await vi.waitFor(() => {
      expect(showConfirm).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(showConfirm).mock.calls[0]![1]).toMatchObject({
      title: 'Delete transaction "Sold bicycle"?',
      danger: true,
    })
    await Promise.resolve()
    expect(calls.onDelete).not.toHaveBeenCalled()

    q('tx-drawer-more')!.click()
    q('tx-delete-btn')!.click()
    await vi.waitFor(() => {
      expect(calls.onDelete).toHaveBeenCalledWith(INCOME)
    })
  })

  it('has a new one say Cancel beside Save, and no menu', () => {
    mountSheet({ mode: 'add', transaction: null })
    expect(q('tx-drawer-more')).toBeNull()
    expect(q('tx-cancel-btn')).not.toBeNull()
    expect(q('tx-save-btn')!.textContent).toBe('Save transaction')
  })
})

describe('its receipt', () => {
  it('is a row that offers one while there is none', () => {
    mountSheet()
    expect(q('tx-receipt-label')!.textContent).toBe('Add receipt')
    expect(q('tx-receipt-label')!.querySelector('input')!.type).toBe('file')
    expect(q('tx-receipt-view')).toBeNull()
    expect(q('tx-receipt-remove')).toBeNull()
  })

  it('names the file that is there: its name opens it, the cross takes it off', () => {
    const calls = mountSheet({ existingReceipt: PDF })
    expect(q('tx-receipt-label')!.textContent).toBe('Replace')
    const name = q('tx-receipt-view')!
    expect(name.textContent).toBe('invoice-0091.pdf')
    expect(said(name)).toBe('View invoice-0091.pdf')
    name.click()
    expect(calls.onViewReceipt).toHaveBeenCalledWith(INCOME)
    q('tx-receipt-remove')!.click()
    expect(calls.onRemoveReceipt).toHaveBeenCalledTimes(1)
  })

  it('is not mentioned in one that cannot be changed and has none', () => {
    mountSheet({ mode: 'readonly' })
    expect(document.body.textContent).not.toContain('Receipt')
  })
})

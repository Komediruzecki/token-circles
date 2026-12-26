/**
 * One transaction's sheet: what a new one asks for, what waits under the line, what is asked of a loan and
 * of another currency, and what one that can only be looked at shows. What is done to a saved one once in a
 * while is behind the three dots. Invented names and amounts.
 */
import { createSignal, mergeProps } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
import { choicesOf, give, shownOf, type, valueOf } from '../../../components/lineForm/testing'
import { setCurrentPlan } from '../../../core/billingStore'
import { showConfirm } from '../../../core/confirmStore'
import { blankTransaction, transactionValues } from '../../transactionForm'
import TransactionDetailDrawer from '../TransactionDetailDrawer'
import type { Receipt, Tag, Transaction } from '../../../types/models'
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

const TRIP: Tag = { id: 5, name: 'Trip', color: '#f97316' }
const WORK: Tag = { id: 6, name: 'Work', color: '#3b82f6' }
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
    initial: given.transaction === null ? blankTransaction(10) : transactionValues(INCOME),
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
    onUnlink: vi.fn(async () => {}),
    onSeparate: vi.fn(async () => {}),
  }
  // What the page keeps beside the form.
  const [formTags, setFormTags] = createSignal<Tag[]>([])
  const [reconciled, setReconciled] = createSignal(false)
  const props = mergeProps(
    {
      mode: 'edit' as const,
      transaction: INCOME,
      readOnlyReason: null,
      txForm,
      profileId: 1,
      filteredCategories: [],
      categoriesRead: 'ready' as const,
      onRetryCategories: vi.fn(),
      people: [],
      formAccounts: [{ id: 10, name: 'Checking', type: 'giro' }],
      accountsRead: 'ready' as const,
      onRetryAccounts: vi.fn(),
      onCreateCashAccount: vi.fn(async () => {}),
      ownTags: [TRIP, WORK],
      tagsRead: 'ready' as const,
      onRetryTags: vi.fn(),
      get formTags() {
        return formTags()
      },
      onTags: setFormTags,
      onMakeTag: vi.fn(async () => ({ value: '9' })),
      get reconciled() {
        return reconciled()
      },
      onReconciled: setReconciled,
      existingReceipt: null,
      selectedFile: null,
      receiptPreviewUrl: null,
      onReceiptFileSelect: vi.fn(),
      onChooseType: (type: TransactionFormValues['type']) => txForm.set('type', type),
      onClose: vi.fn(),
    },
    calls,
    given
  )
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <TransactionDetailDrawer {...props} />, host))
  return { ...calls, txForm, formTags, reconciled }
}

/** The questions on the line, by their names, in their order. */
const line = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-line]'), (el) => el.dataset.line)
/** What waits under it. */
const waiting = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-test-id^="line-add-"]'), said)

describe("a saved transaction's sheet", () => {
  it('has Cancel and Save at its foot, and the rest behind the three dots', () => {
    const calls = mountSheet()
    const foot = q('tx-save-btn')!.parentElement!
    expect([...foot.querySelectorAll('button')].map(said)).toEqual(['Cancel', 'Save'])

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

  it('says what it is made of, with a way to undo it', () => {
    const tx = {
      ...INCOME,
      source_count: 2,
      transfer_date: '2026-12-13',
      joined_lines: [
        {
          source_id: 71,
          label: 'Card payment',
          description: 'Example Shop 14',
          date: '2026-12-11',
        },
      ],
    } as unknown as Transaction
    const calls = mountSheet({ transaction: tx })
    expect(q('tx-linked-card')!.textContent).toContain('Built from 2 imported rows')
    expect(q('tx-linked-card')!.textContent).toContain('Arrived on 13 Dec 2026.')
    q('tx-unlink-btn')!.click()
    expect(calls.onUnlink).toHaveBeenCalledWith(tx)
    expect(q('tx-joined-line')!.textContent).toContain('Card payment: Example Shop 14, ')
    q('tx-separate-btn')!.click()
    expect(calls.onSeparate).toHaveBeenCalledWith(tx, 71)
  })
})

describe('a new transaction', () => {
  const fresh = { mode: 'add', transaction: null } as const

  it('stands beside the list, where a message keeps clear of it', () => {
    mountSheet(fresh)
    expect(q('tx-detail-drawer')!.hasAttribute('data-side-sheet')).toBe(true)
  })

  it('asks for what an entry needs, and has the rest wait under the line', () => {
    mountSheet(fresh)
    expect(line()).toEqual(['description', 'amount', 'date', 'category_id', 'account_id'])
    expect(waiting()).toEqual(['Tags', 'Note', 'Receipt', 'Currency', 'Beneficiary', 'Reconciled'])
    expect(q('tx-drawer-more')).toBeNull()
    expect(q('tx-cancel-btn')!.textContent).toBe('Cancel')
    expect(q('tx-save-btn')!.textContent).toBe('Add')
  })

  it('asks who paid of what came in, and nobody of a transfer', () => {
    mountSheet(fresh)
    q('tx-type-income')!.click()
    expect(waiting()).toContain('Payor')
    expect(waiting()).not.toContain('Beneficiary')
    q('tx-type-transfer')!.click()
    expect(waiting()).not.toContain('Payor')
    expect(waiting()).not.toContain('Beneficiary')
    // Money that only moves has no category, and goes somewhere.
    expect(line()).toEqual(['description', 'amount', 'date', 'account_id', 'transfer_account_id'])
  })

  it('is reconciled with one press, and not with another', () => {
    const { reconciled } = mountSheet(fresh)
    q('line-add-reconciled')!.click()
    expect(reconciled()).toBe(true)
    expect(line().at(-1)).toBe('reconciled')
    q('tx-reconciled-switch')!.click()
    expect(reconciled()).toBe(false)
    // Its line stays for whoever changes their mind.
    expect(line().at(-1)).toBe('reconciled')
  })

  it('takes tags on and off, and says which it has', () => {
    const { formTags } = mountSheet(fresh)
    q('line-add-tags')!.click()
    give(q('tx-tags')!, '6')
    give(q('tx-tags')!, '5')
    expect(formTags().map((tag) => tag.name)).toEqual(['Work', 'Trip'])
    expect(shownOf(q('tx-tags')!)).toBe('WorkTrip')
    give(q('tx-tags')!, '6')
    expect(formTags().map((tag) => tag.name)).toEqual(['Trip'])
  })
})

describe('another currency', () => {
  it('asks what it came to in the person’s own, and at what rate', () => {
    const { txForm } = mountSheet({ mode: 'add', transaction: null })
    type(q('tx-amount')!, '120')
    q('line-add-currency')!.click()
    expect(valueOf(q('tx-currency')!)).toBe('EUR')
    expect(line()).not.toContain('amount_local')

    give(q('tx-currency')!, 'USD')
    expect(line().slice(-3)).toEqual(['currency', 'amount_local', 'exchange_rate'])
    // A rate of 1 is only true of one's own currency.
    expect(txForm.values.exchange_rate).toBe('')
    type(q('tx-exchange-rate')!, '0.92')

    give(q('tx-currency')!, 'EUR')
    expect(line().at(-1)).toBe('currency')
    expect(txForm.values).toMatchObject({ exchange_rate: '1', amount_local: '' })
  })

  it('says what a saved one came to, until another amount is typed', () => {
    const tx = { ...INCOME, currency: 'USD', amount: 100, amount_local: 92, exchange_rate: 0.92 }
    const { txForm } = mountSheet({ transaction: tx as Transaction })
    txForm.reset(transactionValues(tx as Transaction))
    expect(document.body.textContent).toContain('Saved as €92.00.')
    type(q('tx-amount-local')!, '93.5')
    expect(document.body.textContent).not.toContain('Saved as')
  })
})

describe('one that can only be looked at', () => {
  it('shows what it has, asks nothing, and has only Close', () => {
    mountSheet({
      mode: 'readonly',
      readOnlyReason: "This is another profile's entry.",
      transaction: { ...INCOME, category_name: 'Sales' } as Transaction,
    })
    expect(q('tx-readonly-notice')!.textContent).toBe("This is another profile's entry.")
    expect(line()).toEqual([
      'description',
      'amount',
      'date',
      'category_id',
      'account_id',
      'reconciled',
    ])
    // Its category, though the list of them is somebody else's.
    expect(shownOf(q('tx-category')!)).toBe('Sales')
    expect(waiting()).toEqual([])
    const foot = q('tx-cancel-btn')!.parentElement!
    expect([...foot.querySelectorAll('button')].map(said)).toEqual(['Close'])
    const live = [
      ...q('tx-detail-drawer')!.querySelectorAll<HTMLElement>('button, input, textarea'),
    ]
      .filter((el) => !el.matches(':disabled'))
      .map(said)
    expect(live.filter((name) => !/^(Close|How much money|Matched)/.test(name))).toEqual([])
  })
  it('says what it is saved as, and nothing about a rate where no sum was saved', () => {
    const shown = (amount_local: number | null) => {
      const tx = { ...INCOME, currency: 'USD', amount: 100, amount_local, exchange_rate: 0.92 }
      const { txForm } = mountSheet({
        mode: 'readonly',
        readOnlyReason: "This is another profile's entry.",
        transaction: tx as Transaction,
      })
      txForm.reset(transactionValues(tx as Transaction))
      const text = document.body.textContent
      disposers.pop()?.()
      return text
    }
    expect(shown(92)).toContain('Saved as €92.00.')
    expect(shown(null)).not.toMatch(/Saved as|Comes to|Counts as/)
  })
})

describe('its choices, until they are read', () => {
  it('offers the category it has while the others are on their way', () => {
    mountSheet({
      transaction: { ...INCOME, category_name: 'Sales' } as Transaction,
      categoriesRead: 'waiting',
    })
    expect(shownOf(q('tx-category')!)).toBe('Sales')
    expect(choicesOf(q('tx-category')!)).toEqual([{ value: '30', label: 'Sales' }])
  })
})

describe('its receipt', () => {
  it('waits under the line, and asks for a file with its press', () => {
    mountSheet()
    const picks = vi.spyOn(HTMLInputElement.prototype, 'click')
    q('line-add-receipt')!.click()
    expect(picks).toHaveBeenCalledTimes(1)
    picks.mockRestore()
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

  it('says what it is part of to a person whose plan has none', () => {
    setCurrentPlan('free')
    try {
      mountSheet()
      q('line-add-receipt')!.click()
      expect(q('tx-receipt-label')).toBeNull()
      expect(q('tx-receipt-locked')!.textContent).toBe('Part of Premium')
      expect(document.activeElement).toBe(q('tx-receipt-locked'))
    } finally {
      setCurrentPlan(null)
    }
  })

  it('is not mentioned in one that cannot be changed and has none', () => {
    mountSheet({ mode: 'readonly' })
    expect(document.body.textContent).not.toContain('Receipt')
  })
})

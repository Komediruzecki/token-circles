/**
 * Integration unit tests for People Ledger UI surfaces outside PeoplePage:
 * - BulkBar "Mark as a loan" accessible modal
 * - TransactionDetailDrawer loan Person + Role fields conditional on holds_loans
 * - CategoriesRedesign "Holds money lent or borrowed" switch locking Exclude from totals on
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
import { choicesOf, give, openedOf, shownOf, type } from '../../../components/lineForm/testing'
import { createCategoryForm } from '../../categoryForm'
import { blankTransaction } from '../../transactionForm'
import BulkBar from '../../transactionsRedesign/BulkBar'
import TransactionDetailDrawer from '../../transactionsRedesign/TransactionDetailDrawer'
import type { Category } from '../../../types/models'
import type { TransactionFormValues } from '../../transactionForm'

const disposers: (() => void)[] = []

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('People Ledger UI integrations', () => {
  it('BulkBar opens an accessible Lent or borrowed modal and submits selected person', async () => {
    const onMarkAsLoan = vi.fn().mockResolvedValue(undefined)
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <BulkBar
            selectedCount={2}
            mobileSelectMode={false}
            categories={[{ id: 1, name: 'Groceries' }]}
            tags={[]}
            categoriesRead="ready"
            tagsRead="ready"
            onRetryCategories={vi.fn()}
            onRetryTags={vi.fn()}
            people={[{ id: 7, name: 'Ana' }]}
            onClearSelection={vi.fn()}
            onExitMobileSelectMode={vi.fn()}
            onDeleteSelected={vi.fn()}
            onReconcileSelected={vi.fn()}
            onChangeCategory={vi.fn()}
            onChangeType={vi.fn()}
            onApplyTags={vi.fn()}
            onCreateTag={vi.fn().mockResolvedValue(null)}
            onMarkAsLoan={onMarkAsLoan}
          />
        ),
        host
      )
    )

    host.querySelector<HTMLButtonElement>('[data-test-id="bulk-more"]')!.click()
    const openBtn = document.querySelector<HTMLButtonElement>(
      '[data-test-id="bulk-mark-loan-btn"]'
    )!
    expect(openBtn.textContent?.trim()).toBe('Lent or borrowed')
    openBtn.click()

    const modal = host.querySelector('[data-test-id="bulk-mark-loan-modal"]')!
    expect(modal).not.toBeNull()
    expect(modal.getAttribute('role')).toBe('dialog')
    expect(modal.getAttribute('aria-modal')).toBe('true')

    const select = host.querySelector<HTMLSelectElement>(
      '[data-test-id="bulk-loan-person-select"]'
    )!
    select.value = '7'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    const apply = host.querySelector<HTMLButtonElement>('[data-test-id="bulk-loan-apply"]')!
    apply.click()
    await Promise.resolve()

    expect(onMarkAsLoan).toHaveBeenCalledWith({ person_id: 7 })
  })

  it('a transaction asks for a person and a role only in a category that holds loans', async () => {
    const categories: Category[] = [
      {
        id: 1,
        name: 'Groceries',
        type: 'expense',
        color: '#22c55e',
        icon: 'food',
        holds_loans: false,
        exclude_from_totals: false,
      } as Category,
      {
        id: 2,
        name: 'Borrowed',
        type: 'expense',
        color: '#f59e0b',
        icon: 'arrow-left-right',
        holds_loans: true,
        exclude_from_totals: true,
      } as Category,
    ]
    const txForm = createForm<TransactionFormValues>({
      initial: { ...blankTransaction(10), category_id: 1 },
      check: () => ({}),
      send: async () => {},
      saved: () => {},
      failure: 'Failed',
    })

    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <TransactionDetailDrawer
            mode="add"
            transaction={null}
            readOnlyReason={null}
            txForm={txForm}
            profileId={1}
            filteredCategories={categories}
            categoriesRead="ready"
            onRetryCategories={vi.fn()}
            people={[{ id: 4, name: 'Ana' }]}
            formAccounts={[{ id: 10, name: 'Checking', type: 'giro' }]}
            accountsRead="ready"
            onRetryAccounts={vi.fn()}
            onCreateCashAccount={vi.fn().mockResolvedValue(undefined)}
            ownTags={[]}
            formTags={[]}
            tagsRead="ready"
            onRetryTags={vi.fn()}
            onTags={vi.fn()}
            onMakeTag={vi.fn()}
            reconciled={false}
            onReconciled={vi.fn()}
            existingReceipt={null}
            selectedFile={null}
            receiptPreviewUrl={null}
            onReceiptFileSelect={vi.fn()}
            onViewReceipt={vi.fn()}
            onRemoveReceipt={vi.fn().mockResolvedValue(undefined)}
            onChooseType={vi.fn()}
            onDuplicate={vi.fn()}
            onDelete={vi.fn().mockResolvedValue(undefined)}
            onClose={vi.fn()}
          />
        ),
        host
      )
    )

    const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

    // An ordinary category asks for no person.
    expect(q('tx-person')).toBeNull()
    expect(q('tx-loan-role')).toBeNull()

    // One that holds loans asks who and which way. An expense was lent.
    give(q('tx-category')!, '2')
    expect(shownOf(q('tx-loan-role')!)).toBe('Lent')
    expect(txForm.values.loan_role).toBe('lent')
    expect(choicesOf(q('tx-person')!).map((choice) => choice.label)).toEqual([
      'Ana',
      'Not named yet',
    ])

    // Someone new goes with the entry, and is made when it is saved.
    q('tx-person-new')!.click()
    type(q('tx-person-new-name')!, 'Marko Example')
    q('tx-person-new-save')!.click()
    await vi.waitFor(() => {
      expect(shownOf(q('tx-person')!)).toBe('Marko Example')
    })
    expect(txForm.values).toMatchObject({ person_id: null, person_name: 'Marko Example' })

    // Someone who is there already is found by the name, however it is written.
    await vi.waitFor(() => {
      expect(q('tx-person')!.getAttribute('aria-expanded')).toBe('false')
    })
    openedOf(q('tx-person')!)
    q('tx-person-new')!.click()
    type(q('tx-person-new-name')!, ' ana ')
    q('tx-person-new-save')!.click()
    await vi.waitFor(() => {
      expect(shownOf(q('tx-person')!)).toBe('Ana')
    })
    expect(txForm.values).toMatchObject({ person_id: 4, person_name: '' })

    // Out of that category, there is nobody to name.
    give(q('tx-category')!, '1')
    expect(q('tx-person')).toBeNull()
    expect(txForm.values).toMatchObject({ person_id: null, person_name: '', loan_role: null })
  })

  it('categoryForm keeps exclude_from_totals enabled when holds_loans is turned on', () => {
    const form = createCategoryForm({
      color: '#f59e0b',
      onSaved: vi.fn(),
      kinds: true,
    })
    form.open(null)
    expect(form.values.holds_loans).toBe(false)
    expect(form.values.exclude_from_totals).toBe(false)

    form.chooseHoldsLoans(true)
    expect(form.values.holds_loans).toBe(true)
    expect(form.values.exclude_from_totals).toBe(true)
  })
})

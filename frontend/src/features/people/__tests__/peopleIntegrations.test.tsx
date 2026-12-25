/**
 * Integration unit tests for People Ledger UI surfaces outside PeoplePage:
 * - BulkBar "Mark as a loan" accessible modal
 * - TransactionDetailDrawer loan Person + Role fields conditional on holds_loans
 * - CategoriesRedesign "Holds money lent or borrowed" switch locking Exclude from totals on
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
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

  it('TransactionDetailDrawer shows Person and Loan role fields only when a holds_loans category is chosen', () => {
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
            filteredCategories={categories}
            categoriesRead="ready"
            onRetryCategories={vi.fn()}
            people={[{ id: 4, name: 'Ana' }]}
            formAccounts={[{ id: 10, name: 'Checking', type: 'giro' }]}
            accountsAreIn={true}
            accountsFailed={false}
            onRetryAccounts={vi.fn()}
            onCreateCashAccount={vi.fn().mockResolvedValue(undefined)}
            ownTags={[]}
            formTags={[]}
            onAddTag={vi.fn()}
            onRemoveTag={vi.fn()}
            onAddTagByName={vi.fn().mockResolvedValue(undefined)}
            reconciled={false}
            onToggleReconciled={vi.fn()}
            existingReceipt={null}
            selectedFile={null}
            receiptPreviewUrl={null}
            onReceiptFileSelect={vi.fn()}
            onViewReceipt={vi.fn()}
            onRemoveReceipt={vi.fn().mockResolvedValue(undefined)}
            showMore={false}
            onToggleMore={vi.fn()}
            onChooseType={vi.fn()}
            onDuplicate={vi.fn()}
            onDelete={vi.fn().mockResolvedValue(undefined)}
            onClose={vi.fn()}
          />
        ),
        host
      )
    )

    // Ordinary category -> loan fields hidden.
    expect(host.querySelector('[data-test-id="tx-loan-fields"]')).toBeNull()

    // Select loan category -> Person & Loan role appear and default role to 'lent'.
    const catSelect = host.querySelector<HTMLSelectElement>('[data-test-id="tx-category"]')!
    catSelect.value = '2'
    catSelect.dispatchEvent(new Event('change', { bubbles: true }))

    expect(host.querySelector('[data-test-id="tx-loan-fields"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="tx-person"]')).not.toBeNull()
    expect(txForm.values.loan_role).toBe('lent')

    // M7: picking "+ New person..." opens inline input, and switching type resets creatingPerson.
    const personSelect = host.querySelector<HTMLSelectElement>('[data-test-id="tx-person"]')!
    personSelect.value = '__new__'
    personSelect.dispatchEvent(new Event('change', { bubbles: true }))
    expect(host.querySelector('[data-test-id="tx-person-new-input"]')).not.toBeNull()

    txForm.set('type', 'income')
    expect(host.querySelector('[data-test-id="tx-person-new-input"]')).toBeNull()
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

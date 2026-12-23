/**
 * A row that forgives the rest of a loan is spending on no account, and the runtimes keep it off
 * accounts. The Transactions page reads it as "Forgiven loan", not "Unassigned"; the drawer shows
 * that in place of the account picker; and the form does not ask for an account before saving an
 * edit to it. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
import { checkTransactionForm, transactionValues } from '../../transactionForm'
import TransactionDetailDrawer from '../TransactionDetailDrawer'
import { accountFlowLabel } from '../transactionGrouping'
import type { Transaction } from '../../../types/models'
import type { TransactionFormValues } from '../../transactionForm'
import type { TransactionDetailDrawerProps } from '../TransactionDetailDrawer'

const FORGIVEN: Transaction = {
  id: 104,
  profile_id: 1,
  type: 'expense',
  description: "Forgave the rest of Ana's loan",
  amount: 40,
  amount_local: 40,
  exchange_rate: 1,
  currency: 'EUR',
  date: '2026-05-20',
  category_id: 30,
  account_id: null,
  transfer_account_id: null,
  beneficiary: '',
  payor: '',
  notes: '',
  means_of_payment: '',
  person_id: null,
  loan_role: null,
  forgives_person_id: 7,
} as unknown as Transaction

const ACCOUNTS = new Map([[10, 'Checking']])

const disposers: (() => void)[] = []
afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
})

function mountDrawer(mode: TransactionDetailDrawerProps['mode'], tx: Transaction | null) {
  const txForm = createForm<TransactionFormValues>({
    initial: transactionValues(FORGIVEN),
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
          mode={mode}
          transaction={tx}
          readOnlyReason={null}
          txForm={txForm}
          filteredCategories={[{ id: 30, name: 'Gifts', type: 'expense' } as never]}
          categoriesRead="ready"
          onRetryCategories={vi.fn()}
          people={[]}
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
  return host
}

describe('a forgive row on the Transactions page', () => {
  it('reads "Forgiven loan" where other rows show their account', () => {
    expect(accountFlowLabel(FORGIVEN, ACCOUNTS)).toBe('Forgiven loan')
    // An ordinary row on no account still reads "Unassigned".
    expect(accountFlowLabel({ ...FORGIVEN, forgives_person_id: null }, ACCOUNTS)).toBe('Unassigned')
  })

  it('saves an edit without asking for an account; a new row still needs one', () => {
    const values = { ...transactionValues(FORGIVEN), description: 'Forgave Ana the rest' }
    expect(checkTransactionForm(values, FORGIVEN)).toEqual({})
    const plain = { ...FORGIVEN, forgives_person_id: null }
    expect(checkTransactionForm(values, plain).account_id).toBe(
      'Choose the account the money came out of.'
    )
    expect(checkTransactionForm(values, null).account_id).toBe(
      'Choose the account the money came out of.'
    )
  })

  it('shows "Forgiven loan" in the drawer instead of an account picker', () => {
    const editing = mountDrawer('edit', FORGIVEN)
    expect(editing.querySelector('[data-test-id="tx-account"]')).toBeNull()
    expect(editing.querySelector('[data-test-id="tx-account-forgiven"]')?.textContent).toBe(
      'Forgiven loan'
    )
    disposers.pop()?.()
    document.body.innerHTML = ''

    // A copy is a new, ordinary row: it gets the picker.
    const copying = mountDrawer('copy', FORGIVEN)
    expect(copying.querySelector('[data-test-id="tx-account"]')).not.toBeNull()
    expect(copying.querySelector('[data-test-id="tx-account-forgiven"]')).toBeNull()
  })
})

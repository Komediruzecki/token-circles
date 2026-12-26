/**
 * One transaction: a new one, a copy of another, one to change, and one that can only be looked at (another
 * profile's, or a profile shared as View only). It is a form on a line (components/lineForm) in a sheet
 * beside the list on a PC, and from the foot of the screen on a phone.
 *
 * It asks for what an entry needs, in the order a person has it: what, how much, when, which category,
 * which account. What an entry can well go without (tags, a note, a receipt, another currency) waits under
 * the line. The page (TransactionsRedesign.tsx) keeps the form and everything it saves; what it checks and
 * sends is in transactionForm.ts.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { currencyName, shortSymbol } from '../../../../shared/i18n/format'
import { checkPersonCreate, personNameKey } from '../../../../shared/peopleLedger'
import { receiptPreview } from '../../../../shared/receiptFiles'
import { fieldErrorsOf } from '../../../../shared/refusal'
import {
  AmountMark,
  CategoryMark,
  ChoiceLine,
  DateLine,
  FactLine,
  FormDialog,
  KindTrack,
  LineForm,
  LineIcon,
  lineStyles,
  SeveralLine,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { MENU_ICONS } from '../../components/menuIcon'
import SheetMenu from '../../components/SheetMenu'
import { accountTypeBadge } from '../../core/accountTypes'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { receiptsLocked } from '../../core/billingStore'
import { tagColour } from '../../core/categoryColour'
import { showConfirm } from '../../core/confirmStore'
import { isImported, transactionDeleteLine } from '../../core/deleteDisclosure'
import { ORBIT_ADD_BUTTON_ID } from '../../core/orbitAdd'
import { activeIsReadOnly } from '../../core/profileAccess'
import { readAmount, writeQuantity } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import { dayText } from '../../utils/dayText'
import { LoanIcon } from '../loans/LoanIcon'
import { LoanOfCharge, LoanPaymentPick } from '../loans/LoanPaymentAction'
import { chargeOfTransaction } from '../loans/loanPaymentCharges'
import { makeCategory } from '../newCategory'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import { inLoanCategory, transactionBody, UNCATEGORIZED } from '../transactionForm'
import ReceiptLine from './ReceiptLine'
import { FORGIVEN_LOAN_LABEL } from './transactionGrouping'
import { TX_SHEET } from './transactionSheet.messages'
import styles from './TransactionSheet.module.css'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { ReadState } from '../../components/Figure'
import type { Form } from '../../components/form'
import type { Choice, MoreLine } from '../../components/lineForm'
import type { OverflowMenuItem } from '../../components/OverflowMenu'
import type { Category, Receipt, Tag, Transaction, TransactionType } from '../../types/models'
import type { ChargesPick } from '../loans/loanPaymentCharges'
import type { TransactionFormValues } from '../transactionForm'

const CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'INR'] as const

/** The person whose name was typed here: made with the transaction, when it is saved. */
const TYPED_PERSON = 'typed'

export interface TransactionDetailDrawerProps {
  /** Where focus goes as the drawer shuts when its opener has gone (a deleted row's neighbour). */
  returnFocusTo?: () => HTMLElement | null
  mode: 'add' | 'edit' | 'copy' | 'readonly'
  transaction: Transaction | null
  /** The row a duplicate takes its values from. */
  copiedFrom?: Transaction | null
  readOnlyReason: string | null
  txForm: Form<TransactionFormValues>
  /** The profile it goes to, and a category made here with it. */
  profileId: number
  filteredCategories: Category[]
  categoriesRead: ReadState
  onRetryCategories: () => void
  people: Array<{ id: number; name: string }>
  formAccounts: Array<{ id: number; name: string; type: string }>
  accountsRead: ReadState
  onRetryAccounts: () => void
  onCreateCashAccount: () => Promise<void>
  /** The tags the profile has, and the ones on this transaction. */
  ownTags: Tag[]
  tagsRead: ReadState
  onRetryTags: () => void
  formTags: Tag[]
  onTags: (tags: Tag[]) => void
  onMakeTag: (name: string) => Promise<{ value: string } | { refused: string }>
  reconciled: boolean
  onReconciled: (reconciled: boolean) => void
  existingReceipt: Receipt | null
  selectedFile: File | null
  receiptPreviewUrl: string | null
  onReceiptFileSelect: (event: Event) => void
  onViewReceipt: (tx: Transaction) => void
  onRemoveReceipt: () => Promise<void>
  onChooseType: (next: TransactionType) => void
  onDuplicate: (tx: Transaction) => void
  onDelete: (tx: Transaction) => Promise<void>
  onUnlink?: (tx: Transaction) => Promise<void>
  unlinking?: boolean
  /** Gives a bank line joined to this payment its own row again (shared/joinedLines.ts). */
  onSeparate?: (tx: Transaction, sourceId: number) => Promise<void>
  separating?: boolean
  onClose: () => void
}

const idOf = (value: string) => (value === '' ? null : Number(value))
const valueOf = (id: TransactionFormValues['category_id']) => (id === null ? '' : String(id))

export default function TransactionDetailDrawer(props: TransactionDetailDrawerProps) {
  const form = () => props.txForm
  const values = () => props.txForm.values
  /** It can only be looked at. */
  const locked = () => props.mode === 'readonly' || activeIsReadOnly()
  /** A row that is there already: what it has no answer for is not asked again. */
  const saved = () => props.mode === 'edit' || props.mode === 'readonly'
  const row = () => (saved() ? props.transaction : null)
  /** One that can only be looked at has no line for what it does not say. */
  const has = (value: unknown) => !locked() || (value !== null && value !== '')
  /** The row its values come from: its own, or the one it copies. */
  const from = () => props.transaction ?? props.copiedFrom ?? null

  // ---- category, and what a loan's category asks for ----
  const categories = createMemo<Choice[]>(() => {
    const read = props.filteredCategories.map((category) => ({
      value: String(category.id),
      label: category.name,
      icon: () => <CategoryMark name={category.name} icon={category.icon} />,
    }))
    // The row's own while the categories are not read: its name came with the row.
    const id = values().category_id
    const name = id !== null && id === from()?.category_id ? from()?.category_name : null
    const every =
      name && !read.some((category) => category.value === String(id))
        ? [{ value: String(id), label: name, icon: () => <CategoryMark name={name} /> }, ...read]
        : read
    if (props.categoriesRead === 'waiting' && id !== UNCATEGORIZED) return every
    const none = TX_SHEET.uncategorized
    return [...every, { value: UNCATEGORIZED, label: none, icon: () => <LineIcon name="none" /> }]
  })
  const chooseCategory = (value: string) => {
    form().set('category_id', value === UNCATEGORIZED ? UNCATEGORIZED : idOf(value))
    const chosen = props.filteredCategories.find((category) => String(category.id) === value)
    if (chosen?.holds_loans) {
      if (!values().loan_role)
        form().set('loan_role', values().type === 'income' ? 'borrowed' : 'lent')
      return
    }
    form().set('person_id', null)
    form().set('person_name', '')
    form().set('loan_role', null)
  }
  const isLoan = createMemo(() => inLoanCategory(values(), props.filteredCategories, from()))
  const people = createMemo<Choice[]>(() => {
    const typed = values().person_name
    const known = props.people.map((person) => ({ value: String(person.id), label: person.name }))
    return typed === '' ? known : [{ value: TYPED_PERSON, label: typed }, ...known]
  })
  const newPerson = async (name: string) => {
    const [wrong] = Object.values(fieldErrorsOf(checkPersonCreate({ name })))
    if (wrong !== undefined) return { refused: wrong }
    const known = props.people.find((person) => personNameKey(person.name) === personNameKey(name))
    if (known) return { value: String(known.id) }
    form().set('person_id', null)
    form().set('person_name', name)
    return { value: TYPED_PERSON }
  }
  const roles = createMemo<Choice[]>(() => {
    const lent = { value: 'lent', label: TX_SHEET.lent, figure: TX_SHEET.lentMeans }
    const borrowed = {
      value: 'borrowed',
      label: TX_SHEET.borrowed,
      figure: TX_SHEET.borrowedMeans,
    }
    const income = values().type === 'income'
    const repaid = {
      value: 'repaid',
      label: TX_SHEET.repaid,
      figure: income ? TX_SHEET.repaidToYou : TX_SHEET.repaidByYou,
    }
    const fits = [income ? borrowed : lent, repaid]
    const kept = [lent, borrowed].find((role) => role.value === values().loan_role)
    return kept && !fits.includes(kept) ? [kept, ...fits] : fits
  })

  // ---- accounts ----
  const accounts = createMemo<Choice[]>(() =>
    props.formAccounts.map((account) => ({
      value: String(account.id),
      label: account.name,
      figure: accountTypeBadge(account.type),
    }))
  )
  const otherAccounts = () =>
    accounts().filter(
      ({ value }) =>
        value !== valueOf(values().account_id) || value === valueOf(values().transfer_account_id)
    )
  /** What stands where the accounts would, while there are none to choose from. */
  const noAccounts = () => (
    <Show when={props.accountsRead === 'ready'} fallback={waiting(props.accountsRead, 'account')}>
      <span class={styles.noAccounts}>
        {TX_SHEET.noAccounts}
        <button
          type="button"
          class={lineStyles.act}
          data-test-id="tx-create-cash-account"
          onClick={() => void props.onCreateCashAccount()}
        >
          {TX_SHEET.cashAccount}
        </button>
      </span>
    </Show>
  )
  const waiting = (read: ReadState, what: 'account' | 'category' | 'tags') =>
    read === 'waiting' ? (
      <span data-test-id={`tx-${what}-loading`}>{TX_SHEET.waiting(what)}</span>
    ) : undefined

  // ---- tags ----
  const tags = createMemo<Choice[]>(() => {
    const gone = props.formTags.filter((tag) => !props.ownTags.some((own) => own.id === tag.id))
    return [...props.ownTags, ...gone].map((tag) => ({
      value: String(tag.id),
      label: tag.name,
      dot: tagColour(tag.color),
    }))
  })
  const chooseTags = (chosen: readonly string[]) => {
    const all = [...props.ownTags, ...props.formTags]
    props.onTags(chosen.flatMap((value) => all.find((tag) => String(tag.id) === value) ?? []))
  }

  // ---- another currency ----
  const base = () => getLocalCurrency()
  const currencies = createMemo<Choice[]>(() => {
    const codes: readonly string[] = CURRENCY_CODES
    const own = values().currency
    return (own === '' || codes.includes(own) ? codes : [own, ...codes]).map((code) => ({
      value: code,
      label: code,
      icon: () => <AmountMark currency={code} />,
    }))
  })
  const foreign = () => values().currency !== '' && values().currency !== base()
  /** What it came to in the person's own currency, and at what rate. */
  const converts = () =>
    foreign() || values().amount_local !== '' || !['', '1'].includes(values().exchange_rate)
  /** The currency its row is saved in. */
  const savedIn = () => (row() ? row()!.currency || base() : undefined)
  const chooseCurrency = (code: string) => {
    if (code === values().currency) return
    form().set('currency', code)
    // A rate is of one currency: another's is asked for, and the row's own comes back with its own.
    const rate = code === savedIn() ? writeQuantity(row()?.exchange_rate ?? 1) : ''
    form().set('exchange_rate', code === base() ? '1' : rate)
    if (code === base()) form().set('amount_local', '')
  }
  /**
   * What it counts as in the person's currency while nobody has typed that: as it is saved, which a change
   * of the amount moves along, what its rate makes of it, or with neither the amount as it stands.
   */
  const localHint = () => {
    if (!foreign() || values().amount_local !== '') return undefined
    const atRate = transactionBody(values(), row()).amount_local
    if (typeof atRate === 'number') return TX_SHEET.localAtRate({ amount: formatCurrency(atRate) })
    const stored = row()?.amount_local
    if (typeof stored === 'number' && values().currency === savedIn())
      return TX_SHEET.localSaved({ amount: formatCurrency(stored) })
    const amount = locked() ? null : readAmount(values().amount)
    return amount === null ? undefined : TX_SHEET.localUnsaid({ amount: formatCurrency(amount) })
  }

  // ---- receipt ----
  const receiptName = () =>
    props.selectedFile?.name ??
    props.existingReceipt?.original_name ??
    (props.receiptPreviewUrl === null ? null : TX_SHEET.attached)
  const receiptPicture = () =>
    receiptPreview(props.selectedFile?.type || props.existingReceipt?.file_type) === 'image'
      ? props.receiptPreviewUrl
      : null

  // ---- what is done to a saved one once in a while ----
  /** A saved expense, as a loan's payment is read from one (loanPaymentBinding.ts). */
  const charge = createMemo(() =>
    props.mode === 'edit' && props.transaction ? chargeOfTransaction(props.transaction) : null
  )
  /** The loan it pays, once read. */
  const [paysLoan, setPaysLoan] = createSignal<{ id: number; name: string } | null>(null)
  const [loanPick, setLoanPick] = createSignal<ChargesPick | null>(null)
  const askToDelete = async (tx: Transaction) => {
    const sure = await showConfirm(transactionDeleteLine(1, isImported(tx) ? 1 : 0), {
      title: TX_SHEET.deleteThis({ name: tx.description }),
      confirmText: TX_SHEET.delete,
      danger: true,
    })
    if (sure) await props.onDelete(tx)
  }
  const rarely = (): OverflowMenuItem[] => {
    const tx = props.mode === 'edit' && !locked() ? props.transaction : null
    if (!tx) return []
    const payment = charge()
    return [
      ...(payment && !paysLoan()
        ? [
            {
              label: TX_SHEET.loanPayment,
              icon: () => <LoanIcon size={16} />,
              testId: 'tx-loan-payment',
              onSelect: () => setLoanPick({ charge: payment, others: [] }),
            },
          ]
        : []),
      {
        label: TX_SHEET.duplicate,
        icon: MENU_ICONS.duplicate,
        testId: 'tx-duplicate-btn',
        onSelect: () => {
          props.onDuplicate(tx)
        },
      },
      {
        label: TX_SHEET.delete,
        icon: MENU_ICONS.delete,
        danger: true,
        testId: 'tx-delete-btn',
        onSelect: () => void askToDelete(tx),
      },
    ]
  }

  const title = () =>
    ({
      add: TX_SHEET.add,
      copy: TX_SHEET.copy,
      edit: TX_SHEET.edit,
      readonly: TX_SHEET.details,
    })[props.mode]

  const Reconciled = () => (
    <SwitchLine
      name="reconciled"
      label={TX_SHEET.reconciled}
      icon={<LineIcon name="check" />}
      info={TX_SHEET.reconciledInfo}
      testId="tx-reconciled-switch"
      disabled={locked()}
      on={props.reconciled}
      onChange={(on) => {
        props.onReconciled(on)
      }}
    />
  )

  /**
   * What an entry can go without. One that is only looked at shows what it has, and who was paid is asked
   * of what went out, who paid of what came in.
   */
  const more = (): readonly MoreLine[] =>
    [
      {
        name: 'tags',
        label: TX_SHEET.tags,
        filled: () => props.formTags.length > 0,
        draw: () => (
          <SeveralLine
            name="tags"
            label={TX_SHEET.tags}
            icon={<LineIcon name="tags" />}
            optional
            testId="tx-tags"
            disabled={locked()}
            choices={tags()}
            empty={waiting(props.tagsRead, 'tags')}
            foot={(row) => (
              <Show when={props.tagsRead === 'failed'}>
                <DidNotLoad testId="tx-tags" onRetry={props.onRetryTags} focusTarget={row}>
                  {TX_SHEET.tagsFailed}
                </DidNotLoad>
              </Show>
            )}
            chosen={props.formTags.map((tag) => String(tag.id))}
            onInput={chooseTags}
            add={{ ask: TX_SHEET.newTag, make: props.onMakeTag, testId: 'tx-tags-new' }}
          />
        ),
      },
      {
        name: 'notes',
        label: TX_SHEET.note,
        filled: () => values().notes !== '',
        draw: () => (
          <TextLine
            form={form()}
            name="notes"
            label={TX_SHEET.note}
            icon={<LineIcon name="note" />}
            optional
            several
            testId="tx-notes"
            disabled={locked()}
            value={values().notes}
            onInput={(value) => form().set('notes', value)}
          />
        ),
      },
      {
        name: 'receipt',
        label: TX_SHEET.receipt,
        filled: () => receiptName() !== null,
        draw: () => (
          <ReceiptLine
            file={receiptName()}
            picture={receiptPicture()}
            onView={
              props.existingReceipt && props.transaction
                ? () => {
                    props.onViewReceipt(props.transaction!)
                  }
                : undefined
            }
            onFile={props.onReceiptFileSelect}
            onRemove={() => void props.onRemoveReceipt()}
            locked={receiptsLocked()}
            disabled={locked()}
          />
        ),
      },
      {
        name: 'currency',
        label: TX_SHEET.currency,
        filled: converts,
        draw: () => (
          <>
            <ChoiceLine
              form={form()}
              name="currency"
              label={TX_SHEET.currency}
              icon={<LineIcon name="amount" />}
              look="rounds"
              optional
              info={foreign() ? currencyName(values().currency) : undefined}
              testId="tx-currency"
              disabled={locked()}
              choices={currencies()}
              value={values().currency}
              onInput={chooseCurrency}
            />
            <Show when={converts()}>
              <Show when={has(values().amount_local) || localHint() !== undefined}>
                <TextLine
                  form={form()}
                  name="amount_local"
                  label={TX_SHEET.local({ currency: base() })}
                  icon={<AmountMark currency={base()} />}
                  optional={saved()}
                  required={false}
                  inputmode="decimal"
                  hint={localHint()}
                  testId="tx-amount-local"
                  disabled={locked()}
                  value={values().amount_local}
                  onInput={(value) => form().set('amount_local', value)}
                />
              </Show>
              <Show when={has(values().exchange_rate)}>
                <TextLine
                  form={form()}
                  name="exchange_rate"
                  label={TX_SHEET.rate({ foreign: values().currency, base: base() })}
                  icon={<LineIcon name="exchange" />}
                  optional
                  inputmode="decimal"
                  testId="tx-exchange-rate"
                  disabled={locked()}
                  value={values().exchange_rate}
                  onInput={(value) => form().set('exchange_rate', value)}
                />
              </Show>
            </Show>
          </>
        ),
      },
      {
        name: 'beneficiary',
        label: TX_SHEET.beneficiary,
        offered: () => values().type === 'expense',
        filled: () => values().beneficiary !== '',
        draw: () => (
          <TextLine
            form={form()}
            name="beneficiary"
            label={TX_SHEET.beneficiary}
            icon={<LineIcon name="payee" />}
            info={TX_SHEET.beneficiaryInfo}
            optional
            testId="tx-beneficiary"
            disabled={locked()}
            value={values().beneficiary}
            onInput={(value) => form().set('beneficiary', value)}
          />
        ),
      },
      {
        name: 'payor',
        label: TX_SHEET.payor,
        offered: () => values().type === 'income',
        filled: () => values().payor !== '',
        draw: () => (
          <TextLine
            form={form()}
            name="payor"
            label={TX_SHEET.payor}
            icon={<LineIcon name="payee" />}
            info={TX_SHEET.payorInfo}
            optional
            testId="tx-payor"
            disabled={locked()}
            value={values().payor}
            onInput={(value) => form().set('payor', value)}
          />
        ),
      },
      {
        name: 'reconciled',
        label: TX_SHEET.reconciled,
        offered: () => !saved(),
        filled: () => !saved() && props.reconciled,
        onAdd: () => {
          props.onReconciled(true)
        },
        draw: Reconciled,
      },
    ].filter((line) => line.filled() || (!locked() && line.offered?.() !== false))

  return (
    <>
      <FormDialog
        form={form()}
        title={title()}
        titleId="tx-drawer-title"
        testId="tx-detail-drawer"
        overlayTestId="tx-modal"
        noticeTestId="tx-form-notice"
        closeLabel={TX_SHEET.close}
        closeTestId="tx-drawer-close"
        cancelTestId="tx-cancel-btn"
        side
        steady
        locked={locked()}
        onClose={props.onClose}
        returnTo={() => props.returnFocusTo?.() ?? document.getElementById(ORBIT_ADD_BUTTON_ID)}
        submit={saved() ? WORDS.save : WORDS.add}
        savingLabel={saved() ? undefined : WORDS.adding}
        submitTestId="tx-save-btn"
        menu={
          <SheetMenu
            label={
              props.transaction?.description
                ? TX_SHEET.more({ name: props.transaction.description })
                : TX_SHEET.moreForThis
            }
            testId="tx-drawer-more"
            items={rarely()}
          />
        }
      >
        <Show when={locked() && props.readOnlyReason}>
          {(reason) => (
            <p class={styles.locked} role="status" data-test-id="tx-readonly-notice">
              {reason()}
            </p>
          )}
        </Show>
        <KindTrack
          form={form()}
          name="type"
          label={TX_SHEET.type}
          testId="tx-type-selector"
          disabled={locked()}
          kinds={[
            { value: 'expense', label: TX_SHEET.expense, testId: 'tx-type-expense' },
            { value: 'income', label: TX_SHEET.income, testId: 'tx-type-income' },
            { value: 'transfer', label: TX_SHEET.transfer, testId: 'tx-type-transfer' },
          ]}
          value={values().type}
          onChoose={(type: TransactionType) => {
            props.onChooseType(type)
          }}
        />
        <LineForm more={more()}>
          <TextLine
            form={form()}
            name="description"
            label={TX_SHEET.description}
            icon={<LineIcon name="name" />}
            look="title"
            testId="tx-description"
            disabled={locked()}
            value={values().description}
            onInput={(value) => form().set('description', value)}
          />
          <TextLine
            form={form()}
            name="amount"
            label={TX_SHEET.amount}
            icon={<AmountMark currency={values().currency || base()} />}
            look="amount"
            sign={shortSymbol(values().currency || base())}
            info={TX_SHEET.amountInfo}
            testId="tx-amount"
            disabled={locked()}
            value={values().amount}
            onInput={(value) => form().set('amount', value)}
          />
          <DateLine
            form={form()}
            name="date"
            label={TX_SHEET.date}
            icon={<LineIcon name="date" />}
            looks="behind"
            testId="tx-date"
            disabled={locked()}
            value={values().date}
            onInput={(value) => form().set('date', value)}
          />
          <Show when={values().type !== 'transfer' && has(values().category_id)}>
            <ChoiceLine
              form={form()}
              name="category_id"
              label={TX_SHEET.category}
              icon={<LineIcon name="category" />}
              look="rounds"
              testId="tx-category"
              disabled={locked()}
              choices={categories()}
              empty={waiting(props.categoriesRead, 'category')}
              foot={(row) => (
                <Show when={props.categoriesRead === 'failed'}>
                  <DidNotLoad
                    testId="tx-categories"
                    onRetry={props.onRetryCategories}
                    focusTarget={row}
                  >
                    {TX_SHEET.categoriesFailed}
                  </DidNotLoad>
                </Show>
              )}
              add={{
                ask: TX_SHEET.newCategory,
                make: (name) =>
                  makeCategory(
                    name,
                    values().type === 'income' ? 'income' : 'expense',
                    props.profileId
                  ),
                testId: 'tx-category-new',
              }}
              value={valueOf(values().category_id)}
              onInput={chooseCategory}
            />
          </Show>
          <Show when={isLoan()}>
            <Show when={has(values().person_id)}>
              <ChoiceLine
                form={form()}
                name="person_id"
                label={TX_SHEET.person}
                icon={<LineIcon name="payee" />}
                look="rows"
                optional={saved()}
                required={false}
                none={TX_SHEET.notNamed}
                testId="tx-person"
                disabled={locked()}
                choices={people()}
                add={{
                  label: TX_SHEET.newPerson,
                  ask: TX_SHEET.personName,
                  make: newPerson,
                  testId: 'tx-person-new',
                }}
                value={values().person_name === '' ? valueOf(values().person_id) : TYPED_PERSON}
                onInput={(value) => {
                  if (value === TYPED_PERSON) return
                  form().set('person_name', '')
                  form().set('person_id', idOf(value))
                }}
              />
            </Show>
            <Show when={has(values().loan_role)}>
              <ChoiceLine
                form={form()}
                name="loan_role"
                label={TX_SHEET.role}
                icon={<LineIcon name="exchange" />}
                look="rows"
                optional={saved()}
                required={false}
                none={TX_SHEET.notSet}
                testId="tx-loan-role"
                disabled={locked()}
                choices={roles()}
                value={values().loan_role ?? ''}
                onInput={(value) => form().set('loan_role', (value || null) as LoanRole | null)}
              />
            </Show>
          </Show>
          <Show
            // A row that forgives a loan is on no account and is kept off one: nothing to choose, and
            // nothing to refuse later.
            when={(row()?.forgives_person_id ?? null) === null}
            fallback={
              <FactLine
                name="account_id"
                label={TX_SHEET.account}
                icon={<LineIcon name="account" />}
                testId="tx-account-forgiven"
              >
                {FORGIVEN_LOAN_LABEL}
              </FactLine>
            }
          >
            <Show when={has(values().account_id)}>
              <ChoiceLine
                form={form()}
                name="account_id"
                label={values().type === 'transfer' ? TX_SHEET.fromAccount : TX_SHEET.account}
                keeps={values().type === 'transfer'}
                icon={<LineIcon name="account" />}
                look="rows"
                testId="tx-account"
                disabled={locked()}
                choices={accounts()}
                empty={noAccounts()}
                foot={(row) => (
                  <Show when={props.accountsRead === 'failed'}>
                    <DidNotLoad
                      testId="tx-accounts"
                      onRetry={props.onRetryAccounts}
                      focusTarget={row}
                    >
                      {TX_SHEET.accountsFailed}
                    </DidNotLoad>
                  </Show>
                )}
                value={valueOf(values().account_id)}
                onInput={(value) => form().set('account_id', idOf(value))}
              />
            </Show>
          </Show>
          <Show when={values().type === 'transfer' && has(values().transfer_account_id)}>
            <ChoiceLine
              form={form()}
              name="transfer_account_id"
              label={TX_SHEET.toAccount}
              keeps
              icon={<LineIcon name="account" />}
              look="rows"
              testId="tx-transfer-account"
              disabled={locked()}
              choices={otherAccounts()}
              empty={noAccounts()}
              value={valueOf(values().transfer_account_id)}
              onInput={(value) => form().set('transfer_account_id', idOf(value))}
            />
          </Show>
          <Show when={saved()}>
            <Reconciled />
          </Show>
          <Show when={(row()?.source_count ?? 0) >= 2 && row()}>
            {(tx) => (
              <FactLine
                name="linked"
                icon={<LineIcon name="link" />}
                testId="tx-linked-card"
                action={
                  locked() || !props.onUnlink
                    ? undefined
                    : {
                        label: props.unlinking ? TX_SHEET.unlinking : TX_SHEET.unlink,
                        testId: 'tx-unlink-btn',
                        busy: props.unlinking,
                        run: () => void props.onUnlink?.(tx()),
                      }
                }
              >
                {TX_SHEET.builtFrom(tx().source_count ?? 0)}
                <Show when={tx().transfer_date && tx().transfer_date !== tx().date}>
                  <span class={styles.later}>
                    {TX_SHEET.arrived({ date: formatDate(tx().transfer_date!) })}
                  </span>
                </Show>
              </FactLine>
            )}
          </Show>
          {/* A bank line this payment holds, where a linked transfer has Unlink. */}
          <For each={row()?.joined_lines ?? []}>
            {(line) => (
              <FactLine
                name={`joined-${String(line.source_id)}`}
                icon={<LineIcon name="link" />}
                testId="tx-joined-card"
                action={
                  locked() || !props.onSeparate
                    ? undefined
                    : {
                        label: props.separating ? TX_SHEET.separating : TX_SHEET.separate,
                        testId: 'tx-separate-btn',
                        busy: props.separating,
                        run: () => {
                          const tx = row()
                          if (tx) void props.onSeparate?.(tx, line.source_id)
                        },
                      }
                }
              >
                <span data-test-id="tx-joined-line">
                  {line.label}: {line.description}, {dayText(line.date)}
                </span>
              </FactLine>
            )}
          </For>
          <Show when={charge()}>
            {(payment) => (
              <LoanOfCharge
                chargeId={payment().id}
                profileId={payment().profile_id}
                onLoan={setPaysLoan}
              >
                {(loan) => (
                  <FactLine
                    name="loan"
                    label={loan.label}
                    icon={<LineIcon name="loan" />}
                    testId="tx-loan-row"
                  >
                    <a class={lineStyles.link} href={loan.href}>
                      {loan.name}
                    </a>
                  </FactLine>
                )}
              </LoanOfCharge>
            )}
          </Show>
        </LineForm>
      </FormDialog>
      <Show when={loanPick()} keyed>
        {(pick) => <LoanPaymentPick pick={pick} onClose={() => setLoanPick(null)} />}
      </Show>
    </>
  )
}

/**
 * TransactionDetailDrawer: flat 420px right slide-over on desktop and keyboard-aware bottom sheet
 * on mobile (<= 768px), matching AccountDetailDrawer 1:1. Handles Add, Edit, Copy/Duplicate, and
 * read-only inspection of foreign-profile or view-only entries.
 */
import { createEffect, createMemo, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { receiptPreview } from '../../../../shared/receiptFiles'
import ConfirmButton from '../../components/ConfirmButton'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import Toggle from '../../components/Toggle'
import { Writable } from '../../components/WriteGate'
import { accountTypeBadge } from '../../core/accountTypes'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { receiptsLocked } from '../../core/billingStore'
import { tagColour } from '../../core/categoryColour'
import { isImported, transactionDeleteLine } from '../../core/deleteDisclosure'
import { ORBIT_ADD_BUTTON_ID } from '../../core/orbitAdd'
import { readAmount } from '../../core/typedNumber'
import { useSheetViewport } from '../../core/visualViewport'
import { dayText } from '../../utils/dayText'
import { dialogFocus } from '../../utils/dialogFocus'
import { LoanPaymentAction } from '../loans/LoanPaymentAction'
import { chargeOfTransaction } from '../loans/loanPaymentCharges'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import { inLoanCategory } from '../transactionForm'
import { FORGIVEN_LOAN_LABEL } from './transactionGrouping'
import styles from './TransactionsRedesign.module.css'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { ReadState } from '../../components/Figure'
import type { Form } from '../../components/form'
import type { Category, Receipt, Tag, Transaction, TransactionType } from '../../types/models'
import type { TransactionFormValues } from '../transactionForm'

const CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'INR'] as const

export interface TransactionDetailDrawerProps {
  /** Where focus goes as the drawer shuts when its opener has gone (a deleted row's neighbour). */
  returnFocusTo?: () => HTMLElement | null
  mode: 'add' | 'edit' | 'copy' | 'readonly'
  transaction: Transaction | null
  /** The row a duplicate takes its values from. */
  copiedFrom?: Transaction | null
  readOnlyReason: string | null
  txForm: Form<TransactionFormValues>
  filteredCategories: Category[]
  categoriesRead: ReadState
  onRetryCategories: () => void
  people: Array<{ id: number; name: string }>
  formAccounts: Array<{ id: number; name: string; type: string }>
  accountsAreIn: boolean
  accountsFailed: boolean
  onRetryAccounts: () => void
  onCreateCashAccount: () => Promise<void>
  ownTags: Tag[]
  formTags: Tag[]
  onAddTag: (tag: Tag) => void
  onRemoveTag: (id: number) => void
  onAddTagByName: (input: HTMLInputElement) => Promise<void>
  reconciled: boolean
  onToggleReconciled: () => void
  existingReceipt: Receipt | null
  selectedFile: File | null
  receiptPreviewUrl: string | null
  onReceiptFileSelect: (event: Event) => void
  onViewReceipt: (tx: Transaction) => void
  onRemoveReceipt: () => Promise<void>
  showMore: boolean
  onToggleMore: () => void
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

export default function TransactionDetailDrawer(props: TransactionDetailDrawerProps) {
  useSheetViewport(() => true)

  let accountFieldRef: HTMLDivElement | undefined
  let categoryRef: HTMLSelectElement | undefined

  const isReadOnly = () => props.mode === 'readonly'
  const isEditing = () => props.mode === 'edit' && props.transaction !== null
  const currentType = () => props.txForm.values.type
  const [creatingPerson, setCreatingPerson] = createSignal(false)

  createEffect(
    on(
      () =>
        [props.mode, props.transaction?.id, currentType(), props.txForm.values.person_id] as const,
      ([mode, txId, type, personId], prev) => {
        if (!prev) return
        if (personId !== null || mode !== prev[0] || txId !== prev[1] || type !== prev[2]) {
          setCreatingPerson(false)
        }
      }
    )
  )

  const selectedCategory = createMemo(() => {
    const id = props.txForm.values.category_id
    if (id === null) return null
    return props.filteredCategories.find((c) => c.id === id) ?? null
  })

  const valuesFrom = () => props.transaction ?? props.copiedFrom ?? null

  /** The row's own category while the categories are not read: its name came with the row. */
  const ownCategory = createMemo(() => {
    const row = valuesFrom()
    const id = props.txForm.values.category_id
    if (!row || id === null || id !== row.category_id || selectedCategory()) return null
    return row.category_name ? { id, name: row.category_name } : null
  })

  const isLoanCategory = createMemo(() =>
    inLoanCategory(props.txForm.values, props.filteredCategories, valuesFrom())
  )

  const headingTitle = createMemo(() => {
    if (props.mode === 'add') return 'Add transaction'
    if (props.mode === 'copy') return 'Duplicate transaction'
    const desc = props.txForm.values.description.trim()
    return desc || 'Edit transaction'
  })

  const headingSub = createMemo(() => {
    const rawDate = props.txForm.values.date
    if (rawDate) return formatDate(rawDate, 'dayLong')
    return props.mode === 'add' ? 'New entry' : 'Transaction details'
  })

  const heroAmountLabel = createMemo(() => {
    const val = Math.abs(readAmount(props.txForm.values.amount) ?? 0)
    const cur = props.txForm.values.currency || getLocalCurrency()
    const formatted = formatCurrency(val, cur)
    if (currentType() === 'income') return `+${formatted}`
    if (currentType() === 'expense') return `-${formatted}`
    return formatted
  })

  const unpickedTags = createMemo(() =>
    props.ownTags.filter((tag) => !props.formTags.some((t) => t.id === tag.id))
  )

  const currentTag = (tag: Tag): Tag => props.ownTags.find((t) => t.id === tag.id) ?? tag

  const extraCurrency = createMemo(() => {
    const cur = props.txForm.values.currency
    return cur && !(CURRENCY_CODES as readonly string[]).includes(cur) ? cur : null
  })

  return (
    <div
      class={styles.overlay}
      data-test-id="tx-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, {
            onEscape: props.onClose,
            returnTo: () => props.returnFocusTo?.() ?? document.getElementById(ORBIT_ADD_BUTTON_ID),
          })
        }}
        class={styles.sheet}
        data-side-sheet=""
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-drawer-title"
        data-test-id="tx-detail-drawer"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerIdentity}>
            <h2 id="tx-drawer-title" class={styles.drawerTitle}>
              {headingTitle()}
            </h2>
            <div class={styles.drawerSub}>{headingSub()}</div>
          </div>
          <button
            type="button"
            class={styles.drawerClose}
            aria-label="Close transaction details"
            data-test-id="tx-drawer-close"
            onClick={() => {
              props.onClose()
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <div class={styles.drawerBody}>
          <div class={styles.drawerHero}>
            <div
              class={styles.drawerHeroAmount}
              classList={{
                [styles.toneIncome]: currentType() === 'income',
                [styles.toneExpense]: currentType() === 'expense',
                [styles.toneTransfer]: currentType() === 'transfer',
              }}
              data-test-id="tx-drawer-hero-amount"
            >
              {heroAmountLabel()}
            </div>

            <div
              class={styles.segType}
              role="group"
              aria-label="Transaction type"
              data-test-id="tx-type-selector"
            >
              <button
                type="button"
                class={styles.segBtn}
                classList={{ [styles.segBtnActive]: currentType() === 'expense' }}
                aria-pressed={currentType() === 'expense'}
                disabled={isReadOnly()}
                data-test-id="tx-type-expense"
                onClick={() => {
                  props.onChooseType('expense')
                }}
              >
                Expense
              </button>
              <button
                type="button"
                class={styles.segBtn}
                classList={{ [styles.segBtnActive]: currentType() === 'income' }}
                aria-pressed={currentType() === 'income'}
                disabled={isReadOnly()}
                data-test-id="tx-type-income"
                onClick={() => {
                  props.onChooseType('income')
                }}
              >
                Income
              </button>
              <button
                type="button"
                class={styles.segBtn}
                classList={{ [styles.segBtnActive]: currentType() === 'transfer' }}
                aria-pressed={currentType() === 'transfer'}
                disabled={isReadOnly()}
                data-test-id="tx-type-transfer"
                onClick={() => {
                  props.onChooseType('transfer')
                }}
              >
                Transfer
              </button>
            </div>
          </div>

          <Show when={isReadOnly() && props.readOnlyReason}>
            {(reason) => (
              <div class={styles.readOnlyNotice} role="status" data-test-id="tx-readonly-notice">
                {reason()}
              </div>
            )}
          </Show>

          <Show
            when={
              props.transaction &&
              (props.transaction.source_count ?? 0) >= 2 &&
              (props.mode === 'edit' || props.mode === 'readonly')
                ? props.transaction
                : null
            }
          >
            {(linkedTx) => (
              <div class={styles.linkedCard} data-test-id="tx-linked-card">
                <div class={styles.linkedCopy}>
                  <span class={styles.linkedTitle}>
                    Built from {linkedTx().source_count} imported rows
                  </span>
                  <Show
                    when={linkedTx().transfer_date && linkedTx().transfer_date !== linkedTx().date}
                  >
                    <span class={styles.linkedHint}>
                      Arrived on {formatDate(linkedTx().transfer_date!)}.
                    </span>
                  </Show>
                </div>
                <Show when={!isReadOnly() && props.onUnlink}>
                  <Writable>
                    <button
                      type="button"
                      class={`${shell.btnSecondary} ${styles.unlinkBtn}`}
                      disabled={props.unlinking}
                      data-test-id="tx-unlink-btn"
                      onClick={() => {
                        void props.onUnlink?.(linkedTx())
                      }}
                    >
                      {props.unlinking ? 'Unlinking...' : 'Unlink'}
                    </button>
                  </Writable>
                </Show>
              </div>
            )}
          </Show>

          {/* A bank line this payment holds, where a linked transfer has Unlink. */}
          <Show
            when={
              props.transaction &&
              (props.mode === 'edit' || props.mode === 'readonly') &&
              (props.transaction.joined_lines?.length ?? 0) > 0
                ? props.transaction
                : null
            }
          >
            {(joinedTx) => (
              <For each={joinedTx().joined_lines}>
                {(line) => (
                  <div class={styles.linkedCard} data-test-id="tx-joined-card">
                    <div class={styles.linkedCopy}>
                      <span class={styles.linkedTitle} data-test-id="tx-joined-line">
                        {line.label}: {line.description}, {dayText(line.date)}
                      </span>
                    </div>
                    <Show when={!isReadOnly() && props.onSeparate}>
                      <Writable>
                        <button
                          type="button"
                          class={`${shell.btnSecondary} ${styles.unlinkBtn}`}
                          disabled={props.separating}
                          data-test-id="tx-separate-btn"
                          onClick={() => {
                            void props.onSeparate?.(joinedTx(), line.source_id)
                          }}
                        >
                          {props.separating ? 'Separating...' : 'Separate'}
                        </button>
                      </Writable>
                    </Show>
                  </div>
                )}
              </For>
            )}
          </Show>

          <form id="tx-drawer-form" class={styles.drawerForm} {...props.txForm.attrs}>
            <FormNotice form={props.txForm} testId="tx-form-notice" />

            <Field
              form={props.txForm}
              name="description"
              label="Description"
              class={styles.fieldGroup}
              labelClass={styles.fieldLabel}
            >
              {(control) => (
                <input
                  {...control}
                  type="text"
                  class={styles.fieldControl}
                  data-test-id="tx-description"
                  placeholder="Merchant or short note"
                  disabled={isReadOnly()}
                  value={props.txForm.values.description}
                  onInput={(e) => props.txForm.set('description', e.currentTarget.value)}
                  required
                />
              )}
            </Field>

            <div class={styles.fieldGrid2}>
              <Field
                form={props.txForm}
                name="amount"
                label="Amount"
                info="How much money moved, as a positive number. The Type sets the direction: expense subtracts from the account, income adds to it."
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputmode="decimal"
                    autocomplete="off"
                    class={styles.fieldControl}
                    data-test-id="tx-amount"
                    placeholder="0.00"
                    disabled={isReadOnly()}
                    value={props.txForm.values.amount}
                    onInput={(e) => props.txForm.set('amount', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>

              <Field
                form={props.txForm}
                name="date"
                label="Date"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={styles.fieldControl}
                    data-test-id="tx-date"
                    disabled={isReadOnly()}
                    value={props.txForm.values.date}
                    onInput={(e) => props.txForm.set('date', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
            </div>

            <Show
              when={currentType() !== 'transfer'}
              fallback={
                <Field
                  form={props.txForm}
                  name="transfer_account_id"
                  label="To account"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.fieldControl}
                      data-test-id="tx-transfer-account"
                      disabled={isReadOnly()}
                      value={props.txForm.values.transfer_account_id ?? ''}
                      onInput={(e) => {
                        const val = e.currentTarget.value
                        props.txForm.set('transfer_account_id', val ? parseInt(val, 10) : null)
                      }}
                    >
                      <option value="">Select destination...</option>
                      <For each={props.formAccounts}>
                        {(acct) => (
                          <option
                            value={String(acct.id)}
                            selected={acct.id === props.txForm.values.transfer_account_id}
                          >
                            {acct.name}
                          </option>
                        )}
                      </For>
                    </select>
                  )}
                </Field>
              }
            >
              <Field
                form={props.txForm}
                name="category_id"
                label="Category"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <>
                    <select
                      {...control}
                      ref={categoryRef}
                      class={styles.fieldControl}
                      data-test-id="tx-category"
                      disabled={isReadOnly()}
                      value={props.txForm.values.category_id ?? ''}
                      onChange={(e) => {
                        const val = e.currentTarget.value
                        const nextId = val !== '' ? parseInt(val, 10) : null
                        props.txForm.set('category_id', nextId)
                        const nextCat =
                          nextId !== null
                            ? props.filteredCategories.find((c) => c.id === nextId)
                            : undefined
                        if (nextCat?.holds_loans) {
                          if (!props.txForm.values.loan_role) {
                            props.txForm.set(
                              'loan_role',
                              currentType() === 'income' ? 'borrowed' : 'lent'
                            )
                          }
                        } else {
                          setCreatingPerson(false)
                          props.txForm.set('person_id', null)
                          props.txForm.set('person_name', '')
                          props.txForm.set('loan_role', null)
                        }
                      }}
                    >
                      <option value="">
                        {props.categoriesRead === 'waiting'
                          ? 'Loading categories...'
                          : 'Uncategorized'}
                      </option>
                      <Show when={ownCategory()}>
                        {(own) => (
                          <option value={own().id} selected>
                            {own().name}
                          </option>
                        )}
                      </Show>
                      <For each={props.filteredCategories}>
                        {(cat) => (
                          <option
                            value={cat.id}
                            selected={cat.id === props.txForm.values.category_id}
                          >
                            {cat.name}
                          </option>
                        )}
                      </For>
                    </select>
                    <Show when={props.categoriesRead === 'failed'}>
                      <DidNotLoad
                        testId="tx-categories"
                        onRetry={props.onRetryCategories}
                        focusTarget={() => categoryRef}
                      >
                        Your categories didn't load.
                      </DidNotLoad>
                    </Show>
                  </>
                )}
              </Field>

              <Show when={isLoanCategory()}>
                <div class={styles.fieldGrid2} data-test-id="tx-loan-fields">
                  <Field
                    form={props.txForm}
                    name="person_id"
                    label="Person"
                    class={styles.fieldGroup}
                    labelClass={styles.fieldLabel}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={styles.fieldControl}
                        data-test-id="tx-person"
                        disabled={isReadOnly()}
                        value={
                          creatingPerson()
                            ? '__new__'
                            : props.txForm.values.person_id !== null
                              ? String(props.txForm.values.person_id)
                              : ''
                        }
                        onChange={(e) => {
                          const raw = e.currentTarget.value
                          if (raw === '__new__') {
                            setCreatingPerson(true)
                            props.txForm.set('person_id', null)
                          } else {
                            setCreatingPerson(false)
                            props.txForm.set('person_name', '')
                            props.txForm.set('person_id', raw ? parseInt(raw, 10) : null)
                          }
                        }}
                      >
                        <option value="">Not named yet</option>
                        <For each={props.people}>
                          {(person) => (
                            <option
                              value={String(person.id)}
                              selected={
                                !creatingPerson() && person.id === props.txForm.values.person_id
                              }
                            >
                              {person.name}
                            </option>
                          )}
                        </For>
                        <option value="__new__">+ New person...</option>
                      </select>
                    )}
                  </Field>

                  <Field
                    form={props.txForm}
                    name="loan_role"
                    label="Loan role"
                    class={styles.fieldGroup}
                    labelClass={styles.fieldLabel}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={styles.fieldControl}
                        data-test-id="tx-loan-role"
                        disabled={isReadOnly()}
                        value={props.txForm.values.loan_role ?? ''}
                        onChange={(e) => {
                          const raw = e.currentTarget.value
                          props.txForm.set('loan_role', raw ? (raw as LoanRole) : null)
                        }}
                      >
                        <option value="">Not set</option>
                        <Show when={currentType() === 'expense'}>
                          <option value="lent" selected={props.txForm.values.loan_role === 'lent'}>
                            Lent (they owe you)
                          </option>
                        </Show>
                        <Show when={currentType() === 'income'}>
                          <option
                            value="borrowed"
                            selected={props.txForm.values.loan_role === 'borrowed'}
                          >
                            Borrowed (you owe them)
                          </option>
                        </Show>
                        <option value="repaid">Repaid</option>
                      </select>
                    )}
                  </Field>
                </div>

                <Show when={creatingPerson() && !isReadOnly()}>
                  <div class={styles.fieldGroup}>
                    <label class={styles.fieldLabel} for="tx-person-new-name">
                      New person name
                    </label>
                    <input
                      id="tx-person-new-name"
                      type="text"
                      class={styles.fieldControl}
                      data-test-id="tx-person-new-input"
                      placeholder="e.g. Ana"
                      value={props.txForm.values.person_name}
                      onInput={(e) => props.txForm.set('person_name', e.currentTarget.value)}
                    />
                  </div>
                </Show>
              </Show>
            </Show>

            <Show
              when={
                props.mode !== 'add' &&
                props.mode !== 'copy' &&
                (props.transaction?.forgives_person_id ?? null) !== null
              }
              fallback={
                <div ref={accountFieldRef} tabindex="-1">
                  <Field
                    form={props.txForm}
                    name="account_id"
                    group={props.formAccounts.length === 0}
                    label={currentType() === 'transfer' ? 'From account' : 'Account'}
                    class={styles.fieldGroup}
                    labelClass={styles.fieldLabel}
                  >
                    {(control) => (
                      <Show
                        when={props.formAccounts.length > 0}
                        fallback={
                          <div {...control}>
                            <Switch
                              fallback={
                                <select
                                  class={styles.fieldControl}
                                  data-test-id="tx-account-loading"
                                  disabled
                                >
                                  <option>Loading accounts...</option>
                                </select>
                              }
                            >
                              <Match when={props.accountsFailed}>
                                <DidNotLoad
                                  testId="tx-accounts"
                                  onRetry={props.onRetryAccounts}
                                  focusTarget={() => accountFieldRef}
                                >
                                  Your accounts didn't load.
                                </DidNotLoad>
                              </Match>
                              <Match when={props.accountsAreIn}>
                                <div class={styles.inlineActionRow}>
                                  <span class={styles.inlineHint}>No accounts yet.</span>
                                  <Show when={!isReadOnly()}>
                                    <button
                                      type="button"
                                      class={shell.btnPrimary}
                                      data-test-id="tx-create-cash-account"
                                      onClick={() => {
                                        void props.onCreateCashAccount()
                                      }}
                                    >
                                      Create a "Cash" account
                                    </button>
                                  </Show>
                                </div>
                              </Match>
                            </Switch>
                          </div>
                        }
                      >
                        <select
                          {...control}
                          class={styles.fieldControl}
                          data-test-id="tx-account"
                          disabled={isReadOnly()}
                          value={props.txForm.values.account_id ?? ''}
                          onInput={(e) => {
                            const val = e.currentTarget.value
                            props.txForm.set('account_id', val ? parseInt(val, 10) : null)
                          }}
                        >
                          <option value="">Select account...</option>
                          <For each={props.formAccounts}>
                            {(acct) => (
                              <option
                                value={String(acct.id)}
                                selected={acct.id === props.txForm.values.account_id}
                              >
                                {acct.name} ({accountTypeBadge(acct.type)})
                              </option>
                            )}
                          </For>
                        </select>
                      </Show>
                    )}
                  </Field>
                </div>
              }
            >
              {/* A forgive row is on no account and is kept off one: no picker to refuse later. */}
              <div class={styles.fieldGroup}>
                <span class={styles.fieldLabel}>Account</span>
                <span data-test-id="tx-account-forgiven">{FORGIVEN_LOAN_LABEL}</span>
              </div>
            </Show>

            {/* Tags */}
            <div class={styles.fieldGroup}>
              <span class={styles.fieldLabel}>Tags</span>
              <Show when={props.formTags.length > 0}>
                <div class={styles.tagChipsWrap} data-test-id="tx-tag-chips">
                  <For each={props.formTags}>
                    {(tag) => (
                      <span class={styles.chip} data-test-id="tx-tag-chip">
                        <span
                          class={styles.tagDotSm}
                          style={{ background: tagColour(currentTag(tag).color) }}
                          aria-hidden="true"
                        />
                        {currentTag(tag).name}
                        <Show when={!isReadOnly()}>
                          <button
                            type="button"
                            class={styles.chipRemove}
                            aria-label={`Remove tag ${currentTag(tag).name}`}
                            onClick={() => {
                              props.onRemoveTag(tag.id)
                            }}
                          >
                            <svg
                              width="12"
                              height="12"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path d="M6 18L18 6M6 6l12 12" stroke-linecap="round" />
                            </svg>
                          </button>
                        </Show>
                      </span>
                    )}
                  </For>
                </div>
              </Show>
              <Show when={!isReadOnly() && unpickedTags().length > 0}>
                <div class={styles.tagChipsWrap} data-test-id="tx-tag-options">
                  <For each={unpickedTags()}>
                    {(tag) => (
                      <button
                        type="button"
                        class={styles.tagOptionBtn}
                        aria-label={`Add tag ${tag.name}`}
                        onClick={() => {
                          props.onAddTag(tag)
                        }}
                      >
                        <svg
                          width="11"
                          height="11"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M12 5v14M5 12h14" stroke-linecap="round" />
                        </svg>
                        {tag.name}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <Show when={!isReadOnly()}>
                <input
                  type="text"
                  class={styles.fieldControl}
                  data-test-id="tx-tag-new-input"
                  aria-label="Add a tag"
                  placeholder="Type tag name, press Enter..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void props.onAddTagByName(e.currentTarget)
                    }
                  }}
                />
              </Show>
            </div>

            {/* Notes */}
            <Field
              form={props.txForm}
              name="notes"
              label="Notes"
              class={styles.fieldGroup}
              labelClass={styles.fieldLabel}
            >
              {(control) => (
                <textarea
                  {...control}
                  class={styles.fieldControl}
                  data-test-id="tx-notes"
                  rows="2"
                  placeholder="Optional reference or context"
                  disabled={isReadOnly()}
                  value={props.txForm.values.notes}
                  onInput={(e) => props.txForm.set('notes', e.currentTarget.value)}
                />
              )}
            </Field>

            {/* Reconciled switch */}
            <div class={styles.toggleRow}>
              <div class={styles.toggleCopy}>
                <span class={styles.toggleTitle}>Reconciled</span>
                <span class={styles.toggleHint}>Matched against your bank statement</span>
              </div>
              <Toggle
                checked={props.reconciled}
                aria-label="Toggle reconciled status"
                data-test-id="tx-reconciled-switch"
                disabled={isReadOnly()}
                onChange={() => {
                  props.onToggleReconciled()
                }}
              />
            </div>

            {/* Receipt */}
            <div class={styles.fieldGroup}>
              <span class={styles.fieldLabel}>Receipt</span>
              <div class={styles.receiptBox}>
                <Show when={props.receiptPreviewUrl}>
                  {(url) => (
                    <>
                      <Show
                        when={
                          receiptPreview(
                            props.selectedFile?.type || props.existingReceipt?.file_type
                          ) === 'image'
                        }
                      >
                        <img src={url()} alt="Receipt preview" class={styles.receiptThumb} />
                      </Show>
                      <div class={styles.receiptRow}>
                        <span class={styles.receiptName}>
                          <svg
                            width="14"
                            height="14"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"
                            />
                          </svg>
                          {props.selectedFile?.name ||
                            props.existingReceipt?.original_name ||
                            'Attached receipt'}
                        </span>
                        <div class={styles.receiptActionBtns}>
                          <Show when={props.existingReceipt && props.transaction}>
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              onClick={() => {
                                if (props.transaction) props.onViewReceipt(props.transaction)
                              }}
                            >
                              View
                            </button>
                          </Show>
                          <Show when={!isReadOnly()}>
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              onClick={() => {
                                void props.onRemoveReceipt()
                              }}
                            >
                              Remove
                            </button>
                          </Show>
                        </div>
                      </div>
                    </>
                  )}
                </Show>

                <Show when={!isReadOnly()}>
                  <Show
                    when={!receiptsLocked()}
                    fallback={
                      <a
                        class={styles.receiptUploadLabel}
                        href="#settings"
                        data-test-id="tx-receipt-locked"
                      >
                        Receipts require Premium. Upgrade in Settings
                      </a>
                    }
                  >
                    <label
                      class={styles.receiptUploadLabel}
                      for="tx-drawer-receipt-file"
                      data-test-id="tx-receipt-label"
                    >
                      <svg
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                        />
                      </svg>
                      {props.receiptPreviewUrl ? 'Replace receipt' : 'Upload receipt'}
                    </label>
                    <input
                      id="tx-drawer-receipt-file"
                      type="file"
                      class={styles.receiptFileInput}
                      accept="image/*,.pdf"
                      onChange={(e) => {
                        props.onReceiptFileSelect(e)
                      }}
                    />
                  </Show>
                </Show>
              </div>
            </div>

            {/* A saved expense the bank took for a loan: bind it to the loan (loanPaymentBinding.ts),
                in the transaction's own profile. Its category stays as it is. */}
            <Show when={isEditing() && props.transaction}>
              {(tx) => (
                <Writable profileId={tx().profile_id}>
                  <div class={styles.loanPaymentRow}>
                    <LoanPaymentAction
                      holdPlace
                      testId="tx-loan-payment"
                      pick={() => {
                        const charge = chargeOfTransaction(tx())
                        return charge ? { charge, others: [] } : null
                      }}
                    />
                  </div>
                </Writable>
              )}
            </Show>

            {/* Currency / FX and Counterparty details */}
            <button
              type="button"
              class={styles.moreToggle}
              data-test-id="tx-advanced-toggle"
              aria-expanded={props.showMore}
              onClick={() => {
                props.onToggleMore()
              }}
            >
              <svg
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
                class={styles.moreChevron}
                classList={{ [styles.moreChevronOpen]: props.showMore }}
                aria-hidden="true"
              >
                <path d="M9 18l6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              {props.showMore ? 'Hide currency and counterparties' : 'Currency and counterparties'}
            </button>

            <Show when={props.showMore}>
              <div class={styles.fieldGrid2}>
                <Field
                  form={props.txForm}
                  name="currency"
                  label="Currency"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.fieldControl}
                      data-test-id="tx-currency"
                      disabled={isReadOnly()}
                      value={props.txForm.values.currency}
                      onInput={(e) => props.txForm.set('currency', e.currentTarget.value)}
                    >
                      <For each={CURRENCY_CODES}>
                        {(code) => (
                          <option value={code} selected={code === props.txForm.values.currency}>
                            {code}
                          </option>
                        )}
                      </For>
                      <Show when={extraCurrency()}>
                        {(code) => (
                          <option value={code()} selected={code() === props.txForm.values.currency}>
                            {code()}
                          </option>
                        )}
                      </Show>
                    </select>
                  )}
                </Field>

                <Field
                  form={props.txForm}
                  name="exchange_rate"
                  label="Exchange rate"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      class={styles.fieldControl}
                      data-test-id="tx-exchange-rate"
                      disabled={isReadOnly()}
                      value={props.txForm.values.exchange_rate}
                      onInput={(e) => props.txForm.set('exchange_rate', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </div>

              <Field
                form={props.txForm}
                name="amount_local"
                label={`Amount in ${getLocalCurrency()}`}
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputmode="decimal"
                    autocomplete="off"
                    class={styles.fieldControl}
                    data-test-id="tx-amount-local"
                    placeholder="Leave blank if already in base currency"
                    disabled={isReadOnly()}
                    value={props.txForm.values.amount_local}
                    onInput={(e) => props.txForm.set('amount_local', e.currentTarget.value)}
                  />
                )}
              </Field>

              <div class={styles.fieldGrid2}>
                <Field
                  form={props.txForm}
                  name="beneficiary"
                  label="Beneficiary"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      class={styles.fieldControl}
                      data-test-id="tx-beneficiary"
                      placeholder="Who you paid"
                      disabled={isReadOnly()}
                      value={props.txForm.values.beneficiary}
                      onInput={(e) => props.txForm.set('beneficiary', e.currentTarget.value)}
                    />
                  )}
                </Field>

                <Field
                  form={props.txForm}
                  name="payor"
                  label="Payor"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      class={styles.fieldControl}
                      data-test-id="tx-payor"
                      placeholder="Who paid you"
                      disabled={isReadOnly()}
                      value={props.txForm.values.payor}
                      onInput={(e) => props.txForm.set('payor', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </div>
            </Show>
          </form>
        </div>

        {/* Pinned footer outside <form> so ConfirmButton and secondary buttons never submit */}
        <div class={styles.drawerFooter}>
          <Show
            when={!isReadOnly()}
            fallback={
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="tx-cancel-btn"
                onClick={() => {
                  props.onClose()
                }}
              >
                Close
              </button>
            }
          >
            <div class={styles.drawerFooterGroup}>
              <Show
                when={isEditing() && props.transaction}
                fallback={
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="tx-cancel-btn"
                    onClick={() => {
                      props.onClose()
                    }}
                  >
                    Cancel
                  </button>
                }
              >
                <Writable>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="tx-duplicate-btn"
                    onClick={() => {
                      if (props.transaction) props.onDuplicate(props.transaction)
                    }}
                  >
                    Duplicate
                  </button>
                  <ConfirmButton
                    class={styles.dangerBtn}
                    data-test-id="tx-delete-btn"
                    aria-label={`Delete ${props.transaction!.description || 'transaction'}`}
                    title={`Delete transaction "${props.transaction!.description}"?`}
                    message={transactionDeleteLine(1, isImported(props.transaction!) ? 1 : 0)}
                    label="Delete"
                    onConfirm={() => props.onDelete(props.transaction!)}
                  />
                </Writable>
              </Show>
            </div>

            <Writable>
              <SubmitButton
                form="tx-drawer-form"
                class={shell.btnPrimary}
                data-test-id="tx-save-btn"
                busy={props.txForm.submitting()}
              >
                {isEditing() ? 'Save changes' : 'Save transaction'}
              </SubmitButton>
            </Writable>
          </Show>
        </div>
      </div>
    </div>
  )
}

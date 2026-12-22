/**
 * The bill and subscription editor: the Add or Edit dialog and the Add Category dialog its
 * "+ Add category" link opens. The Bills page opens it to add or edit, and the Dashboard's Upcoming
 * card opens it on a row to edit that bill. Each owner keeps the form (createBillForm), the
 * category form and whether each dialog is open; this component draws them.
 *
 * Editing a bill whose latest payment this app recorded, the dialog says when it was paid and
 * offers Mark unpaid, which undoes that payment (billPayment.ts): the later way back from Mark
 * paid, after its toast has gone. Not on a profile the person may not change.
 *
 * The bill can be another profile's: with several profiles selected, the lists that open it show
 * every selected profile's bills. The dialog then says whose it is, reads it there, and its save
 * and Mark unpaid go there (`profileId`), never to the active profile.
 */
import { createResource, createSignal, For, lazy, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import ToggleField from '../../components/ToggleField'
import { answered } from '../../core/answered'
import { apiGet, apiPost, formatDate } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { entityVersion, invalidateEntity } from '../../core/dataVersions'
import { rowIsReadOnly } from '../../core/profileAccess'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { farDateWarning } from '../billDue'
import { hasUndoablePayment, undoBillPayment } from '../billPayment'
import { createFreeAlternatives } from '../freeAlternatives/createFreeAlternatives'
import FreeAlternativesInSheet from '../freeAlternatives/FreeAlternativesInSheet'
import FreeAlternativesRow from '../freeAlternatives/FreeAlternativesRow'
import { LoanLazyPart } from '../loans/LoanLazyPart'
import loanStyles from '../loans/LoanPayment.module.css'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import { payeeWordsOff, payeeWordsOffLine } from './PayeeWordsOff'
import type { BillForm, BillKind } from '../billForm'
import type { BillPaymentFields } from '../billPayment'
import type { CategoryForm, CategoryFormValues } from '../categoryForm'
import type { SubscriptionInSheet } from '../freeAlternatives/createFreeAlternatives'

/** A category the dialog's select offers. */
export interface BillEditorCategory {
  id: number
  name: string
}

export interface BillEditorDialogProps {
  /** Whether the bill dialog is open. */
  open: boolean
  form: BillForm
  /** True when the dialog edits a saved bill, false when it adds one. */
  editing: boolean
  /** The categories the Category select offers. */
  categories: readonly BillEditorCategory[]
  onClose: () => void
  categoryForm: CategoryForm
  /** Whether the Add Category dialog is open. */
  categoryOpen: boolean
  /** The "+ Add category" link: open the Add Category dialog. */
  onAddCategory: () => void
  onCloseCategory: () => void
  /** The saved bill an edit opened, read for its latest payment. Omit when adding. */
  billId?: number | null
  /** The profile that owns the bill an edit opened: where it is read and its changes go. */
  profileId?: number | null
  /** Say whose bill it is: the person has more than one profile in view. */
  showOwner?: boolean
  /**
   * The subscription as saved, for its free alternatives. The Dashboard's editor passes it; on
   * Bills the drawer the editor opens from has them already.
   */
  subscription?: SubscriptionInSheet | null
}

type BillPayment = BillPaymentFields & {
  id: number
  name: string
  payee_pattern?: string | null
  payee_words_inert?: boolean | number | null
}

/** The saved bill as GET /api/bills/:id answers it, as far as a loan payment reads it. */
type SavedBill = BillPayment & {
  amount: number
  due_date?: string | null
  day_of_month?: number | null
  account_id?: number | null
  payee_pattern?: string | null
  loan_id?: number | null
}

// The loan payment row, on demand: the editor's chunk names none of the loan payment code. Its
// chunk comes with the install (SHELL_CHUNKS); one that does not load draws nothing (LoanLazyPart).
const BillEditorLoanRow = lazy(() => import('../loans/BillEditorLoanRow'))

export default function BillEditorDialog(props: BillEditorDialogProps) {
  useSheetViewport(() => props.open || props.categoryOpen)

  // The bill as saved, for its latest payment: read when an edit opens, and again after any bills
  // write (an undo here, a payment elsewhere), in the profile that owns it, where a save goes.
  const [saved] = createResource(
    () =>
      props.open &&
      props.editing &&
      typeof props.billId === 'number' &&
      !rowIsReadOnly(props.profileId)
        ? `${props.billId}|${props.profileId ?? ''}|${entityVersion('bills')}`
        : false,
    async () =>
      apiGet<SavedBill>(`/api/bills/${props.billId}`, 'active', {
        profileId: props.profileId,
      }).catch(() => null)
  )
  /** The saved bill so far, without suspending the page behind the editor (core/answered.ts). */
  const readBill = () => answered(saved)
  const payment = () => {
    const bill = readBill()
    return bill && bill.id === props.billId && hasUndoablePayment(bill) && bill.last_paid_date
      ? bill
      : null
  }
  /** The saved bill an edit opened, in a profile the person may change. */
  const savedBill = () => {
    const bill = readBill()
    return bill && bill.id === props.billId && typeof props.profileId === 'number' ? bill : null
  }
  const alternatives = createFreeAlternatives(() => props.subscription ?? null)
  const [undoing, setUndoing] = createSignal(false)
  const markUnpaid = async (bill: BillPayment) => {
    if (undoing() || rowIsReadOnly(props.profileId)) return
    setUndoing(true)
    try {
      await undoBillPayment({ id: bill.id, name: bill.name, profile_id: props.profileId })
    } finally {
      setUndoing(false)
    }
  }
  /**
   * The payee words the saved bill goes by, learned from a charge linked to it or from the
   * subscription scan's "Link to": only charges with these words pay it. Forgetting them lets
   * its name find its charges again, and undoes a link that taught it the wrong payee, with the
   * payments the matcher made from those words.
   */
  const learned = () => {
    const bill = readBill()
    const words = bill && bill.id === props.billId ? (bill.payee_pattern ?? '').trim() : ''
    return words === '' ? null : words
  }
  const [forgetting, setForgetting] = createSignal(false)
  const [forgetError, setForgetError] = createSignal<string | null>(null)
  const forgetPayee = async () => {
    if (forgetting() || rowIsReadOnly(props.profileId) || typeof props.billId !== 'number') return
    setForgetting(true)
    setForgetError(null)
    try {
      // The runtime takes back, with the words, the payments only they made (forget-payee).
      await apiPost(
        `/api/bills/${String(props.billId)}/forget-payee`,
        {},
        { profileId: props.profileId }
      )
      invalidateEntity('bills')
    } catch (err) {
      const words = err instanceof ApiError && err.status !== 0 ? err.message : ''
      setForgetError(words || "Couldn't forget the payee. Try again.")
    } finally {
      setForgetting(false)
    }
  }
  /** A date more than one period ahead is questioned under the field (billDue.ts), not refused. */
  const dateWarning = () =>
    farDateWarning(props.form.values.due_date, props.form.values.frequency, props.form.values.type)

  return (
    <>
      {/* Add / Edit Bill or Subscription Modal (exact field & validation parity via createBillForm) */}
      <Show when={props.open}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) props.onClose()
          }}
        >
          <div
            ref={(el) => {
              alternatives.holdSheet(el)
              dialogFocus(el, {
                onEscape: () => {
                  if (alternatives.shown()) alternatives.back()
                  else props.onClose()
                },
              })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby={alternatives.labelledBy('bill-modal-heading')}
            data-test-id="bill-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <FreeAlternativesInSheet
              alternatives={alternatives}
              name={props.subscription?.name ?? ''}
              onClose={props.onClose}
            >
              <div class={shell.modalHeader}>
                <div class={styles.modalTitleGroup}>
                  <h2
                    id="bill-modal-heading"
                    class={shell.modalTitle}
                    data-test-id="bill-modal-title"
                  >
                    {props.editing ? 'Edit' : 'Add'}{' '}
                    {props.form.values.type === 'subscription' ? 'Subscription' : 'Bill'}
                  </h2>
                  <Show when={props.editing && props.showOwner}>
                    <ProfileOwnerBadge profileId={props.profileId} testId="bill-modal-owner" />
                  </Show>
                </div>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close bill dialog"
                  onClick={props.onClose}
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
              <form class={shell.formGrid} {...props.form.attrs}>
                <FormNotice form={props.form} testId="bill-form-notice" />
                <Field
                  form={props.form}
                  name="name"
                  label="Name"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      class={shell.textInput}
                      data-test-id="bill-form-name"
                      placeholder="e.g., Rent, Electricity, Spotify"
                      value={props.form.values.name}
                      onInput={(e) => props.form.set('name', e.currentTarget.value)}
                      required
                    />
                  )}
                </Field>
                <div class={shell.formTwoCol}>
                  <Field
                    form={props.form}
                    name="amount"
                    label="Amount"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="text"
                        inputMode="decimal"
                        class={shell.textInput}
                        data-test-id="bill-form-amount"
                        placeholder="50.00"
                        value={props.form.values.amount}
                        onInput={(e) => props.form.set('amount', e.currentTarget.value)}
                        required
                      />
                    )}
                  </Field>
                  <Field
                    form={props.form}
                    name="due_date"
                    label="Due Date"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                    hint={dateWarning() ?? undefined}
                    hintClass={styles.dateWarning}
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="date"
                        class={shell.textInput}
                        data-test-id="bill-form-date"
                        value={props.form.values.due_date}
                        onInput={(e) => props.form.set('due_date', e.currentTarget.value)}
                        required
                      />
                    )}
                  </Field>
                </div>
                <Field
                  form={props.form}
                  name="category_id"
                  label="Category"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <>
                      <select
                        {...control}
                        class={`${shell.ctrlSelect} ${styles.formSelect}`}
                        data-test-id="bill-form-category"
                        value={props.form.values.category_id}
                        onInput={(e) => props.form.set('category_id', e.currentTarget.value)}
                      >
                        <option value="">No category</option>
                        <For each={props.categories}>
                          {(cat) => (
                            <option
                              value={String(cat.id)}
                              selected={String(cat.id) === props.form.values.category_id}
                            >
                              {cat.name}
                            </option>
                          )}
                        </For>
                      </select>
                      <button type="button" class={shell.inlineLink} onClick={props.onAddCategory}>
                        + Add category
                      </button>
                    </>
                  )}
                </Field>
                <div class={shell.formTwoCol}>
                  <Field
                    form={props.form}
                    name="frequency"
                    label="Frequency"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={`${shell.ctrlSelect} ${styles.formSelect}`}
                        data-test-id="bill-form-frequency"
                        value={props.form.values.frequency}
                        onInput={(e) => props.form.set('frequency', e.currentTarget.value)}
                      >
                        <option value="monthly">Monthly</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Biweekly</option>
                        <option value="yearly">Yearly</option>
                      </select>
                    )}
                  </Field>
                  <Field
                    form={props.form}
                    name="type"
                    label="Type"
                    class={styles.formGroup}
                    labelClass={styles.formLabel}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={`${shell.ctrlSelect} ${styles.formSelect}`}
                        data-test-id="bill-form-type"
                        value={props.form.values.type}
                        onInput={(e) => props.form.set('type', e.currentTarget.value as BillKind)}
                      >
                        <option value="bill">Regular Bill</option>
                        <option value="subscription">Subscription</option>
                      </select>
                    )}
                  </Field>
                </div>
                <FreeAlternativesRow alternatives={alternatives} />
                <div class={styles.formGroup}>
                  <ToggleField
                    title="Autopay"
                    description="The app records the payment on its due date. On an account you import, your bank's line is the payment instead."
                    checked={() => props.form.values.autopay}
                    onChange={(v) => props.form.set('autopay', v)}
                  />
                </div>
                <Show when={payment()}>
                  {(bill) => (
                    <div class={styles.editorPayment} data-test-id="bill-editor-payment">
                      <span>Paid {formatDate(bill().last_paid_date!)}</span>
                      <button
                        type="button"
                        class={`${shell.btnSecondary} ${styles.editorPaymentBtn}`}
                        data-test-id="bill-editor-mark-unpaid"
                        disabled={undoing()}
                        onClick={() => void markUnpaid(bill())}
                      >
                        {undoing() ? 'Undoing...' : 'Mark unpaid'}
                      </button>
                    </div>
                  )}
                </Show>
                <Show when={learned()}>
                  {(words) => (
                    <div class={styles.editorPayment} data-test-id="bill-editor-payee">
                      <span>
                        {readBill() && payeeWordsOff(readBill()!)
                          ? payeeWordsOffLine(words())
                          : `Charges that say "${words()}" pay this bill`}
                      </span>
                      <button
                        type="button"
                        class={`${shell.btnSecondary} ${styles.editorPaymentBtn}`}
                        data-test-id="bill-editor-forget-payee"
                        disabled={forgetting() || rowIsReadOnly(props.profileId)}
                        onClick={() => void forgetPayee()}
                      >
                        {forgetting() ? 'Forgetting...' : 'Forget payee'}
                      </button>
                    </div>
                  )}
                </Show>
                <Show when={forgetError()}>
                  <p
                    class={styles.editorPayeeError}
                    role="alert"
                    data-test-id="bill-editor-forget-error"
                  >
                    {forgetError()}
                  </p>
                </Show>
                {/* A saved bill the bank takes for a loan: convert it into the loan's payment, in the
                  bill's own profile. One that pays a loan already says so. */}
                <Show when={savedBill()}>
                  {(bill) => (
                    <div class={styles.editorPayment} data-test-id="bill-editor-loan">
                      <LoanLazyPart placeholder={loanStyles.placeholder}>
                        <BillEditorLoanRow
                          bill={bill()}
                          profileId={props.profileId ?? 0}
                          badgeClass={styles.loanBadge}
                          onBound={() => {
                            // Saved as a bill, which the form says too, so Update keeps it one.
                            props.form.set('type', 'bill')
                          }}
                        />
                      </LoanLazyPart>
                    </div>
                  )}
                </Show>
                <div class={shell.modalFooter}>
                  <button type="button" class={shell.btnSecondary} onClick={props.onClose}>
                    Cancel
                  </button>
                  <SubmitButton
                    class={shell.btnPrimary}
                    data-test-id="bill-form-submit"
                    busy={props.form.submitting()}
                    busyLabel={props.editing ? 'Saving...' : 'Adding...'}
                  >
                    {props.editing ? 'Update' : 'Add'}{' '}
                    {props.form.values.type === 'subscription' ? 'Subscription' : 'Bill'}
                  </SubmitButton>
                </div>
              </form>
            </FreeAlternativesInSheet>
          </div>
        </div>
      </Show>

      {/* Add Category Modal */}
      <Show when={props.categoryOpen}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) props.onCloseCategory()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: props.onCloseCategory })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bill-category-modal-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="bill-category-modal-heading" class={shell.modalTitle}>
                Add Category
              </h2>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close category dialog"
                onClick={props.onCloseCategory}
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
            <form class={shell.formGrid} {...props.categoryForm.attrs}>
              <FormNotice form={props.categoryForm} />
              <Field
                form={props.categoryForm}
                name="name"
                label="Category Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder="e.g., Utilities, Entertainment"
                    value={props.categoryForm.values.name}
                    onInput={(e) => props.categoryForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={props.categoryForm}
                name="type"
                label="Type"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={`${shell.ctrlSelect} ${styles.formSelect}`}
                    value={props.categoryForm.values.type}
                    onInput={(e) =>
                      props.categoryForm.set(
                        'type',
                        e.currentTarget.value as CategoryFormValues['type']
                      )
                    }
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                )}
              </Field>
              <Field
                form={props.categoryForm}
                name="color"
                label="Color"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="color"
                    class={styles.colorInput}
                    value={props.categoryForm.values.color}
                    onInput={(e) => props.categoryForm.set('color', e.currentTarget.value)}
                  />
                )}
              </Field>
              <div class={shell.modalFooter}>
                <button type="button" class={shell.btnSecondary} onClick={props.onCloseCategory}>
                  Cancel
                </button>
                <SubmitButton
                  class={shell.btnPrimary}
                  busy={props.categoryForm.submitting()}
                  busyLabel="Adding..."
                >
                  Add Category
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </>
  )
}

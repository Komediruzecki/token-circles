/**
 * The bill and subscription editor: the Add or Edit dialog and the Add Category dialog its
 * "+ Add category" link opens. The Bills page opens it to add or edit, and the Dashboard's Upcoming
 * card opens it on a row to edit that bill. Each owner keeps the form (createBillForm), the
 * category form and whether each dialog is open; this component draws them.
 */
import { For, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import ToggleField from '../../components/ToggleField'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import type { BillForm, BillKind } from '../billForm'
import type { CategoryForm, CategoryFormValues } from '../categoryForm'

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
}

export default function BillEditorDialog(props: BillEditorDialogProps) {
  useSheetViewport(() => props.open || props.categoryOpen)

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
              dialogFocus(el, { onEscape: props.onClose })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bill-modal-heading"
            data-test-id="bill-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h2 id="bill-modal-heading" class={shell.modalTitle} data-test-id="bill-modal-title">
                {props.editing ? 'Edit' : 'Add'}{' '}
                {props.form.values.type === 'subscription' ? 'Subscription' : 'Bill'}
              </h2>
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
              <div class={styles.formGroup}>
                <ToggleField
                  title="Autopay"
                  description="Indicate that this charge is paid automatically."
                  checked={() => props.form.values.autopay}
                  onChange={(v) => props.form.set('autopay', v)}
                />
              </div>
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

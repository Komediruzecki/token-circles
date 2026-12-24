/**
 * Extra payments: the ones saved on the loan, each changed or removed in place, a form to add one,
 * and the loan's rate periods. Saved extra payments always finish the loan sooner; paying less each
 * month is something Compare shows, not something saved yet.
 *
 * Adding one and changing one are `createExtraPaymentForm` (extraPaymentForm.ts) on the form kit:
 * a refused save is said under the field it is about, and what belongs to no field in the notice
 * above the fields. Saving goes through apiFetch, which bumps the `loans` data version, so the page
 * reloads the loan on its own.
 */
import { createEffect, createMemo, createSignal, For, on, onMount, Show } from 'solid-js'
import { daysBetween } from '../../../../shared/calendarMonths'
import { addCalendarMonths, paymentsDueBy } from '../../../../shared/loanSchedule'
import ConfirmButton from '../../components/ConfirmButton'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import { writeAmount } from '../../core/typedNumber'
import { isTouchPrimary } from '../../utils/dialogFocus'
import { createExtraPaymentForm } from './extraPaymentForm'
import styles from './Loans.module.css'
import { dayLabel } from './LoanSchedule'
import type { ExtraPaymentForm } from './extraPaymentForm'
import type { Formats } from './loanCopy'
import type { SavedExtra, StoredRatePeriod } from './loanData'

interface Props {
  loanId: number
  loanName: string
  /** The loan's term: an extra payment goes with one of its payments. */
  termMonths: number
  startDate: string
  baseRate: number
  extras: SavedExtra[]
  ratePeriods: StoredRatePeriod[]
  /** The months an extra payment can go with: up to the loan's last payment as it stands. */
  lastMonth: number
  /** The month of the next payment, which a new extra payment goes with unless changed. */
  nextMonth: number
  /** The next payment's month, whose rate is the one charged now; null once the loan is repaid. */
  nowMonth?: number | null
  canWrite: boolean
  ownerName: string
  /**
   * The loan follows its bank's plan: an extra payment can carry the day it was paid, and finish
   * sooner works as the bank's rule 8 has it.
   */
  followsBank?: boolean
  /** Opened from a card's Add an extra payment: the amount to add takes focus. */
  focusAdd?: boolean
  onFocusAdd?: () => void
  /** "Add to the plan" from the review: an extra payment already linked, its day and amount. */
  prefill?: { date: string; amount: number } | null
  onPrefilled?: () => void
  formats: Formats
  onDelete: (extra: SavedExtra) => Promise<void>
  onEditRates: () => void
}

/** The test ids of one form's fields. */
interface FieldIds {
  month: string
  amount: string
  note: string
  paidOn: string
}

export default function LoanExtras(props: Props) {
  const loan = () => ({
    id: props.loanId,
    name: props.loanName,
    term_months: props.termMonths,
    start_date: props.startDate,
  })
  const money = (amount: number) => props.formats.money(amount)

  // After an add, the form starts over with the same payment picked, for the next one.
  const addForm = createExtraPaymentForm({
    mode: 'add',
    loan,
    money,
    onSaved: () => {
      addForm.start(Number(addForm.values.month))
    },
  })
  addForm.start(props.nextMonth)

  // The saved extra payment being changed in place, by its ref. The form's values live here rather
  // than in the row, so a list that reloads under the form keeps what was typed.
  const [editing, setEditing] = createSignal<number | null>(null)
  const editForm = createExtraPaymentForm({
    mode: 'change',
    loan,
    money,
    onSaved: () => {
      const ref = editing()
      if (ref !== null) stopEdit(ref)
    },
  })

  // A payment removed while its change is open, here or in another tab, closes the change. Left
  // open, it would wait on the id, and local-first gives a removed last payment's id to the next
  // payment added, which would then open holding the removed one's values.
  createEffect(() => {
    const ref = editing()
    if (ref !== null && !props.extras.some((extra) => extra.ref === ref)) setEditing(null)
  })
  let list: HTMLUListElement | undefined

  // The open change is built once, for its payment, between the rows before it and the rows after
  // it. A list read again (as on coming back to the page after a minute away) is all new objects,
  // and `<For>` builds every row again: built inside its row, the form went with it, and so did
  // the caret. Kept by position instead, it would last only while no payment lands before it.
  const openAt = createMemo(() => props.extras.findIndex((extra) => extra.ref === editing()))
  const before = createMemo(() => (openAt() < 0 ? props.extras : props.extras.slice(0, openAt())))
  const after = createMemo(() => (openAt() < 0 ? [] : props.extras.slice(openAt() + 1)))
  const open = () => props.extras[openAt()]

  const dateOf = (m: number) => addCalendarMonths(props.startDate, m - 1)
  const whenLabel = (m: number) => {
    const date = dateOf(m)
    return date ? `Payment ${m}, ${dayLabel(date)}` : `Payment ${m}`
  }
  /** A saved extra payment's when: its day, after the payment it goes with, or that payment. */
  const savedWhen = (extra: SavedExtra) =>
    extra.paidOn
      ? `Paid ${dayLabel(extra.paidOn)}, after payment ${extra.month}`
      : whenLabel(extra.month)
  /** What a day typed in says: the payment it goes with, and its days of interest. */
  const dayHint = (paidOn: string) => {
    const month = paymentsDueBy(props.startDate, paidOn)
    if (!month) {
      return 'The day the bank booked it, when that is not a due date.'
    }
    const due = dateOf(month)
    const days = daysBetween(due, paidOn)
    return days > 0
      ? `After payment ${month} (${dayLabel(due)}): ${days === 1 ? '1 day' : `${days} days`} of interest on it go with the next installment.`
      : `Payment ${month}'s due date: no day interest.`
  }
  const monthsUpTo = (last: number) => Array.from({ length: Math.max(1, last) }, (_, i) => i + 1)
  const months = createMemo(() => monthsUpTo(props.lastMonth))
  const periods = createMemo(() =>
    [...props.ratePeriods].sort((x, y) => x.start_month - y.start_month)
  )
  // The rate charged now, as the engine picks it: the covering period that starts latest (the one
  // listed last among equal starts), else the loan's own rate. -1 is the loan's own row.
  const nowAt = createMemo(() => {
    const month = props.nowMonth
    if (month === null || month === undefined) return null
    let at = -1
    periods().forEach((p, i) => {
      if (p.start_month <= month && (!p.end_month || month <= p.end_month)) at = i
    })
    return at
  })
  // The day a period's interest starts, as a bank's plan states the rate: a rate from 1 March is
  // first paid with the installment due 1 April. Payment k's interest runs from payment k - 1's day.
  const periodLabel = (p: StoredRatePeriod) => {
    const start = p.start_month
    const end = p.end_month || null
    const from = dateOf(start - 1)
    const span = end ? `Payments ${start} to ${end}` : `From payment ${start}`
    return from ? `${span}, interest from ${dayLabel(from)}` : span
  }

  // From a card's Add an extra payment: the payment it goes with is already the next one, so the
  // amount is what is left to type. Brought to the middle of the screen, past the saved ones.
  let addFormEl: HTMLFormElement | undefined
  onMount(() => {
    if (!props.focusAdd) return
    const amount = addFormEl?.querySelector<HTMLInputElement>('[data-test-id="loans-extra-amount"]')
    if (amount) {
      amount.scrollIntoView?.({ block: 'center' })
      if (!isTouchPrimary()) amount.focus({ preventScroll: true })
    }
    props.onFocusAdd?.()
  })

  // "Add to the plan" from the review: the form holds the payment's day and amount, and waits for
  // the person's Add.
  const fillFrom = (item: Props['prefill']) => {
    if (!item) return
    const month = paymentsDueBy(props.startDate, item.date) || props.nextMonth
    addForm.reset({
      month: String(Math.min(Math.max(1, month), Math.max(1, props.lastMonth))),
      amount: writeAmount(item.amount),
      note: '',
      paid_on: props.followsBank ? item.date : '',
    })
    const amount = addFormEl?.querySelector<HTMLInputElement>('[data-test-id="loans-extra-amount"]')
    amount?.scrollIntoView?.({ block: 'center' })
    if (amount && !isTouchPrimary()) amount.focus({ preventScroll: true })
    props.onPrefilled?.()
  }
  createEffect(on(() => props.prefill, fillFrom))

  const focusIn = (selector: string) => {
    if (isTouchPrimary()) return
    queueMicrotask(() => list?.querySelector<HTMLElement>(selector)?.focus())
  }

  const startEdit = (extra: SavedExtra) => {
    editForm.open(extra)
    setEditing(extra.ref)
    focusIn('[data-test-id="loans-extra-edit-amount"]')
  }

  function stopEdit(ref: number) {
    setEditing(null)
    focusIn(`[data-test-id="loans-extra-edit"][data-ref="${ref}"]`)
  }

  /**
   * The fields both forms have: the payment it goes with, the day it was paid for a loan that
   * follows its bank, the amount and a note. A day decides the payment, so the list of payments
   * gives way to what the day says.
   */
  const fields = (
    form: ExtraPaymentForm,
    offered: () => number[],
    ids: FieldIds,
    withDay: () => boolean
  ) => (
    <>
      <Show when={!form.values.paid_on}>
        <Field form={form} name="month" label="When" class={styles.field}>
          {(control) => (
            <select
              {...control}
              class={styles.select}
              data-test-id={ids.month}
              value={form.values.month}
              onChange={(e) => form.set('month', e.currentTarget.value)}
            >
              <For each={offered()}>
                {(m) => (
                  <option value={String(m)} selected={String(m) === form.values.month}>
                    {whenLabel(m)}
                  </option>
                )}
              </For>
            </select>
          )}
        </Field>
      </Show>
      <Show when={withDay()}>
        <Field
          form={form}
          name="paid_on"
          label="Paid on (optional)"
          class={styles.field}
          hint={<span data-test-id={`${ids.paidOn}-hint`}>{dayHint(form.values.paid_on)}</span>}
        >
          {(control) => (
            <input
              {...control}
              type="date"
              class={`${styles.input} ${styles.dateInput}`}
              data-test-id={ids.paidOn}
              value={form.values.paid_on}
              onInput={(e) => form.set('paid_on', e.currentTarget.value)}
            />
          )}
        </Field>
      </Show>
      <Field form={form} name="amount" label="Amount" class={styles.field}>
        {(control) => (
          <input
            {...control}
            type="text"
            inputmode="decimal"
            class={styles.input}
            data-test-id={ids.amount}
            placeholder="1000.00"
            value={form.values.amount}
            onInput={(e) => form.set('amount', e.currentTarget.value)}
          />
        )}
      </Field>
      <Field form={form} name="note" label="Note (optional)" class={styles.field}>
        {(control) => (
          <input
            {...control}
            type="text"
            class={styles.input}
            data-test-id={ids.note}
            placeholder="Bonus, gift, savings"
            value={form.values.note}
            onInput={(e) => form.set('note', e.currentTarget.value)}
          />
        )}
      </Field>
    </>
  )

  const deleteButton = (extra: SavedExtra) => (
    <span data-test-id="loans-extra-delete">
      <ConfirmButton
        class={styles.buttonQuiet}
        aria-label={
          extra.paidOn
            ? `Remove the extra payment paid on ${dayLabel(extra.paidOn)}`
            : `Remove the extra payment with payment ${extra.month}`
        }
        message={
          extra.paidOn
            ? `Remove the extra payment of ${props.formats.money(extra.amount)} paid on ${dayLabel(extra.paidOn)}?`
            : `Remove the extra payment of ${props.formats.money(extra.amount)} with payment ${extra.month}?`
        }
        confirmText="Remove"
        onConfirm={() => props.onDelete(extra)}
        label={
          <svg
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        }
      />
    </span>
  )

  /** A saved extra payment, as the list shows it: when, its note, the amount, Change and Remove. */
  const row = (extra: SavedExtra) => (
    <li class={styles.listItem} data-test-id="loans-extra-item">
      <span class={styles.listWhen}>
        {savedWhen(extra)}
        <Show when={extra.note}>
          <small>{extra.note}</small>
        </Show>
      </span>
      <span class={styles.listAmount}>{props.formats.money(extra.amount)}</span>
      <Show when={props.canWrite} fallback={<span />}>
        <span class={styles.listActions}>
          <button
            type="button"
            class={styles.buttonQuiet}
            data-test-id="loans-extra-edit"
            data-ref={extra.ref}
            aria-label={`Change the extra payment with payment ${extra.month}`}
            title="Change"
            onClick={() => {
              startEdit(extra)
            }}
          >
            <svg
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
          {deleteButton(extra)}
        </span>
      </Show>
    </li>
  )

  return (
    <div class={styles.panel} data-test-id="loans-extras">
      <section class={styles.section} aria-labelledby="loan-extras-title">
        <div class={styles.sectionHead}>
          <h2 class={styles.sectionTitle} id="loan-extras-title">
            Extra payments
          </h2>
          <InfoTip
            text={
              props.followsBank
                ? 'A saved extra payment finishes the loan sooner, as banks do it: the loan takes the shortest term whose installment is no higher than before, so the installment drops a little too. Paid on a day of its own, it owes interest for the days since the payment before. Compare shows what paying less each month would do instead.'
                : 'A saved extra payment finishes the loan sooner: the installment stays the same and the last payment comes earlier. Compare shows what paying less each month would do instead.'
            }
            label="What a saved extra payment does"
            overhang
            testId="loans-extras-tip"
          />
        </div>
        <Show
          when={props.extras.length > 0}
          fallback={
            <p class={styles.hint} data-test-id="loans-extras-empty">
              No extra payments saved on this loan.
            </p>
          }
        >
          <ul class={styles.list} data-test-id="loans-extras-list" ref={list}>
            <For each={before()}>{row}</For>
            <Show when={open()}>
              {(extra) => (
                <li
                  class={`${styles.listItem} ${styles.listItemEditing}`}
                  data-test-id="loans-extra-item"
                >
                  <form
                    class={styles.form}
                    data-test-id="loans-extra-edit-form"
                    aria-label={`Change the extra payment with payment ${extra().month}`}
                    {...editForm.attrs}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return
                      e.preventDefault()
                      stopEdit(extra().ref)
                    }}
                  >
                    <FormNotice form={editForm} testId="loans-extra-edit-notice" />
                    <div class={styles.formFields}>
                      {fields(
                        editForm,
                        () => monthsUpTo(Math.max(props.lastMonth, extra().month)),
                        {
                          month: 'loans-extra-edit-month',
                          amount: 'loans-extra-edit-amount',
                          note: 'loans-extra-edit-note',
                          paidOn: 'loans-extra-edit-paid-on',
                        },
                        () => Boolean(props.followsBank || extra().paidOn)
                      )}
                      <div class={styles.formActions}>
                        <SubmitButton
                          class={styles.buttonPrimary}
                          data-test-id="loans-extra-save"
                          busy={editForm.submitting()}
                        >
                          Save
                        </SubmitButton>
                        <button
                          type="button"
                          class={styles.button}
                          data-test-id="loans-extra-cancel"
                          onClick={() => {
                            stopEdit(extra().ref)
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </form>
                </li>
              )}
            </Show>
            <For each={after()}>{row}</For>
          </ul>
        </Show>

        <Show
          when={props.canWrite}
          fallback={
            <p class={styles.notice}>
              This loan belongs to {props.ownerName}. Switch to {props.ownerName} to add, change or
              remove extra payments.
            </p>
          }
        >
          <form
            ref={addFormEl}
            class={styles.form}
            data-test-id="loans-extra-form"
            {...addForm.attrs}
          >
            <FormNotice form={addForm} testId="loans-extra-notice" />
            <div class={styles.formFields}>
              {fields(
                addForm,
                months,
                {
                  month: 'loans-extra-month',
                  amount: 'loans-extra-amount',
                  note: 'loans-extra-note',
                  paidOn: 'loans-extra-paid-on',
                },
                () => Boolean(props.followsBank)
              )}
              <div class={styles.formActions}>
                <SubmitButton
                  class={styles.buttonPrimary}
                  data-test-id="loans-extra-add"
                  busy={addForm.submitting()}
                  savingLabel="Adding…"
                >
                  Add extra payment
                </SubmitButton>
              </div>
            </div>
          </form>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-rates-title">
        <div class={styles.sectionHead}>
          <h2 class={styles.sectionTitle} id="loan-rates-title">
            Rates
          </h2>
          <InfoTip
            text="A rate period charges its own rate for the payments it covers, and the installment is worked out again from there. The loan's own rate is charged on every other payment."
            label="How rate periods are charged"
            overhang
            testId="loans-rates-tip"
          />
        </div>
        <ul class={styles.list} data-test-id="loans-rates">
          <li class={styles.listItem} data-test-id="loans-rate-own">
            <span class={styles.listWhen}>
              <span class={styles.rateWhen}>
                The loan's own rate
                <Show when={nowAt() === -1}>
                  <span class={styles.now}>Now</span>
                </Show>
              </span>
            </span>
            <span class={styles.listAmount}>{props.baseRate}%</span>
            <span />
          </li>
          <For each={periods()}>
            {(p, i) => (
              <li class={styles.listItem} data-test-id="loans-rate-period">
                <span class={styles.listWhen}>
                  <span class={styles.rateWhen}>
                    {periodLabel(p)}
                    <Show when={nowAt() === i()}>
                      <span class={styles.now}>Now</span>
                    </Show>
                  </span>
                </span>
                <span class={styles.listAmount}>{p.rate}%</span>
                <span />
              </li>
            )}
          </For>
        </ul>
        <Show when={props.canWrite}>
          <button
            type="button"
            class={styles.button}
            style={{ 'justify-self': 'start' }}
            data-test-id="loans-edit-rates"
            onClick={() => {
              props.onEditRates()
            }}
          >
            Edit rates
          </button>
        </Show>
      </section>
    </div>
  )
}

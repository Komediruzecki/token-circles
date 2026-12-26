/**
 * Extra payments: the ones saved on the loan, the dialog that adds or changes one (ExtraPaymentDialog.tsx),
 * and the loan's rate periods. Saved extra payments always finish the loan sooner; paying less each
 * month is something Compare shows, not something saved yet.
 *
 * Saving goes through apiFetch, which bumps the `loans` data version, so the page reloads the loan on its
 * own.
 */
import { createEffect, createMemo, For, on, onMount, Show } from 'solid-js'
import ConfirmButton from '../../components/ConfirmButton'
import InfoTip from '../../components/InfoTip'
import { keyedRows } from '../../core/keyedRows'
import { writeAmount } from '../../core/typedNumber'
import ExtraPaymentDialog, { paymentWords } from './ExtraPaymentDialog'
import { createExtraPaymentForm } from './extraPaymentForm'
import { yearlyRate } from './loanCopy'
import { LOAN_EXTRAS } from './loanExtras.messages'
import styles from './Loans.module.css'
import { dayLabel } from './LoanSchedule'
import { ratePeriodWords } from './ratePeriodWords'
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
   * The loan follows its bank's plan: the day an extra payment was paid counts, and finish sooner
   * works as the bank's rule 8 has it.
   */
  followsBank?: boolean
  /** Opened from a card's Add an extra payment: its dialog opens with the tab. */
  focusAdd?: boolean
  onFocusAdd?: () => void
  /** "Add to the plan" from the review: an extra payment already linked, its day and amount. */
  prefill?: { date: string; amount: number } | null
  onPrefilled?: () => void
  formats: Formats
  onDelete: (extra: SavedExtra) => Promise<void>
  onEditRates: () => void
}

export default function LoanExtras(props: Props) {
  const loan = () => ({
    id: props.loanId,
    name: props.loanName,
    term_months: props.termMonths,
    start_date: props.startDate,
    last_month: props.lastMonth,
    follows_bank: props.followsBank,
  })
  const money = (amount: number) => props.formats.money(amount)

  const form = createExtraPaymentForm({ loan, money })
  const rows = keyedRows(
    () => props.extras,
    (extra) => String(extra.ref)
  )
  let addOne: HTMLButtonElement | undefined
  /** What was pressed to open the dialog: Safari gives a pressed button no focus to go back to. */
  let pressed: HTMLButtonElement | undefined

  // A payment removed while its change is open, here or in another tab, closes the change. Left
  // open, it would wait on the id, and local-first gives a removed last payment's id to the next
  // payment added, which would then open holding the removed one's values.
  createEffect(() => {
    const saved = form.editing()
    if (saved && !props.extras.some((extra) => extra.ref === saved.ref)) form.close()
  })

  /** A saved extra payment's when: its day, after the payment it goes with, or that payment. */
  const savedWhen = (extra: SavedExtra) =>
    extra.paidOn
      ? LOAN_EXTRAS.paidAfter({ day: dayLabel(extra.paidOn), n: extra.month })
      : paymentWords(props.startDate, extra.month)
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
  const periodLabel = (p: StoredRatePeriod) =>
    ratePeriodWords(props.startDate, p.start_month, p.end_month || null)

  // From a card's Add an extra payment: the payment it goes with is already the next one, so the
  // amount is what is left to type.
  onMount(() => {
    if (!props.focusAdd) return
    if (props.canWrite) form.start(props.nextMonth)
    props.onFocusAdd?.()
  })

  // "Add to the plan" from the review: the dialog opens with the payment's day and amount.
  const fillFrom = (item: Props['prefill']) => {
    if (!item || !props.canWrite) return
    const amount = writeAmount(item.amount)
    form.start(props.nextMonth, form.dated() ? { amount, paid_on: item.date } : { amount })
    props.onPrefilled?.()
  }
  createEffect(on(() => props.prefill, fillFrom))

  const removeWords = (extra: SavedExtra) =>
    extra.paidOn
      ? LOAN_EXTRAS.removePaidOn({ day: dayLabel(extra.paidOn) })
      : LOAN_EXTRAS.removeWith({ n: extra.month })
  const removeAsk = (extra: SavedExtra) =>
    extra.paidOn
      ? LOAN_EXTRAS.removePaidOnAsk({ amount: money(extra.amount), day: dayLabel(extra.paidOn) })
      : LOAN_EXTRAS.removeWithAsk({ amount: money(extra.amount), n: extra.month })
  const deleteButton = (extra: () => SavedExtra) => (
    <span data-test-id="loans-extra-delete">
      <ConfirmButton
        class={styles.buttonQuiet}
        aria-label={removeWords(extra())}
        message={removeAsk(extra())}
        confirmText={LOAN_EXTRAS.remove}
        onConfirm={() => props.onDelete(extra())}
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
  const row = (extra: () => SavedExtra) => (
    <li class={styles.listItem} data-test-id="loans-extra-item">
      <span class={styles.listWhen}>
        {savedWhen(extra())}
        <Show when={extra().note}>
          <small>{extra().note}</small>
        </Show>
      </span>
      <span class={styles.listAmount}>{money(extra().amount)}</span>
      <Show when={props.canWrite} fallback={<span />}>
        <span class={styles.listActions}>
          <button
            type="button"
            class={styles.buttonQuiet}
            data-test-id="loans-extra-edit"
            aria-label={LOAN_EXTRAS.changeOne({ n: extra().month })}
            title={LOAN_EXTRAS.change}
            onClick={(event) => {
              pressed = event.currentTarget
              form.open(extra())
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
            {LOAN_EXTRAS.title}
          </h2>
          <InfoTip
            text={props.followsBank ? LOAN_EXTRAS.finishSoonerBank : LOAN_EXTRAS.finishSooner}
            label={LOAN_EXTRAS.about}
            overhang
            testId="loans-extras-tip"
          />
        </div>
        <Show
          when={props.extras.length > 0}
          fallback={
            <p class={styles.hint} data-test-id="loans-extras-empty">
              {LOAN_EXTRAS.none}
            </p>
          }
        >
          <ul class={styles.list} data-test-id="loans-extras-list">
            <For each={rows.keys()}>{(key) => row(rows.row(key))}</For>
          </ul>
        </Show>

        <Show
          when={props.canWrite}
          fallback={
            <p class={styles.notice}>{LOAN_EXTRAS.someoneElses({ name: props.ownerName })}</p>
          }
        >
          <button
            ref={addOne}
            type="button"
            class={`${styles.button} ${styles.addOne}`}
            data-test-id="loans-extra-add"
            onClick={(event) => {
              pressed = event.currentTarget
              form.start(props.nextMonth)
            }}
          >
            {LOAN_EXTRAS.add}
          </button>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-rates-title">
        <div class={styles.sectionHead}>
          <h2 class={styles.sectionTitle} id="loan-rates-title">
            {LOAN_EXTRAS.rates}
          </h2>
          <InfoTip
            text={LOAN_EXTRAS.ratesInfo}
            label={LOAN_EXTRAS.ratesAbout}
            overhang
            testId="loans-rates-tip"
          />
        </div>
        <ul class={styles.list} data-test-id="loans-rates">
          <li class={styles.listItem} data-test-id="loans-rate-own">
            <span class={styles.listWhen}>
              <span class={styles.rateWhen}>
                {LOAN_EXTRAS.ownRate}
                <Show when={nowAt() === -1}>
                  <span class={styles.now}>{LOAN_EXTRAS.now}</span>
                </Show>
              </span>
            </span>
            <span class={styles.listAmount}>{yearlyRate(props.baseRate)}</span>
            <span />
          </li>
          <For each={periods()}>
            {(p, i) => (
              <li class={styles.listItem} data-test-id="loans-rate-period">
                <span class={styles.listWhen}>
                  <span class={styles.rateWhen}>
                    {periodLabel(p)}
                    <Show when={nowAt() === i()}>
                      <span class={styles.now}>{LOAN_EXTRAS.now}</span>
                    </Show>
                  </span>
                </span>
                <span class={styles.listAmount}>{yearlyRate(p.rate)}</span>
                <span />
              </li>
            )}
          </For>
        </ul>
        <Show when={props.canWrite}>
          <button
            type="button"
            class={`${styles.button} ${styles.addOne}`}
            data-test-id="loans-edit-rates"
            onClick={() => {
              props.onEditRates()
            }}
          >
            {LOAN_EXTRAS.editRates}
          </button>
        </Show>
      </section>
      <Show when={form.isOpen()}>
        <ExtraPaymentDialog
          form={form}
          startDate={props.startDate}
          nextMonth={props.nextMonth}
          lastMonth={props.lastMonth}
          returnTo={() => pressed ?? addOne}
        />
      </Show>
    </div>
  )
}

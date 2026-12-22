/**
 * "This is a loan payment": the button, and the dialog it opens.
 *
 * With loans in the payment's profile: "Which loan does it pay?", the loans, then "Add a new
 * loan". With none: the Add loan form, with the payee as the name, a note of what the bank takes,
 * and the earliest charge's date as a hint under First payment due, which starts empty: that
 * charge is often a payment in the middle of the loan. Principal, rate, term and the first
 * payment's date are the person's to fill in (decision D5). Saving it binds the payment to the new
 * loan.
 *
 * The loans listed, the loan added and the binding are all in the payment's own profile
 * (`source.profileId`), never the active one: a household view can show another profile's charge.
 */
import { createSignal, For, Match, onMount, Show, Switch } from 'solid-js'
import { Portal } from 'solid-js/web'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { hasToastOnChannel } from '../../core/toastStore'
import { dialogFocus } from '../../utils/dialogFocus'
import LoanForm from './LoanForm'
import pageStyles from './LoanForm.module.css'
import { readHistory } from './loanHistoryApi'
import { LoanIcon } from './LoanIcon'
import styles from './LoanPayment.module.css'
import { chargesSource, loansOf, paymentBillNames } from './loanPaymentBinding'
import {
  ADD_NEW_LOAN,
  bankTakesLine,
  BIND_FAILED,
  boundToast,
  LOAN_PAYMENT_ACTION,
  loanHasBillLine,
  LOANS_FAILED,
  WHICH_LOAN,
} from './loanPaymentCopy'
import { reviewCount, reviewLabel } from './loanReview'
import { loanReviewHash } from './loanRoute'
import type { BindResult, LoanPaymentSource, PickedLoan } from './loanPaymentBinding'
import type { ChargesPick } from './loanPaymentCharges'

/** The toast after a loan is linked to its bill: the second one, with Review, takes its place. */
const BOUND_CHANNEL = 'loan-bound'

export { LoanIcon } from './LoanIcon'

export interface LoanPaymentPickerProps {
  source: LoanPaymentSource
  onClose: () => void
  onBound?: (loan: PickedLoan, result: BindResult) => void
}

type View = 'loading' | 'failed' | 'list' | 'form'

export function LoanPaymentPicker(props: LoanPaymentPickerProps) {
  const [view, setView] = createSignal<View>('loading')
  const [loans, setLoans] = createSignal<PickedLoan[]>([])
  const [billNames, setBillNames] = createSignal<Map<number, string>>(new Map())
  const [busy, setBusy] = createSignal<number | null>(null)
  const [error, setError] = createSignal('')

  const load = async () => {
    setView('loading')
    try {
      // The marks are a help: a failed bills read leaves them out, not the choice.
      const [list, names] = await Promise.all([
        loansOf(props.source.profileId),
        paymentBillNames(props.source.profileId).catch((err: unknown) => {
          console.error('Failed to read which loans have a payment bill', err)
          return new Map<number, string>()
        }),
      ])
      setLoans(list)
      setBillNames(names)
      setView(list.length > 0 ? 'list' : 'form')
    } catch (err) {
      console.error('Failed to load the loans for a loan payment', err)
      setView('failed')
    }
  }
  onMount(() => void load())

  // Once the loan has its bill, the toast says so at once. When the history answers with older
  // payments to review and the toast is still there, the same toast comes again with "Review 21
  // payments", which opens the review; a failed read or one after the toast went changes nothing.
  const bound = (loan: PickedLoan, result: BindResult) => {
    const said = boundToast(loan.name, result)
    props.onBound?.(loan, result)
    props.onClose()
    showToast(said.message, said.kind, { channel: BOUND_CHANNEL })
    void readHistory(loan)
      .then((p) => reviewCount(p))
      .catch(() => 0)
      .then((n) => {
        if (n === 0 || !hasToastOnChannel(BOUND_CHANNEL)) return
        showToast(said.message, said.kind, {
          channel: BOUND_CHANNEL,
          action: {
            label: reviewLabel(n),
            onClick: () => {
              window.location.hash = loanReviewHash(loan.id)
            },
          },
        })
      })
  }

  const pick = async (loan: PickedLoan) => {
    if (busy() !== null) return
    setBusy(loan.id)
    setError('')
    try {
      bound(loan, await props.source.bind(loan))
    } catch (err) {
      console.error('Failed to bind the loan payment', loan.id, err)
      setError(plainMessage(err, BIND_FAILED))
    } finally {
      setBusy(null)
    }
  }

  // The loan is in once the form's save resolves; a failed binding after it says so, and the form
  // closes all the same, so a second save never adds the loan twice.
  const created = async (added: { id: number; name: string }) => {
    const loan: PickedLoan = { ...added, profile_id: props.source.profileId }
    try {
      bound(loan, await props.source.bind(loan))
    } catch (err) {
      console.error('Added the loan, but failed to bind its payment', loan.id, err)
      showToast(
        `Added "${loan.name}". ${plainMessage(err, "Couldn't link the payment to it. Try again.")}`,
        'error'
      )
    }
  }

  return (
    <Switch>
      <Match when={view() === 'form'}>
        <LoanForm
          loan={null}
          prefill={{
            name: props.source.payee,
            earliest: props.source.firstDate,
            note: bankTakesLine(props.source.amount),
          }}
          profileId={props.source.profileId}
          onCreated={created}
          onClose={props.onClose}
        />
      </Match>
      <Match when={view() !== 'form'}>
        <div
          ref={(el) => {
            dialogFocus(el, { onEscape: props.onClose })
          }}
          class={pageStyles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="loan-payment-title"
          data-test-id="loan-payment-picker"
          onClick={(e) => {
            if (e.target === e.currentTarget) props.onClose()
          }}
        >
          <div class={pageStyles.modal}>
            <div class={pageStyles.modalHeader}>
              <h3 class={pageStyles.modalTitle} id="loan-payment-title">
                {WHICH_LOAN}
              </h3>
              <button
                type="button"
                class={pageStyles.modalClose}
                aria-label="Close"
                onClick={() => {
                  props.onClose()
                }}
              >
                <svg
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div class={pageStyles.modalBody}>
              <p class={styles.message}>{bankTakesLine(props.source.amount)}</p>
              <Switch>
                <Match when={view() === 'loading'}>
                  <p class={styles.message} aria-busy="true">
                    Loading your loans.
                  </p>
                </Match>
                <Match when={view() === 'failed'}>
                  <p class={styles.error} role="alert">
                    {LOANS_FAILED}
                  </p>
                  <button type="button" class={styles.action} onClick={() => void load()}>
                    Try again
                  </button>
                </Match>
                <Match when={view() === 'list'}>
                  <ul class={styles.choices}>
                    <For each={loans()}>
                      {(loan) => (
                        <li>
                          <button
                            type="button"
                            class={styles.choice}
                            data-test-id="loan-payment-choice"
                            disabled={busy() !== null}
                            onClick={() => void pick(loan)}
                          >
                            <span class={styles.choiceName}>
                              <span>{loan.name}</span>
                              <Show when={billNames().get(loan.id)}>
                                {(name) => (
                                  <span
                                    class={styles.choiceBill}
                                    data-test-id="loan-payment-choice-bill"
                                  >
                                    {loanHasBillLine(name())}
                                  </span>
                                )}
                              </Show>
                            </span>
                            <Show when={busy() === loan.id}>
                              <span class={styles.message}>Linking…</span>
                            </Show>
                          </button>
                        </li>
                      )}
                    </For>
                    <li>
                      <button
                        type="button"
                        class={`${styles.choice} ${styles.choiceNew}`}
                        data-test-id="loan-payment-new"
                        disabled={busy() !== null}
                        onClick={() => setView('form')}
                      >
                        {ADD_NEW_LOAN}
                      </button>
                    </li>
                  </ul>
                  <Show when={error()}>
                    <p class={styles.error} role="alert" data-test-id="loan-payment-error">
                      {error()}
                    </p>
                  </Show>
                </Match>
              </Switch>
            </div>
          </div>
        </div>
      </Match>
    </Switch>
  )
}

export interface LoanPaymentButtonProps {
  /** The payment, or null when there is nothing to bind (the button is not shown). */
  source: () => LoanPaymentSource | null
  /** A plain button, or a link-styled one inside a row. */
  look?: 'button' | 'link'
  /** The host's own button class, in place of the look's. */
  class?: string
  /**
   * With the host's class: a class for the words, which the host can hide where room is short
   * (the bulk bar on a short landscape phone). The icon and the button's name stay.
   */
  labelClass?: string
  testId?: string
  onBound?: (loan: PickedLoan, result: BindResult) => void
}

/** "This is a loan payment", and the picker it opens. */
export function LoanPaymentButton(props: LoanPaymentButtonProps) {
  const [open, setOpen] = createSignal<LoanPaymentSource | null>(null)
  return (
    <Show when={props.source()}>
      {(source) => (
        <>
          <button
            type="button"
            class={props.class ?? (props.look === 'link' ? styles.actionLink : styles.action)}
            data-test-id={props.testId ?? 'loan-payment-action'}
            aria-label={props.labelClass ? LOAN_PAYMENT_ACTION : undefined}
            title={props.labelClass ? LOAN_PAYMENT_ACTION : undefined}
            onClick={(e) => {
              e.stopPropagation()
              setOpen(source())
            }}
          >
            <Show when={props.labelClass ? true : props.look !== 'link' && !props.class}>
              <LoanIcon size={props.labelClass ? 14 : undefined} />
            </Show>
            <Show when={props.labelClass} fallback={LOAN_PAYMENT_ACTION}>
              <span class={props.labelClass}>{LOAN_PAYMENT_ACTION}</span>
            </Show>
          </button>
          {/* On the body: a drawer or a row it opens from may be transformed, which a fixed
              overlay inside it would be drawn within. */}
          <Show when={open()} keyed>
            {(picked) => (
              <Portal>
                <LoanPaymentPicker
                  source={picked}
                  onClose={() => setOpen(null)}
                  onBound={props.onBound}
                />
              </Portal>
            )}
          </Show>
        </>
      )}
    </Show>
  )
}

/**
 * The button for charges (the drawer, the bulk bar, the scan): the source is built here, from
 * `pick`, so the pages offering it load the binding only with this module (LoanPaymentAction).
 */
export function LoanPaymentChargesButton(
  props: Omit<LoanPaymentButtonProps, 'source'> & { pick: () => ChargesPick | null }
) {
  return (
    <LoanPaymentButton
      {...props}
      source={() => {
        const pick = props.pick()
        return pick ? chargesSource(pick.charge, pick.others, pick.payee) : null
      }}
    />
  )
}

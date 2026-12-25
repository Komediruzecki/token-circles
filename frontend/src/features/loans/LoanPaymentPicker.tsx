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
 * One payment that is not plainly a month's is asked about once its loan is picked: "What was it?"
 * (loanPaymentLater.ts), the months it can have paid, then an extra payment, a fee or insurance.
 *
 * The loans listed, the loan added and the binding are all in the payment's own profile
 * (`source.profileId`), never the active one: a household view can show another profile's charge.
 */
import { createSignal, For, Match, onMount, Show, Switch, untrack } from 'solid-js'
import { Portal } from 'solid-js/web'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { hasToastOnChannel } from '../../core/toastStore'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import LoanForm from './LoanForm'
import pageStyles from './LoanForm.module.css'
import { readHistory, takeBackRun } from './loanHistoryApi'
import { LoanIcon } from './LoanIcon'
import { LOAN_PAYMENT } from './loanPayment.messages'
import styles from './LoanPayment.module.css'
import { loansOf, paymentBillNames } from './loanPaymentBinding'
import {
  answerChoices,
  bankTakesLine,
  boundToast,
  loanHasBillLine,
  paymentLine,
} from './loanPaymentCopy'
import { chargesSource } from './loanPaymentLater'
import { reviewCount, reviewLabel } from './loanReview'
import { LOAN_REVIEW } from './loanReview.messages'
import { loanReviewHash, showPayments } from './loanRoute'
import type { ToastAction } from '../../core/toastStore'
import type { BindResult, LoanPaymentSource, PickedLoan } from './loanPaymentBinding'
import type { ChargesPick } from './loanPaymentCharges'
import type { PaymentAnswer, PaymentQuestion } from './loanPaymentLater'

/** The toast after a payment is linked: the second one, with Review, takes its place. */
const BOUND_CHANNEL = 'loan-bound'

export { LoanIcon } from './LoanIcon'

export interface LoanPaymentPickerProps {
  source: LoanPaymentSource
  onClose: () => void
  onBound?: (loan: PickedLoan, result: BindResult) => void
  /** Undo took back what `onBound` told of. */
  onUnbound?: () => void
}

type View = 'loading' | 'failed' | 'list' | 'what' | 'form'

/** Undo for `n` payments linked to `loan` itself in run `runId`; `done` once they are back. */
function undoing(loan: PickedLoan, runId: string, n: number, done?: () => void): ToastAction {
  return {
    label: LOAN_REVIEW.undo,
    onClick: () => {
      void takeBackRun(loan, runId)
        .then(() => {
          done?.()
          showToast(LOAN_REVIEW.unlinked(n), 'success', {
            channel: BOUND_CHANNEL,
          })
        })
        .catch((err: unknown) => {
          console.error('Failed to take the loan payment back', loan.id, err)
          showToast(plainMessage(err, LOAN_REVIEW.notUndone), 'error', {
            channel: BOUND_CHANNEL,
          })
        })
    },
  }
}

export function LoanPaymentPicker(props: LoanPaymentPickerProps) {
  const [view, setView] = createSignal<View>('loading')
  const [loans, setLoans] = createSignal<PickedLoan[]>([])
  const [billNames, setBillNames] = createSignal<Map<number, string>>(new Map())
  /** The loan or the answer whose press is being written, by its place in its list. */
  const [busy, setBusy] = createSignal<number | null>(null)
  const [error, setError] = createSignal<(() => string) | null>(null)
  /** The loan picked and what its payment has to be asked about. */
  const [asking, setAsking] = createSignal<{ loan: PickedLoan; ask: PaymentQuestion['ask'] }>()
  let title: HTMLHeadingElement | undefined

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

  // The dialog's other step: the button pressed is gone, so its title takes focus and is read out.
  const step = (to: 'list' | 'what') => {
    setError(null)
    setView(to)
    queueMicrotask(() => title?.focus())
  }

  // The toast says it at once, with "Show" for where the payment stands now, and "Undo" for one
  // linked to the loan itself. Once a bill has it, and the history answers with older payments to
  // review while the toast is still there, the same toast comes again with "Review 21 payments",
  // which opens the review; a failed read or one after the toast went changes nothing.
  const bound = (loan: PickedLoan, result: BindResult) => {
    const said = boundToast(loan.name, result)
    const { onUnbound } = props
    props.onBound?.(loan, result)
    props.onClose()
    const { show, runId } = result
    const shows: ToastAction | undefined = show && {
      label: LOAN_REVIEW.show,
      onClick: () => {
        showPayments(loan.id, show)
      },
    }
    const say = (action?: ToastAction) => {
      showToast(said.message, said.kind, {
        channel: BOUND_CHANNEL,
        ...(action ? { also: shows, action } : { action: shows }),
      })
    }
    if (runId !== undefined) {
      say(undoing(loan, runId, result.linked, onUnbound))
      return
    }
    say()
    void readHistory(loan)
      .then((p) => reviewCount(p))
      .catch(() => 0)
      .then((n) => {
        if (n === 0 || !hasToastOnChannel(BOUND_CHANNEL)) return
        say({
          label: reviewLabel(n),
          onClick: () => {
            window.location.hash = loanReviewHash(loan.id)
          },
        })
      })
  }

  /** Binds the payment to `loan`, or puts the question it answers with. `at` is what was pressed. */
  const bind = async (at: number, loan: PickedLoan, answer?: PaymentAnswer) => {
    if (busy() !== null) return
    setBusy(at)
    setError(null)
    try {
      const result = await (answer ? props.source.bind(loan, answer) : props.source.bind(loan))
      if ('ask' in result) {
        setAsking({ loan, ask: result.ask })
        step('what')
      } else {
        bound(loan, result)
      }
    } catch (err) {
      console.error('Failed to bind the loan payment', loan.id, err)
      setError(() => () => plainMessage(err, LOAN_PAYMENT.notBound))
    } finally {
      setBusy(null)
    }
  }

  // The loan is in once the form's save resolves; a failed binding after it says so, and the form
  // closes all the same, so a second save never adds the loan twice.
  const created = async (added: { id: number; name: string }) => {
    const loan: PickedLoan = { ...added, profile_id: props.source.profileId }
    try {
      // The loan was added from this payment: it is one of its months, whatever its amount.
      const result = await props.source.bind(loan, { role: 'installment' })
      if (!('ask' in result)) bound(loan, result)
    } catch (err) {
      console.error('Added the loan, but failed to bind its payment', loan.id, err)
      showToast(
        LOAN_PAYMENT.addedNotLinked({
          loan: loan.name,
          why: plainMessage(err, LOAN_PAYMENT.notLinkedToNew),
        }),
        'error'
      )
    }
  }

  /** One payment by its amount and day, with its loan once picked; several by what a month takes. */
  const facts = () => {
    const { amount, on } = props.source
    const line = on === undefined ? bankTakesLine(amount) : paymentLine(amount, on)
    return view() === 'what' ? `${asking()!.loan.name} · ${line}` : line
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
              <h3
                ref={title}
                class={`${pageStyles.modalTitle} ${styles.title}`}
                id="loan-payment-title"
                tabIndex={-1}
              >
                {view() === 'what' ? LOAN_PAYMENT.whatWasIt : LOAN_PAYMENT.whichLoan}
              </h3>
              <button
                type="button"
                class={pageStyles.modalClose}
                aria-label={WORDS.close}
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
              <p class={styles.message} data-test-id="loan-payment-facts">
                {facts()}
              </p>
              <Switch>
                <Match when={view() === 'loading'}>
                  <p class={styles.message} aria-busy="true">
                    {LOAN_PAYMENT.loading}
                  </p>
                </Match>
                <Match when={view() === 'failed'}>
                  <p class={styles.error} role="alert">
                    {LOAN_PAYMENT.loansFailed}
                  </p>
                  <button type="button" class={styles.action} onClick={() => void load()}>
                    {WORDS.tryAgain}
                  </button>
                </Match>
                <Match when={view() === 'list'}>
                  <ul class={styles.choices}>
                    <For each={loans()}>
                      {(loan, at) => (
                        <li>
                          <button
                            type="button"
                            class={styles.choice}
                            data-test-id="loan-payment-choice"
                            disabled={busy() !== null}
                            onClick={() => void bind(at(), loan)}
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
                            <Show when={busy() === at()}>
                              <span class={styles.message}>{LOAN_PAYMENT.linking}</span>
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
                        {LOAN_PAYMENT.addNew}
                      </button>
                    </li>
                  </ul>
                </Match>
                <Match when={view() === 'what' && asking()}>
                  {(asked) => (
                    <ul class={styles.choices}>
                      <For each={answerChoices(asked().ask)}>
                        {(choice, at) => (
                          <li>
                            <button
                              type="button"
                              class={styles.choice}
                              data-test-id="loan-payment-answer"
                              disabled={busy() !== null}
                              onClick={() => void bind(at(), asked().loan, choice.answer)}
                            >
                              <span class={styles.choiceName}>
                                <span>{choice.label}</span>
                                <Show when={choice.line}>
                                  {(line) => <span class={styles.choiceBill}>{line()}</span>}
                                </Show>
                              </span>
                              <Show when={busy() === at()}>
                                <span class={styles.message}>{LOAN_PAYMENT.linking}</span>
                              </Show>
                            </button>
                          </li>
                        )}
                      </For>
                      <li>
                        <button
                          type="button"
                          class={`${styles.choice} ${styles.choiceNew}`}
                          data-test-id="loan-payment-other"
                          disabled={busy() !== null}
                          onClick={() => {
                            step('list')
                          }}
                        >
                          {LOAN_PAYMENT.anotherLoan}
                        </button>
                      </li>
                    </ul>
                  )}
                </Match>
              </Switch>
              <Show when={error()}>
                <p class={styles.error} role="alert" data-test-id="loan-payment-error">
                  {error()!()}
                </p>
              </Show>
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
  /** The host's own button class, in place of the plain one. */
  class?: string
  /**
   * With the host's class: a class for the words, which the host can hide where room is short
   * (the bulk bar on a short landscape phone). The icon and the button's name stay.
   */
  labelClass?: string
  testId?: string
  onBound?: (loan: PickedLoan, result: BindResult) => void
  onUnbound?: () => void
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
            class={props.class ?? styles.action}
            data-test-id={props.testId ?? 'loan-payment-action'}
            aria-label={props.labelClass ? LOAN_PAYMENT.action : undefined}
            title={props.labelClass ? LOAN_PAYMENT.action : undefined}
            onClick={(e) => {
              e.stopPropagation()
              setOpen(source())
            }}
          >
            <Show when={Boolean(props.labelClass) || !props.class}>
              <LoanIcon size={props.labelClass ? 14 : undefined} />
            </Show>
            <Show when={props.labelClass} fallback={LOAN_PAYMENT.action}>
              <span class={props.labelClass}>{LOAN_PAYMENT.action}</span>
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
                  onUnbound={props.onUnbound}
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
 * The picker for charges with no button of its own: a menu's item opened it (the scan). On the body,
 * as the button's is.
 */
export function LoanPaymentChargesPicker(
  props: Omit<LoanPaymentPickerProps, 'source'> & { pick: ChargesPick }
) {
  // The payment asked about is the one it opened on, whatever the page reads again meanwhile.
  const { charge, others, payee } = untrack(() => props.pick)
  return (
    <Portal>
      <LoanPaymentPicker
        source={chargesSource(charge, others, payee)}
        onClose={props.onClose}
        onBound={props.onBound}
        onUnbound={props.onUnbound}
      />
    </Portal>
  )
}

/**
 * The button for charges (the drawer, the bulk bar): the source is built here, from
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

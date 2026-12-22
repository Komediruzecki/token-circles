/**
 * The review of a loan's payments, above the schedule on Month by month (approved design, audit
 * 6.0.1 section 6). Every press does what it says at once and the toast offers Undo: a question's
 * button links its payments as one run, "Not this loan" leaves them out, and the proposal is read
 * again. Nothing waits for a Save, so leaving halfway loses nothing.
 *
 * Only for someone who may change the loan. The card shows while something is left to answer; the
 * months nothing pays and the runs linked so far stay below it as two folded lines.
 *
 * No list draws more than it shows: the found payments and the months nothing pays open a year at
 * a time, and a question's payments open with its chevron.
 */
import { createEffect, createMemo, createResource, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { apiGet, listRows } from '../../core/api'
import { linkRun, markNotThisLoan, takeBackRun, undoNotThisLoan } from './loanHistoryApi'
import { LoanPickPayment } from './LoanPickPayment'
import {
  addToPlanRole,
  byYear,
  chargeText,
  foundLine,
  hasWork,
  linkedLine,
  linkedRuns,
  linkLabel,
  linksOf,
  notFound,
  outsideLinks,
  questionFacts,
  questionText,
  questionTitle,
  runLine,
  showsText,
  transactionsOf,
} from './loanReview'
import styles from './LoanReview.module.css'
import type { JSX } from 'solid-js'
import type {
  LoanHistoryProposal,
  MatchQuestion,
  ProposedLink,
} from '../../../../shared/loanHistory/types'
import type { Formats } from './loanCopy'
import type { HistoryLoan, LoanHistory } from './loanHistoryApi'
import type { ReviewNames } from './loanReview'
import type { ReviewActions } from './loanReviewActions'

export interface ReviewLoan extends HistoryLoan {
  name: string
}

/** An extra payment or a fee to add to the plan, with its day and amount. */
export interface AddToPlan {
  role: 'extra' | 'fee'
  date: string
  amount: number
}

interface Props {
  loan: ReviewLoan
  history: LoanHistory
  actions: ReviewActions
  names: ReviewNames
  /** Opened by "Review N payments": the card is brought into view and its head takes focus. */
  focusOnOpen?: boolean
  onFocused?: () => void
  onAddToPlan: (item: AddToPlan) => void
}

function Chevron(props: { open: boolean }) {
  return (
    <svg
      class={styles.chevronIcon}
      classList={{ [styles.chevronOpen]: props.open }}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

/** The names of the loan's profile's accounts and categories, for the titles and the rows. */
export function createNames(loan: () => HistoryLoan, formats: () => Formats): ReviewNames {
  const read = (path: string) => async () => {
    try {
      const rows = listRows<{ id: number; name: string }>(
        await apiGet(path, 'active', { profileId: loan().profile_id })
      )
      return new Map(rows.map((r) => [r.id, r.name]))
    } catch (err) {
      console.error(`Failed to read ${path} for the loan review`, err)
      return new Map<number, string>()
    }
  }
  const [accounts] = createResource(() => loan().profile_id, read('/api/accounts'))
  const [categories] = createResource(() => loan().profile_id, read('/api/categories'))
  return {
    money: (amount) => formats().money(amount),
    account: (id) => (id === null ? null : (accounts.latest?.get(id) ?? null)),
    category: (id) => (id === null ? null : (categories.latest?.get(id) ?? null)),
  }
}

/** One payment of a list: its day, the bank's text and account, and the amount. */
function PaymentRow(props: {
  link: ProposedLink
  names: ReviewNames
  action?: { label: string; onClick: () => void }
}) {
  const account = () => props.names.account(props.link.charge.account_id)
  return (
    <li class={styles.payment} data-test-id="loan-review-payment">
      <span class={styles.paymentDay}>{formatDate(props.link.charge.date)}</span>
      <span class={styles.paymentText}>
        {chargeText(props.link.charge.text)}
        {account() ? ` · ${account()}` : ''}
      </span>
      <span class={styles.paymentAmount}>{props.names.money(props.link.amount)}</span>
      <Show when={props.action}>
        {(action) => (
          <span class={styles.paymentWide}>
            <span class={styles.foldSub}>Due {formatDate(props.link.due_date)}</span>
            <button
              type="button"
              class={styles.quiet}
              data-test-id="loan-review-payment-not"
              onClick={() => {
                action().onClick()
              }}
            >
              {action().label}
            </button>
          </span>
        )}
      </Show>
    </li>
  )
}

/** Items a year at a time: a year's worth or less is shown as it is, more fold by year, one open at a time. */
function ByYear<T>(props: {
  items: readonly T[]
  dateOf: (item: T) => string
  label: (year: string, items: readonly T[]) => string
  children: (items: readonly T[]) => JSX.Element
  testId: string
}) {
  const years = createMemo(() => byYear(props.items, props.dateOf))
  const [open, setOpen] = createSignal<string | null>(null)
  return (
    <Show
      when={years().length > 1 && props.items.length > 12}
      fallback={props.children(props.items)}
    >
      <For each={years()}>
        {([year, items]) => (
          <div class={styles.year} data-test-id={props.testId}>
            <button
              type="button"
              class={styles.fold}
              aria-expanded={open() === year}
              onClick={() => setOpen((at) => (at === year ? null : year))}
            >
              <span>
                {year} <span class={styles.foldSub}>{props.label(year, items)}</span>
              </span>
              <Chevron open={open() === year} />
            </button>
            <Show when={open() === year}>{props.children(items)}</Show>
          </div>
        )}
      </For>
    </Show>
  )
}

export default function LoanReview(props: Props) {
  const names = () => props.names
  const hidden = () => props.actions.hidden()
  const busy = () => props.actions.busy()
  const [openQuestion, setOpenQuestion] = createSignal<string | null>(null)
  const [foundOpen, setFoundOpen] = createSignal(false)
  const [missingOpen, setMissingOpen] = createSignal(false)
  const [runsOpen, setRunsOpen] = createSignal(false)
  const [picking, setPicking] = createSignal<string | null>(null)
  let card: HTMLElement | undefined
  let head: HTMLHeadingElement | undefined
  let listEl: HTMLUListElement | undefined

  const proposal = (): LoanHistoryProposal | null => props.history.latest() ?? null
  const questions = createMemo(() =>
    (proposal()?.questions ?? []).filter((q) => !hidden().has(`q:${q.key}`))
  )
  const found = createMemo(() =>
    hidden().has('found')
      ? []
      : (proposal()?.found ?? []).filter((l) => !hidden().has(`t:${String(l.transaction_id)}`))
  )
  const missing = createMemo(() => {
    const p = proposal()
    if (!p) return { before: [], open: [] }
    const all = notFound(p)
    return {
      before: hidden().has('before') ? [] : all.before,
      open: all.open.filter((d) => !hidden().has(`d:${d}`)),
    }
  })
  const runs = createMemo(() => {
    const p = proposal()
    return p ? linkedRuns(p).filter((r) => !hidden().has(`r:${r.runId}`)) : []
  })
  const working = () => {
    const p = proposal()
    return p !== null && hasWork(p) && (questions().length > 0 || found().length > 0)
  }

  createEffect(() => {
    if (!props.focusOnOpen || !proposal()) return
    queueMicrotask(() => {
      const target =
        card ?? document.querySelector<HTMLElement>('[data-test-id="loan-review-folded"]')
      target?.scrollIntoView?.({ block: 'start' })
      head?.focus({ preventScroll: true })
      props.onFocused?.()
    })
  })

  /** Focus after an answer: the next question's title, else the card's head. */
  const focusNext = (index: number) => {
    queueMicrotask(() => {
      const titles = listEl?.querySelectorAll<HTMLElement>(
        '[data-test-id="loan-review-question-title"]'
      )
      const next = titles?.[Math.min(index, (titles?.length ?? 1) - 1)]
      ;(next ?? head)?.focus({ preventScroll: true })
    })
  }

  const act = (options: Parameters<ReviewActions['act']>[0] & { focusAt?: number }) => {
    if (options.focusAt !== undefined) focusNext(options.focusAt)
    return props.actions.act(options)
  }
  const linked = (n: number) => (n === 1 ? 'Linked 1 payment.' : `Linked ${String(n)} payments.`)

  const answer = (q: MatchQuestion, index: number) => {
    const role = addToPlanRole(q)
    void act({
      hide: [`q:${q.key}`],
      focusAt: index,
      failure: "Couldn't link the payments. Try again.",
      write: async () => {
        const run = await linkRun(props.loan, linksOf(q.links))
        const message = linked(transactionsOf(q.links).length)
        const first = q.links[0]
        if (role && first) {
          return {
            message,
            action: {
              label: 'Add to the plan',
              onClick: () => {
                props.onAddToPlan({ role, date: first.charge.date, amount: first.charge.amount })
              },
            },
          }
        }
        return { message, undo: () => takeBackRun(props.loan, run.run_id) }
      },
    })
  }

  const notThis = (ids: number[], hide: string[], focusAt?: number) => {
    void act({
      hide,
      focusAt,
      failure: "Couldn't leave them out. Try again.",
      write: async () => {
        await markNotThisLoan(props.loan, ids)
        return {
          message:
            ids.length === 1
              ? 'Left out: not this loan.'
              : `Left out ${String(ids.length)} payments: not this loan.`,
          undo: () => undoNotThisLoan(props.loan, ids),
        }
      },
    })
  }

  const linkFound = () => {
    const links = found()
    void act({
      hide: ['found'],
      failure: "Couldn't link the payments. Try again.",
      write: () => props.actions.link(linksOf(links), linked(transactionsOf(links).length)),
    })
  }

  const paidAnotherWay = (dates: string[], hide: string[]) => {
    const p = proposal()
    if (!p) return
    void act({
      hide,
      failure: "Couldn't mark it as paid another way. Try again.",
      write: () =>
        props.actions.link(
          outsideLinks(p, dates),
          dates.length === 1
            ? `${formatDate(dates[0]!, 'month')} paid another way.`
            : `${String(dates.length)} months paid another way.`
        ),
    })
  }

  const picked = (dueDate: string, charge: { id: number; amount: number }) => {
    setPicking(null)
    void act({
      hide: [`d:${dueDate}`],
      failure: "Couldn't link the payment. Try again.",
      write: () =>
        props.actions.link(
          [
            {
              transaction_id: charge.id,
              due_date: dueDate,
              role: 'installment',
              amount: charge.amount,
              found_by: 'person',
            },
          ],
          `Linked to ${formatDate(dueDate, 'month')}.`
        ),
    })
  }

  const linkedRows = () => runs().reduce((n, run) => n + run.payments, 0)
  const more = () => (proposal()?.counts.linked ?? 0) > 0 || questions().length > 0
  const missingCount = () => missing().open.length + missing().before.length

  return (
    <Show
      when={proposal()}
      fallback={
        <Show when={props.history.failed()}>
          <p class={styles.failed} role="alert" data-test-id="loan-review-failed">
            The loan's payments didn't load.{' '}
            <button
              type="button"
              class={styles.quiet}
              onClick={() => {
                props.history.reload()
              }}
            >
              Try again
            </button>
          </p>
        </Show>
      }
    >
      {(p) => (
        <div class={styles.review} data-test-id="loan-review">
          <p class={styles.visuallyHidden} aria-live="polite" data-test-id="loan-review-said">
            {props.actions.said()}
          </p>
          <Show when={working()}>
            <section
              ref={card}
              class={styles.card}
              aria-labelledby="loan-review-head"
              data-test-id="loan-review-card"
            >
              <div class={styles.head}>
                <h2 id="loan-review-head" ref={head} class={styles.headTitle} tabIndex={-1}>
                  Payments so far
                </h2>
                <span class={styles.headCount} data-test-id="loan-review-count">
                  {linkedLine(p())}
                </span>
              </div>

              <Show when={questions().length > 0}>
                <ul class={styles.list} ref={listEl} data-test-id="loan-review-questions">
                  <For each={questions()}>
                    {(q, i) => {
                      const id = `loan-review-q-${q.key.replace(/[^a-z0-9-]/gi, '-')}`
                      const isOpen = () => openQuestion() === q.key
                      return (
                        <li
                          class={styles.question}
                          data-test-id="loan-review-question"
                          data-kind={q.kind}
                        >
                          <div class={styles.questionTop}>
                            <h3
                              class={styles.questionTitle}
                              tabIndex={-1}
                              id={`${id}-title`}
                              data-test-id="loan-review-question-title"
                            >
                              {questionTitle(q, names())}
                            </h3>
                            <button
                              type="button"
                              class={styles.chevron}
                              aria-expanded={isOpen()}
                              aria-controls={`${id}-payments`}
                              aria-label={`The payments of ${questionTitle(q, names())}`}
                              data-test-id="loan-review-question-open"
                              onClick={() => setOpenQuestion((at) => (at === q.key ? null : q.key))}
                            >
                              <Chevron open={isOpen()} />
                            </button>
                          </div>
                          <p class={styles.facts} data-test-id="loan-review-question-facts">
                            {questionFacts(q, names())}
                          </p>
                          <Show when={showsText(q)}>
                            <p
                              class={styles.text}
                              title={questionText(q)}
                              data-test-id="loan-review-question-text"
                            >
                              {questionText(q)}
                            </p>
                          </Show>
                          <div class={styles.actions}>
                            <button
                              type="button"
                              class={styles.primary}
                              disabled={busy()}
                              data-test-id="loan-review-link"
                              onClick={() => {
                                answer(q, i())
                              }}
                            >
                              {linkLabel(q.links)}
                            </button>
                            <button
                              type="button"
                              class={styles.secondary}
                              disabled={busy()}
                              data-test-id="loan-review-not"
                              onClick={() => {
                                notThis(transactionsOf(q.links), [`q:${q.key}`], i())
                              }}
                            >
                              Not this loan
                            </button>
                          </div>
                          <Show when={isOpen()}>
                            <div id={`${id}-payments`}>
                              <ByYear
                                items={q.links}
                                dateOf={(l) => l.due_date}
                                label={(_, items) => `${String(items.length)} payments`}
                                testId="loan-review-question-year"
                              >
                                {(items) => (
                                  <ul class={styles.payments}>
                                    <For each={items}>
                                      {(link) => <PaymentRow link={link} names={names()} />}
                                    </For>
                                  </ul>
                                )}
                              </ByYear>
                            </div>
                          </Show>
                        </li>
                      )
                    }}
                  </For>
                </ul>
              </Show>

              <Show when={found().length > 0}>
                <div class={styles.question} data-test-id="loan-review-found">
                  <div class={styles.questionTop}>
                    <h3 class={styles.foundLine} data-test-id="loan-review-found-line">
                      {foundLine(found().length, more())}
                    </h3>
                    <button
                      type="button"
                      class={styles.chevron}
                      aria-expanded={foundOpen()}
                      aria-label={`The ${foundLine(found().length, more())}`}
                      data-test-id="loan-review-found-open"
                      onClick={() => setFoundOpen((o) => !o)}
                    >
                      <Chevron open={foundOpen()} />
                    </button>
                  </div>
                  <div class={styles.actions}>
                    <button
                      type="button"
                      class={styles.primary}
                      disabled={busy()}
                      data-test-id="loan-review-found-link"
                      onClick={linkFound}
                    >
                      {linkLabel(found())}
                    </button>
                  </div>
                  <Show when={foundOpen()}>
                    <ByYear
                      items={found()}
                      dateOf={(l) => l.due_date}
                      label={(_, items) => `${String(items.length)} payments`}
                      testId="loan-review-found-year"
                    >
                      {(items) => (
                        <ul class={styles.payments}>
                          <For each={items}>
                            {(link) => (
                              <PaymentRow
                                link={link}
                                names={names()}
                                action={{
                                  label: 'Not this loan',
                                  onClick: () => {
                                    notThis(
                                      [link.transaction_id],
                                      [`t:${String(link.transaction_id)}`]
                                    )
                                  },
                                }}
                              />
                            )}
                          </For>
                        </ul>
                      )}
                    </ByYear>
                  </Show>
                </div>
              </Show>
            </section>
          </Show>

          <Show when={missingCount() > 0 || runs().length > 0}>
            <div class={styles.folded} data-test-id="loan-review-folded">
              <Show when={missingCount() > 0}>
                <div class={styles.section} data-test-id="loan-review-missing">
                  <button
                    type="button"
                    class={styles.fold}
                    aria-expanded={missingOpen()}
                    data-test-id="loan-review-missing-open"
                    onClick={() => setMissingOpen((o) => !o)}
                  >
                    <span>
                      No payment found{' '}
                      <span class={styles.foldSub}>
                        {missingCount() === 1 ? '1 month' : `${String(missingCount())} months`}
                      </span>
                    </span>
                    <Chevron open={missingOpen()} />
                  </button>
                  <Show when={missingOpen()}>
                    <Show when={missing().before.length > 0}>
                      <div class={styles.month} data-test-id="loan-review-before">
                        <span class={styles.monthName}>
                          {missing().before.length === 1
                            ? `${formatDate(missing().before[0]!, 'month')}, before your first transaction`
                            : `${formatDate(missing().before[0]!, 'month')} to ${formatDate(missing().before[missing().before.length - 1]!, 'month')}, before your first transaction`}
                        </span>
                        <button
                          type="button"
                          class={styles.quiet}
                          disabled={busy()}
                          data-test-id="loan-review-before-outside"
                          onClick={() => {
                            paidAnotherWay(missing().before, ['before'])
                          }}
                        >
                          Paid another way
                        </button>
                      </div>
                    </Show>
                    <ByYear
                      items={missing().open}
                      dateOf={(d) => d}
                      label={(_, items) =>
                        items.length === 1 ? '1 month' : `${String(items.length)} months`
                      }
                      testId="loan-review-missing-year"
                    >
                      {(dates) => (
                        <For each={dates}>
                          {(date) => (
                            <div class={styles.month} data-test-id="loan-review-missing-month">
                              <span class={styles.monthName}>{formatDate(date, 'month')}</span>
                              <span class={styles.monthActions}>
                                <button
                                  type="button"
                                  class={styles.quiet}
                                  disabled={busy()}
                                  data-test-id="loan-review-outside"
                                  onClick={() => {
                                    paidAnotherWay([date], [`d:${date}`])
                                  }}
                                >
                                  Paid another way
                                </button>
                                <button
                                  type="button"
                                  class={styles.quiet}
                                  disabled={busy()}
                                  data-test-id="loan-review-pick"
                                  onClick={() => setPicking(date)}
                                >
                                  Pick a payment
                                </button>
                              </span>
                            </div>
                          )}
                        </For>
                      )}
                    </ByYear>
                  </Show>
                </div>
              </Show>
              <Show when={runs().length > 0}>
                <div class={styles.section} data-test-id="loan-review-runs">
                  <button
                    type="button"
                    class={styles.fold}
                    aria-expanded={runsOpen()}
                    data-test-id="loan-review-runs-open"
                    onClick={() => setRunsOpen((o) => !o)}
                  >
                    <span>
                      Linked{' '}
                      <span class={styles.foldSub}>
                        {linkedRows() === 1 ? '1 payment' : `${String(linkedRows())} payments`}
                      </span>
                    </span>
                    <Chevron open={runsOpen()} />
                  </button>
                  <Show when={runsOpen()}>
                    <For each={runs()}>
                      {(run) => (
                        <div class={styles.month} data-test-id="loan-review-run">
                          <span class={styles.monthName}>{runLine(run)}</span>
                          <button
                            type="button"
                            class={styles.quiet}
                            disabled={busy()}
                            data-test-id="loan-review-take-back"
                            onClick={() => {
                              props.actions.takeBack(run.runId)
                            }}
                          >
                            Take back
                          </button>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={picking()}>
            {(date) => (
              <LoanPickPayment
                loan={props.loan}
                dueDate={date()}
                names={names()}
                exclude={
                  new Set(
                    p()
                      .linked.map((l) => l.transaction_id)
                      .filter((id): id is number => id !== null)
                  )
                }
                onPick={(charge) => {
                  picked(date(), charge)
                }}
                onClose={() => setPicking(null)}
              />
            )}
          </Show>
        </div>
      )}
    </Show>
  )
}

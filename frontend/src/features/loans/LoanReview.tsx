/**
 * The review of a loan's payments, above the schedule on Month by month (approved design, audit
 * 6.0.1 section 6). Every press does what it says at once and the toast offers Undo: a question's
 * button links its payments as one run, "Not this loan" leaves them out, and the proposal is read
 * again. Nothing waits for a Save, so leaving halfway loses nothing.
 *
 * Only for someone who may change the loan. The card shows while something is left to answer; the
 * months nothing pays and the runs linked so far stay below it as two folded lines. After a link the
 * toast's "Show", and later the run's own in Linked, opens where the payments stand (loanRoute.ts
 * showPayments): the schedule's Paid cells, or for a payment that pays no month its line in Linked.
 *
 * No list draws more than it shows: the found payments and the months nothing pays open a year at
 * a time, and a question's payments open with its chevron. Rows are kept from one read to the next
 * by their keys (keyedRows.ts), so focus and an open year stay where they are; where a press leaves
 * focus and the page is landing.ts.
 */
import { createEffect, createMemo, createResource, createSignal, For, on, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { answered } from '../../core/answered'
import { apiGet, listRows } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { keyedRows } from './keyedRows'
import { bringIntoView, foldsAround, landing, nextRowButton } from './landing'
import { linkRun, markNotThisLoan, takeBackRun, undoNotThisLoan } from './loanHistoryApi'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { LoanPickPayment } from './LoanPickPayment'
import {
  addToPlanRole,
  byYear,
  chargeText,
  hasPaidCell,
  hasWork,
  linkedCount,
  linkedLine,
  linkedRuns,
  linkLabel,
  linksOf,
  notFound,
  outsideAmount,
  outsideLinks,
  questionFacts,
  questionText,
  questionTitle,
  restLabel,
  runLinkedLine,
  showsText,
  transactionsOf,
} from './loanReview'
import { LOAN_REVIEW } from './loanReview.messages'
import styles from './LoanReview.module.css'
import { showPayments } from './loanRoute'
import type { Accessor, JSX } from 'solid-js'
import type { MatchQuestion, ProposedLink } from '../../../../shared/loanHistory/types'
import type { Formats } from './loanCopy'
import type { HistoryLoan, LoanHistory } from './loanHistoryApi'
import type { LinkedRun, ReviewNames } from './loanReview'
import type { ActOptions, ReviewActions } from './loanReviewActions'

/** Up to this many questions are drawn whole; of more, the first SHOWN_FIRST. */
const SHOWN_WHOLE = 10
const SHOWN_FIRST = 8

/** How long the toast stays that takes back an answer for everything left. */
const REST_TOAST_MS = 10_000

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
  onAddToPlan: (loanId: number, item: AddToPlan) => void
  /** Where focus goes when nothing of the review is left: the schedule's heading. */
  afterReview?: () => HTMLElement | null | undefined
  /** The runs "Show" asked for whose payments pay no month: Linked opens at the first. */
  shownRuns?: readonly string[]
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

/**
 * The names of the loan's profile's accounts and categories, for the titles and the rows. Read the
 * first time a name is asked for: a loan page whose Month by month is never opened reads neither.
 */
export function createNames(loan: () => HistoryLoan, formats: () => Formats): ReviewNames {
  const [wanted, setWanted] = createSignal(false)
  const want = () => {
    if (!wanted()) queueMicrotask(() => setWanted(true))
  }
  const read = (path: string) => async (profileId: number) => {
    try {
      const rows = listRows<{ id: number; name: string }>(
        await apiGet(path, 'active', { profileId })
      )
      return new Map(rows.map((r) => [r.id, r.name]))
    } catch (err) {
      console.error(`Failed to read ${path} for the loan review`, err)
      return new Map<number, string>()
    }
  }
  const source = () => (wanted() ? loan().profile_id : false)
  const [accounts] = createResource(source, read('/api/accounts'))
  const [categories] = createResource(source, read('/api/categories'))
  return {
    money: (amount) => formats().money(amount),
    account: (id) => {
      if (id === null) return null
      want()
      return answered(accounts)?.get(id) ?? null
    },
    category: (id) => {
      if (id === null) return null
      want()
      return answered(categories)?.get(id) ?? null
    },
  }
}

const linkKey = (l: ProposedLink) => `${String(l.transaction_id)}|${l.due_date}|${l.role}`

/** One payment of a list: its day, the bank's text and account, and the amount. */
function PaymentRow(props: {
  link: ProposedLink
  names: ReviewNames
  action?: { label: string; onClick: (button: HTMLElement) => void }
}) {
  const account = () => props.names.account(props.link.charge.account_id)
  return (
    <li class={styles.payment} data-row data-test-id="loan-review-payment">
      <span class={styles.paymentDay}>{formatDate(props.link.charge.date)}</span>
      <span class={styles.paymentText}>
        {chargeText(props.link.charge.text)}
        {account() ? ` · ${account()}` : ''}
      </span>
      <span class={styles.paymentAmount}>{props.names.money(props.link.amount)}</span>
      <Show when={props.action}>
        {(action) => (
          <span class={styles.paymentWide}>
            <span class={styles.foldSub}>
              {LOAN_PAYMENT.due({ day: formatDate(props.link.due_date) })}
            </span>
            <button
              type="button"
              class={styles.quiet}
              data-test-id="loan-review-payment-not"
              onClick={(e) => {
                action().onClick(e.currentTarget)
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

/** Payments in a list, each row kept by its key. */
function Payments(props: {
  items: Accessor<readonly ProposedLink[]>
  names: ReviewNames
  action?: (link: ProposedLink) => { label: string; onClick: (button: HTMLElement) => void }
}) {
  const rows = keyedRows(props.items, linkKey)
  return (
    <ul class={styles.payments}>
      <For each={rows.keys()}>
        {(key) => {
          const link = rows.row(key)
          return (
            <PaymentRow
              link={link()}
              names={props.names}
              action={props.action ? props.action(link()) : undefined}
            />
          )
        }}
      </For>
    </ul>
  )
}

/** A title that wraps after its dash, dot or comma only: never inside "Nov 2026" or "13 payments". */
const whole = (title: string) => title.replace(/([^·,]) /g, '$1\u00a0')

/**
 * Items a year at a time: a year's worth or less is shown as it is, more fold by year, one open at
 * a time. The years are kept by their number, so the open one stays open after a read.
 */
function ByYear<T>(props: {
  items: readonly T[]
  dateOf: (item: T) => string
  label: (year: string, items: readonly T[]) => string
  children: (items: Accessor<readonly T[]>) => JSX.Element
  testId: string
}) {
  const years = createMemo(() => new Map(byYear(props.items, props.dateOf)))
  const keys = createMemo(() => [...years().keys()])
  const [open, setOpen] = createSignal<string | null>(null)
  return (
    <Show
      when={keys().length > 1 && props.items.length > 12}
      fallback={props.children(() => props.items)}
    >
      <For each={keys()}>
        {(year) => {
          const items = () => years().get(year) ?? []
          return (
            <div class={styles.year} data-test-id={props.testId} data-fold-group>
              <button
                type="button"
                class={styles.fold}
                data-fold
                aria-expanded={open() === year}
                onClick={() => setOpen((at) => (at === year ? null : year))}
              >
                <span>
                  {year} <span class={styles.foldSub}>{props.label(year, items())}</span>
                </span>
                <Chevron open={open() === year} />
              </button>
              <Show when={open() === year}>{props.children(items)}</Show>
            </div>
          )
        }}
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
  const [picking, setPicking] = createSignal<{ date: string; settle: () => void } | null>(null)
  let card: HTMLElement | undefined
  let head: HTMLHeadingElement | undefined
  let listEl: HTMLUListElement | undefined
  let foundHead: HTMLHeadingElement | undefined
  let folded: HTMLDivElement | undefined

  const proposal = () => props.history.latest() ?? null
  const questions = createMemo(() =>
    (proposal()?.questions ?? []).filter((q) => !hidden().has(`q:${q.key}`))
  )
  // Of more questions than SHOWN_WHOLE, the first SHOWN_FIRST are drawn, then "Show N more": the rest
  // of the card, and the schedule under it, stay within reach.
  const [allShown, setAllShown] = createSignal(false)
  const drawn = createMemo(() =>
    allShown() || questions().length <= SHOWN_WHOLE
      ? questions()
      : questions().slice(0, SHOWN_FIRST)
  )
  const questionRows = keyedRows(drawn, (q) => q.key)
  const found = createMemo(() =>
    hidden().has('found')
      ? []
      : (proposal()?.found ?? []).filter((l) => !hidden().has(`t:${String(l.transaction_id)}`))
  )
  /** Every payment the card still asks about, drawn or not. */
  const left = createMemo(() =>
    transactionsOf([...questions().flatMap((q) => q.links), ...found()])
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
    return p
      ? linkedRuns(p).filter(
          (r) =>
            !hidden().has(`r:${r.runId}`) && !r.rows.every((l) => hidden().has(`l:${String(l.id)}`))
        )
      : []
  })
  const runRows = keyedRows(runs, (r) => r.runId)
  const working = () => {
    const p = proposal()
    return p !== null && hasWork(p) && (questions().length > 0 || found().length > 0)
  }

  createEffect(() => {
    if (!props.focusOnOpen || !proposal()) return
    queueMicrotask(() => {
      ;(card ?? folded)?.scrollIntoView?.({ block: 'start' })
      head?.focus({ preventScroll: true })
      props.onFocused?.()
    })
  })

  createEffect(
    on(
      () => props.shownRuns,
      (shown) => {
        if (!shown?.length) return
        setRunsOpen(true)
        queueMicrotask(() => {
          const line = folded?.querySelector<HTMLElement>('[data-shown]')
          const title = line?.querySelector<HTMLElement>('[data-test-id="loan-review-run-title"]')
          if (line && title) bringIntoView(line, title)
        })
      }
    )
  )

  /** Where focus goes when the press's own row and list are gone, in order. */
  const rest = () => [
    foundHead,
    folded?.querySelector<HTMLElement>('[data-fold]'),
    props.afterReview?.(),
  ]
  /** After a question is answered: the next question's title, then the rest. */
  const afterQuestion = (index: number) =>
    landing(null, {
      then: () => [
        listEl?.querySelectorAll<HTMLElement>('[data-test-id="loan-review-question-title"]')[index],
        ...rest(),
      ],
    })
  /** After a press inside a list: the next row's same button, the list's fold, then the rest. */
  const afterRow = (button: HTMLElement, keepPlace = false) => {
    const folds = foldsAround(button)
    return landing(button, {
      next: nextRowButton(button),
      then: () => [...folds, ...rest()],
      keepPlace,
    })
  }

  const act = (options: ActOptions) => props.actions.act(options)

  const answer = (q: MatchQuestion, index: number) => {
    // The toast outlives this page: what it opens or undoes is of the loan of the press.
    const { loan } = props
    const role = addToPlanRole(q)
    const n = transactionsOf(q.links).length
    void act({
      hide: [`q:${q.key}`],
      settle: afterQuestion(index),
      failure: LOAN_REVIEW.notLinkedMany,
      write: async () => {
        const { run_id: run } = await linkRun(loan, linksOf(q.links))
        const first = q.links[0]
        if (role && first) {
          return {
            message: LOAN_REVIEW.linked(n),
            run,
            action: {
              label: LOAN_REVIEW.addToPlan,
              onClick: () => {
                const { date, amount } = first.charge
                props.onAddToPlan(loan.id, { role, date, amount })
              },
            },
          }
        }
        return {
          message: LOAN_REVIEW.linked(n),
          run,
          undo: () => takeBackRun(loan, run),
          undone: LOAN_REVIEW.unlinked(n),
        }
      },
    })
  }

  const showAll = () => {
    const next = drawn().length
    setAllShown(true)
    const titles = listEl?.querySelectorAll<HTMLElement>(
      '[data-test-id="loan-review-question-title"]'
    )
    titles?.[next]?.focus()
  }

  const notThis = (ids: number[], hide: string[], settle: () => void, durationMs?: number) => {
    const { loan } = props
    void act({
      hide,
      settle,
      failure: LOAN_REVIEW.notLeftOut,
      write: async () => {
        await markNotThisLoan(loan, ids)
        return {
          message: LOAN_REVIEW.leftOut(ids.length),
          undo: () => undoNotThisLoan(loan, ids),
          undone: LOAN_REVIEW.backInReview(ids.length),
          durationMs,
        }
      },
    })
  }

  /** Once the card is gone: the first folded line, else the schedule. */
  const afterCard = () =>
    landing(null, {
      then: () => [folded?.querySelector<HTMLElement>('[data-fold]'), props.afterReview?.()],
    })

  const linkFound = () => {
    const links = found()
    void act({
      hide: ['found'],
      settle: afterCard(),
      failure: LOAN_REVIEW.notLinkedMany,
      write: () =>
        props.actions.link(linksOf(links), LOAN_REVIEW.linked(transactionsOf(links).length)),
    })
  }

  /** "Not this loan" for all the card still asks about. Its toast stays longer: Undo is the way back. */
  const noneOfThem = () => {
    notThis(left(), [...questions().map((q) => `q:${q.key}`), 'found'], afterCard(), REST_TOAST_MS)
  }

  const paidAnotherWay = (dates: string[], hide: string[], settle: () => void) => {
    const p = proposal()
    if (!p) return
    void act({
      hide,
      settle,
      failure: LOAN_REVIEW.notMarked,
      write: () =>
        props.actions.link(
          outsideLinks(p, dates),
          dates.length === 1
            ? LOAN_REVIEW.monthAnotherWay({ month: formatDate(dates[0]!, 'month') })
            : LOAN_REVIEW.monthsAnotherWay(dates.length)
        ),
    })
  }

  const picked = (dueDate: string, charge: { id: number; amount: number }, settle: () => void) => {
    setPicking(null)
    void act({
      hide: [`d:${dueDate}`],
      settle,
      failure: LOAN_REVIEW.notLinked,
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
          LOAN_REVIEW.linkedTo({ month: formatDate(dueDate, 'month') })
        ),
    })
  }

  const more = () => (proposal()?.counts.linked ?? 0) > 0 || questions().length > 0
  const missingCount = () => missing().open.length + missing().before.length

  return (
    <Show
      when={proposal()}
      fallback={
        <Show when={props.history.failed()}>
          <p class={styles.failed} role="alert" data-test-id="loan-review-failed">
            {LOAN_REVIEW.notLoaded}{' '}
            <button
              type="button"
              class={styles.quiet}
              onClick={() => {
                props.history.reload()
              }}
            >
              {WORDS.tryAgain}
            </button>
          </p>
        </Show>
      }
    >
      {(p) => (
        <div class={styles.review} data-test-id="loan-review">
          <Show when={working()}>
            <section
              ref={card}
              class={styles.card}
              aria-labelledby="loan-review-head"
              data-test-id="loan-review-card"
            >
              <div class={styles.head}>
                <h2 id="loan-review-head" ref={head} class={styles.headTitle} tabIndex={-1}>
                  {LOAN_REVIEW.heading}
                </h2>
                <span class={styles.headCount} data-test-id="loan-review-count">
                  {linkedLine(p())}
                </span>
              </div>

              <Show when={questions().length > 0}>
                <ul class={styles.list} ref={listEl} data-test-id="loan-review-questions">
                  <For each={questionRows.keys()}>
                    {(key, i) => {
                      const q = questionRows.row(key)
                      const id = `loan-review-q-${key.replace(/[^a-z0-9-]/gi, '-')}`
                      const isOpen = () => openQuestion() === key
                      return (
                        <li
                          class={styles.question}
                          data-row
                          data-test-id="loan-review-question"
                          data-kind={q().kind}
                        >
                          <div class={styles.questionTop}>
                            <h3
                              class={styles.questionTitle}
                              tabIndex={-1}
                              id={`${id}-title`}
                              data-test-id="loan-review-question-title"
                            >
                              {questionTitle(q(), names())}
                            </h3>
                            <button
                              type="button"
                              class={styles.chevron}
                              aria-expanded={isOpen()}
                              aria-controls={`${id}-payments`}
                              aria-label={LOAN_REVIEW.paymentsOf({
                                question: questionTitle(q(), names()),
                              })}
                              data-test-id="loan-review-question-open"
                              onClick={() => setOpenQuestion((at) => (at === key ? null : key))}
                            >
                              <Chevron open={isOpen()} />
                            </button>
                          </div>
                          <p class={styles.facts} data-test-id="loan-review-question-facts">
                            {questionFacts(q(), names())}
                          </p>
                          <Show when={showsText(q())}>
                            <p
                              class={styles.text}
                              title={questionText(q())}
                              data-test-id="loan-review-question-text"
                            >
                              {questionText(q())}
                            </p>
                          </Show>
                          <div class={styles.actions}>
                            <button
                              type="button"
                              class={styles.primary}
                              aria-disabled={busy() ? 'true' : undefined}
                              data-test-id="loan-review-link"
                              onClick={() => {
                                answer(q(), i())
                              }}
                            >
                              {linkLabel(q().links)}
                            </button>
                            <button
                              type="button"
                              class={styles.secondary}
                              aria-disabled={busy() ? 'true' : undefined}
                              data-test-id="loan-review-not"
                              onClick={() => {
                                notThis(transactionsOf(q().links), [`q:${key}`], afterQuestion(i()))
                              }}
                            >
                              {LOAN_REVIEW.notThisLoan}
                            </button>
                          </div>
                          <Show when={isOpen()}>
                            <div id={`${id}-payments`}>
                              <ByYear
                                items={q().links}
                                dateOf={(l) => l.due_date}
                                label={(_, items) => LOAN_REVIEW.payments(items.length)}
                                testId="loan-review-question-year"
                              >
                                {(items) => <Payments items={items} names={names()} />}
                              </ByYear>
                            </div>
                          </Show>
                        </li>
                      )
                    }}
                  </For>
                </ul>
              </Show>
              <Show when={drawn().length < questions().length}>
                <button
                  type="button"
                  class={`${styles.quiet} ${styles.foot}`}
                  data-test-id="loan-review-more"
                  onClick={showAll}
                >
                  {LOAN_REVIEW.showMore(questions().length - drawn().length)}
                </button>
              </Show>

              <Show when={found().length > 0}>
                <div class={styles.question} data-test-id="loan-review-found" data-fold-group>
                  <div class={styles.questionTop}>
                    <h3
                      ref={foundHead}
                      class={styles.foundLine}
                      tabIndex={-1}
                      data-test-id="loan-review-found-line"
                    >
                      {more()
                        ? LOAN_REVIEW.matchingMore(found().length)
                        : LOAN_REVIEW.matching(found().length)}
                    </h3>
                    <button
                      type="button"
                      class={styles.chevron}
                      data-fold
                      aria-expanded={foundOpen()}
                      aria-label={
                        more()
                          ? LOAN_REVIEW.theMatchingMore(found().length)
                          : LOAN_REVIEW.theMatching(found().length)
                      }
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
                      aria-disabled={busy() ? 'true' : undefined}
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
                      label={(_, items) => LOAN_REVIEW.payments(items.length)}
                      testId="loan-review-found-year"
                    >
                      {(items) => (
                        <Payments
                          items={items}
                          names={names()}
                          action={(link) => ({
                            label: LOAN_REVIEW.notThisLoan,
                            onClick: (button) => {
                              notThis(
                                [link.transaction_id],
                                [`t:${String(link.transaction_id)}`],
                                afterRow(button)
                              )
                            },
                          })}
                        />
                      )}
                    </ByYear>
                  </Show>
                </div>
              </Show>
              {/* One question alone has this answer beside its Link. */}
              <Show when={questions().length > 1 || found().length > 0}>
                <div class={styles.rest}>
                  <button
                    type="button"
                    class={styles.secondary}
                    aria-disabled={busy() ? 'true' : undefined}
                    data-test-id="loan-review-rest"
                    onClick={noneOfThem}
                  >
                    {restLabel(left().length)}
                  </button>
                </div>
              </Show>
            </section>
          </Show>

          <Show when={missingCount() > 0 || runs().length > 0}>
            <div ref={folded} class={styles.folded} data-test-id="loan-review-folded">
              <Show when={missingCount() > 0}>
                <div class={styles.section} data-test-id="loan-review-missing" data-fold-group>
                  <button
                    type="button"
                    class={styles.fold}
                    data-fold
                    aria-expanded={missingOpen()}
                    data-test-id="loan-review-missing-open"
                    onClick={() => setMissingOpen((o) => !o)}
                  >
                    <span>
                      {LOAN_REVIEW.noneFound}{' '}
                      <span class={styles.foldSub}>{LOAN_REVIEW.months(missingCount())}</span>
                    </span>
                    <Chevron open={missingOpen()} />
                  </button>
                  <Show when={missingOpen()}>
                    <Show when={missing().before.length > 0}>
                      <div class={styles.month} data-row data-test-id="loan-review-before">
                        <span class={styles.monthName}>
                          {missing().before.length === 1
                            ? LOAN_REVIEW.beforeFirst({
                                month: formatDate(missing().before[0]!, 'month'),
                              })
                            : LOAN_REVIEW.beforeFirstMonths({
                                from: formatDate(missing().before[0]!, 'month'),
                                to: formatDate(missing().before.at(-1)!, 'month'),
                              })}
                        </span>
                        <button
                          type="button"
                          class={styles.quiet}
                          aria-disabled={busy() ? 'true' : undefined}
                          data-test-id="loan-review-before-outside"
                          onClick={(e) => {
                            paidAnotherWay(missing().before, ['before'], afterRow(e.currentTarget))
                          }}
                        >
                          {LOAN_REVIEW.anotherWay}
                        </button>
                      </div>
                    </Show>
                    <ByYear
                      items={missing().open}
                      dateOf={(d) => d}
                      label={(_, items) => LOAN_REVIEW.months(items.length)}
                      testId="loan-review-missing-year"
                    >
                      {(dates) => (
                        <div>
                          <For each={dates()}>
                            {(date) => (
                              <div
                                class={styles.month}
                                data-row
                                data-test-id="loan-review-missing-month"
                              >
                                <span class={styles.monthName}>{formatDate(date, 'month')}</span>
                                <span class={styles.monthActions}>
                                  <button
                                    type="button"
                                    class={styles.quiet}
                                    aria-disabled={busy() ? 'true' : undefined}
                                    data-test-id="loan-review-outside"
                                    onClick={(e) => {
                                      paidAnotherWay(
                                        [date],
                                        [`d:${date}`],
                                        afterRow(e.currentTarget)
                                      )
                                    }}
                                  >
                                    {LOAN_REVIEW.anotherWay}
                                  </button>
                                  <button
                                    type="button"
                                    class={styles.quiet}
                                    aria-disabled={busy() ? 'true' : undefined}
                                    data-test-id="loan-review-pick"
                                    onClick={(e) => {
                                      // A pick made while another press is written would be lost.
                                      if (busy()) return
                                      setPicking({ date, settle: afterRow(e.currentTarget) })
                                    }}
                                  >
                                    {LOAN_REVIEW.pick}
                                  </button>
                                </span>
                              </div>
                            )}
                          </For>
                        </div>
                      )}
                    </ByYear>
                  </Show>
                </div>
              </Show>
              <Show when={runs().length > 0}>
                <div class={styles.section} data-test-id="loan-review-runs" data-fold-group>
                  <button
                    type="button"
                    class={styles.fold}
                    data-fold
                    aria-expanded={runsOpen()}
                    data-test-id="loan-review-runs-open"
                    onClick={() => setRunsOpen((o) => !o)}
                  >
                    <span>
                      {LOAN_REVIEW.linkedHeading}{' '}
                      <span class={styles.foldSub}>{linkedCount(runs())}</span>
                    </span>
                    <Chevron open={runsOpen()} />
                  </button>
                  <Show when={runsOpen()}>
                    <div>
                      <For each={runRows.keys()}>
                        {(key) => {
                          const run = runRows.row(key)
                          return (
                            <RunRow
                              run={run()}
                              shown={props.shownRuns?.includes(key) ?? false}
                              busy={busy()}
                              onShow={() => {
                                showPayments(props.loan.id, { run: key })
                              }}
                              onTakeBack={(button) => {
                                props.actions.takeBack(key, afterRow(button, true))
                              }}
                              onAddToPlan={(item) => {
                                props.onAddToPlan(props.loan.id, item)
                              }}
                            />
                          )
                        }}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={picking()}>
            {(pick) => (
              <LoanPickPayment
                loan={props.loan}
                dueDate={pick().date}
                expected={outsideAmount(p(), pick().date)}
                names={names()}
                exclude={
                  new Set(
                    p()
                      .linked.map((l) => l.transaction_id)
                      .filter((id): id is number => id !== null)
                  )
                }
                onPick={(charge) => {
                  picked(pick().date, charge, pick().settle)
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

/**
 * One run in Linked: what it holds, when it was linked, Take back, and Show for the months it pays,
 * or Add to the plan.
 */
function RunRow(props: {
  run: LinkedRun
  /** "Show" asked for it: it stands here, with no month of its own. */
  shown: boolean
  busy: boolean
  onShow: () => void
  onTakeBack: (button: HTMLElement) => void
  onAddToPlan: (item: AddToPlan) => void
}) {
  return (
    <div
      class={`${styles.month} ${styles.run}`}
      classList={{ [styles.shown]: props.shown }}
      data-row
      data-shown={props.shown ? '' : undefined}
      data-test-id="loan-review-run"
    >
      <span class={styles.runText}>
        <span class={styles.monthName} tabIndex={-1} data-test-id="loan-review-run-title">
          {whole(props.run.title)}
        </span>
        <Show when={runLinkedLine(props.run)}>
          {(line) => <span class={styles.runDay}>{line()}</span>}
        </Show>
      </span>
      <span class={styles.monthActions}>
        <Show when={hasPaidCell(props.run)}>
          <button
            type="button"
            class={styles.quiet}
            data-test-id="loan-review-run-show"
            onClick={() => {
              props.onShow()
            }}
          >
            {LOAN_REVIEW.show}
          </button>
        </Show>
        <Show when={props.run.addToPlan}>
          {(item) => (
            <button
              type="button"
              class={styles.quiet}
              data-test-id="loan-review-run-add"
              onClick={() => {
                props.onAddToPlan(item())
              }}
            >
              {LOAN_REVIEW.addToPlan}
            </button>
          )}
        </Show>
        <button
          type="button"
          class={styles.quiet}
          aria-disabled={props.busy ? 'true' : undefined}
          data-test-id="loan-review-take-back"
          onClick={(e) => {
            props.onTakeBack(e.currentTarget)
          }}
        >
          {LOAN_REVIEW.takeBack}
        </button>
      </span>
    </div>
  )
}

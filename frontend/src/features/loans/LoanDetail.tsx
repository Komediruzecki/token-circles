/**
 * One loan: its name and where it stands, then its tabs. Compare (what a what-if changes),
 * Month by month (the review of its payments, for someone who may change it, above the schedule
 * with its Paid column), Extra payments and Costs. The payment history is read here once
 * (loanHistoryApi.ts) for the payment panel, the review and the Paid column.
 *
 * The page runs the shared engine on the loan as stored, so every figure here is the schedule the
 * calculate route returns. Local-first rows carry their rate periods and extra payments; the
 * Worker's list does not, so in cloud mode the loan's own read supplies them.
 */
import { createEffect, createMemo, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { nextPaymentMonth, runScenario, templateOptions } from '../../../../shared/loanScenarios'
import { amortizeLoan, followsBank } from '../../../../shared/loanSchedule'
import ConfirmButton from '../../components/ConfirmButton'
import { apiDelete, errorStatus, formatCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { invalidateEntity } from '../../core/dataVersions'
import { usePageActive } from '../../core/pageVisibility'
import { slots, withSlots } from '../../core/richText'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { bringIntoView, landing } from './landing'
import LoanCompare from './LoanCompare'
import { monthLong, yearlyRate } from './loanCopy'
import LoanCosts from './LoanCosts'
import { engineInput, savedExtras } from './loanData'
import LoanExtras from './LoanExtras'
import { LOAN_EXTRAS } from './loanExtras.messages'
import { createLoanHistory } from './loanHistoryApi'
import { LoanPaidSheet } from './LoanPaidSheet'
import { LoanPaymentPanel } from './LoanPaymentPanel'
import { createLoanRecord } from './loanRecord'
import LoanReview, { createNames } from './LoanReview'
import { interimCell, paidCells, placeOf, takenBackLine } from './loanReview'
import { createReviewActions } from './loanReviewActions'
import { LOAN_TABS, loansHash } from './loanRoute'
import { LOANS } from './loans.messages'
import styles from './Loans.module.css'
import LoanSchedule, { dayLabel } from './LoanSchedule'
import type { LinkedPayment, LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { Formats } from './loanCopy'
import type { LoanRow, SavedExtra } from './loanData'
import type { AddToPlan } from './LoanReview'
import type { ShownPlace } from './loanReview'
import type { LoansRoute, LoanTab, ScenarioPick } from './loanRoute'
import type { ListStatus } from './LoansOverview'

type LoanRoute = Extract<LoansRoute, { view: 'loan' }>

interface Props {
  route: LoanRoute
  row: LoanRow | undefined
  listStatus: ListStatus
  canWrite: boolean
  ownerName: string
  /** The overview's What if was clicked for this loan: open Compare on its first preset. */
  pendingWhatIf: boolean
  onPendingDone: () => void
  /** A card's Add an extra payment was picked for this loan: focus the amount to add. */
  pendingExtra: boolean
  onPendingExtraDone: () => void
  /** What "Add to the plan" was pressed for on this loan, until its form holds it. */
  planItem: AddToPlan | null
  onPlanItemDone: () => void
  onAddToPlan: (loanId: number, item: AddToPlan) => void
  navigate: (route: LoansRoute, options?: { replace?: boolean }) => void
  onEdit: (row: LoanRow, focusRates?: boolean) => void
  onDelete: (row: LoanRow) => Promise<void>
  formats: Formats
  axisMoney: (amount: number) => string
}

export default function LoanDetail(props: Props) {
  // The loan with its rate periods and extra payments: the list row in local-first, the loan's own
  // read on the Worker. A new row from the list (after any loan write) reads it again.
  const { record, status: recordStatus, load } = createLoanRecord(() => props.row)

  const today = localToday()
  const input = createMemo(() => {
    const r = record()
    return r && r.id === props.row?.id ? engineInput(r) : null
  })
  const from = createMemo(() => {
    const loan = input()
    return loan ? nextPaymentMonth(loan, today) : null
  })
  const plan = createMemo(() => {
    const loan = input()
    return loan ? runScenario(loan, from() ?? 1) : null
  })
  // What each rate change and extra payment did, and the interim interest: Month by month's "i".
  const explained = createMemo(() => {
    const loan = input()
    return loan ? amortizeLoan(loan) : null
  })
  const options = createMemo(() => {
    const loan = input()
    const month = from()
    return loan && month !== null ? templateOptions(loan, month) : []
  })
  const extras = createMemo(() => {
    const r = record()
    return r ? savedExtras(r) : []
  })

  // What if from the overview: open Compare on the first template's first preset, in place of
  // the address without one, so Back returns to the overview. In cloud mode the loan is fetched
  // first, and a tab picked in that moment wins: the preset is only ever put on Compare.
  createEffect(() => {
    if (!props.pendingWhatIf || !input()) return
    const first = options()[0]
    if (first && !props.route.b && props.route.tab === 'compare') {
      props.navigate(
        { ...props.route, b: { choice: first.first, mode: 'shorten' } },
        { replace: true }
      )
    }
    props.onPendingDone()
  })

  // Add an extra payment, then another tab picked before the loan had loaded: nothing to focus.
  createEffect(() => {
    if (props.pendingExtra && props.route.tab !== 'extras') props.onPendingExtraDone()
  })

  const go = (tab: LoanTab) => {
    props.navigate({ ...props.route, tab, review: undefined, show: undefined })
  }

  // The loan's payment history, read on its page only: the panel's line and the review share it.
  const historyLoan = () =>
    props.row ? { id: props.row.id, profile_id: props.row.profile_id } : undefined
  const history = createLoanHistory(historyLoan)
  const names = createNames(
    () => historyLoan() ?? { id: 0, profile_id: 0 },
    () => props.formats
  )
  const actions = createReviewActions(() => historyLoan() ?? { id: 0, profile_id: 0 }, history)
  // The Paid cell whose payment is open: its date, and its role (the interim interest has a row).
  const [paidOpen, setPaidOpen] = createSignal<{ date: string; role: LoanPaymentRole } | null>(null)
  const cellEls = new Map<HTMLTableCellElement, () => string>()
  const paidCellAt = (key: string) => [...cellEls].find(([, at]) => at() === key)?.[0]
  let scheduleTable: HTMLDivElement | undefined
  const cellKey = (open: { date: string; role: LoanPaymentRole }) =>
    open.role === 'interim' ? `interim:${open.date}` : open.date
  // What a press is taking back shows as taken back at once.
  const takenBack = (l: LinkedPayment) =>
    actions.hidden().has(`l:${String(l.id)}`) ||
    (l.run_id !== null && actions.hidden().has(`r:${l.run_id}`))
  const paid = createMemo(() => {
    const p = history.latest()
    const rows = plan()?.rows
    return p && rows
      ? paidCells(
          p,
          rows.map((r) => r.date),
          today,
          takenBack
        )
      : undefined
  })
  const interimPaid = createMemo(() => {
    const interim = explained()?.interim
    const p = history.latest()
    return interim && p ? interimCell(p, interim.to, today, takenBack) : undefined
  })
  // A page left stays mounted, unseen, and hears the address before it is on the screen again:
  // until then nothing in it takes focus or scrolls. What the address asks for waits for that.
  const onScreen = usePageActive('loans')
  const planItem = () => (onScreen() ? props.planItem : null)
  // "Show": the address names linked payments. Once an answer read after their link is there, the
  // rows they pay are marked and the first is brought into view, and the address goes back to Month
  // by month. The marks stay until another tab or loan. A run taken back since marks nothing.
  const [shown, setShown] = createSignal<ShownPlace | null>(null)
  const place = createMemo(() => `${String(props.route.loanId)}/${props.route.tab}`)
  createEffect(on(place, () => setShown(null), { defer: true }))
  createEffect(() => {
    const { show } = props.route
    const p = history.latest()
    if (!show || !p || history.loading() || !plan() || !onScreen()) return
    const at = placeOf(p, show)
    setShown(at)
    queueMicrotask(() => {
      const keys = at
        ? [...at.dates, ...(at.interim ? [`interim:${explained()?.interim?.to ?? ''}`] : [])]
        : []
      const first = keys.find(paidCellAt)
      if (first !== undefined) bringIntoView(paidCellAt(first)!)
      props.navigate({ ...props.route, show: undefined }, { replace: true })
    })
  })
  /** The runs asked for that have no row of the schedule: Linked opens at the first (LoanReview.tsx). */
  const shownRuns = createMemo(() => {
    const at = shown()
    const onSchedule = at?.dates.some((date) => paid()?.has(date)) || (at?.interim && interimPaid())
    return onSchedule ? undefined : at?.runs
  })
  // The sheet's Take back: focus and the page stay on the cell it was opened from.
  const takeBackMonth = (rows: LinkedPayment[], open: { date: string; role: LoanPaymentRole }) => {
    const settle = landing(null, {
      then: () => [paidCellAt(cellKey(open)), scheduleTable],
      keepPlace: true,
    })
    setPaidOpen(null)
    actions.takeBackRows(rows, takenBackLine(rows), settle)
  }

  // On a phone the tabs are wider than the screen and scroll sideways, edge to edge: the open one
  // is brought into view inside the strip's padding, clear of the screen's edge, without moving
  // the page.
  let strip: HTMLDivElement | undefined
  createEffect(() => {
    const tab = props.route.tab
    queueMicrotask(() => {
      const el = strip?.querySelector<HTMLElement>(`#loan-tab-${tab}`)
      if (!strip || !el) return
      const bar = strip.getBoundingClientRect()
      const style = window.getComputedStyle(strip)
      const left = bar.left + (parseFloat(style.paddingLeft) || 0)
      const right = bar.right - (parseFloat(style.paddingRight) || 0)
      const box = el.getBoundingClientRect()
      if (box.right > right) strip.scrollLeft += box.right - right
      else if (box.left < left) strip.scrollLeft -= left - box.left
    })
  })
  const hrefFor = (tab: LoanTab) => loansHash({ ...props.route, tab })

  const onTabKey = (e: KeyboardEvent) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 }
    let index = LOAN_TABS.indexOf(props.route.tab)
    if (e.key === 'Home') index = 0
    else if (e.key === 'End') index = LOAN_TABS.length - 1
    else if (keys[e.key]) index = (index + keys[e.key] + LOAN_TABS.length) % LOAN_TABS.length
    else return
    e.preventDefault()
    const tab = LOAN_TABS[index]
    go(tab)
    queueMicrotask(() => document.getElementById(`loan-tab-${tab}`)?.focus())
  }

  const pick = (b: ScenarioPick | null, a: ScenarioPick | null) => {
    props.navigate({ ...props.route, tab: 'compare', b, a }, { replace: true })
  }

  // One another tab removed first answers 404: gone is what was asked, so the page says so and
  // reads the loan again. A failed write bumps no counter, so that read has to be asked for, or
  // the row stays listed and every Remove repeats the error. The page removes a rate period only
  // through the loan's own save, so this is its one remove.
  const deleteExtra = async (extra: SavedExtra) => {
    const row = props.row
    if (!row) return
    try {
      await apiDelete(`/api/loans/${row.id}/prepayments/${extra.ref}`)
      showToast(LOAN_EXTRAS.removed, 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast(LOAN_EXTRAS.alreadyRemoved, 'info')
        invalidateEntity('loans')
        return
      }
      showToast(plainMessage(err, LOAN_EXTRAS.notRemoved), 'error')
    }
  }

  return (
    <div class={styles.detail} data-test-id="loans-detail">
      <a class={`${styles.link} ${styles.back}`} href="#loans" data-test-id="loans-detail-back">
        <svg
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
        {LOANS.allLoans}
      </a>

      <Switch>
        <Match when={!props.row && props.listStatus !== 'ready'}>
          <div class={styles.skeleton} data-test-id="loading-state" aria-busy="true">
            <span class={styles.visuallyHidden}>{LOANS.loading}</span>
          </div>
        </Match>
        <Match when={!props.row}>
          <div class={styles.empty} data-test-id="loans-detail-not-found">
            <h1 class={styles.title}>{LOANS.notHere}</h1>
            <p>{LOANS.notHereWhy}</p>
            <a class={styles.buttonPrimary} href="#loans">
              {LOANS.backToAll}
            </a>
          </div>
        </Match>
        <Match when={props.row}>
          {(row) => (
            <>
              <header class={styles.header}>
                <div>
                  <h1 class={styles.title} data-test-id="loans-detail-name">
                    {row().name}
                  </h1>
                  <p class={styles.facts} data-test-id="loans-detail-facts">
                    <span>
                      {withSlots(LOANS.factOwed(slots('amount')), {
                        amount: () => <strong>{formatCurrency(row().remaining_balance)}</strong>,
                      })}
                    </span>
                    <span>
                      {withSlots(LOANS.factMonthly(slots('amount')), {
                        amount: () => <strong>{formatCurrency(row().monthly_payment)}</strong>,
                      })}
                    </span>
                    <span data-test-id="loans-detail-rate">
                      {withSlots(LOANS.factRate(slots('rate')), {
                        rate: () => <strong>{yearlyRate(row().current_rate)}</strong>,
                      })}
                    </span>
                    <span data-test-id="loans-detail-next-payment">
                      {row().next_payment_date
                        ? LOANS.nextPayment({ day: dayLabel(row().next_payment_date!) })
                        : row().paid
                          ? LOANS.paidOff
                          : LOANS.noStartDate}
                    </span>
                    <Show when={!row().paid && row().payoff_date}>
                      <span>{LOANS.doneIn({ when: monthLong(row().payoff_date, 0) })}</span>
                    </Show>
                  </p>
                </div>
                <Show when={props.canWrite}>
                  <div class={styles.cardActions}>
                    <button
                      type="button"
                      class={styles.button}
                      data-test-id="loans-detail-edit"
                      onClick={() => {
                        props.onEdit(row())
                      }}
                    >
                      {WORDS.edit}
                    </button>
                    <span data-test-id="loans-detail-delete">
                      <ConfirmButton
                        class={styles.button}
                        message={LOANS.deleteAsk({ loan: row().name })}
                        onConfirm={() => props.onDelete(row())}
                        label={LOANS.delete}
                      />
                    </span>
                  </div>
                </Show>
              </header>

              <LoanPaymentPanel
                loan={row()}
                canWrite={props.canWrite}
                money={props.formats.money}
                history={history}
                reviewShown={props.route.tab === 'schedule'}
                onOpenSchedule={(review) => {
                  props.navigate({ ...props.route, tab: 'schedule', review: review || undefined })
                }}
              />

              <Show when={!props.canWrite}>
                <p class={styles.notice} data-test-id="loans-detail-owner">
                  {LOANS.someoneElses({ name: props.ownerName })}
                </p>
              </Show>

              <div
                class={styles.tabs}
                role="tablist"
                aria-label={row().name}
                onKeyDown={onTabKey}
                ref={strip}
              >
                <For each={LOAN_TABS}>
                  {(tab) => (
                    <a
                      role="tab"
                      id={`loan-tab-${tab}`}
                      class={styles.tab}
                      href={hrefFor(tab)}
                      aria-selected={props.route.tab === tab}
                      aria-controls="loan-panel"
                      tabIndex={props.route.tab === tab ? 0 : -1}
                      data-test-id={`loans-tab-${tab}`}
                      onClick={(e) => {
                        e.preventDefault()
                        go(tab)
                      }}
                    >
                      {LOANS.tab(tab)}
                    </a>
                  )}
                </For>
              </div>

              <div
                class={styles.panel}
                role="tabpanel"
                id="loan-panel"
                aria-labelledby={`loan-tab-${props.route.tab}`}
              >
                <Switch>
                  <Match when={recordStatus() === 'error' && !input()}>
                    <div class={styles.error} role="alert" data-test-id="loans-detail-error">
                      <p>{LOANS.paymentsNotLoaded}</p>
                      <button type="button" class={styles.button} onClick={() => void load()}>
                        {WORDS.tryAgain}
                      </button>
                    </div>
                  </Match>
                  <Match when={!input() || !plan()}>
                    <div class={styles.skeleton} aria-busy="true">
                      <span class={styles.visuallyHidden}>{LOANS.loadingPayments}</span>
                    </div>
                  </Match>
                  <Match when={props.route.tab === 'compare'}>
                    <LoanCompare
                      loan={input()!}
                      from={from()}
                      options={options()}
                      b={props.route.b}
                      a={props.route.a}
                      onPick={pick}
                      formats={props.formats}
                      axisMoney={props.axisMoney}
                    />
                  </Match>
                  <Match when={props.route.tab === 'schedule'}>
                    <Show when={props.canWrite}>
                      <LoanReview
                        loan={row()}
                        history={history}
                        actions={actions}
                        names={names}
                        focusOnOpen={props.route.review === true && onScreen()}
                        onFocused={() => {
                          props.navigate({ ...props.route, review: undefined }, { replace: true })
                        }}
                        onAddToPlan={props.onAddToPlan}
                        afterReview={() => scheduleTable}
                        shownRuns={shownRuns()}
                      />
                    </Show>
                    <div data-test-id="loans-amortization">
                      <LoanSchedule
                        rows={plan()!.rows}
                        loanName={row().name}
                        neverPaysOffFrom={plan()!.neverPaysOffFrom}
                        formats={props.formats}
                        events={explained()?.events}
                        interim={explained()?.interim}
                        startDate={input()!.start_date}
                        followsBank={followsBank(input()!)}
                        paid={paid()}
                        interimPaid={interimPaid()}
                        onOpenPaid={(date, role) => setPaidOpen({ date, role })}
                        paidCells={cellEls}
                        tableRef={(el) => (scheduleTable = el)}
                        shown={shown()}
                      />
                    </div>
                    <Show when={history.latest() ? paidOpen() : null} keyed>
                      {(open) => (
                        <LoanPaidSheet
                          dueDate={open.date}
                          role={open.role}
                          proposal={history.latest()!}
                          names={names}
                          canWrite={props.canWrite}
                          onTakeBack={(rows) => {
                            takeBackMonth(rows, open)
                          }}
                          onClose={() => setPaidOpen(null)}
                          returnTo={() => paidCellAt(cellKey(open))}
                        />
                      )}
                    </Show>
                  </Match>
                  <Match when={props.route.tab === 'costs'}>
                    <LoanCosts
                      loanId={row().id}
                      loanName={row().name}
                      input={input()!}
                      policies={record()?.insurances ?? []}
                      fees={[...(record()?.fees ?? [])].sort(
                        (a, b) => a.date.localeCompare(b.date) || a.id - b.id
                      )}
                      canWrite={props.canWrite}
                      ownerName={props.ownerName}
                      formats={props.formats}
                      today={today}
                      prefill={planItem()?.role === 'fee' ? planItem() : null}
                      onPrefilled={props.onPlanItemDone}
                    />
                  </Match>
                  <Match when={props.route.tab === 'extras'}>
                    <LoanExtras
                      loanId={row().id}
                      loanName={row().name}
                      termMonths={row().term_months}
                      startDate={input()!.start_date}
                      baseRate={row().interest_rate}
                      extras={extras()}
                      ratePeriods={record()?.rate_periods ?? []}
                      lastMonth={plan()!.payoffMonth ?? row().term_months}
                      nextMonth={Math.min(from() ?? 1, plan()!.payoffMonth ?? row().term_months)}
                      nowMonth={from()}
                      canWrite={props.canWrite}
                      ownerName={props.ownerName}
                      followsBank={followsBank(input()!)}
                      focusAdd={props.pendingExtra}
                      onFocusAdd={props.onPendingExtraDone}
                      prefill={planItem()?.role === 'extra' ? planItem() : null}
                      onPrefilled={props.onPlanItemDone}
                      formats={props.formats}
                      onDelete={deleteExtra}
                      onEditRates={() => {
                        props.onEdit(row(), true)
                      }}
                    />
                  </Match>
                </Switch>
              </div>
            </>
          )}
        </Match>
      </Switch>
    </div>
  )
}

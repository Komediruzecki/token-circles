/**
 * Month by month: the loan's schedule as planned, one row per payment, with a CSV download. The
 * rows come from the shared engine on the page, the same schedule the calculate route returns.
 *
 * Beside every rate change and extra payment an "i" says what it did: what was owed before and
 * after, any day interest, the rule that chose the new installment or end date, and the
 * installment and last payment before and after (loanEventCopy.ts). Interim interest, when the
 * loan has some, is a row of its own before the first payment.
 */
import { createMemo, For, onCleanup, Show } from 'solid-js'
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { formatAmount } from '../../../../shared/i18n/format'
import InfoTip from '../../components/InfoTip'
import { saveFile } from '../../utils/saveFile'
import { keyedRows } from './keyedRows'
import { yearlyRate } from './loanCopy'
import { eventCopy, interimCopy } from './loanEventCopy'
import EventTip from './LoanEventTip'
import { paidCsv } from './loanReview'
import reviewStyles from './LoanReview.module.css'
import styles from './Loans.module.css'
import { LOAN_SCHEDULE } from './loanSchedule.messages'
import type { LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { InterimInterest, LoanEvent, ScheduleRow } from '../../../../shared/loanSchedule'
import type { Formats } from './loanCopy'
import type { EventCopy } from './loanEventCopy'
import type { PaidCell, ShownPlace } from './loanReview'

interface Props {
  rows: ScheduleRow[]
  loanName: string
  /** The month from which the loan is never repaid: the rows stop before it. */
  neverPaysOffFrom: number | null
  formats: Formats
  /** What each rate change and extra payment did, for the "i" beside it. */
  events?: readonly LoanEvent[]
  /** Rule 5's interim interest, a row before the first payment. */
  interim?: InterimInterest | null
  /** The first payment's due date, which the explanations count payments from. */
  startDate?: string
  /** The loan follows its bank's plan: the page says how that is worked out. */
  followsBank?: boolean
  /**
   * What paid each due date so far (loanReview.ts paidCells): the Paid column and the CSV's last
   * two columns. Left out, neither shows.
   */
  paid?: ReadonlyMap<string, PaidCell>
  /** The interim interest's Paid cell, on its own row (loanReview.ts interimCell). */
  interimPaid?: PaidCell
  /** A Paid cell was pressed: the payment it names opens, an installment or the interim interest. */
  onOpenPaid?: (date: string, role: LoanPaymentRole) => void
  /**
   * Where the table keeps its Paid cells, for focus to go to: each with the date it stands at now,
   * as a row stays when the loan's dates change.
   */
  paidCells?: Map<HTMLTableCellElement, () => string>
  /** The table, a region with the schedule's name: where focus goes when the review is gone. */
  tableRef?: (el: HTMLDivElement) => void
  /** The rows "Show" asked for, tinted: the due dates its payments pay, or the interim interest. */
  shown?: Pick<ShownPlace, 'dates' | 'interim'> | null
}

function Check() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}

function Circle() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2.4" />
    </svg>
  )
}

/** "5 Dec": a paid day in the Paid column. */
const paidDay = (date: string) => formatDate(date, 'dayMonth')

/** A row's extra payment, or a dash for none. */
const extraText = (row: ScheduleRow): string =>
  row.prepayment > 0 ? formatAmount(row.prepayment) : '–'

/**
 * A YYYY-MM-DD due date as written, e.g. "28 Feb 2026", read without a clock:
 * `new Date('2026-02-28')` is midnight UTC, which west of Greenwich is still the 27th.
 */
export function dayLabel(date: string): string {
  if (!calendarDay(date)) return '–'
  return formatDate(date)
}

/**
 * The schedule as CSV, in the columns the export has always had, and with what was paid, Paid and
 * Paid on, as the last two when the page knows it. Interim interest, when there is some, is a row 0
 * before the first payment.
 */
export function scheduleCsv(
  rows: readonly ScheduleRow[],
  interim: InterimInterest | null = null,
  paid?: ReadonlyMap<string, PaidCell>
): string {
  const headers = [
    'Month',
    'Date',
    'Payment',
    'Principal',
    'Interest',
    'Balance',
    'Rate',
    'Prepayment',
    'Note',
    ...(paid ? ['Paid', 'Paid on'] : []),
  ]
  const escape = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const first = interim
    ? [
        [
          0,
          interim.to,
          interim.amount.toFixed(2),
          '0.00',
          interim.amount.toFixed(2),
          interim.principal.toFixed(2),
          interim.rate.toFixed(3),
          '0',
          'Interim interest',
          ...(paid ? ['', ''] : []),
        ]
          .map(escape)
          .join(','),
      ]
    : []
  const lines = rows.map((r) =>
    [
      r.month,
      r.date,
      r.payment.toFixed(2),
      r.principal.toFixed(2),
      r.interest.toFixed(2),
      r.balance.toFixed(2),
      r.rate.toFixed(3),
      r.prepayment ? r.prepayment.toFixed(2) : '0',
      r.note || '',
      ...(paid ? paidCsv(paid.get(r.date)) : []),
    ]
      .map(escape)
      .join(',')
  )
  return [headers.map(escape).join(','), ...first, ...lines].join('\n')
}

function download(
  rows: readonly ScheduleRow[],
  loanName: string,
  interim: InterimInterest | null = null,
  paid?: ReadonlyMap<string, PaidCell>
) {
  const blob = new Blob([scheduleCsv(rows, interim, paid)], { type: 'text/csv;charset=utf-8;' })
  saveFile(blob, `${loanName.replace(/\s+/g, '_')}_amortization.csv`)
}

export default function LoanSchedule(props: Props) {
  // Rows kept by their payment's number: the plan worked out again after a write keeps each row,
  // its Paid cell and the focus in it.
  const scheduleRows = keyedRows(
    () => props.rows,
    (r) => String(r.month)
  )
  /** Puts a Paid cell into `paidCells` for as long as its row is there. */
  const keepCell = (key: () => string, el: HTMLTableCellElement) => {
    const cells = props.paidCells
    cells?.set(el, key)
    onCleanup(() => cells?.delete(el))
  }
  const totalInterest = createMemo(
    () => props.rows.reduce((sum, r) => sum + r.interest, 0) + (props.interim?.amount ?? 0)
  )
  const hasNotes = createMemo(() => props.rows.some((r) => r.note) || Boolean(props.interim))
  const last = () => props.rows[props.rows.length - 1]
  /** Each row's explanations, by kind: rate changes in the rate's cell, extras in the extra's. */
  const tips = createMemo(() => {
    const byRow = new Map<number, { rate: EventCopy[]; extra: EventCopy[] }>()
    for (const event of props.events ?? []) {
      const entry = byRow.get(event.month) ?? { rate: [], extra: [] }
      entry[event.kind].push(eventCopy(event, props.startDate ?? '', props.formats))
      byRow.set(event.month, entry)
    }
    return byRow
  })

  return (
    <div class={styles.section}>
      <div class={styles.scheduleHead}>
        <Show
          when={last()}
          fallback={
            <p class={styles.hint} data-test-id="loans-schedule-summary">
              {LOAN_SCHEDULE.noPayments}
            </p>
          }
        >
          {(row) => (
            <dl class={styles.scheduleFacts} data-test-id="loans-schedule-summary">
              <div>
                <dt>{LOAN_SCHEDULE.payments}</dt>
                <dd>{props.rows.length}</dd>
              </div>
              <Show when={row().date}>
                <div>
                  <dt>{LOAN_SCHEDULE.lastPayment}</dt>
                  <dd>{dayLabel(row().date)}</dd>
                </div>
              </Show>
              <div>
                <dt>{LOAN_SCHEDULE.interestInAll}</dt>
                <dd>
                  {props.formats.money(totalInterest())}
                  <Show when={props.interim}>
                    {(interim) => (
                      <small>
                        {LOAN_SCHEDULE.ofItInterim({
                          amount: props.formats.money(interim().amount),
                        })}
                      </small>
                    )}
                  </Show>
                </dd>
              </div>
            </dl>
          )}
        </Show>
        <button
          type="button"
          class={styles.button}
          data-test-id="loans-schedule-export"
          disabled={props.rows.length === 0}
          onClick={() => {
            download(props.rows, props.loanName, props.interim ?? null, props.paid)
          }}
        >
          <svg
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          {LOAN_SCHEDULE.download}
        </button>
      </div>
      <Show when={props.followsBank}>
        <p class={styles.status} data-test-id="loans-schedule-bank">
          {LOAN_SCHEDULE.asTheBank}
          <InfoTip
            text={LOAN_SCHEDULE.asTheBankInfo}
            label={LOAN_SCHEDULE.asTheBankAbout}
            testId="loans-schedule-bank-tip"
            overhang
          />
        </p>
      </Show>

      <Show when={props.neverPaysOffFrom !== null}>
        <p class={styles.notice}>{LOAN_SCHEDULE.neverRepaid({ n: props.neverPaysOffFrom! })}</p>
      </Show>

      <Show when={props.rows.length > 0}>
        <div
          ref={(el) => props.tableRef?.(el)}
          class={styles.tableWrap}
          tabIndex={0}
          aria-label={LOAN_SCHEDULE.scheduleFor({ loan: props.loanName })}
          role="region"
        >
          <table class={styles.table} data-test-id="loans-schedule-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col" class={styles.text}>
                  {LOAN_SCHEDULE.due}
                </th>
                <Show when={props.paid}>
                  <th scope="col" class={styles.text}>
                    {LOAN_SCHEDULE.paid}
                  </th>
                </Show>
                <th scope="col">{LOAN_SCHEDULE.installment}</th>
                <th scope="col">{LOAN_SCHEDULE.interest}</th>
                <th scope="col">{LOAN_SCHEDULE.principal}</th>
                <th scope="col">{LOAN_SCHEDULE.extra}</th>
                <th scope="col">{LOAN_SCHEDULE.balance}</th>
                <th scope="col">{LOAN_SCHEDULE.rate}</th>
                <Show when={hasNotes()}>
                  <th scope="col" class={styles.text}>
                    {LOAN_SCHEDULE.note}
                  </th>
                </Show>
              </tr>
            </thead>
            <tbody>
              <Show when={props.interim}>
                {(interim) => {
                  const copy = () => interimCopy(interim(), props.formats)
                  return (
                    <tr
                      class={props.shown?.interim ? reviewStyles.shown : undefined}
                      data-shown={props.shown?.interim ? '' : undefined}
                      data-test-id="loans-schedule-interim"
                    >
                      <td>–</td>
                      <td class={styles.text}>{dayLabel(interim().to)}</td>
                      <Show when={props.paid}>
                        <td
                          ref={(el) => {
                            keepCell(() => `interim:${interim().to}`, el)
                          }}
                          class={`${styles.text} ${reviewStyles.cell}`}
                          tabIndex={-1}
                          data-test-id="loans-schedule-interim-paid"
                        >
                          <PaidCellView
                            cell={props.interimPaid}
                            due={interim().to}
                            interim
                            onOpen={(date) => props.onOpenPaid?.(date, 'interim')}
                          />
                        </td>
                      </Show>
                      <td>{formatAmount(interim().amount)}</td>
                      <td>
                        <span class={styles.withTip}>
                          <EventTip
                            copies={[copy()]}
                            label={LOAN_SCHEDULE.interimAbout}
                            testId="loans-schedule-interim-tip"
                            leading
                          />
                          {formatAmount(interim().amount)}
                        </span>
                      </td>
                      <td>–</td>
                      <td>–</td>
                      <td>{formatAmount(interim().principal)}</td>
                      <td>{yearlyRate(interim().rate)}</td>
                      <td class={styles.text}>{LOAN_SCHEDULE.interim}</td>
                    </tr>
                  )
                }}
              </Show>
              <For each={scheduleRows.keys()}>
                {(key, i) => {
                  const row = scheduleRows.row(key)
                  const rateChanged = () => i() > 0 && props.rows[i() - 1]?.rate !== row().rate
                  const tip = () => tips().get(row().month)
                  const isShown = () => props.shown?.dates.includes(row().date) ?? false
                  return (
                    <tr
                      classList={{
                        [styles.yearEnd]: row().month % 12 === 0,
                        [reviewStyles.shown]: isShown(),
                      }}
                      data-shown={isShown() ? '' : undefined}
                      data-test-id="loans-schedule-row"
                    >
                      <td>{row().month}</td>
                      <td class={styles.text}>{dayLabel(row().date)}</td>
                      <Show when={props.paid}>
                        {(paid) => (
                          <td
                            ref={(el) => {
                              keepCell(() => row().date, el)
                            }}
                            class={`${styles.text} ${reviewStyles.cell}`}
                            tabIndex={-1}
                            data-test-id="loans-schedule-paid"
                          >
                            <PaidCellView
                              cell={paid().get(row().date)}
                              due={row().date}
                              onOpen={(date) => props.onOpenPaid?.(date, 'installment')}
                            />
                          </td>
                        )}
                      </Show>
                      <td>{formatAmount(row().payment)}</td>
                      <td>{formatAmount(row().interest)}</td>
                      <td>{formatAmount(row().principal)}</td>
                      <td class={row().prepayment > 0 ? styles.extraCell : undefined}>
                        <Show when={tip()?.extra.length} fallback={extraText(row())}>
                          <span class={styles.withTip}>
                            <EventTip
                              copies={tip()!.extra}
                              label={LOAN_SCHEDULE.extraAbout({ n: row().month })}
                              testId="loans-schedule-extra-tip"
                              leading
                            />
                            {extraText(row())}
                          </span>
                        </Show>
                      </td>
                      <td>{formatAmount(row().balance)}</td>
                      <td class={rateChanged() ? styles.rateChange : undefined}>
                        <Show when={tip()?.rate.length} fallback={yearlyRate(row().rate)}>
                          <span class={styles.withTip}>
                            <EventTip
                              copies={tip()!.rate}
                              label={LOAN_SCHEDULE.rateAbout({ n: row().month })}
                              testId="loans-schedule-rate-tip"
                              leading
                            />
                            {yearlyRate(row().rate)}
                          </span>
                        </Show>
                      </td>
                      <Show when={hasNotes()}>
                        <td class={styles.text}>{row().note}</td>
                      </Show>
                    </tr>
                  )
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </div>
  )
}

/** One Paid cell: a check with the day, both amounts when paid in parts, "Another way", or an open circle. */
function PaidCellView(props: {
  cell: PaidCell | undefined
  due: string
  /** The interim interest's row, not an installment's. */
  interim?: boolean
  onOpen?: (date: string) => void
}) {
  const open = () => props.onOpen?.(props.due)
  return (
    <Show when={props.cell} keyed>
      {(c) => {
        if (c.kind === 'later') return null
        if (c.kind === 'open') {
          return (
            <span class={reviewStyles.open} data-paid="open">
              <Circle />
              <span class={reviewStyles.visuallyHidden}>{LOAN_SCHEDULE.notLinked}</span>
            </span>
          )
        }
        const label = () => {
          if (props.interim) {
            return c.kind === 'outside'
              ? LOAN_SCHEDULE.interimPaidAnotherWay
              : LOAN_SCHEDULE.interimPaidOn({ day: formatDate(c.day) })
          }
          const due = formatDate(props.due)
          return c.kind === 'outside'
            ? LOAN_SCHEDULE.paidAnotherWay({ due })
            : LOAN_SCHEDULE.paidOn({ day: formatDate(c.day), due })
        }
        return (
          <button
            type="button"
            class={`${reviewStyles.cellButton} ${reviewStyles.paid}`}
            data-paid={c.kind}
            aria-label={label()}
            onClick={open}
          >
            <Check />
            {c.kind === 'outside' ? (
              LOAN_SCHEDULE.anotherWay
            ) : (
              <>
                {paidDay(c.day)}
                <Show when={c.amounts.length > 1}>
                  <span class={reviewStyles.parts}>
                    <For each={c.amounts}>{(a) => <span>{formatAmount(a)}</span>}</For>
                  </span>
                </Show>
              </>
            )}
          </button>
        )
      }}
    </Show>
  )
}

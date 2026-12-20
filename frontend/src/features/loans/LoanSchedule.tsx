/**
 * Month by month: the loan's schedule as planned, one row per payment, with a CSV download. The
 * rows come from the shared engine on the page, the same schedule the calculate route returns.
 *
 * Beside every rate change and extra payment an "i" says what it did: what was owed before and
 * after, any day interest, the rule that chose the new installment or end date, and the
 * installment and last payment before and after (loanEventCopy.ts). Interim interest, when the
 * loan has some, is a row of its own before the first payment.
 */
import { createMemo, For, Show } from 'solid-js'
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import InfoTip from '../../components/InfoTip'
import { eventCopy, interimCopy } from './loanEventCopy'
import EventTip from './LoanEventTip'
import styles from './Loans.module.css'
import type { InterimInterest, LoanEvent, ScheduleRow } from '../../../../shared/loanSchedule'
import type { Formats } from './loanCopy'
import type { EventCopy } from './loanEventCopy'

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
}

const amount = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** A row's extra payment, or a dash for none. */
const extraText = (row: ScheduleRow): string =>
  row.prepayment > 0 ? amount.format(row.prepayment) : '–'

/**
 * A YYYY-MM-DD due date as written, e.g. "28 Feb 2026", read without a clock:
 * `new Date('2026-02-28')` is midnight UTC, which west of Greenwich is still the 27th.
 */
export function dayLabel(date: string): string {
  if (!calendarDay(date)) return '–'
  return formatDate(date)
}

/**
 * The schedule as CSV, in the columns the export has always had. Interim interest, when there is
 * some, is a row 0 before the first payment.
 */
export function scheduleCsv(
  rows: readonly ScheduleRow[],
  interim: InterimInterest | null = null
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
    ]
      .map(escape)
      .join(',')
  )
  return [headers.map(escape).join(','), ...first, ...lines].join('\n')
}

function download(
  rows: readonly ScheduleRow[],
  loanName: string,
  interim: InterimInterest | null = null
) {
  const blob = new Blob([scheduleCsv(rows, interim)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${loanName.replace(/\s+/g, '_')}_amortization.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function LoanSchedule(props: Props) {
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
              This loan has no payments to show.
            </p>
          }
        >
          {(row) => (
            <dl class={styles.scheduleFacts} data-test-id="loans-schedule-summary">
              <div>
                <dt>Payments</dt>
                <dd>{props.rows.length}</dd>
              </div>
              <Show when={row().date}>
                <div>
                  <dt>Last payment</dt>
                  <dd>{dayLabel(row().date)}</dd>
                </div>
              </Show>
              <div>
                <dt>Interest in all</dt>
                <dd>
                  {props.formats.money(totalInterest())}
                  <Show when={props.interim}>
                    {(interim) => (
                      <small>{props.formats.money(interim().amount)} of it interim</small>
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
            download(props.rows, props.loanName, props.interim ?? null)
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
          Download CSV
        </button>
      </div>
      <Show when={props.followsBank}>
        <p class={styles.status} data-test-id="loans-schedule-bank">
          Rounded as the bank does
          <InfoTip
            text={
              'Worked out as the bank\'s plan is: the rate cut to 8 decimals, every amount to the cent. The "i" beside a rate change or an extra payment shows how the rest was worked out again.'
            }
            label="How the bank's rounding is followed"
            testId="loans-schedule-bank-tip"
            overhang
          />
        </p>
      </Show>

      <Show when={props.neverPaysOffFrom !== null}>
        <p class={styles.notice}>
          From payment {props.neverPaysOffFrom} the installment no longer covers the interest, so
          this loan is never repaid. The table stops there.
        </p>
      </Show>

      <Show when={props.rows.length > 0}>
        <div
          class={styles.tableWrap}
          tabIndex={0}
          aria-label={`Schedule for ${props.loanName}`}
          role="region"
        >
          <table class={styles.table} data-test-id="loans-schedule-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col" class={styles.text}>
                  Due
                </th>
                <th scope="col">Installment</th>
                <th scope="col">Interest</th>
                <th scope="col">Principal</th>
                <th scope="col">Extra</th>
                <th scope="col">Balance</th>
                <th scope="col">Rate</th>
                <Show when={hasNotes()}>
                  <th scope="col" class={styles.text}>
                    Note
                  </th>
                </Show>
              </tr>
            </thead>
            <tbody>
              <Show when={props.interim}>
                {(interim) => {
                  const copy = () => interimCopy(interim(), props.formats)
                  return (
                    <tr data-test-id="loans-schedule-interim">
                      <td>–</td>
                      <td class={styles.text}>{dayLabel(interim().to)}</td>
                      <td>{amount.format(interim().amount)}</td>
                      <td>
                        <span class={styles.withTip}>
                          <EventTip
                            copies={[copy()]}
                            label="What the interim interest is"
                            testId="loans-schedule-interim-tip"
                            leading
                          />
                          {amount.format(interim().amount)}
                        </span>
                      </td>
                      <td>–</td>
                      <td>–</td>
                      <td>{amount.format(interim().principal)}</td>
                      <td>{interim().rate}%</td>
                      <td class={styles.text}>Interim interest</td>
                    </tr>
                  )
                }}
              </Show>
              <For each={props.rows}>
                {(row, i) => {
                  const rateChanged = i() > 0 && props.rows[i() - 1].rate !== row.rate
                  const tip = () => tips().get(row.month)
                  return (
                    <tr
                      class={row.month % 12 === 0 ? styles.yearEnd : undefined}
                      data-test-id="loans-schedule-row"
                    >
                      <td>{row.month}</td>
                      <td class={styles.text}>{dayLabel(row.date)}</td>
                      <td>{amount.format(row.payment)}</td>
                      <td>{amount.format(row.interest)}</td>
                      <td>{amount.format(row.principal)}</td>
                      <td class={row.prepayment > 0 ? styles.extraCell : undefined}>
                        <Show when={tip()?.extra.length} fallback={extraText(row)}>
                          <span class={styles.withTip}>
                            <EventTip
                              copies={tip()!.extra}
                              label={`What the extra payment with payment ${row.month} did`}
                              testId="loans-schedule-extra-tip"
                              leading
                            />
                            {extraText(row)}
                          </span>
                        </Show>
                      </td>
                      <td>{amount.format(row.balance)}</td>
                      <td class={rateChanged ? styles.rateChange : undefined}>
                        <Show when={tip()?.rate.length} fallback={`${row.rate}%`}>
                          <span class={styles.withTip}>
                            <EventTip
                              copies={tip()!.rate}
                              label={`What the rate change with payment ${row.month} did`}
                              testId="loans-schedule-rate-tip"
                              leading
                            />
                            {row.rate}%
                          </span>
                        </Show>
                      </td>
                      <Show when={hasNotes()}>
                        <td class={styles.text}>{row.note}</td>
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

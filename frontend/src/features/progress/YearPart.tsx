/**
 * The newest print with its twelve months in figures. Before a first print is whole, the plate it
 * is being engraved on and how many of its months are in.
 */
import { createMemo, For, Show } from 'solid-js'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { drawSeal, THEME } from '../../../../shared/prints/seal'
import { streakLabel } from '../../components/BadgeRail'
import InfoTip from '../../components/InfoTip'
import { DividerLine } from '../../components/OrbitalDivider'
import { plateTitle } from '../../core/prints/copy'
import { bestOf, yearTitle, yearTitleShort } from '../../core/prints/money'
import { PRINTS } from '../../core/prints/prints.messages'
import { NEXT_PRINT, sheetHash } from '../../core/progressRoute'
import Icon from './icons'
import { PROGRESS } from './progress.messages'
import styles from './Progress.module.css'
import { whole } from './progressData'
import { createShare } from './sharing'
import type { JSX } from 'solid-js'
import type { SealSlot } from '../../../../shared/prints/seal'
import type { Span } from '../../core/prints/money'
import type { ProgressData } from './progressData'

const EMPTY: SealSlot[] = Array<SealSlot>(12).fill(null)

/** "€11,600 kept of €66,800", or "€2,400 more out than in" for months that lost money. */
export function YearSum(props: {
  span: Pick<Span, 'cameIn' | 'kept'>
  testId?: string
}): JSX.Element {
  return (
    <p class={styles.sum} data-under={props.span.kept < 0 ? '' : undefined}>
      <strong data-test-id={props.testId}>{whole(Math.abs(props.span.kept))}</strong>{' '}
      <span>
        {props.span.kept < 0
          ? PROGRESS.over
          : PROGRESS.keptOf({ income: whole(props.span.cameIn) })}
      </span>
    </p>
  )
}

/** A name, its value where there is one, and the value's test id. */
export type LedgerLine = [name: string, value: string | null, testId?: string]

export function Ledger(props: { rows: LedgerLine[] }): JSX.Element {
  return (
    <dl class={styles.ledger}>
      <For each={props.rows.filter((row) => row[1] !== null)}>
        {([name, value, testId]) => (
          <div>
            <dt>{name}</dt>
            <dd data-test-id={testId}>{value}</dd>
          </div>
        )}
      </For>
    </dl>
  )
}

/** The run of tracked months, until there is a line of years to say it over (YearsPart.tsx). */
const streakRow = (data: ProgressData): LedgerLine => [
  PROGRESS.streak,
  (data.shelf()?.prints.length ?? 0) > 1 ? null : streakLabel(data.streak(), data.readOnly()),
  'progress-streak',
]

/** What went out, the month that kept the most, and where most of it went. */
export function spanRows(
  span: Span,
  data: ProgressData,
  /** The month still running, and how a month reads where the year is not said beside it. */
  { last, withYear }: { last?: string; withYear: boolean }
): LedgerLine[] {
  const best = bestOf(span, last)
  return [
    [PROGRESS.cameIn, span.kept < 0 ? whole(span.cameIn) : null],
    [PROGRESS.spent, whole(span.spent)],
    [
      PROGRESS.bestMonth,
      best
        ? PROGRESS.bestMonthKept({
            month: withYear ? formatDate(best.month, 'monthLong') : monthName(best.month, 'long'),
            amount: whole(best.kept),
          })
        : null,
    ],
    [
      PROGRESS.topCategory,
      span.top
        ? PROGRESS.categorySpent({
            category: data.categoryName(span.top.id),
            amount: whole(span.top.total),
          })
        : null,
    ],
    streakRow(data),
  ]
}

/** Twelve months that don't start in January cross into another year: their months say which. */
export const crossesYears = (from: string): boolean => !from.endsWith('-01')

export default function YearPart(props: {
  data: ProgressData
  /** Too little room for a heading with two months' whole names beside its buttons. */
  narrow: boolean
}): JSX.Element {
  const shelf = () => props.data.shelf()
  const newest = createMemo(() => shelf()?.prints.at(-1) ?? null)
  const thisMonth = () => props.data.snapshot()?.today.slice(0, 7)
  const plate = createMemo(() =>
    drawSeal(newest()?.slots ?? EMPTY, { palette: THEME, detail: 'plate' })
  )
  const { sharing, sharePrint } = createShare()

  return (
    <Show
      when={shelf()}
      fallback={
        <div
          class={styles.yearPending}
          data-tour="progress-prints"
          data-test-id="progress-prints"
          aria-busy="true"
        />
      }
    >
      {(view) => (
        <Show when={newest()} fallback={<FirstPrint data={props.data} />}>
          {(print) => (
            <section
              class={styles.year}
              aria-label={yearTitle(print().from)}
              data-test-id="progress-prints"
            >
              <div class={styles.head}>
                <h2 data-test-id="prints-title">
                  {props.narrow ? yearTitleShort(print().from) : yearTitle(print().from)}
                </h2>
                <InfoTip label={PRINTS.about} testId="prints-info" text={PRINTS.info} />
                <DividerLine class={styles.headLine} />
                <button
                  type="button"
                  class={`${styles.tap} ${styles.headEnd}`}
                  aria-label={PRINTS.shareOf({ year: yearTitle(print().from) })}
                  aria-busy={sharing() ? 'true' : undefined}
                  data-test-id="prints-share"
                  onClick={() => {
                    void sharePrint(print(), view().prints.length === 1)
                  }}
                >
                  <Icon name="share" size={22} />
                </button>
              </div>
              <a
                class={styles.plate}
                href={sheetHash({ kind: 'print', from: print().from })}
                aria-haspopup="dialog"
                aria-label={PRINTS.openOf({ year: yearTitle(print().from) })}
                data-tour="progress-prints"
                data-test-id="prints-seal"
                data-kind="print"
                data-from={print().from}
                innerHTML={plate()}
              />
              <div class={styles.yearText}>
                <Show when={props.data.span(print().from)}>
                  {(span) => (
                    <>
                      <YearSum span={span()} testId="prints-kept" />
                      <Ledger
                        rows={spanRows(span(), props.data, {
                          last: thisMonth(),
                          withYear: crossesYears(print().from),
                        })}
                      />
                    </>
                  )}
                </Show>
                <RunningYear data={props.data} beside={print().from} />
              </div>
            </section>
          )}
        </Show>
      )}
    </Show>
  )
}

/** The calendar year still running, wherever its months are not the ones shown over it. */
function RunningYear(props: { data: ProgressData; beside: string }): JSX.Element {
  const running = () => {
    const review = props.data.review()
    if (!review || review.trackedMonths === 0) return null
    // A first print filling in holds every tracked month there is: only one begun last year
    // says something else than the year so far.
    const same = props.data.shelf()?.prints.length
      ? props.beside === `${review.year}-01`
      : props.beside.startsWith(String(review.year))
    return same ? null : review
  }
  return (
    <Show when={running()}>
      {(review) => (
        <a
          class={styles.row}
          href={sheetHash({ kind: 'year', year: String(review().year) })}
          aria-haspopup="dialog"
          data-test-id="progress-review"
        >
          <b>{PROGRESS.soFar({ year: review().year })}</b>
          <span>{keptWords(review().saved)}</span>
          <Icon name="right" size={20} />
        </a>
      )}
    </Show>
  )
}

/** "€1,200 kept", "€300 more out than in". */
export const keptWords = (kept: number): string =>
  kept < 0
    ? PROGRESS.overAmount({ amount: whole(-kept) })
    : PROGRESS.keptAmount({ amount: whole(kept) })

/** Before a first print: its plate, how many months are on it, and what those months hold. */
function FirstPrint(props: { data: ProgressData }): JSX.Element {
  const plate = () => props.data.shelf()?.plate ?? null
  const months = () => plate()?.months ?? 0
  const span = createMemo(() => {
    const p = plate()
    return p && p.months > 0 ? props.data.span(p.from, p.months) : null
  })
  const seal = createMemo(() =>
    drawSeal(plate()?.slots ?? EMPTY, { palette: THEME, detail: 'thumb' })
  )
  return (
    <section class={styles.first} aria-label={PRINTS.first} data-test-id="progress-prints">
      <div class={styles.firstHead}>
        <a
          class={styles.firstLink}
          href={sheetHash({ kind: 'print', from: NEXT_PRINT })}
          aria-haspopup="dialog"
          data-tour="progress-prints"
          data-test-id="prints-seal"
          data-kind={months() > 0 ? 'plate' : 'empty'}
        >
          <span class={styles.firstSeal} aria-hidden="true" innerHTML={seal()} />
          <span>
            <h2>{PRINTS.first}</h2>
            <span class={styles.quiet} data-test-id="prints-title">
              {plate() ? plateTitle(plate()!, props.data.shelf()!) : PRINTS.months({ n: 0 })}
            </span>
          </span>
        </a>
        <InfoTip label={PRINTS.about} testId="prints-info" text={PRINTS.info} />
      </div>
      <Show when={span()}>
        {(read) => (
          <div class={styles.firstText}>
            <YearSum span={read()} testId="prints-kept" />
            <Ledger rows={spanRows(read(), props.data, { withYear: crossesYears(read().from) })} />
            <RunningYear data={props.data} beside={read().from} />
          </div>
        )}
      </Show>
    </section>
  )
}

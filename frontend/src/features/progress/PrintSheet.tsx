/**
 * One print, large, read petal by petal, with its months in money; the next one after it, filling
 * in; and a calendar year in review.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { formatNumber } from '../../../../shared/i18n/format'
import { sealSummary } from '../../../../shared/prints/describe'
import { drawSeal, sealSector, THEME } from '../../../../shared/prints/seal'
import { addMonths } from '../../core/achievements/months'
import {
  EMPTY_LINE,
  FIRST_HEADING,
  gapLine,
  holdsMonth,
  MONTHS_HEADING,
  NEXT_HEADING,
  nextStart,
  plateLine,
  plateTitle,
  printWords,
  runningLine,
  SHARE_LABEL,
} from '../../core/prints/copy'
import { yearTitle } from '../../core/prints/money'
import { NEXT_PRINT } from '../../core/progressRoute'
import Icon from './icons'
import { whole } from './progressData'
import { Stepper } from './ProgressSheet'
import { createShare } from './sharing'
import styles from './Sheet.module.css'
import { crossesYears, keptWords, Ledger } from './YearPart'
import type { JSX } from 'solid-js'
import type { SealSlot } from '../../../../shared/prints/seal'
import type { MonthLine } from '../../core/prints/money'
import type { PrintView } from '../../core/prints/shelf'
import type { ProgressData } from './progressData'

const EMPTY: PrintView = { from: '', months: 0, slots: Array<SealSlot>(12).fill(null) }

/** What stands out on a print, in words: the widest part of its band and its longest petal. */
export function printLine(slots: readonly SealSlot[], from: string): string {
  const best = (key: 'kept' | 'spent'): number =>
    slots.reduce<number>(
      (top, slot, m) =>
        slot && slot[key] > 0 && (top < 0 || slot[key] > slots[top]![key]) ? m : top,
      -1
    )
  const name = (m: number): string => {
    const month = addMonths(from, m)
    return crossesYears(from) ? formatDate(month, 'monthLong') : monthName(month, 'long')
  }
  const [kept, spent] = [best('kept'), best('spent')]
  if (kept >= 0 && spent >= 0) return `Most kept in ${name(kept)}, most spent in ${name(spent)}.`
  if (spent >= 0) return `Most spent in ${name(spent)}.`
  return kept >= 0 ? `Most kept in ${name(kept)}.` : ''
}

/** The table's amounts leave a currency written in letters to the column's head: "HUF" once. */
const LETTERS = /^(-?)([A-Z]{3})\s*/
const short = (amount: number): string => whole(amount).replace(LETTERS, '$1')

export function MonthTable(props: { months: readonly MonthLine[] }): JSX.Element {
  const code = () => LETTERS.exec(whole(1))?.[2]
  return (
    <details class={styles.months} data-test-id="prints-months">
      <summary>
        {MONTHS_HEADING}
        <Icon name="down" size={20} />
      </summary>
      <table>
        <thead>
          <tr>
            <th scope="col">{code() ? `In ${code()}` : 'Month'}</th>
            <th scope="col">In</th>
            <th scope="col">Spent</th>
            <th scope="col">Kept</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.months}>
            {(line) => (
              <tr data-month={line.month} data-tracked={line.tracked ? 'true' : 'false'}>
                <th
                  scope="row"
                  title={`${line.entries} ${line.entries === 1 ? 'entry' : 'entries'}`}
                >
                  {formatDate(line.month, 'month')}
                </th>
                <td>{short(line.cameIn)}</td>
                <td>{short(line.spent)}</td>
                <td data-under={line.kept < 0 ? '' : undefined}>{short(line.kept)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </details>
  )
}

export default function PrintSheet(props: {
  /** A print by its first month, or the next one. */
  from: string
  data: ProgressData
  onStep: (from: string) => void
}): JSX.Element {
  const shelf = () => props.data.shelf()
  const prints = () => shelf()?.prints ?? []
  const found = () => prints().findIndex((print) => print.from === props.from)
  /** The print the address names; the next one when it names that, or one that is not there. */
  const print = createMemo(() => (found() >= 0 ? prints()[found()] : null))
  const plate = () => shelf()?.plate ?? EMPTY
  const seal = () => print() ?? plate()
  const count = () => prints().length
  const span = createMemo(() => {
    const s = seal()
    return s.months > 0 ? props.data.span(s.from, s.months) : null
  })
  /** The drawing comes a task after the sheet it is in, so a slow phone opens the sheet at once. */
  const [open, setOpen] = createSignal(false)
  onMount(() => {
    const drawn = setTimeout(() => setOpen(true), 0)
    onCleanup(() => {
      clearTimeout(drawn)
    })
  })
  const drawing = createMemo(() =>
    open() ? drawSeal(seal().slots, { palette: THEME, detail: 'plate', engraveFrom: 0 }) : ''
  )

  /** The month a petal was tapped or pointed at. */
  const [reading, setReading] = createSignal<number | null>(null)
  const [preview, setPreview] = createSignal<number | null>(null)
  createEffect(
    on(
      () => props.from,
      () => {
        setReading(null)
        setPreview(null)
      },
      { defer: true }
    )
  )
  const filled = createMemo(() => seal().slots.flatMap((slot, m) => (slot === null ? [] : [m])))
  const shown = () => {
    const m = preview() ?? reading()
    return m !== null && filled().includes(m) ? m : null
  }
  const line = (): string => {
    const m = shown()
    const month = m === null ? undefined : span()?.months[m]
    if (month) {
      return `${formatDate(month.month, 'monthLong')}: ${whole(month.cameIn)} in, ${whole(month.spent)} spent, ${keptWords(month.kept)}`
    }
    if (print()) return printLine(seal().slots, seal().from)
    const view = shelf()
    if (!view?.plate) return EMPTY_LINE
    if (view.plate.months > 0) {
      return [plateTitle(view.plate, view), plateLine(view.plate, view)].filter(Boolean).join('. ')
    }
    return [nextStart(view.plate, view), view.gap ? gapLine(view.gap) : null]
      .filter(Boolean)
      .join(' ')
  }
  const stillRunning = () => {
    const running = shelf()?.running ?? null
    return running !== null && seal().months > 0 && holdsMonth(seal(), running)
      ? runningLine(running)
      : null
  }

  /** The drawing is a string, so the months not being read are marked on it. */
  let figure: HTMLDivElement | undefined
  createEffect(() => {
    drawing()
    const m = shown()
    figure?.querySelectorAll<SVGElement>('[data-slot]').forEach((g) => {
      g.toggleAttribute('data-dim', m !== null && g.dataset.slot !== String(m))
    })
  })

  const place = () => (found() >= 0 ? found() : count())
  const step = (by: number) => {
    const to = place() + by
    if (to < 0 || to > count()) return null
    const next = to === count() ? NEXT_PRINT : prints()[to].from
    return () => {
      props.onStep(next)
    }
  }
  const { sharing, sharePrint } = createShare()

  return (
    <Show when={shelf()} fallback={<div class={styles.printPending} aria-busy="true" />}>
      <div data-test-id="print-view" data-from={print()?.from ?? NEXT_PRINT}>
        <Show when={count() > 0} fallback={<div class={styles.stepper} />}>
          <Stepper
            label={print() ? `Print ${found() + 1} of ${count()}` : NEXT_HEADING}
            onStep={{ back: step(-1), on: step(1) }}
          />
        </Show>
        <div class={styles.print}>
          <div
            ref={figure}
            role="img"
            aria-label={sealSummary(seal().slots, seal().from || '2000-01', printWords)}
            data-test-id="prints-figure"
            data-kind={print() ? 'print' : seal().months > 0 ? 'plate' : 'empty'}
            data-months={seal().months}
            innerHTML={drawing()}
          />
          {/* Each month's whole sector is its tap target; the table below says the same. */}
          <Show when={filled().length > 0}>
            <svg class={styles.wedges} viewBox="0 0 1200 1200" aria-hidden="true">
              <For each={filled()}>
                {(m) => (
                  <path
                    d={sealSector(m)}
                    data-test-id="prints-wedge"
                    data-slot-of={m}
                    onClick={() => {
                      // Tapped again it lets go, and so does a mouse's preview of it, or the click
                      // would seem to do nothing until the pointer moved off.
                      if (reading() === m) setPreview(null)
                      setReading((r) => (r === m ? null : m))
                    }}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') setPreview(m)
                    }}
                    onPointerLeave={() => setPreview((p) => (p === m ? null : p))}
                  />
                )}
              </For>
            </svg>
          </Show>
        </div>
        <h2 data-test-id="print-title">
          {print() ? yearTitle(seal().from) : count() > 0 ? NEXT_HEADING : FIRST_HEADING}
        </h2>
        <p class={styles.means} aria-live="polite" data-test-id="prints-readout">
          {line()}
        </p>
        <Show when={shown() === null ? stillRunning() : null}>
          {(text) => <p class={styles.detail}>{text()}</p>}
        </Show>
        <Show when={span()}>
          {(read) => (
            <>
              <div class={styles.two}>
                <p data-under={read().kept < 0 ? '' : undefined}>
                  <strong>{whole(Math.abs(read().kept))}</strong>
                  <span>{read().kept < 0 ? 'more out than in' : 'kept'}</span>
                </p>
                <p>
                  <strong>{whole(read().spent)}</strong>
                  <span>spent</span>
                </p>
              </div>
              <MonthTable months={read().months} />
            </>
          )}
        </Show>
        <Show when={print()}>
          {(p) => (
            <button
              type="button"
              class={styles.solid}
              aria-busy={sharing() ? 'true' : undefined}
              data-read-only-ok=""
              data-test-id="print-share"
              onClick={() => {
                void sharePrint(p(), found() === 0)
              }}
            >
              {SHARE_LABEL}
            </button>
          )}
        </Show>
      </div>
    </Show>
  )
}

/** A calendar year in totals: "Year in review". */
export function YearSheet(props: { year: string; data: ProgressData }): JSX.Element {
  const review = createMemo(() => props.data.reviewOf(props.year))
  const span = createMemo(() => {
    const r = review()
    return r ? props.data.span(`${r.year}-01`) : null
  })
  const months = createMemo(() => {
    const last = props.data.snapshot()?.today.slice(0, 7) ?? ''
    return (span()?.months ?? []).filter((m) => m.month <= last)
  })
  return (
    <Show when={review()} fallback={<div class={styles.printPending} aria-busy="true" />}>
      {(r) => (
        <div class={styles.review} data-test-id="review-view">
          <p class={styles.state}>Year in review</p>
          <h2>{r().year}</h2>
          <p class={styles.sum} data-under={r().saved < 0 ? '' : undefined}>
            <strong data-test-id="review-saved">{whole(Math.abs(r().saved))}</strong>{' '}
            <span>{r().saved < 0 ? 'more out than in' : `kept of ${whole(r().income)}`}</span>
          </p>
          <Ledger
            rows={[
              ['Tracked months', String(r().trackedMonths)],
              ['Entries', formatNumber(r().entries)],
              ...(r().saved < 0 ? [['Came in', whole(r().income)] as [string, string]] : []),
              ['Spent', whole(r().expenses)],
              [
                'Best month',
                r().bestMonth
                  ? `${monthName(r().bestMonth!.month, 'long')}, ${whole(r().bestMonth!.saved)} kept`
                  : null,
              ],
              [
                'Top category',
                r().topCategory
                  ? `${props.data.categoryName(r().topCategory!.id)}, ${whole(r().topCategory!.total)}`
                  : null,
              ],
            ]}
          />
          <MonthTable months={months()} />
        </div>
      )}
    </Show>
  )
}

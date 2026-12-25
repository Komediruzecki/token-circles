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
  gapLine,
  holdsMonth,
  nextStart,
  plateLine,
  plateTitle,
  runningLine,
} from '../../core/prints/copy'
import { yearTitle } from '../../core/prints/money'
import { PRINTS } from '../../core/prints/prints.messages'
import { NEXT_PRINT } from '../../core/progressRoute'
import Icon from './icons'
import { PROGRESS } from './progress.messages'
import { whole } from './progressData'
import { Stepper } from './ProgressSheet'
import { createShare } from './sharing'
import styles from './Sheet.module.css'
import { crossesYears, Ledger } from './YearPart'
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
  if (kept >= 0 && spent >= 0) {
    return PRINTS.mostBoth({ kept: name(kept), spent: name(spent) })
  }
  if (spent >= 0) return PRINTS.mostSpent({ month: name(spent) })
  return kept >= 0 ? PRINTS.mostKept({ month: name(kept) }) : ''
}

/**
 * The table's amounts leave a currency written in letters to the column's head: "HUF" once. English
 * writes it before the amount, and Croatian after it.
 */
const LETTERS = /^(-?)([A-Z]{3})\s*|\s*([A-Z]{3})$/
const short = (amount: number): string => whole(amount).replace(LETTERS, '$1')

export function MonthTable(props: { months: readonly MonthLine[] }): JSX.Element {
  const code = () => {
    const [, , before, after] = LETTERS.exec(whole(1)) ?? []
    return before ?? after
  }
  return (
    <details class={styles.months} data-test-id="prints-months">
      <summary>
        {PROGRESS.monthByMonth}
        <Icon name="down" size={20} />
      </summary>
      <table>
        <thead>
          <tr>
            <th scope="col">
              {code() ? PROGRESS.inCurrency({ currency: code() }) : PROGRESS.month}
            </th>
            <th scope="col">{PROGRESS.in}</th>
            <th scope="col">{PROGRESS.spent}</th>
            <th scope="col">{PROGRESS.kept}</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.months}>
            {(line) => (
              <tr data-month={line.month} data-tracked={line.tracked ? 'true' : 'false'}>
                <th scope="row" title={PROGRESS.entries(line.entries)}>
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
      const read = {
        month: formatDate(month.month, 'monthLong'),
        income: whole(month.cameIn),
        spent: whole(month.spent),
      }
      return month.kept < 0
        ? PRINTS.monthOver({ ...read, over: whole(-month.kept) })
        : PRINTS.monthKept({ ...read, kept: whole(month.kept) })
    }
    if (print()) return printLine(seal().slots, seal().from)
    const view = shelf()
    if (!view?.plate) return PRINTS.empty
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
            label={print() ? PRINTS.place({ n: found() + 1, total: count() }) : PRINTS.next}
            onStep={{ back: step(-1), on: step(1) }}
          />
        </Show>
        <div class={styles.print}>
          <div
            ref={figure}
            role="img"
            aria-label={sealSummary(seal().slots, seal().from || '2000-01')}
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
          {print() ? yearTitle(seal().from) : count() > 0 ? PRINTS.next : PRINTS.first}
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
                  <span>{read().kept < 0 ? PROGRESS.over : PROGRESS.keptCaption}</span>
                </p>
                <p>
                  <strong>{whole(read().spent)}</strong>
                  <span>{PROGRESS.spentCaption}</span>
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
              {PRINTS.share}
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
          <p class={styles.state}>{PROGRESS.review}</p>
          <h2>{r().year}</h2>
          <p class={styles.sum} data-under={r().saved < 0 ? '' : undefined}>
            <strong data-test-id="review-saved">{whole(Math.abs(r().saved))}</strong>{' '}
            <span>
              {r().saved < 0 ? PROGRESS.over : PROGRESS.keptOf({ income: whole(r().income) })}
            </span>
          </p>
          <Ledger
            rows={[
              [PROGRESS.trackedMonths, String(r().trackedMonths)],
              [PROGRESS.entriesHeading, formatNumber(r().entries)],
              ...(r().saved < 0 ? [[PROGRESS.cameIn, whole(r().income)] as [string, string]] : []),
              [PROGRESS.spent, whole(r().expenses)],
              [
                PROGRESS.bestMonth,
                r().bestMonth
                  ? PROGRESS.bestMonthKept({
                      month: monthName(r().bestMonth!.month, 'long'),
                      amount: whole(r().bestMonth!.saved),
                    })
                  : null,
              ],
              [
                PROGRESS.topCategory,
                r().topCategory
                  ? PROGRESS.categorySpent({
                      category: props.data.categoryName(r().topCategory!.id),
                      amount: whole(r().topCategory!.total),
                    })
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

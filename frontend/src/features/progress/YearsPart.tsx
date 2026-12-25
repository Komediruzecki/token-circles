/**
 * What every year kept, once there are two: one line, read with a finger or the arrow keys, and
 * under it the year being read, which opens its print.
 */
import { createEffect, createMemo, createSignal, on, Show } from 'solid-js'
import { streakLabel } from '../../components/BadgeRail'
import InfoTip from '../../components/InfoTip'
import { DividerLine } from '../../components/OrbitalDivider'
import { yearLabel } from '../../core/prints/money'
import { sheetHash } from '../../core/progressRoute'
import Icon from './icons'
import { PROGRESS } from './progress.messages'
import page from './Progress.module.css'
import { keptWords } from './YearPart'
import styles from './Years.module.css'
import YearsLine from './YearsLine'
import { yearsLine } from './yearsShape'
import type { JSX } from 'solid-js'
import type { ProgressData } from './progressData'

export default function YearsPart(props: {
  data: ProgressData
  /** The line's own width and height, in px. */
  width: number
  tall: number
}): JSX.Element {
  const years = createMemo(() =>
    (props.data.shelf()?.prints ?? []).map((print) => ({
      from: print.from,
      kept: props.data.span(print.from)?.kept ?? 0,
    }))
  )
  const line = createMemo(() =>
    yearsLine(
      years().map((y) => y.kept),
      props.width,
      props.tall
    )
  )
  /** The year before the one whose print is on the page already. */
  const rest = () => Math.max(0, years().length - 2)
  const [picked, setPicked] = createSignal<number | null>(null)
  createEffect(
    on(
      () =>
        years()
          .map((y) => y.from)
          .join(),
      () => setPicked(null),
      { defer: true }
    )
  )
  const at = () => Math.min(picked() ?? rest(), years().length - 1)
  const year = () => years()[at()]
  const point = () => line().points[at()]

  /**
   * The strip is read where the finger is, on it or slid along it. The range under it takes keys
   * and a screen reader only (Years.module.css): a phone moves a range by its thumb alone, which
   * is not drawn here.
   */
  let range: HTMLInputElement | undefined
  const readAt = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const across = width > 0 ? (e.clientX - left) / width : 0
    const last = years().length - 1
    setPicked(Math.min(last, Math.max(0, Math.round(across * last))))
  }

  return (
    <Show when={props.data.partIsIn('years') && years().length > 1}>
      <section
        class={page.section}
        aria-label={PROGRESS.keptEachYear}
        data-test-id="progress-years"
      >
        <div class={page.head}>
          <h2>{PROGRESS.keptEachYear}</h2>
          <InfoTip
            label={PROGRESS.aboutLine}
            testId="progress-years-help"
            text={PROGRESS.aboutLineText}
          />
          <DividerLine class={page.headLine} />
          <span class={`${styles.streak} ${page.headEnd}`} data-test-id="progress-streak">
            {streakLabel(props.data.streak(), props.data.readOnly())}
          </span>
        </div>
        <div
          class={styles.years}
          style={{
            '--x': `${point().left}%`,
            '--y': `${Math.min(point().top, line().zero)}px`,
            '--stem': `${Math.abs(line().zero - point().top)}px`,
          }}
          data-under={year().kept < 0 ? '' : undefined}
          data-test-id="progress-years-strip"
          onPointerDown={(e) => {
            if (e.button !== 0) return
            // Kept to the end of the slide, also off the strip's side.
            if (e.pointerType === 'mouse') e.currentTarget.setPointerCapture(e.pointerId)
            readAt(e)
          }}
          onPointerMove={(e) => {
            if (e.buttons !== 0) readAt(e)
          }}
          // The arrow keys go on from the year that was pressed.
          onClick={() => range?.focus({ preventScroll: true })}
        >
          <YearsLine line={line()} />
          <i class={styles.cursor} aria-hidden="true" />
          <input
            ref={range}
            type="range"
            min="0"
            max={years().length - 1}
            step="1"
            value={at()}
            aria-label={PROGRESS.year}
            aria-valuetext={PROGRESS.yearRead({
              year: yearLabel(year().from),
              kept: keptWords(year().kept),
            })}
            data-test-id="progress-year-range"
            data-read-only-ok=""
            onInput={(e) => setPicked(e.currentTarget.valueAsNumber)}
          />
        </div>
        <p class={styles.axis} aria-hidden="true">
          <span>{yearLabel(years()[0].from)}</span>
          <span>{yearLabel(years().at(-1)!.from)}</span>
        </p>
        <a
          class={page.row}
          href={sheetHash({ kind: 'print', from: year().from })}
          aria-haspopup="dialog"
          data-test-id="progress-year-row"
        >
          <b>{yearLabel(year().from)}</b>
          <span>{keptWords(year().kept)}</span>
          <Icon name="right" size={20} />
        </a>
      </section>
    </Show>
  )
}

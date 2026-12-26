/**
 * One question of a form on a line: its circle, what is asked and answered beside it, what is wrong with
 * the answer under that, and the choices that open there. The kinds of question (TextLine, DateLine,
 * ChoiceLine, SwitchLine) draw their own row in it, a label or a button, which takes the circle in: a
 * press on the circle is a press on the row.
 *
 * What is asked stands where the answer goes. Once there is one it steps aside, to the right and small,
 * so it is still said what 34.50 is.
 */
import { createEffect, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { MOVE, reducedMotion } from '../../core/motion'
import ErrorGlyph from '../form/ErrorGlyph'
import InfoTip from '../InfoTip'
import styles from './lineForm.module.css'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { FieldParts } from '../form/fieldParts'

/** What every kind of question takes. */
export interface AskedLine {
  label: string
  /** The mark in its circle (lineIcons.tsx). */
  icon: JSX.Element
  /** The line passes it by: nobody is led to it for want of an answer. */
  optional?: boolean
  /** A form cannot be sent without it. It is so for every one that is not `optional`, unless told. */
  required?: boolean
  /** What is asked stays beside the answer, however long that is: two accounts, From and To. */
  keeps?: boolean
  /** Said under it while it matters: a warning about the date, where a value came from. */
  hint?: JSX.Element
  /** An explanation, behind an "i" at the end of its row. */
  info?: string
  infoTestId?: string
  testId?: string
}

export interface LineProps extends Pick<
  AskedLine,
  'icon' | 'optional' | 'keeps' | 'hint' | 'info' | 'infoTestId'
> {
  name: string
  answered: boolean
  /** Its ids and what is wrong with it. Left out by a line that asks nothing. */
  parts?: FieldParts
  look?: 'title' | 'amount'
  /** Words its "i" stands beside, for a row whose end is taken: a switch's label. */
  infoBeside?: string
  /** Said under it and not a field's: why something about it did not work. */
  foot?: JSX.Element
  /** What opens under it. */
  panel?: () => JSX.Element
  /** That is questions of its own: they are there whenever one is at it. */
  eager?: boolean
  /** Puts the focus on its control, or with `inside` on what is open under it. */
  focus?: (inside: boolean) => void
  /** Its row: a label with a field in it, or a button. It wears `styles.row`. */
  children: JSX.Element
}

export default function Line(props: LineProps) {
  const lines = useLines()
  // Its name is what the form knows it by, for its life.
  const name = untrack(() => props.name)
  // The circle is that of the question it stands under.
  const circled = lines.of === undefined
  let line!: HTMLDivElement

  onMount(() => {
    const opens = props.panel !== undefined
    onCleanup(
      lines.add({
        name,
        el: line,
        opens,
        eager: opens && untrack(() => props.eager) === true,
        asks: () => !props.answered && props.optional !== true,
        wrong: () => props.parts?.message() !== undefined,
        focus: (inside) => {
          props.focus?.(inside)
        },
      })
    )
  })

  // The words step aside for the answer, or back when it is taken away: from where they stood.
  createEffect(
    on(
      () => props.answered,
      (answered) => {
        const label = line.querySelector<HTMLElement>('[data-label]')
        const from = label?.offsetLeft ?? 0
        line.toggleAttribute('data-answered', answered)
        if (!label || reducedMotion() || typeof label.animate !== 'function') return
        const by = from - label.offsetLeft
        if (by === 0) return
        label.animate(
          [
            { transform: `translateX(${String(by)}px)`, opacity: 0.4 },
            { transform: 'none', opacity: 1 },
          ],
          MOVE.slide
        )
      },
      { defer: true }
    )
  )

  // A refusal puts its words under the question. One who is at it already doesn't arrive there anew, so it is
  // brought into sight as high as it is now, once the focus is at the first of the marked ones.
  createEffect(
    on(
      () => props.parts?.message() !== undefined,
      (wrong) => {
        if (wrong) requestAnimationFrame(lines.keep)
      },
      { defer: true }
    )
  )

  return (
    <div
      ref={line}
      class={styles.line}
      data-line={name}
      data-look={props.look}
      data-keeps={props.keeps ? '' : undefined}
      data-answered={untrack(() => props.answered) ? '' : undefined}
      data-at={lines.at() === name ? '' : undefined}
      data-wrong={props.parts?.message() === undefined ? undefined : ''}
    >
      <Show when={circled}>
        <span class={styles.wire} data-wire="" aria-hidden="true">
          <i classList={{ [styles.lit]: lines.lit(name) }} />
        </span>
      </Show>
      {props.children}
      <Show when={circled}>
        <span class={styles.mark} data-mark="" aria-hidden="true">
          {props.icon}
        </span>
      </Show>
      <Show when={circled && lines.ring() === name}>
        <span
          class={styles.ring}
          data-ring=""
          data-on={lines.at() === name ? '' : undefined}
          aria-hidden="true"
        >
          <i />
        </span>
      </Show>
      <Show when={props.info}>
        {(info) => (
          <span
            class={props.infoBeside ? styles.beside : styles.info}
            data-words={props.infoBeside}
          >
            <InfoTip text={info()} testId={props.infoTestId} />
          </span>
        )}
      </Show>
      <Show when={props.parts?.message()}>
        {(text) => (
          <p id={props.parts?.errorId} class={styles.error}>
            <ErrorGlyph />
            <span>{text()}</span>
          </p>
        )}
      </Show>
      <Show when={props.hint}>
        <span id={props.parts?.hintId} class={styles.hint}>
          {props.hint}
        </span>
      </Show>
      {props.foot}
      <Show when={lines.open() === name && props.panel}>
        {(panel) => (
          <div
            class={styles.panel}
            role={props.eager ? 'group' : undefined}
            aria-labelledby={props.eager ? props.parts?.labelId : undefined}
          >
            {panel()()}
          </div>
        )}
      </Show>
    </div>
  )
}

/** The words of what is asked, in a line's row. A button says its answer, so there they are only its name. */
export function Asked(props: { id: string; children: JSX.Element; silent?: boolean }) {
  return (
    <span id={props.id} class={styles.label} data-label="" aria-hidden={props.silent || undefined}>
      {props.children}
    </span>
  )
}

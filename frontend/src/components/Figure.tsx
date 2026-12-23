/**
 * Figure: a figure that waits for its read.
 *
 * Until a page's first answer arrived it stated zeros and absences as facts: "€0", "0 entries",
 * "No saved sheets yet", "You're on the Free plan". On a phone with a slow connection that stood
 * for a second or more, and after a failed read it stayed. A figure now stands as a bar in the
 * skeleton colours, as high as the text it stands for, until its read answers; the line under it
 * keeps its height with nothing in it, so nothing moves when the figure lands. A figure whose read
 * failed is a dash, named "Not loaded" for a screen reader, beside the page's own error.
 *
 * Figures already on screen (another month, a write) stay until the new ones are in: that is the
 * page's read state, not this piece's. A page says `ready` while it has an answer to show
 * (readState). Another profile's go with their page (core/openPages.ts).
 */
import { Match, Switch } from 'solid-js'
import styles from './Figure.module.css'
import type { JSX } from 'solid-js'

/** Where a figure's read is: no answer yet, no answer because it failed, or an answer to show. */
export type ReadState = 'waiting' | 'failed' | 'ready'

/** What a dash says to a screen reader in place of a figure that could not be read. */
export const NOT_LOADED = 'Not loaded'

/**
 * A read's state from what a page knows: whether it has an answer to show, and whether its last
 * read failed. An answer from before outranks a later failure, which keeps it on screen.
 */
export function readState(read: { answered: boolean; failed: boolean }): ReadState {
  if (read.answered) return 'ready'
  return read.failed ? 'failed' : 'waiting'
}

/** The bar alone: a figure's place while its read is out, `chars` characters wide. */
export function FigureBar(props: { chars?: number; class?: string }): JSX.Element {
  return (
    <span
      class={`${styles.bar} ${props.class ?? ''}`}
      style={{ '--figure-chars': String(props.chars ?? 5) }}
      aria-hidden="true"
      data-figure="waiting"
    />
  )
}

/** A round place, `size` px across, for something round while its read is out (a badge). */
export function FigureDisc(props: { size: number }): JSX.Element {
  return (
    <span
      class={styles.disc}
      style={{ '--figure-size': `${props.size}px` }}
      aria-hidden="true"
      data-figure="waiting"
    />
  )
}

/** The dash for a figure whose read failed. */
export function FigureDash(): JSX.Element {
  return (
    <span data-figure="failed">
      <span aria-hidden="true">–</span>
      <span class={styles.srOnly}>{NOT_LOADED}</span>
    </span>
  )
}

/**
 * A figure: its children once the read answered, a bar while it is out, a dash when it failed.
 * The children are not read until then, so a figure worked out from no data is never drawn.
 */
export function Figure(props: {
  state: ReadState
  /** The bar's width in characters: 4 to 6 for a figure, more for a phrase. */
  chars?: number
  children?: JSX.Element
}): JSX.Element {
  return (
    <Switch fallback={<FigureBar chars={props.chars} />}>
      <Match when={props.state === 'ready'}>{props.children}</Match>
      <Match when={props.state === 'failed'}>
        <FigureDash />
      </Match>
    </Switch>
  )
}

/**
 * The line under a figure ("3 active accounts"): its children once the read answered, else a
 * no-break space that keeps the line's height and says nothing.
 */
export function FigureLine(props: { state: ReadState; children?: JSX.Element }): JSX.Element {
  return (
    <Switch fallback={<span aria-hidden="true">{'\u00a0'}</span>}>
      <Match when={props.state === 'ready'}>{props.children}</Match>
    </Switch>
  )
}

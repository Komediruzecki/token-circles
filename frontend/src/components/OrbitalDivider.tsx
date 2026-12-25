/**
 * The line that opens a section: its name, a fine arc across the row with a small dot on it, and the
 * section's actions at the end.
 *
 * When it first comes into view the arc draws, the dot slides to its place and a spark of the theme's
 * light runs along the line into it (dividerMotion.ts). Under reduced motion it stands drawn.
 * Give it an `id` to make the section a link target.
 */
import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { LINE_PATH, reducedMotion, runAlong, watchLine } from './dividerMotion'
import InfoTip from './InfoTip'
import styles from './OrbitalDivider.module.css'
import type { JSX } from 'solid-js'

interface OrbitalDividerProps {
  label: string
  /** Anchor id for a link or a scroll to the section (scroll-margin is built in). */
  id?: string
  /** Small muted note after the label (a count, a monthly total, …). */
  meta?: string
  /** Tooltip copy — renders an InfoTip right after the label. */
  info?: string
  /** Right-side slot for section actions; use <OrbitalAction/> for brand styling. */
  actions?: JSX.Element
  testId?: string
  /** The heading level of the label; h2 unless the section sits under another heading. */
  level?: 2 | 3
  class?: string
}

/** Where the dot is, as a share of the line. */
const DOT_AT = 0.86
/** The spark sets off once the line is nearly drawn. */
const SPARK_DELAY_MS = 380

/** The line alone: the arc and its dot, for a heading row that has its own name and actions. */
export function DividerLine(props: { class?: string }) {
  let line!: HTMLDivElement
  // Hidden only until it is seen.
  const [drawn, setDrawn] = createSignal(reducedMotion())
  onMount(() => {
    if (drawn()) return
    onCleanup(
      watchLine(line, {
        reveal: () => {
          setDrawn(true)
          runAlong(line, DOT_AT, SPARK_DELAY_MS)
        },
        again: () => {
          runAlong(line, DOT_AT)
        },
      })
    )
  })
  return (
    <div
      class={`${styles.line} ${props.class ?? ''}`}
      ref={line}
      aria-hidden="true"
      data-state={drawn() ? 'shown' : 'pre'}
    >
      <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none">
        <path class={styles.groove} d={LINE_PATH} />
        <path class={styles.stroke} d={LINE_PATH} />
      </svg>
      <span class={styles.dot} style={{ '--t': String(DOT_AT) }} />
    </div>
  )
}

export default function OrbitalDivider(props: OrbitalDividerProps) {
  const Heading = (p: { children: JSX.Element }) =>
    props.level === 3 ? (
      <h3 class={styles.label}>{p.children}</h3>
    ) : (
      <h2 class={styles.label}>{p.children}</h2>
    )

  return (
    <div id={props.id} class={`${styles.divider} ${props.class ?? ''}`} data-test-id={props.testId}>
      <div class={styles.head}>
        <div class={styles.labelWrap}>
          <Heading>{props.label}</Heading>
          <Show when={props.info}>
            <InfoTip text={props.info!} class={styles.info} />
          </Show>
          <Show when={props.meta}>
            <span class={styles.meta}>{props.meta}</span>
          </Show>
        </div>
        <DividerLine />
      </div>
      <Show when={props.actions}>
        <div class={styles.actions}>{props.actions}</div>
      </Show>
    </div>
  )
}

interface OrbitalActionProps {
  onClick?: () => void
  disabled?: boolean
  title?: string
  /** primary = the section's main call to action: a stronger outline and the text colour. */
  variant?: 'default' | 'primary'
  icon?: JSX.Element
  testId?: string
  /** The guided tour's anchor (data-tour), for an action a tour step points at. */
  tour?: string
  children: JSX.Element
}

/** A pill button for a section line's actions, with an icon before its label where one is given. */
export function OrbitalAction(props: OrbitalActionProps) {
  return (
    <button
      type="button"
      class={`${styles.action} ${props.variant === 'primary' ? styles.actionPrimary : ''}`}
      onClick={() => props.onClick?.()}
      disabled={props.disabled}
      title={props.title}
      data-test-id={props.testId}
      data-tour={props.tour}
    >
      <Show when={props.icon}>
        <span class={styles.actionIcon} aria-hidden="true">
          {props.icon}
        </span>
      </Show>
      <span>{props.children}</span>
    </button>
  )
}

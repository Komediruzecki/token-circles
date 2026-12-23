/**
 * OrbitalDivider: the line that opens a section. The section's name, a fine arc across the row
 * with two or three tokens resting on it in the look's metal, and the section's actions at the end.
 *
 * Prototype: when it first comes into view the arc draws, the tokens slide to their places and the
 * look's traveller runs the line once (dividerMotion.ts). Under reduced motion it stands drawn.
 * Give it an `id` to make the section a link target.
 */
import { createUniqueId, onCleanup, onMount, Show } from 'solid-js'
import { reducedMotion, runTraveller, watchDivider } from './dividerMotion'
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
  /** How many tokens rest on the line (two or three). */
  tokens?: 2 | 3
  /** The heading level of the label; h2 unless the section sits under another heading. */
  level?: 2 | 3
  class?: string
}

/** Where the line's coin rests, as a share of the line, and its size in px. */
const RESTS: Record<2 | 3, [number, number][]> = {
  2: [[0.86, 19]],
  3: [[0.86, 19]],
}

/**
 * The line alone: the arc and its tokens, for a heading row that already has its name and actions.
 * It draws when it first comes into view and runs the look's traveller once.
 */
export function DividerLine(props: { tokens?: 2 | 3; class?: string }) {
  let lineRef: HTMLDivElement | undefined
  const gid = `dv-${createUniqueId()}`

  onMount(() => {
    const line = lineRef
    if (!line) return
    if (reducedMotion()) {
      line.dataset.state = 'shown'
      return
    }
    // Drawn by default, so a line can never be stuck undrawn; hidden only until it is seen.
    line.dataset.state = 'pre'
    let shown = false
    onCleanup(
      watchDivider(line, {
        line,
        rerun: true,
        onReveal: () => {
          if (shown) return
          shown = true
          line.dataset.state = 'shown'
          // The runner goes out in the coin that rests on the line.
          runTraveller(line, { delay: 380, to: RESTS[props.tokens ?? 3][0]![0] })
        },
        onReset: () => {
          shown = false
          line.dataset.state = 'pre'
        },
      })
    )
  })

  return (
    <div
      class={`${styles.line} ${props.class ?? ''}`}
      ref={lineRef}
      aria-hidden="true"
      data-divider-line=""
    >
      <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none">
        <defs>
          <linearGradient id={gid} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" class={styles.stopA} />
            <stop offset="0.55" class={styles.stopB} />
            <stop offset="1" class={styles.stopC} />
          </linearGradient>
        </defs>
        <path class={styles.groove} d="M0,15 Q500,-3 1000,15" />
        <path class={styles.stroke} d="M0,15 Q500,-3 1000,15" stroke={`url(#${gid})`} />
      </svg>
      {RESTS[props.tokens ?? 3].map(([t, s], i) => (
        <span
          class={styles.token}
          style={{ '--t': String(t), '--s': `${s}px`, '--i': String(i) }}
        />
      ))}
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
    <div
      id={props.id}
      class={`${styles.divider} ${props.class ?? ''}`}
      data-test-id={props.testId}
      data-divider=""
    >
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
        <DividerLine tokens={props.tokens} />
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
  /** primary = the section's main call to action (warm accent instead of plain blue). */
  variant?: 'default' | 'primary'
  icon?: JSX.Element
  testId?: string
  /** The guided tour's anchor (data-tour), for an action a tour step points at. */
  tour?: string
  children: JSX.Element
}

/**
 * OrbitalAction — pill button meant to dock in an OrbitalDivider's action slot. A small token leads
 * the label (or a passed icon).
 */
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
      <Show when={props.icon} fallback={<span class={styles.actionDot} aria-hidden="true" />}>
        <span class={styles.actionIcon} aria-hidden="true">
          {props.icon}
        </span>
      </Show>
      <span>{props.children}</span>
    </button>
  )
}

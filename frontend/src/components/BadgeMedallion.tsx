/**
 * A badge: a plain seal with the badge's own mark on it or, in the classic view, its band's glass
 * (core/badgeView.ts). An interactive one tilts toward the pointer, the mark a little ahead of the
 * face. One not earned yet is an empty ring round the same mark, in either view, as on Progress.
 */
import { Show } from 'solid-js'
import { FACE_SRC } from '../core/achievements/badgeMarks'
import { achievementById } from '../core/achievements/definitions'
import { badgeView } from '../core/badgeView'
import BadgeMark from './BadgeMark'
import styles from './BadgeMedallion.module.css'
import type { JSX } from 'solid-js'
import type { AchievementId } from '../core/achievements/definitions'

export interface BadgeMedallionProps {
  id: AchievementId
  /** Pixels: 48 on a strip, less beside a line of text. */
  size?: number
  /** False: not earned yet. */
  lit?: boolean
  /** Tilt to the pointer. */
  interactive?: boolean
  class?: string
  label?: string
}

const MAX_TILT = 16

export default function BadgeMedallion(props: BadgeMedallionProps): JSX.Element {
  let el!: HTMLDivElement
  const lit = () => props.lit !== false
  const onMove = (e: PointerEvent): void => {
    if (!props.interactive || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const r = el.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    el.style.setProperty('--ry', `${((x - 0.5) * 2 * MAX_TILT).toFixed(2)}deg`)
    el.style.setProperty('--rx', `${((0.5 - y) * 2 * MAX_TILT).toFixed(2)}deg`)
  }
  const onLeave = (): void => {
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--ry', '0deg')
  }
  return (
    <div
      ref={el}
      class={`${styles.medal} ${props.class ?? ''}`}
      style={{ '--size': `${props.size ?? 48}px` }}
      data-lit={lit() ? 'true' : 'false'}
      data-view={badgeView()}
      data-interactive={props.interactive ? 'true' : 'false'}
      role="img"
      aria-label={props.label ?? `${props.id} badge`}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <Show when={lit()}>
        <Show
          when={badgeView() === 'classic'}
          fallback={<span class={styles.face} aria-hidden="true" />}
        >
          <img
            class={styles.glass}
            src={FACE_SRC[achievementById(props.id).band]}
            alt=""
            loading="lazy"
            decoding="async"
          />
        </Show>
      </Show>
      <svg class={styles.mark} viewBox="0 0 300 300" aria-hidden="true">
        <Show when={!lit()}>
          <circle class={styles.ring} cx="150" cy="150" r="128" />
        </Show>
        <BadgeMark id={props.id} size={(props.size ?? 48) < 40 ? 'inline' : 'tiny'} />
      </svg>
    </div>
  )
}

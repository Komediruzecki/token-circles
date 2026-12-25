/**
 * A badge as Progress draws it: a plain seal with its own mark on it, large in its sheet and small in
 * a row or the album. One not earned yet is an empty ring round the same mark.
 */
import { Show } from 'solid-js'
import BadgeMark from '../../components/BadgeMark'
import styles from './BadgeCoin.module.css'
import type { JSX } from 'solid-js'
import type { AchievementId } from '../../core/achievements/definitions'

/** An empty ring leaves its mark more room than a seal does. */
const IN_A_RING = 1.16

export default function BadgeCoin(props: {
  id: AchievementId
  earned: boolean
  small?: boolean
}): JSX.Element {
  return (
    <div
      class={styles.badge}
      data-small={props.small ? '' : undefined}
      data-on={props.earned ? 'true' : 'false'}
      aria-hidden="true"
    >
      <Show when={props.earned}>
        <span class={styles.face} />
      </Show>
      <svg viewBox="0 0 300 300">
        <Show when={!props.earned}>
          <circle class={styles.ring} cx="150" cy="150" r="118" />
        </Show>
        <BadgeMark
          id={props.id}
          size={props.small ? 'small' : 'large'}
          room={props.earned ? undefined : IN_A_RING}
        />
      </svg>
    </div>
  )
}

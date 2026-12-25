/**
 * A badge as Progress draws it: a plain seal with its own mark on it or, in the classic view, its
 * band's glass (core/badgeView.ts), large in its sheet and small in a row or the album. One not
 * earned yet is an empty ring round the same mark, in either view.
 */
import { Show } from 'solid-js'
import BadgeMark from '../../components/BadgeMark'
import { FACE_SRC, IN_A_RING } from '../../core/achievements/badgeMarks'
import { achievementById } from '../../core/achievements/definitions'
import { badgeView } from '../../core/badgeView'
import styles from './BadgeCoin.module.css'
import type { JSX } from 'solid-js'
import type { AchievementId } from '../../core/achievements/definitions'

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
      data-view={badgeView()}
      aria-hidden="true"
    >
      <Show when={props.earned}>
        <Show when={badgeView() === 'classic'} fallback={<span class={styles.face} />}>
          <img
            class={styles.glass}
            src={FACE_SRC[achievementById(props.id).band]}
            alt=""
            decoding="async"
          />
        </Show>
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

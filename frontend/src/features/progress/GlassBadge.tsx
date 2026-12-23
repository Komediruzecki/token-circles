/**
 * A badge as Progress draws it: its band's glass with its own mark on it, large in its sheet and
 * small in a row or the album. One not earned yet is a plain ring round the same mark.
 */
import { Show } from 'solid-js'
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../../components/badgeGlyphs'
import { FACE_SRC, MARK, MARK_SIZE } from '../../core/achievements/badgeMarks'
import styles from './GlassBadge.module.css'
import type { JSX } from 'solid-js'
import type { AchievementId, Band } from '../../core/achievements/definitions'

/** An empty ring leaves its mark more room than the light in the glass does. */
const IN_A_RING = 1.16

export default function GlassBadge(props: {
  id: AchievementId
  band: Band
  earned: boolean
  small?: boolean
}): JSX.Element {
  const mark = () => MARK[props.id]
  const size = () => MARK_SIZE[props.small ? 'small' : 'large']
  const room = () => (props.earned ? 1 : IN_A_RING)
  const number = () => Math.round(size().number[mark()?.length ?? 1] * room())
  const glyph = () => Math.round(size().glyph * room() * 100) / 100
  const offset = () => GLYPH_OFFSET[props.id] ?? [0, 0]
  return (
    <div
      class={styles.badge}
      data-small={props.small ? '' : undefined}
      data-on={props.earned ? 'true' : 'false'}
      aria-hidden="true"
    >
      <Show when={props.earned}>
        <img class={styles.glass} src={FACE_SRC[props.band]} alt="" decoding="async" />
      </Show>
      <svg viewBox="0 0 300 300">
        <Show when={!props.earned}>
          <circle class={styles.ring} cx="150" cy="150" r="118" />
        </Show>
        <Show
          when={mark()}
          fallback={
            <g
              class={styles.glyph}
              transform={`translate(150 150) scale(${glyph()}) translate(${offset()[0] - 24} ${offset()[1] - 24})`}
              // The glyphs are the app's own drawings (components/badgeGlyphs.ts), never a person's.
              innerHTML={BADGE_GLYPHS[props.id]}
            />
          }
        >
          <text
            x="150"
            y={Math.round((150 + number() * 0.355) * 100) / 100}
            text-anchor="middle"
            font-size={String(number())}
          >
            {mark()}
          </text>
        </Show>
      </svg>
    </div>
  )
}
